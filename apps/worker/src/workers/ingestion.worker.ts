import { Worker, type Job } from "bullmq";
import { redisConnection, matchingQueue, dispatchQueue } from "@ojp/queue";
import { db } from "@ojp/db";
import { GreenhouseScraper } from "../scrapers/greenhouse.scraper";
import { LeverScraper } from "../scrapers/lever.scraper";
import { RssScraper } from "../scrapers/rss.scraper";
import { WorkdayScraper } from "../scrapers/workday.scraper";
import { AshbyScraper } from "../scrapers/ashby.scraper";
import { RobotsDisallowedError } from "../scrapers/robots.checker";
import type { RunScraperJob } from "@ojp/queue";
import { errorMessage } from "@ojp/ai";

interface BuildScraperInput {
  scraperConfigId: string;
  label: string | null;
  adapterType: string;
  sourceUrl: string;
  workspaceId: string;
  requestsPerMin: number | null;
  delayMs: number | null;
  maxRetries: number | null;
}

function buildScraper(config: BuildScraperInput) {
  const scraperConfig = {
    id: config.scraperConfigId,
    label: config.label ?? config.adapterType,
    sourceUrl: config.sourceUrl,
    workspaceId: config.workspaceId,
    requestsPerMin: config.requestsPerMin ?? 10,
    delayMs: config.delayMs ?? 1000,
    maxRetries: config.maxRetries ?? 3,
  };

  switch (config.adapterType) {
    case "GREENHOUSE":
      return new GreenhouseScraper(scraperConfig);
    case "LEVER":
      return new LeverScraper(scraperConfig);
    case "RSS_ATOM":
      return new RssScraper(scraperConfig);
    case "WORKDAY":
      return new WorkdayScraper(scraperConfig);
    case "ASHBY":
      return new AshbyScraper(scraperConfig);
    default:
      throw new Error(`Unknown adapter type: ${config.adapterType}`);
  }
}

export const ingestionWorker = new Worker(
  "ingestion",
  async (job: Job<RunScraperJob>) => {
    const { scraperConfigId } = job.data;

    // Fetch full config from DB
    const scraperConfig = await db.scraperConfig.findUnique({
      where: { id: scraperConfigId },
    });

    if (!scraperConfig || !scraperConfig.enabled || scraperConfig.approvalStatus !== "APPROVED") {
      console.log(`[Ingestion] Scraper ${scraperConfigId} not found, disabled or not approved`);
      return;
    }

    // Mark as running
    await db.scraperConfig.update({
      where: { id: scraperConfigId },
      data: { lastRunAt: new Date(), lastRunStatus: "running" },
    });

    try {
      const scraper = buildScraper({
        scraperConfigId,
        label: scraperConfig.label,
        adapterType: scraperConfig.adapterType,
        sourceUrl: scraperConfig.sourceUrl,
        workspaceId: scraperConfig.workspaceId,
        requestsPerMin: scraperConfig.requestsPerMin,
        delayMs: scraperConfig.delayMs,
        maxRetries: scraperConfig.maxRetries,
      });

      const { ingested, skipped, stale, errors, listingIds } = await scraper.run();

      // Mark success
      await db.scraperConfig.update({
        where: { id: scraperConfigId },
        data: {
          lastRunStatus: "success",
          jobsIngested: { increment: ingested },
          consecutiveFails: 0,
          lastRunError: null,
        },
      });

      // Only enqueue listings saved by THIS scraper run. A time-window query
      // can accidentally dispatch listings ingested by concurrent sources.
      for (const jobListingId of listingIds) {
        await matchingQueue.add(
          "match-jobs",
          { jobListingId },
          { jobId: `match-${jobListingId}`, attempts: 3 }
        );
      }

      console.log(
        `[Ingestion] ${scraperConfig.label}: +${ingested} listings, ${skipped} dupes, ${stale} stale, ${errors} errors`
      );
    } catch (err) {
      const isBotBlocked = err instanceof RobotsDisallowedError;

      await db.scraperConfig.update({
        where: { id: scraperConfigId },
        data: {
          lastRunStatus: "failed",
          lastRunError: errorMessage(err),
          consecutiveFails: { increment: 1 },
        },
      });

      // Alert admin if 3 consecutive fails
      const updated = await db.scraperConfig.findUnique({
        where: { id: scraperConfigId },
        select: { consecutiveFails: true, label: true },
      });

      if (updated && updated.consecutiveFails >= 3) {
        console.error(
          `[Ingestion] ALERT: ${updated.label} has failed ${updated.consecutiveFails} times`
        );
      }
      // Email the admin once per failure streak, when it reaches 3. A success
      // resets consecutiveFails, so the next streak alerts again.
      if (updated?.consecutiveFails === 3) {
        await dispatchQueue
          .add(
            "send-scraper-alert",
            { scraperConfigId, consecutiveFails: 3, lastError: String(errorMessage(err)) },
            { jobId: `scraper-alert-${scraperConfigId}-${Date.now()}`, attempts: 3 }
          )
          .catch((alertErr: unknown) => console.error("[Ingestion] Could not queue admin alert:", alertErr));
      }

      if (!isBotBlocked) throw err; // Re-throw for BullMQ retry
    }
  },
  {
    connection: redisConnection,
    concurrency: 5,
    limiter: { max: 20, duration: 60_000 },
  }
);

ingestionWorker.on("completed", (job) => {
  console.log(`[Ingestion Worker] ✓ ${job.id}`);
});

ingestionWorker.on("failed", (job, err) => {
  console.error(`[Ingestion Worker] ✗ ${job?.id}:`, err.message);
});