import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { Worker } from "bullmq";
import { workerHealthKeys, type BatchReport } from "@ojp/queue/src/worker-health";

async function main() {
  if (!process.env.DATABASE_URL || !process.env.REDIS_URL || !process.env.DIRECT_URL)
    throw new Error("DATABASE_URL, DIRECT_URL and REDIS_URL are required");
  const seconds = Number(process.env.WORKER_BATCH_SECONDS || 480);
  if (!Number.isInteger(seconds) || seconds < 15 || seconds > 900)
    throw new Error("WORKER_BATCH_SECONDS must be an integer between 15 and 900");

  // A hung source/model can never turn this scheduled job into an always-on runner.
  // BullMQ recovers jobs whose processing lock expires after a forced termination.
  const hardDeadline = setTimeout(() => {
    console.error("[Batch] Shutdown deadline exceeded; unfinished jobs will be recovered.");
    process.exit(1);
  }, (seconds + 60) * 1000);
  const deadline = Date.now() + seconds * 1000;
  const { db } = await import("@ojp/db");
  const { redisConnection: redis, ingestionQueue, matchingQueue, dispatchQueue, aiQueue, schedulerQueue } = await import("@ojp/queue");
  const { enqueueDueSources, reconcileMatching } = await import("./lib/batch-maintenance");
  const keys = workerHealthKeys();
  const leaseId = randomUUID();
  let leaseHeld = false;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  const workers: Worker[] = [];
  const report: BatchReport = { status: "running", startedAt: new Date().toISOString(), scheduled: 0, completed: 0, failed: 0 };
  const queues = [ingestionQueue, matchingQueue];
  let stopRequested = false;
  const onSignal = () => { stopRequested = true; };
  process.once("SIGTERM", onSignal);
  process.once("SIGINT", onSignal);

  async function remaining() {
    const counts = await Promise.all(queues.map(q => q.getJobCounts("waiting", "active", "prioritized", "delayed", "waiting-children")));
    return counts.reduce((sum, c) => sum + Object.values(c).reduce((a, b) => a + b, 0), 0);
  }
  async function writeHeartbeat() {
    try { await redis.set(keys.batchHeartbeat, new Date().toISOString(), "EX", 90); }
    catch { console.warn("[Batch] Heartbeat unavailable"); }
  }
  try {
    await redis.ping();
    leaseHeld = await redis.set(keys.lease, leaseId, "PX", (seconds + 90) * 1000, "NX") === "OK";
    if (!leaseHeld) {
      console.log("[Batch] Another scheduled batch owns this queue namespace; skipping.");
      return;
    }
    // Do not run concurrent persistent and scheduled workers against the same namespace.
    if (await redis.exists(keys.heartbeat)) {
      console.log("[Batch] Another live worker heartbeat exists; skipping.");
      return;
    }
    await redis.set(keys.batch, JSON.stringify(report), "EX", 172800);
    await writeHeartbeat();
    heartbeat = setInterval(() => { void writeHeartbeat(); }, 30_000);

    const { scanJobAlerts } = await import("./lib/job-alerts");
    report.scheduled = await enqueueDueSources();
    await reconcileMatching();
    if (Date.now() + 3000 < deadline) console.log("[Batch] Job alerts", JSON.stringify(await scanJobAlerts(db, new Date(), Math.min(deadline, Date.now() + 30000))));
    const { createIngestionWorker } = await import("./workers/ingestion.worker");
    const { createMatchingWorker } = await import("./workers/matching.worker");
    workers.push(createIngestionWorker(), createMatchingWorker());
    for (const worker of workers) {
      worker.on("completed", () => { report.completed++; });
      worker.on("failed", (job) => {
        if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) report.failed++;
      });
      worker.on("error", () => { console.warn("[Batch] Queue worker error"); });
    }
    await Promise.all(workers.map(worker => worker.waitUntilReady()));
    let emptySamples = 0;
    while (!stopRequested && Date.now() < deadline) {
      const pending = await remaining();
      emptySamples = pending === 0 ? emptySamples + 1 : 0;
      if (emptySamples >= 2) break;
      await sleep(Math.min(2000, Math.max(0, deadline - Date.now())));
    }
    // Pause intake before waiting for already-claimed work. No job is removed.
    await Promise.all(workers.map(worker => worker.pause(true)));
    await Promise.all(workers.map(worker => worker.close()));
    if (Date.now() + 3000 < deadline) console.log("[Batch] Job alerts after ingestion", JSON.stringify(await scanJobAlerts(db, new Date(), Math.min(deadline, Date.now() + 30000))));
    report.remaining = await remaining();
    report.sourcesFailed = await db.scraperConfig.count({ where: { lastRunAt: { gte: new Date(report.startedAt) }, lastRunStatus: "failed" } });
    report.status = report.remaining || report.failed || report.sourcesFailed ? "partial" : "drained";
    if (report.failed || report.sourcesFailed) process.exitCode = 1;
  } catch (error) {
    report.status = "failed";
    process.exitCode = 1;
    console.error("[Batch] Execution failed", error instanceof Error ? error.name : "Unknown");
  } finally {
    await Promise.allSettled(workers.map(worker => worker.close()));
    if (heartbeat) clearInterval(heartbeat);
    if (leaseHeld && report.status !== "running") {
      report.finishedAt = new Date().toISOString();
      try {
        await redis.set(keys.batch, JSON.stringify(report), "EX", 172800);
        console.log("[Batch] Result", JSON.stringify(report));
      } catch { console.warn("[Batch] Could not save status"); }
    }
    if (heartbeat) await redis.del(keys.batchHeartbeat).catch(() => {});
    if (leaseHeld) await redis.eval(
      'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
      1, keys.lease, leaseId).catch(() => {});
    await Promise.allSettled([ingestionQueue.close(), matchingQueue.close(), dispatchQueue.close(), aiQueue.close(), schedulerQueue.close(), db.$disconnect()]);
    redis.disconnect();
    clearTimeout(hardDeadline);
    process.removeListener("SIGTERM", onSignal);
    process.removeListener("SIGINT", onSignal);
  }
}

void main().catch(error => {
  console.error("[Batch] Startup failed", error instanceof Error ? error.message : "Unknown");
  process.exitCode = 1;
});
