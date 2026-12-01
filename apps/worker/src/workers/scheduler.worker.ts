import cron, { type ScheduledTask } from "node-cron";
import { ingestionQueue, aiQueue, matchingQueue } from "@ojp/queue";
import { db } from "@ojp/db";

// Keep exactly one cron task per scraper. Refreshes reconcile schedules rather
// than registering another copy of every task on each hourly reload.
const scraperTasks = new Map<string, { schedule: string; task: ScheduledTask }>();

async function scheduleScrapers() {
  const scrapers = await db.scraperConfig.findMany({ where: { enabled: true } });
  const active = new Set(scrapers.map((s) => s.id));

  for (const [id, entry] of scraperTasks) {
    if (!active.has(id)) {
      entry.task.stop();
      scraperTasks.delete(id);
    }
  }

  for (const scraper of scrapers) {
    // A newly configured source does not wait until the next scheduled cron tick.
    if (!scraper.lastRunAt) await ingestionQueue.add("run-scraper", {
      scraperConfigId: scraper.id, workspaceId: scraper.workspaceId,
      adapterType: scraper.adapterType, sourceUrl: scraper.sourceUrl,
    }, { jobId: `scraper-${scraper.id}-${Math.floor(Date.now() / 300000)}` });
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
        if (!current?.enabled) return;
        await ingestionQueue.add("run-scraper", {
          scraperConfigId: current.id,
          workspaceId: current.workspaceId,
          adapterType: current.adapterType,
          sourceUrl: current.sourceUrl,
        }, { jobId: `scraper-${current.id}-${Math.floor(Date.now() / 300000)}`, attempts: 3 });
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
      ownerUserId: null,
      lastSeenAt: { lt: ninetyDaysAgo },
      matches: { none: {} }, // Only delete listings with no matches
    },
  });

  console.log(`[Scheduler] Data retention: deleted ${deleted.count} old listings`);
});

// ── Reload scrapers every hour (picks up new ones added via UI) ───────────────
cron.schedule("*/5 * * * *", async () => {
  console.log("[Scheduler] Reloading scraper schedules");
  await scheduleScrapers().catch(console.error);
});

// Bounded recovery of incomplete embedding/matching work after restarts or failed submissions.
async function reconcileMatching() {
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
  const listings = await db.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM job_listings WHERE "listingVector384" IS NULL AND NOT "isFlagged"
    AND ("lastSeenAt" >= now() - interval '30 days' OR "ownerUserId" IS NOT NULL) ORDER BY "discoveredAt" DESC LIMIT 100
  `;
  await matchingQueue.addBulk(listings.map(l => ({
    name: "recover-listing", data: { jobListingId: l.id, refresh: true },
    opts: { jobId: `listing-recovery-${l.id}-${bucket}` },
  })));
}
cron.schedule("15 * * * *", () => { void reconcileMatching().catch(console.error); });

// Start immediately
scheduleScrapers().catch(console.error);
reconcileMatching().catch(console.error);

console.log("⏰ Scheduler started");

export {};