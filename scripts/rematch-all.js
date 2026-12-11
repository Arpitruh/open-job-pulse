#!/usr/bin/env node
// Re-queue every stored job listing for matching.
// Replaces the old root-level enqueue.js / rematch.js debug scripts.
//
// Usage (from the repo root, with .env loaded):
//   REDIS_URL=redis://localhost:6379 DATABASE_URL=... node scripts/rematch-all.js
//   node scripts/rematch-all.js --since=2026-11-01   # only listings discovered after a date

const { Queue } = require("bullmq");
const { Redis } = require("ioredis");
const { PrismaClient } = require("@prisma/client");

async function main() {
  const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
  const sinceArg = process.argv.find((a) => a.startsWith("--since="));
  const since = sinceArg ? new Date(sinceArg.split("=")[1]) : null;
  if (since && Number.isNaN(since.getTime())) {
    throw new Error(`Invalid --since date: ${sinceArg}`);
  }

  const redis = new Redis(redisUrl, { maxRetriesPerRequest: null, enableReadyCheck: false });
  const queue = new Queue("matching", { connection: redis });
  const db = new PrismaClient();

  try {
    const listings = await db.jobListing.findMany({
      where: since ? { discoveredAt: { gte: since } } : undefined,
      select: { id: true },
    });
    const runId = Date.now();
    for (const l of listings) {
      // Unique job ids so a re-run is not ignored by BullMQ's job-id dedup.
      await queue.add(
        "match-jobs",
        { jobListingId: l.id },
        { jobId: `rematch-${runId}-${l.id}`, attempts: 3 }
      );
    }
    console.log(`Queued ${listings.length} listings for matching`);
  } finally {
    await queue.close();
    await redis.quit();
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
