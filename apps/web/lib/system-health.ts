import { db } from "@ojp/db";

export async function bounded<T>(promise: Promise<T>, timeout = 3000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Health probe timed out")), timeout);
    })]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function databaseReadiness() {
  const start = Date.now();
  try {
    const [schema] = await bounded(db.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('public.api_rate_buckets') IS NOT NULL
        AND to_regclass('public.application_events') IS NOT NULL
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='users' AND column_name='sessionVersion')
        AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='credit_transactions' AND column_name='idempotencyKey')
        AS ready`);
    return { ready: schema?.ready === true, latencyMs: Date.now() - start };
  } catch { return { ready: false, latencyMs: Date.now() - start }; }
}

export async function operationalCounts() {
  const cutoff = new Date(Date.now() - 30 * 86400000);
  const [sources, live, stale, unindexed, pendingDigests, plannerEvents, expiredBuckets] = await bounded(Promise.all([
    db.scraperConfig.groupBy({ by: ["lastRunStatus"], where: { enabled: true }, _count: true }),
    db.jobListing.count({ where: { ownerUserId: null, isFlagged: false, lastSeenAt: { gte: cutoff } } }),
    db.jobListing.count({ where: { ownerUserId: null, lastSeenAt: { lt: cutoff } } }),
    db.$queryRaw<{ count: number }[]>`SELECT count(*)::int AS count FROM job_listings WHERE "ownerUserId" IS NULL AND "listingVector384" IS NULL AND NOT "isFlagged" AND "lastSeenAt" >= ${cutoff}`,
    db.emailDigestBatch.count({ where: { status: "pending" } }),
    db.applicationEvent.count(),
    db.apiRateBucket.count({ where: { expiresAt: { lt: new Date() } } }),
  ]), 5000);
  return { sources, live, stale, unindexed: unindexed[0]?.count ?? 0, pendingDigests, plannerEvents, expiredBuckets };
}
