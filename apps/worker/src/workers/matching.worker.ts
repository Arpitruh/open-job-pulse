import { Worker, type Job } from "bullmq";
import { redisConnection, dispatchQueue, matchingQueue } from "@ojp/queue";
import { db } from "@ojp/db";
import type { MatchJobsJob } from "@ojp/queue";
import { ensureListingVector, ensureProfileVector } from "../lib/vectors";

import { prepareFitProfile, scoreJobFit, isRecommended, FIT_VERSION, type FitBreakdown } from "@ojp/queue/src/job-fit";

export async function processMatchingJob(job: Pick<Job<MatchJobsJob>, "data">) {
    const { jobListingId, profileUserId } = job.data;
    if ("revision" in job.data) {
      const data = job.data;
      const profile = await db.userProfile.findUnique({ where: { userId: data.profileUserId } });
      if (!profile || profile.updatedAt.toISOString() !== data.revision) return;
      await ensureProfileVector(profile);
      const rows = await db.jobListing.findMany({
        where: {
          isFlagged: false,
          OR: [{ ownerUserId: null, lastSeenAt: { gte: new Date(Date.now() - 30 * 86400000) } }, { ownerUserId: data.profileUserId }],
          AND: [{ OR: [{ deadlineAt: null }, { deadlineAt: { gt: new Date() } }] }],
        },
        orderBy: { id: "asc" }, take: 100,
        ...(data.cursor ? { cursor: { id: data.cursor }, skip: 1 } : {}),
        select: { id: true },
      });
      await matchingQueue.addBulk(rows.map(row => ({
        name: "match-profile-listing",
        data: { jobListingId: row.id, profileUserId: data.profileUserId, refresh: true },
        opts: { jobId: `rematch-${data.profileUserId}-${Date.parse(data.revision)}-${row.id}` },
      })));
      if (rows.length === 100) {
        const cursor = rows[rows.length - 1]!.id;
        await matchingQueue.add("rematch-profile", { ...data, cursor }, {
          jobId: `profile-${data.profileUserId}-${Date.parse(data.revision)}-${cursor}`,
        });
      }
      return;
    }

    // Fetch the listing
    if (!jobListingId) return;
    const listing = await db.jobListing.findUnique({
      where: { id: jobListingId },
    });

    if (!listing || listing.isFlagged ||
        (listing.deadlineAt && listing.deadlineAt <= new Date()) ||
        (!listing.ownerUserId && Date.now() - listing.lastSeenAt.getTime() > 30 * 86400000) ||
        (listing.ownerUserId && profileUserId && listing.ownerUserId !== profileUserId)) return;
    await ensureListingVector(listing);

    // Include free accounts with no subscription record. Existing paid users
    // remain eligible only while their subscription is active or trialing.
    const users = await db.userProfile.findMany({
      where: {
        ...((listing.ownerUserId ?? profileUserId) ? { userId: listing.ownerUserId ?? profileUserId } : {}),
        user: {
          OR: [
            { subscription: null },
            { subscription: { status: { in: ["TRIALING", "ACTIVE"] } } },
          ],
        },
      },
    });

    let matchesCreated = 0;

    for (const profile of users) {
      // Skip if already matched
      const existing = await db.jobMatch.findFirst({
        where: { userId: profile.userId, jobListingId },
      });
      const previous = existing?.scoreBreakdown as Partial<FitBreakdown> | null | undefined;
      if (existing && !job.data.refresh && previous?.version === FIT_VERSION &&
          previous.profileRevision === profile.updatedAt.toISOString() && previous.method === "hybrid" && !previous.unscored) continue;
      await ensureProfileVector(profile);

      // Stored semantic vectors add evidence, but are never required.
      const prepared = prepareFitProfile(profile);
      const baseline = scoreJobFit(prepared, listing);
      if (baseline.breakdown.blocked) {
        if (existing) await db.jobMatch.update({ where: { id: existing.id }, data: { similarityScore: 0, scoreBreakdown: baseline.breakdown } });
        continue;
      }
      let semanticScore: number | null = null;
      try {
        const rows = profile.embeddingEngine === "LOCAL_MINILM"
          ? await db.$queryRaw<Array<{ similarity: number | null }>>`
              SELECT 1 - (p."profileVector384" <=> j."listingVector384") AS similarity
              FROM user_profiles p CROSS JOIN job_listings j
              WHERE p."userId" = ${profile.userId} AND p."updatedAt" = ${profile.updatedAt} AND j.id = ${jobListingId}
                AND p."profileVector384" IS NOT NULL
                AND j."listingVector384" IS NOT NULL
            `
          : await db.$queryRaw<Array<{ similarity: number | null }>>`
              SELECT 1 - (p."profileVector1536" <=> j."listingVector1536") AS similarity
              FROM user_profiles p CROSS JOIN job_listings j
              WHERE p."userId" = ${profile.userId} AND p."updatedAt" = ${profile.updatedAt} AND j.id = ${jobListingId}
                AND p."profileVector1536" IS NOT NULL
                AND j."listingVector1536" IS NOT NULL
            `;
        if (rows[0]?.similarity != null) semanticScore = Number(rows[0].similarity);
      } catch (error) {
        console.warn(`[Matching] Vector lookup unavailable for ${profile.userId}:`, error);
      }

      const fit = scoreJobFit(prepared, listing, semanticScore);
      const similarityScore = fit.score ?? 0;
      const scoreBreakdown = fit.breakdown;
      if (existing) {
        // Update scoring only, preserving application status, notes and history.
        await db.jobMatch.update({ where: { id: existing.id }, data: { similarityScore, scoreBreakdown } });
        continue;
      }
      if (!isRecommended(fit)) continue;

      // ── Create match record ────────────────────────────────────────────
      // Get workspace
      const workspace = await db.workspaceMember.findFirst({
        where: { userId: profile.userId },
        select: { workspaceId: true },
      });

      if (!workspace) continue;

      let match;
      try { match = await db.jobMatch.create({
        data: {
          workspaceId: workspace.workspaceId,
          userId: profile.userId,
          jobListingId,
          similarityScore,
          scoreBreakdown,
          status: "DISCOVERED",
          activityLog: {
            create: {
              type: "status_change",
              payload: {
                from: null,
                to: "DISCOVERED",
                changedAt: new Date().toISOString(),
                autoMatched: true,
              },
            },
          },
        },
      });

      } catch (error) {
        if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
          await db.jobMatch.updateMany({ where: { userId: profile.userId, jobListingId }, data: { similarityScore, scoreBreakdown } });
          continue;
        }
        throw error;
      }
      matchesCreated++;

      // ── Enqueue dispatch ───────────────────────────────────────────────
      const profileWithTelegram = await db.userProfile.findUnique({
        where: { userId: profile.userId },
        select: { telegramChatId: true, emailDigest: true },
      });

      if (profileWithTelegram?.telegramChatId) {
        await dispatchQueue.add(
          "send-telegram",
          {
            userId: profile.userId,
            jobMatchId: match.id,
            chatId: profileWithTelegram.telegramChatId,
          },
          { jobId: `telegram-${match.id}`, attempts: 3 },
        );
      }

      if (profileWithTelegram?.emailDigest === "instant") {
        await dispatchQueue.add(
          "send-email-digest",
          { userId: profile.userId, digestType: "instant" },
          { jobId: `email-instant-${match.id}`, attempts: 3 },
        );
      }
    }

    console.log(
      `[Matching] ${listing.jobTitle} @ ${listing.companyName}: ${matchesCreated} matches`,
    );
}

export function createMatchingWorker() {
const matchingWorker = new Worker<MatchJobsJob>(
  "matching",
  processMatchingJob,
  {
    connection: redisConnection,
    prefix: process.env.QUEUE_PREFIX || "bull",
    concurrency: 2,
  },
);

matchingWorker.on("completed", (job) => {
  console.log(`[Matching Worker] ✓ ${job.id}`);
});

matchingWorker.on("failed", (job, err) => {
  console.error(`[Matching Worker] ✗ ${job?.id}:`, err.message);
});
return matchingWorker;
}
