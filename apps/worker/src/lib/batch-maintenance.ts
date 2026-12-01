import { db } from "@ojp/db";
import { ingestionQueue, matchingQueue } from "@ojp/queue";
import { latestScheduledSlot } from "./schedule-slots";

export async function reconcileMatching() {
  const bucket = Math.floor(Date.now() / 3600000);
  const profiles = await db.$queryRaw<Array<{ userId: string; updatedAt: Date }>>`
    SELECT "userId", "updatedAt" FROM user_profiles
    WHERE "profileVector384" IS NULL AND "embeddingEngine" = 'LOCAL_MINILM'
      AND (cardinality("targetTitles") > 0 OR cardinality("parsedSkills") > 0 OR coalesce("rawResumeText", '') <> '' OR coalesce(headline, '') <> '')
    ORDER BY "updatedAt" DESC LIMIT 50
  `;
  for (const p of profiles) await matchingQueue.add("rematch-profile", {
    profileUserId: p.userId, revision: p.updatedAt.toISOString(),
  }, { jobId: `profile-recovery-${p.userId}-${bucket}` });
  await reconcileListings();
}

export async function reconcileListings() {
  const bucket = Math.floor(Date.now() / 3600000);
  const listings = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM job_listings WHERE "listingVector384" IS NULL AND NOT "isFlagged"
    AND ("lastSeenAt" >= now() - interval '30 days' OR "ownerUserId" IS NOT NULL) ORDER BY "discoveredAt" DESC LIMIT 100
  `;
  await matchingQueue.addBulk(listings.map(l => ({
    name: "recover-listing", data: { jobListingId: l.id, refresh: true },
    opts: { jobId: `listing-recovery-${l.id}-${bucket}` },
  })));
}

/** Schedule at most 50 due sources in one pass; manual pending jobs take precedence. */
export async function enqueueDueSources(now = new Date()) {
  const pending = await ingestionQueue.getJobs(["waiting", "active", "delayed", "prioritized"], 0, 999);
  const pendingIds = new Set(pending.map(job => job.data.scraperConfigId));
  // Recover stale runs only when the queue no longer contains that source.
  await db.scraperConfig.updateMany({
    where: { lastRunStatus: "running", lastRunAt: { lt: new Date(now.getTime() - 2 * 3600000) }, id: { notIn: [...pendingIds] } },
    data: { lastRunStatus: "failed", lastRunError: "Interrupted run recovered by scheduler", consecutiveFails: { increment: 1 } },
  });
  await db.$executeRaw`DELETE FROM api_rate_buckets WHERE "key" IN
    (SELECT "key" FROM api_rate_buckets WHERE "expiresAt" < ${new Date(now.getTime() - 86400000)} LIMIT 1000)`;
  const sources = await db.scraperConfig.findMany({
    where: { enabled: true },
    orderBy: [{ lastRunAt: { sort: "asc", nulls: "first" } }, { id: "asc" }],
    take: 1000,
  });
  let scheduled = 0;
  for (const source of sources) {
    if (scheduled >= 50) break;
    const slot = latestScheduledSlot(source.cronSchedule, now);
    if (!slot || pendingIds.has(source.id) || (source.lastRunAt && source.lastRunAt >= slot)) continue;
    await ingestionQueue.add("run-scraper", {
      scraperConfigId: source.id, workspaceId: source.workspaceId,
      adapterType: source.adapterType, sourceUrl: source.sourceUrl,
    }, { jobId: `scraper-scheduled-${source.id}-${slot.getTime()}`, attempts: 3 });
    scheduled++;
  }
  return scheduled;
}
