import { Worker, type Job } from "bullmq";
import { redisConnection, matchingQueue } from "@ojp/queue";
import { db } from "@ojp/db";
import { validateSource } from "@ojp/queue/src/source-policy";
import { GreenhouseScraper } from "../scrapers/greenhouse.scraper";
import { LeverScraper } from "../scrapers/lever.scraper";
import { RssScraper } from "../scrapers/rss.scraper";
import { AshbyScraper } from "../scrapers/ashby.scraper";
import { WorkdayScraper } from "../scrapers/workday.scraper";
import { RobotsDisallowedError } from "../scrapers/robots.checker";
import type { RunScraperJob } from "@ojp/queue";
import { withinTime } from "../lib/within-time";

function buildScraper(config: any) {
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
    case "ASHBY":
      return new AshbyScraper(scraperConfig);
    case "WORKDAY":
      return new WorkdayScraper(scraperConfig);
    default:
      throw new Error(`Unknown adapter type: ${config.adapterType}`);
  }
}

export async function processIngestionJob(job: Pick<Job<RunScraperJob>, "data">) {
    const { scraperConfigId } = job.data;

    // Fetch full config from DB
    const scraperConfig = await db.scraperConfig.findUnique({
      where: { id: scraperConfigId },
    });

    if (!scraperConfig || !scraperConfig.enabled) {
      console.log(`[Ingestion] Scraper ${scraperConfigId} not found or disabled`);
      return;
    }

    // Mark as running
    await db.scraperConfig.update({
      where: { id: scraperConfigId },
      data: { lastRunAt: new Date(), lastRunStatus: "running" },
    });

    try {
      validateSource(scraperConfig.adapterType, scraperConfig.sourceUrl);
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

      // DB ingestion is already committed. Bounded bulk writes avoid hundreds of
      // network round trips and do not mark a successful scrape as failed if Redis
      // is unavailable. Reconciliation recovers unqueued listing vectors later.
      let queued = 0;
      for (let i = 0; i < listingIds.length; i += 100) {
        const batch = listingIds.slice(i, i + 100);
        try {
          await withinTime(matchingQueue.addBulk(batch.map(jobListingId => ({
            name: "match-jobs", data: { jobListingId },
            opts: { jobId: `match-${jobListingId}`, attempts: 3 },
          }))), 10_000, "Matching queue unavailable");
          queued += batch.length;
        } catch {
          console.warn(`[Ingestion] Matching queued ${queued}/${listingIds.length}; remainder will be recovered.`);
          break;
        }
      }

      console.log(
        `[Ingestion] ${scraperConfig.label}: +${ingested} listings, ${skipped} dupes, ${stale} stale, ${errors} errors, ${queued}/${listingIds.length} matching jobs submitted`
      );
    } catch (err: any) {
      const isBotBlocked = err instanceof RobotsDisallowedError;

      await db.scraperConfig.update({
        where: { id: scraperConfigId },
        data: {
          lastRunStatus: "failed",
          lastRunError: err.message,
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
        // Admin email notification would go here
      }

      if (!isBotBlocked) throw err; // Re-throw for BullMQ retry
    }
}

export function createIngestionWorker() {
const ingestionWorker = new Worker<RunScraperJob>(
  "ingestion",
  processIngestionJob,
  {
    connection: redisConnection,
    prefix: process.env.QUEUE_PREFIX || "bull",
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
return ingestionWorker;
}
