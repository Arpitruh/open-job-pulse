/**
 * Real public-source integration test. Only disposable CI services are allowed.
 * Creates a synthetic workspace/profile there, never in an external database.
 */
import assert from "node:assert/strict";
import { QueueEvents, type Worker } from "bullmq";

function requireDisposable() {
  const database = new URL(process.env.DATABASE_URL || "");
  const direct = new URL(process.env.DIRECT_URL || "");
  const redis = new URL(process.env.REDIS_URL || "");
  const local = (url: URL) => ["localhost", "127.0.0.1"].includes(url.hostname);
  if (process.env.OJP_SMOKE_DISPOSABLE !== "1" || !local(database) || !local(direct) || !local(redis) ||
      database.pathname !== "/ojp_ci" || direct.pathname !== "/ojp_ci" ||
      !/^ojp-ci-[a-zA-Z0-9-]+$/.test(process.env.QUEUE_PREFIX || ""))
    throw new Error("Refusing integration test: expected disposable local ojp_ci database and isolated queue prefix");
}

async function test() {
  requireDisposable();
  const { db } = await import("@ojp/db");
  const { ingestionQueue, matchingQueue, dispatchQueue, aiQueue, schedulerQueue, redisConnection } = await import("@ojp/queue");
  const { createIngestionWorker } = await import("./workers/ingestion.worker");
  const { processMatchingJob } = await import("./workers/matching.worker");
  const events = new QueueEvents("ingestion", { connection: redisConnection, prefix: process.env.QUEUE_PREFIX });
  let worker: Worker | undefined;
  try {
    assert.equal(await db.jobListing.count(), 0, "Smoke database must start empty");
    await events.waitUntilReady();
    worker = createIngestionWorker();
    await worker.waitUntilReady();
    const workspace = await db.workspace.create({ data: { name: "Disposable discovery CI", slug: "discovery-ci" } });
    // Only public ATS board APIs, honoring the adapter's rate/robots/security policy.
    const sources = [
      { label: "Ashby", adapterType: "ASHBY" as const, sourceUrl: "https://api.ashbyhq.com/posting-api/job-board/Ashby" },
      { label: "Stripe", adapterType: "GREENHOUSE" as const, sourceUrl: "https://boards-api.greenhouse.io/v1/boards/stripe/jobs" },
      { label: "Cloudflare", adapterType: "GREENHOUSE" as const, sourceUrl: "https://boards-api.greenhouse.io/v1/boards/cloudflare/jobs" },
    ];
    let selected: Awaited<ReturnType<typeof db.scraperConfig.create>> | undefined;
    async function ingest(source: NonNullable<typeof selected>, suffix: string) {
      const task = await ingestionQueue.add("run-scraper", {
        scraperConfigId: source.id, workspaceId: source.workspaceId, adapterType: source.adapterType, sourceUrl: source.sourceUrl,
      }, { jobId: `smoke-${source.id}-${suffix}`, attempts: 1 });
      await task.waitUntilFinished(events, 180_000);
      return db.scraperConfig.findUniqueOrThrow({ where: { id: source.id } });
    }
    for (const source of sources) {
      const config = await db.scraperConfig.create({ data: { ...source, workspaceId: workspace.id, requestsPerMin: 10, maxRetries: 1 } });
      try {
        const result = await ingest(config, "first");
        if (result.lastRunStatus === "success" && result.jobsIngested > 0) { selected = config; break; }
        console.warn("[Smoke] No eligible real jobs from", config.label, result.lastRunStatus);
      } catch { console.warn("[Smoke] Source unavailable:", config.label); }
    }
    assert.ok(selected, "No eligible real public-source listings were ingested");
    const count = await db.jobListing.count();
    assert.ok(count > 0, "Expected actual public listings");
    const queued = await matchingQueue.getJobCountByTypes("waiting", "delayed", "prioritized");
    assert.equal(queued, count, "Each newly ingested job must enqueue matching work");
    const repeated = await ingest(selected, "repeat");
    assert.equal(repeated.lastRunStatus, "success", "Repeated source run should succeed");
    const duplicateUrls = await db.jobListing.groupBy({
      by: ["applyUrl"], where: { ownerUserId: null }, _count: { _all: true }, having: { applyUrl: { _count: { gt: 1 } } },
    });
    assert.equal(duplicateUrls.length, 0, "Repeated ingestion must not create duplicate URLs");
    const listing = await db.jobListing.findFirstOrThrow({ where: { ownerUserId: null }, orderBy: { discoveredAt: "asc" } });
    // Test actual matching with a synthetic test profile around one real listing.
    const user = await db.user.create({ data: { email: "pipeline-smoke@example.test" } });
    await db.workspaceMember.create({ data: { userId: user.id, workspaceId: workspace.id } });
    await db.userProfile.create({ data: {
      userId: user.id, fullName: "Disposable smoke test", targetTitles: [listing.jobTitle],
      parsedSkills: [listing.jobTitle.split(/\s+/)[0]!], preferredMode: listing.workMode, emailDigest: "none",
    } });
    await processMatchingJob({ data: { jobListingId: listing.id, profileUserId: user.id } });
    const match = await db.jobMatch.findUnique({ where: { userId_jobListingId: { userId: user.id, jobListingId: listing.id } } });
    assert.ok(match, "Real listing must produce a match for the relevant test profile");
    const [vectors] = await db.$queryRaw<Array<{ listing: number | null; profile: number | null }>>`
      SELECT vector_dims(j."listingVector384") AS listing, vector_dims(p."profileVector384") AS profile
      FROM job_listings j CROSS JOIN user_profiles p WHERE j.id = ${listing.id} AND p."userId" = ${user.id}
    `;
    console.log("[Smoke] Result", JSON.stringify({ source: selected.label, realListings: count,
      afterRepeat: await db.jobListing.count(), duplicateUrls: duplicateUrls.length,
      queuedMatches: queued, matchCreated: true, matchScore: match.similarityScore,
      semanticVectorDimensions: vectors ?? null }));
    // No external notifications or claims of semantic matching when the model fails.
    assert.equal(await dispatchQueue.getJobCountByTypes("waiting", "delayed"), 0);
    if (vectors?.listing !== 384 || vectors?.profile !== 384) {
      console.warn("[Smoke] Keyword fallback verified; semantic embedding runtime not verified.");
      if (process.env.OJP_REQUIRE_VECTORS === "1") throw new Error("MiniLM semantic vector smoke test failed");
    }
  } finally {
    if (worker) await worker.close();
    await Promise.allSettled([events.close(), ingestionQueue.close(), matchingQueue.close(), dispatchQueue.close(), aiQueue.close(), schedulerQueue.close(), db.$disconnect()]);
    redisConnection.disconnect();
  }
}
void test().catch(error => {
  console.error("[Smoke] Failed:", error instanceof Error ? error.message : "Unknown");
  process.exitCode = 1;
});
