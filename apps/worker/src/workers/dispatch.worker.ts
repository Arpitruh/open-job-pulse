import { Worker, type Job } from "bullmq";
import { redisConnection } from "@ojp/queue";
import { db } from "@ojp/db";
import { sendMatchNotification } from "../telegram/bot";
import { deliverEmailDigest } from "../lib/email-digest";
import { activePublicListing } from "@ojp/queue/src/alerts";
import type {
  SendTelegramJob,
  SendEmailDigestJob,
  SendWebhookJob,
} from "@ojp/queue";
import axios from "axios";


export const dispatchWorker = new Worker(
  "dispatch",
  async (job: Job) => {
    switch (job.name) {
      case "send-telegram":
        return handleTelegram(job.data as SendTelegramJob);
      case "send-email-digest":
        return deliverEmailDigest(db, job.data as SendEmailDigestJob);
      case "send-webhook":
        return handleWebhook(job.data as SendWebhookJob);
      default:
        console.warn(`[Dispatch] Unknown job: ${job.name}`);
    }
  },
  {
    connection: redisConnection,
    prefix: process.env.QUEUE_PREFIX || "bull",
    concurrency: 10,
    limiter: { max: 50, duration: 60_000 },
  }
);

// ── Telegram dispatch ─────────────────────────────────────────────────────────
async function handleTelegram(data: SendTelegramJob) {
  const match = await db.jobMatch.findFirst({
    where: { id: data.jobMatchId, userId: data.userId, status: "DISCOVERED", jobListing: activePublicListing(new Date()),
      user: { profile: { is: { telegramChatId: data.chatId } } } },
    include: {
      jobListing: {
        select: {
          jobTitle: true,
          companyName: true,
          workMode: true,
          baseSalaryMin: true,
          baseSalaryMax: true,
          currency: true,
          applyUrl: true,
          sourcePortal: true,
        },
      },
    },
  });

  if (!match) return;

  // Telegram lacks provider idempotency. Reserve one attempt before the
  // request, so an ambiguous timeout cannot trigger duplicate pushes.
  const key = `openjobpulse:telegram:${match.id}`;
  const claim = await db.notificationLog.createMany({ skipDuplicates: true, data: [{
    dedupeKey: key, userId: data.userId, channel: "telegram", destination: data.chatId,
    payloadSnapshot: { matchId: match.id, attempted: true }, delivered: false,
  }] });
  if (!claim.count) return;
  const delivered = await sendMatchNotification(data.chatId, match);
  await db.notificationLog.update({ where: { dedupeKey: key }, data: { delivered } });
}

// ── Webhook dispatch ──────────────────────────────────────────────────────────
async function handleWebhook(data: SendWebhookJob) {
  const match = await db.jobMatch.findUnique({
    where: { id: data.jobMatchId },
    include: {
      jobListing: true,
    },
  });

  if (!match) return;

  const payload = {
    event: "job.matched",
    matchId: match.id,
    score: Math.round(match.similarityScore * 100),
    job: {
      title: match.jobListing.jobTitle,
      company: match.jobListing.companyName,
      workMode: match.jobListing.workMode,
      applyUrl: match.jobListing.applyUrl,
      salary: match.jobListing.baseSalaryMin
        ? {
            min: match.jobListing.baseSalaryMin,
            max: match.jobListing.baseSalaryMax,
            currency: match.jobListing.currency,
          }
        : null,
    },
    matchedAt: match.createdAt,
  };

  let delivered = false;
  try {
    await axios.post(data.webhookUrl, payload, {
      timeout: 10_000,
      headers: { "Content-Type": "application/json" },
    });
    delivered = true;
  } catch (err: any) {
    console.error("[Dispatch] Webhook failed:", err.message);
  }

  await db.notificationLog.create({
    data: {
      userId: data.userId,
      channel: "webhook",
      destination: data.webhookUrl,
      payloadSnapshot: payload as any,
      delivered,
    },
  });
}

dispatchWorker.on("completed", (job) => {
  console.log(`[Dispatch Worker] ✓ ${job.name} (${job.id})`);
});

dispatchWorker.on("failed", (job, err) => {
  console.error(`[Dispatch Worker] ✗ ${job?.name}:`, err.message);
});