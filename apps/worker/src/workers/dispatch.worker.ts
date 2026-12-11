import { Worker, type Job } from "bullmq";
import { redisConnection } from "@ojp/queue";
import { db } from "@ojp/db";
import { sendMatchNotification, bot } from "../telegram/bot";
import { sendTemplatedNotification } from "../notifications/client";
import type {
  SendTelegramJob,
  SendEmailDigestJob,
  SendWebhookJob,
  SendFollowUpReminderJob,
  SendScraperAlertJob,
} from "@ojp/queue";
import { deliverWebhook, WebhookRejectedError } from "../notifications/webhook";
import { isAxiosError } from "axios";
import { errorMessage } from "@ojp/ai";


export const dispatchWorker = new Worker(
  "dispatch",
  async (job: Job) => {
    switch (job.name) {
      case "send-telegram":
        return handleTelegram(job.data as SendTelegramJob);
      case "send-email-digest":
        return handleEmailDigest(job.data as SendEmailDigestJob);
      case "send-webhook":
        return handleWebhook(job.data as SendWebhookJob, job);
      case "send-follow-up-reminder":
        return handleFollowUpReminder(job.data as SendFollowUpReminderJob);
      case "send-scraper-alert":
        return handleScraperAlert(job.data as SendScraperAlertJob);
      default:
        console.warn(`[Dispatch] Unknown job: ${job.name}`);
    }
  },
  {
    connection: redisConnection,
    concurrency: 10,
    limiter: { max: 50, duration: 60_000 },
  }
);

// ── Telegram dispatch ─────────────────────────────────────────────────────────
async function handleTelegram(data: SendTelegramJob) {
  const match = await db.jobMatch.findUnique({
    where: { id: data.jobMatchId },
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

  const delivered = await sendMatchNotification(data.chatId, match);

  await db.notificationLog.create({
    data: {
      userId: data.userId,
      channel: "telegram",
      destination: data.chatId,
      payloadSnapshot: { matchId: data.jobMatchId },
      delivered,
    },
  });
}

// ── Email digest ──────────────────────────────────────────────────────────────
async function handleEmailDigest(data: SendEmailDigestJob) {
  const user = await db.user.findUnique({
    where: { id: data.userId },
    select: { email: true },
  });

  if (!user) return;

  // Get recent unnotified matches
  const since =
    data.digestType === "daily"
      ? new Date(Date.now() - 24 * 60 * 60 * 1000)
      : data.digestType === "weekly"
      ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
      : new Date(Date.now() - 60 * 60 * 1000);

  const matches = await db.jobMatch.findMany({
    where: {
      userId: data.userId,
      status: "DISCOVERED",
      createdAt: { gte: since },
    },
    include: {
      jobListing: {
        select: {
          jobTitle: true,
          companyName: true,
          workMode: true,
          baseSalaryMin: true,
          applyUrl: true,
        },
      },
    },
    take: 10,
    orderBy: { similarityScore: "desc" },
  });

  if (matches.length === 0) return;

  // Notification Service owns templates and delivery. We only submit safe,
  // structured text so a job description cannot inject markup into an email.
  const jobLines = matches.map((m, i) => {
    const title = m.jobListing.jobTitle.replace(/[\r\n]+/g, " ").slice(0, 160);
    const company = m.jobListing.companyName.replace(/[\r\n]+/g, " ").slice(0, 160);
    const url = m.jobListing.applyUrl;
    return `${i + 1}. ${title} at ${company} (${Math.round(m.similarityScore * 100)}% match) — ${url}`;
  });
  const notification = await sendTemplatedNotification({
    recipient: user.email,
    templateId: process.env.NOTIFICATION_SERVICE_JOB_DIGEST_TEMPLATE ?? "openjobpulse-job-digest",
    payloadData: {
      name: user.email.split("@")[0] ?? "there",
      matchCount: matches.length,
      digestType: data.digestType,
      jobs: jobLines.join("\n"),
      dashboardUrl: `${(process.env.APP_URL ?? process.env.NEXTAUTH_URL ?? "").replace(/\/$/, "")}/kanban`,
    },
    idempotencyKey: `openjobpulse:digest:${data.userId}:${data.digestType}:${matches.map((m) => m.id).sort().join(",")}`,
  });

  // 202/queued means accepted for asynchronous processing, NOT delivered.
  await db.notificationLog.create({
    data: {
      userId: data.userId,
      channel: "email",
      destination: user.email,
      payloadSnapshot: {
        matchCount: matches.length,
        digestType: data.digestType,
        provider: "notification-service",
        notificationId: notification.notificationId,
        acceptedStatus: notification.status,
      },
      delivered: false,
    },
  });
}

// ── Outbound webhook ──────────────────────────────────────────────────────────
async function handleWebhook(data: SendWebhookJob, job: Job) {
  // Use the URL and secret configured now, not when the match was queued.
  const profile = await db.userProfile.findUnique({
    where: { userId: data.userId },
    select: { webhookUrl: true, webhookSecret: true },
  });
  if (!profile?.webhookUrl) return; // webhook removed since the job was queued

  const match = await db.jobMatch.findUnique({
    where: { id: data.jobMatchId },
    include: { jobListing: true },
  });
  if (!match) return;

  const payload = {
    event: "job.matched",
    matchId: match.id,
    score: Math.round(match.similarityScore * 100),
    job: {
      title: match.jobListing.jobTitle,
      company: match.jobListing.companyName,
      location: match.jobListing.locationRaw,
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

  const log = (delivered: boolean, error?: string) =>
    db.notificationLog.create({
      data: {
        userId: data.userId,
        channel: "webhook",
        destination: profile.webhookUrl!,
        payloadSnapshot: { matchId: match.id, attempt: job.attemptsMade + 1, ...(error ? { error } : {}) },
        delivered,
        retryCount: job.attemptsMade,
      },
    });

  try {
    await deliverWebhook({
      url: profile.webhookUrl,
      secret: profile.webhookSecret,
      event: "job.matched",
      deliveryId: match.id,
      payload,
    });
    await log(true);
  } catch (err) {
    const message = isAxiosError(err) && err.response ? `HTTP ${err.response.status}` : errorMessage(err).slice(0, 200);
    await log(false, message);
    if (err instanceof WebhookRejectedError) return; // invalid URL: retrying cannot help
    throw new Error(`Webhook delivery failed: ${message}`); // BullMQ retries with backoff
  }
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ── Follow-up reminder ────────────────────────────────────────────────────────
// The scheduler claims due reminders (sets followUpSentAt) before queueing, so
// each is sent at most once. Telegram when connected; email when the
// Notification Service is configured. At least one channel must succeed.
async function handleFollowUpReminder(data: SendFollowUpReminderJob) {
  const match = await db.jobMatch.findUnique({
    where: { id: data.jobMatchId },
    include: {
      jobListing: { select: { jobTitle: true, companyName: true, applyUrl: true } },
      user: { select: { email: true, profile: { select: { fullName: true, telegramChatId: true } } } },
    },
  });
  if (!match) return;

  const { jobTitle, companyName, applyUrl } = match.jobListing;
  const note = match.followUpNote?.trim() ?? "";
  const boardUrl = new URL("/kanban", process.env.APP_URL ?? process.env.NEXTAUTH_URL ?? "http://localhost:3000").toString();
  const channels: string[] = [];
  const errors: string[] = [];

  const chatId = match.user.profile?.telegramChatId;
  if (chatId && process.env.TELEGRAM_BOT_TOKEN) {
    try {
      const text = [
        "⏰ <b>Follow-up reminder</b>",
        "",
        `<b>${escapeHtml(jobTitle)}</b> at ${escapeHtml(companyName)}`,
        note ? `📝 ${escapeHtml(note)}` : "",
      ].filter(Boolean).join("\n");
      await bot.telegram.sendMessage(chatId, text, {
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "🔗 View job", url: applyUrl }]] },
      });
      channels.push("telegram");
    } catch (err) {
      errors.push(`telegram: ${errorMessage(err)}`);
    }
  }

  if (process.env.NOTIFICATION_SERVICE_URL && process.env.NOTIFICATION_SERVICE_API_KEY) {
    try {
      await sendTemplatedNotification({
        recipient: match.user.email,
        templateId: process.env.NOTIFICATION_SERVICE_FOLLOW_UP_TEMPLATE ?? "openjobpulse-follow-up-reminder",
        payloadData: {
          recipientName: match.user.profile?.fullName || "there",
          jobTitle,
          companyName,
          note: note || "No note added.",
          applyUrl,
          boardUrl,
        },
        idempotencyKey: `openjobpulse:follow-up:${match.id}:${match.followUpAt?.toISOString() ?? ""}`,
      });
      channels.push("email");
    } catch (err) {
      errors.push(`email: ${errorMessage(err)}`);
    }
  }

  await db.notificationLog.create({
    data: {
      userId: match.userId,
      channel: channels.join("+") || "none",
      destination: "follow-up-reminder",
      payloadSnapshot: { matchId: match.id, channels, ...(errors.length ? { errors } : {}) },
      delivered: channels.length > 0,
    },
  });

  if (!channels.length) {
    // Nothing configured is not worth retrying; real failures are.
    if (errors.length) throw new Error(`Follow-up reminder not delivered: ${errors.join("; ")}`);
    console.warn(`[Dispatch] No reminder channel configured for match ${match.id}`);
  }
}

// ── Scraper failure alert (admin) ─────────────────────────────────────────────
async function handleScraperAlert(data: SendScraperAlertJob) {
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!adminEmail || !process.env.NOTIFICATION_SERVICE_URL || !process.env.NOTIFICATION_SERVICE_API_KEY) {
    console.error(
      `[Dispatch] Scraper ${data.scraperConfigId} failed ${data.consecutiveFails} times; admin email not configured (ADMIN_EMAIL / Notification Service)`
    );
    return;
  }
  const scraper = await db.scraperConfig.findUnique({
    where: { id: data.scraperConfigId },
    select: { label: true, adapterType: true, sourceUrl: true },
  });
  if (!scraper) return;

  const adminUrl = new URL("/admin/scrapers", process.env.APP_URL ?? process.env.NEXTAUTH_URL ?? "http://localhost:3000").toString();
  await sendTemplatedNotification({
    recipient: adminEmail,
    templateId: process.env.NOTIFICATION_SERVICE_SCRAPER_ALERT_TEMPLATE ?? "openjobpulse-scraper-alert",
    payloadData: {
      scraperLabel: scraper.label,
      adapterType: scraper.adapterType,
      sourceUrl: scraper.sourceUrl,
      consecutiveFails: data.consecutiveFails,
      lastError: data.lastError.slice(0, 500),
      adminUrl,
    },
    // One alert per failure streak: a new streak starts after a success.
    idempotencyKey: `openjobpulse:scraper-alert:${data.scraperConfigId}:${data.consecutiveFails}:${new Date().toISOString().slice(0, 10)}`,
  });
}

dispatchWorker.on("completed", (job) => {
  console.log(`[Dispatch Worker] ✓ ${job.name} (${job.id})`);
});

dispatchWorker.on("failed", (job, err) => {
  console.error(`[Dispatch Worker] ✗ ${job?.name}:`, err.message);
});