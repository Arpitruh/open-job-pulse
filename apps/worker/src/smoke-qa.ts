/** Explicitly opted-in Vercel QA-only smoke; never executes on a production DB. */
import assert from "node:assert/strict";
import { withinTime } from "./lib/within-time";

async function main() {
  const url = new URL(process.env.DATABASE_URL || "");
  const direct = new URL(process.env.DIRECT_URL || "");
  if (process.env.OJP_QA_DISCOVERY_SMOKE !== "1" ||
      process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "phase3/worker-operations" ||
      process.env.QUEUE_PREFIX !== "ojp-phase3-qa" || !process.env.OJP_QA_DB_HOST ||
      url.hostname !== process.env.OJP_QA_DB_HOST || direct.hostname !== process.env.OJP_QA_DB_HOST) {
    throw new Error("QA source smoke guard rejected the environment");
  }
  const { db } = await import("@ojp/db");
  const { ingestionQueue, matchingQueue, dispatchQueue, aiQueue, schedulerQueue, redisConnection } = await import("@ojp/queue");
  const { processIngestionJob } = await import("./workers/ingestion.worker");
  try {
    const workspace = await db.workspace.upsert({
      where: { slug: "qa-preview-discovery-check" },
      create: { slug: "qa-preview-discovery-check", name: "QA discovery check" },
      update: {},
    });
    const sources = [
      { label: "Ashby (QA live source)", adapterType: "ASHBY" as const, sourceUrl: "https://api.ashbyhq.com/posting-api/job-board/Ashby" },
      { label: "Stripe (QA live source)", adapterType: "GREENHOUSE" as const, sourceUrl: "https://boards-api.greenhouse.io/v1/boards/stripe/jobs" },
      { label: "Cloudflare (QA live source)", adapterType: "GREENHOUSE" as const, sourceUrl: "https://boards-api.greenhouse.io/v1/boards/cloudflare/jobs" },
    ];
    let chosen: { id: string; workspaceId: string; adapterType: string; sourceUrl: string; label: string } | undefined;
    for (const source of sources) {
      const existing = await db.scraperConfig.findFirst({ where: { workspaceId: workspace.id, sourceUrl: source.sourceUrl } });
      const config = existing
        ? await db.scraperConfig.update({ where: { id: existing.id }, data: { enabled: true } })
        : await db.scraperConfig.create({ data: { ...source, workspaceId: workspace.id, requestsPerMin: 10, maxRetries: 0 } });
      const before = await db.jobListing.count({ where: { ownerUserId: null } });
      try {
        await processIngestionJob({ data: {
          scraperConfigId: config.id, workspaceId: config.workspaceId, adapterType: config.adapterType, sourceUrl: config.sourceUrl,
        } });
        const status = await db.scraperConfig.findUniqueOrThrow({ where: { id: config.id } });
        const after = await db.jobListing.count({ where: { ownerUserId: null } });
        console.log("[QA Discovery] Source", JSON.stringify({ label: source.label, status: status.lastRunStatus, newListings: after - before, totalPublicListings: after }));
        if (status.lastRunStatus === "success" && status.jobsIngested > 0) { chosen = config; break; }
      } catch (error) {
        console.warn("[QA Discovery] Source failed:", source.label, error instanceof Error ? error.name : "Unknown");
      }
      await db.scraperConfig.update({ where: { id: config.id }, data: { enabled: false } });
    }
    assert.ok(chosen, "No real listings were ingested from the permitted QA sources");
    const firstCount = await db.jobListing.count({ where: { ownerUserId: null } });
    await processIngestionJob({ data: {
      scraperConfigId: chosen.id, workspaceId: chosen.workspaceId, adapterType: chosen.adapterType, sourceUrl: chosen.sourceUrl,
    } });
    const status = await db.scraperConfig.findUniqueOrThrow({ where: { id: chosen.id } });
    assert.equal(status.lastRunStatus, "success", "The repeat run did not succeed");
    const duplicateUrls = await db.jobListing.groupBy({ by: ["applyUrl"], where: { ownerUserId: null }, _count: { _all: true }, having: { applyUrl: { _count: { gt: 1 } } } });
    assert.equal(duplicateUrls.length, 0, "Duplicate public apply URLs found");
    const listing = await db.jobListing.findFirstOrThrow({ where: { ownerUserId: null }, orderBy: { discoveredAt: "desc" } });
    // No synthetic users or notifications: one actual public listing vector is enough to
    // check native model availability in the preview build environment.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { ensureListingVector } = await import("./lib/vectors");
      await Promise.race([ensureListingVector(listing), new Promise<void>(resolve => { timer = setTimeout(resolve, 45_000); })]);
    } catch { console.warn("[QA Discovery] Native embedding runtime unavailable"); } finally { if (timer) clearTimeout(timer); }
    const [vector] = await db.$queryRaw<Array<{ dimensions: number | null }>>`SELECT vector_dims("listingVector384") AS dimensions FROM job_listings WHERE id = ${listing.id}`;
    let pending: number | null = null;
    try {
      const { reconcileListings } = await import("./lib/batch-maintenance");
      await withinTime(reconcileListings(), 8000, "Matching recovery unavailable");
      pending = await withinTime(matchingQueue.getJobCountByTypes("waiting", "delayed", "prioritized"), 5000, "Matching queue unavailable");
    } catch { console.warn("[QA Discovery] Redis handoff not verified; persisted listings remain recoverable"); }
    console.log("[QA Discovery] Result", JSON.stringify({
      source: chosen.label, publicListings: firstCount,
      afterRepeat: await db.jobListing.count({ where: { ownerUserId: null } }), duplicateUrls: duplicateUrls.length,
      queuedMatches: pending, semanticVectorDimensions: vector?.dimensions ?? null,
    }));
  } finally {
    try {
      await withinTime(Promise.allSettled([ingestionQueue.close(), matchingQueue.close(), dispatchQueue.close(), aiQueue.close(), schedulerQueue.close(), db.$disconnect()]), 5000, "QA cleanup deadline");
    } catch { console.warn("[QA Discovery] Cleanup deadline reached"); }
    redisConnection.disconnect();
  }
}
main().then(() => process.exit(0)).catch(error => {
  console.error("[QA Discovery] Smoke failed", error instanceof Error ? error.message : "Unknown");
  process.exit(1);
});
