import cron, { type ScheduledTask } from "node-cron";
import { ingestionQueue, aiQueue, dispatchQueue } from "@ojp/queue";
import { db } from "@ojp/db";

// Keep exactly one cron task per scraper. Refreshes reconcile schedules rather
// than registering another copy of every task on each hourly reload.
const scraperTasks = new Map<string, { schedule: string; task: ScheduledTask }>();

async function scheduleScrapers() {
  // Only admin-approved sources run (user proposals start as PENDING).
  const scrapers = await db.scraperConfig.findMany({ where: { enabled: true, approvalStatus: "APPROVED" } });
  const active = new Set(scrapers.map((s) => s.id));

  for (const [id, entry] of scraperTasks) {
    if (!active.has(id)) {
      entry.task.stop();
      scraperTasks.delete(id);
    }
  }

  for (const scraper of scrapers) {
    const schedule = scraper.cronSchedule ?? "0 */4 * * *";
    const previous = scraperTasks.get(scraper.id);
    if (previous?.schedule === schedule) continue;
    if (previous) {
      previous.task.stop();
      scraperTasks.delete(scraper.id);
    }
    if (!cron.validate(schedule)) {
      console.warn(`[Scheduler] Invalid cron: ${schedule} for ${scraper.label}`);
      continue;
    }
    const task = cron.schedule(schedule, async () => {
      try {
        // Load current configuration when the trigger fires, not stale closure data.
        const current = await db.scraperConfig.findUnique({ where: { id: scraper.id } });
        if (!current?.enabled || current.approvalStatus !== "APPROVED") return;
        await ingestionQueue.add("run-scraper", {
          scraperConfigId: current.id,
          workspaceId: current.workspaceId,
          adapterType: current.adapterType,
          sourceUrl: current.sourceUrl,
        }, { jobId: `scheduled-${current.id}-${Date.now()}`, attempts: 3 });
      } catch (error) {
        console.error(`[Scheduler] Failed to enqueue ${scraper.id}:`, error);
      }
    });
    scraperTasks.set(scraper.id, { schedule, task });
    console.log(`[Scheduler] ${scraper.label} scheduled: ${schedule}`);
  }
}

// ── Weekly skills gap auto-refresh ───────────────────────────────────────────
// Every Monday at 8am UTC
cron.schedule("0 8 * * 1", async () => {
  console.log("[Scheduler] Running weekly skills gap refresh");

  const usersWithKey = await db.userProfile.findMany({
    where: {
      aiApiKey: { not: null },
      user: {
        subscription: { status: { in: ["ACTIVE", "TRIALING"] } },
      },
    },
    select: { userId: true, aiApiKey: true, creditBalance: true },
  });

  for (const profile of usersWithKey) {
    if ((profile.creditBalance ?? 0) < 10) continue;

    const existing = await db.skillsGapReport.findFirst({
      where: {
        userId: profile.userId,
        status: { in: ["QUEUED", "PROCESSING"] },
      },
    });
    if (existing) continue;

    const report = await db.skillsGapReport.create({
      data: {
        userId: profile.userId,
        status: "QUEUED",
        creditsCharged: 10,
        triggerType: "weekly_auto",
      },
    });

    await aiQueue.add(
      "skills-gap",
      {
        userId: profile.userId,
        reportId: report.id,
        encryptedApiKey: profile.aiApiKey!,
        aiProvider: "auto",
        triggerType: "weekly_auto",
      },
      { jobId: `weekly-skills-${profile.userId}-${Date.now()}`, attempts: 2 }
    );
  }

  console.log(
    `[Scheduler] Skills gap refresh queued for ${usersWithKey.length} users`
  );
});

// ── Data retention: purge listings older than 90 days ─────────────────────────
// Every day at 3am UTC
cron.schedule("0 3 * * *", async () => {
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

  const deleted = await db.jobListing.deleteMany({
    where: {
      discoveredAt: { lt: ninetyDaysAgo },
      matches: { none: {} }, // Only delete listings with no matches
    },
  });

  console.log(`[Scheduler] Data retention: deleted ${deleted.count} old listings`);
});

// ── Purge expired API rate-limit buckets: daily at 3:30am UTC ────────────────
cron.schedule("30 3 * * *", async () => {
  try {
    const { count } = await db.apiRateBucket.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    if (count) console.log(`[Scheduler] Purged ${count} expired rate-limit buckets`);
  } catch (error) {
    console.error("[Scheduler] Rate-limit bucket purge failed:", error);
  }
});

// ── Follow-up reminders: every 5 minutes ──────────────────────────────────────
// Each due reminder is claimed (followUpSentAt set) with a conditional update
// before it is queued, so overlapping runs or several workers never send the
// same reminder twice.
cron.schedule("*/5 * * * *", async () => {
  try {
    const due = await db.jobMatch.findMany({
      where: { followUpAt: { lte: new Date() }, followUpSentAt: null },
      select: { id: true },
      orderBy: { followUpAt: "asc" },
      take: 200,
    });
    let queued = 0;
    for (const { id } of due) {
      const { count } = await db.jobMatch.updateMany({
        where: { id, followUpSentAt: null },
        data: { followUpSentAt: new Date() },
      });
      if (!count) continue;
      await dispatchQueue.add(
        "send-follow-up-reminder",
        { jobMatchId: id },
        { jobId: `follow-up-${id}-${Date.now()}`, attempts: 3, backoff: { type: "exponential", delay: 30_000 } }
      );
      queued++;
    }
    if (queued) console.log(`[Scheduler] Queued ${queued} follow-up reminders`);
  } catch (error) {
    console.error("[Scheduler] Follow-up reminder run failed:", error);
  }
});

// ── Reload scrapers every hour (picks up new ones added via UI) ───────────────
cron.schedule("0 * * * *", async () => {
  console.log("[Scheduler] Reloading scraper schedules");
  await scheduleScrapers();
});

// Start immediately
scheduleScrapers().catch(console.error);

console.log("⏰ Scheduler started");

export {};