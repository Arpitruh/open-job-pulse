import { createIngestionWorker } from "./workers/ingestion.worker";
import { createMatchingWorker } from "./workers/matching.worker";
import { dispatchWorker } from "./workers/dispatch.worker";
import { aiWorker } from "./workers/ai.worker";
import "./workers/scheduler.worker";
import "./email/digest";
import { bot } from "./telegram/bot";
import { redisConnection, ingestionQueue, matchingQueue, dispatchQueue, aiQueue, schedulerQueue } from "@ojp/queue";
import { db } from "@ojp/db";
import { scanJobAlerts } from "./lib/job-alerts";
import { workerHealthKeys } from "@ojp/queue/src/worker-health";

const ingestionWorker = createIngestionWorker();
const matchingWorker = createMatchingWorker();

// A short-lived Redis heartbeat lets administrators distinguish an online worker
// from a healthy web deployment. No public endpoint or user data is involved.
const HEARTBEAT_KEY = workerHealthKeys().heartbeat;
const HEARTBEAT_TTL_SECONDS = 90;
let alertTimer: ReturnType<typeof setInterval> | undefined;
let alertScan: Promise<unknown> | undefined;
function scanAlerts() {
  if (!stopping && !alertScan) alertScan = scanJobAlerts(db).then(report => console.log("[Job Alerts]", JSON.stringify(report))).catch(() => console.warn("[Job Alerts] Scan unavailable")).finally(() => { alertScan = undefined; });
}
let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
let telegramStarted = false;
let stopping = false;

async function writeHeartbeat() {
  try {
    await redisConnection.set(HEARTBEAT_KEY, new Date().toISOString(), "EX", HEARTBEAT_TTL_SECONDS);
  } catch (error) {
    console.error("[Worker] Redis heartbeat failed:", error);
  }
}

async function main() {
  try {
    await redisConnection.ping();
    console.log("[Worker] Redis connection ready");
  } catch (error) {
    console.error("[Worker] Redis connection failed:", error);
    process.exitCode = 1;
    await shutdown();
    return;
  }

  await writeHeartbeat();
  heartbeatTimer = setInterval(() => { void writeHeartbeat(); }, 30_000);
  scanAlerts();
  alertTimer = setInterval(scanAlerts, 10 * 60 * 1000);

  if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_TOKEN !== "placeholder") {
    try {
      await bot.launch({ dropPendingUpdates: true });
      telegramStarted = true;
      console.log("[Worker] Telegram bot started");
    } catch (error) {
      console.error("[Worker] Telegram bot could not start; background queues remain active:", error);
    }
  } else {
    console.log("[Worker] Telegram integration disabled");
  }
  console.log("[Worker] Background consumers started");
}

async function shutdown() {
  if (stopping) return;
  stopping = true;
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (alertTimer) clearInterval(alertTimer);
  await alertScan;
  console.log("[Worker] Graceful shutdown initiated");
  if (telegramStarted) bot.stop("SIGTERM");
  // Stop accepting jobs before closing the shared Redis/Prisma connections.
  const results = await Promise.allSettled([
    ingestionWorker.close(), matchingWorker.close(), dispatchWorker.close(), aiWorker.close(),
  ]);
  const queueResults = await Promise.allSettled([
    ingestionQueue.close(), matchingQueue.close(), dispatchQueue.close(),
    aiQueue.close(), schedulerQueue.close(), db.$disconnect(),
  ]);
  for (const result of [...results, ...queueResults]) {
    if (result.status === "rejected") console.error("[Worker] Shutdown error:", result.reason);
  }
  try { await redisConnection.del(HEARTBEAT_KEY); } catch {}
  redisConnection.disconnect();
  console.log("[Worker] Shutdown complete");
}

process.once("SIGTERM", () => { void shutdown(); });
process.once("SIGINT", () => { void shutdown(); });
void main();
