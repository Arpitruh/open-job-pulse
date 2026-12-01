/** Live public source smoke; QA branch only. No queue, profile, or notification writes. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { INDIA_EMPLOYER_BOARDS, OTHER_JOB_BOARDS } from "../packages/queue/src/source-catalog";
import { validateSource } from "../packages/queue/src/source-policy";

async function main() {
  const host = process.env.OJP_QA_DB_HOST;
  const direct = new URL(process.env.DIRECT_URL || "");
  const expectedDirectHost = host?.replace(/-pooler\./, ".");
  if (process.env.OJP_QA_SOURCES_SMOKE !== "1" || process.env.VERCEL_ENV !== "preview" ||
      process.env.VERCEL_GIT_COMMIT_REF !== "phase3/worker-operations" ||
      process.env.QUEUE_PREFIX !== "ojp-phase3-qa" || !host || !expectedDirectHost ||
      ![host, expectedDirectHost].includes(direct.hostname) ||
      new URL(process.env.DATABASE_URL || "").hostname !== host)
    throw new Error("QA sources guard rejected environment");
  direct.hostname = expectedDirectHost;
  direct.searchParams.delete("pgbouncer");
  const { PrismaClient } = await import("@prisma/client");
  const directDb = new PrismaClient({ datasources: { db: { url: direct.href } } });
  try {
    await directDb.$executeRawUnsafe(readFileSync("packages/db/prisma/migrations/20261201113000_listing_quality/migration.sql", "utf8"));
    console.log("[QA Sources] QA enum migration verified");
  } finally { await directDb.$disconnect(); }
  const { db } = await import("@ojp/db");
  const { buildScraper } = await import("../apps/worker/src/lib/build-scraper");
  try {
    const workspace = await db.workspace.findUniqueOrThrow({ where: { slug: "qa-preview-discovery-check" } });
    const before = await db.jobListing.count({ where: { ownerUserId: null } });
    const sources = [...INDIA_EMPLOYER_BOARDS.slice(0, 7), OTHER_JOB_BOARDS[0]!];
    let successes = 0;
    let repeated = false;
    for (const source of sources) {
      const url = validateSource(source.adapterType, source.sourceUrl);
      const existing = await db.scraperConfig.findFirst({ where: { workspaceId: workspace.id, sourceUrl: url } });
      const config = existing ?? await db.scraperConfig.create({ data: {
        ...source, sourceUrl: url, workspaceId: workspace.id, requestsPerMin: 10, maxRetries: 0, delayMs: 1000,
      } });
      try {
        await db.scraperConfig.update({ where: { id: config.id }, data: { enabled: true, lastRunAt: new Date(), lastRunStatus: "running" } });
        const scraper = buildScraper({ ...config, scraperConfigId: config.id });
        const run = await scraper.run();
        await db.scraperConfig.update({ where: { id: config.id }, data: { lastRunStatus: "success", lastRunError: null, consecutiveFails: 0, jobsIngested: { increment: run.ingested } } });
        console.log("[QA Sources]", JSON.stringify({ source: source.label, ingested: run.ingested, duplicate: run.skipped, stale: run.stale, errors: run.errors }));
        if (source.label !== "Stripe" && run.ingested + run.skipped > 0) successes++;
        if (!repeated && run.ingested > 0 && run.ingested < 300) {
          const repeat = await scraper.run();
          assert.equal(repeat.ingested, 0, "Repeat import must not duplicate URLs");
          repeated = true;
          console.log("[QA Sources] Duplicate reimport verified", source.label, repeat.skipped);
        }
      } catch (error) {
        if (error instanceof assert.AssertionError) throw error;
        const message = error instanceof Error ? error.message.slice(0, 300) : "Unknown source failure";
        await db.scraperConfig.update({ where: { id: config.id }, data: { enabled: false, lastRunStatus: "failed", lastRunError: message, consecutiveFails: { increment: 1 } } });
        console.warn("[QA Sources] Disabled unavailable QA source", source.label, message);
      }
    }
    const after = await db.jobListing.count({ where: { ownerUserId: null } });
    const duplicateUrls = await db.jobListing.groupBy({ by: ["applyUrl"], where: { ownerUserId: null }, _count: { _all: true }, having: { applyUrl: { _count: { gt: 1 } } } });
    const modes = await db.jobListing.groupBy({ by: ["workMode"], where: { ownerUserId: null }, _count: true });
    console.log("[QA Sources] Summary", JSON.stringify({ before, after, added: after-before, successfulBoards: successes, repeated, duplicateUrls: duplicateUrls.length, modes }));
    assert.equal(duplicateUrls.length, 0);
    assert.ok(successes >= 2 && after > 0, "Insufficient accessible public boards");
  } finally { await db.$disconnect(); }
}
void main().catch(error => { console.error("[QA Sources] Smoke failed:", error instanceof Error ? error.message : "Unknown"); process.exitCode = 1; });
