import { Worker, type Job } from "bullmq";
import { redisConnection, dispatchQueue } from "@ojp/queue";
import { db } from "@ojp/db";
import type { MatchJobsJob, RefreshProfileJob } from "@ojp/queue";
import { ensureListingVector, refreshProfileVector } from "../embeddings";
import { scoreListing, type Listing, type MatchResult, type Profile } from "../matching/scoring";

// How far back a profile refresh looks for existing listings, and how many.
const REFRESH_LOOKBACK_DAYS = Number(process.env.MATCH_REFRESH_LOOKBACK_DAYS ?? 30);
const REFRESH_MAX_LISTINGS = Number(process.env.MATCH_REFRESH_MAX_LISTINGS ?? 500);

async function createMatch(
  listing: Listing,
  profile: Profile,
  result: MatchResult,
  options: { notifyInstantly: boolean }
): Promise<boolean> {
  const workspace = await db.workspaceMember.findFirst({
    where: { userId: profile.userId },
    select: { workspaceId: true },
  });
  if (!workspace) return false;

  let match;
  try {
    match = await db.jobMatch.create({
      data: {
        workspaceId: workspace.workspaceId,
        userId: profile.userId,
        jobListingId: listing.id,
        similarityScore: result.similarityScore,
        scoreBreakdown: result.scoreBreakdown,
        status: "DISCOVERED",
        activityLog: {
          create: {
            type: "status_change",
            payload: { from: null, to: "DISCOVERED", changedAt: new Date().toISOString(), autoMatched: true },
          },
        },
      },
    });
  } catch (error: any) {
    // A listing job and a profile refresh can race to create the same match.
    if (error?.code === "P2002") return false;
    throw error;
  }

  if (!options.notifyInstantly) return true;

  const prefs = await db.userProfile.findUnique({
    where: { userId: profile.userId },
    select: { telegramChatId: true, emailDigest: true },
  });

  if (prefs?.telegramChatId) {
    await dispatchQueue.add(
      "send-telegram",
      { userId: profile.userId, jobMatchId: match.id, chatId: prefs.telegramChatId },
      { jobId: `telegram-${match.id}`, attempts: 3 },
    );
  }

  if (prefs?.emailDigest === "instant") {
    await dispatchQueue.add(
      "send-email-digest",
      { userId: profile.userId, digestType: "instant" },
      { jobId: `email-instant-${match.id}`, attempts: 3 },
    );
  }
  return true;
}

const listingSelect = {
  id: true, jobTitle: true, companyName: true, descriptionRaw: true, workMode: true, baseSalaryMax: true,
} as const;

const profileSelect = {
  userId: true, minimumSalary: true, preferredMode: true, excludedTerms: true,
  targetTitles: true, parsedSkills: true, embeddingEngine: true,
} as const;

// Free accounts have no subscription record; paid ones must be active or trialing.
const eligibleUser = {
  OR: [
    { subscription: null },
    { subscription: { status: { in: ["TRIALING", "ACTIVE"] as Array<"TRIALING" | "ACTIVE"> } } },
  ],
};

// ── New listing → match against every eligible profile ────────────────────────
async function matchListing({ jobListingId }: MatchJobsJob) {
  const listing = await db.jobListing.findUnique({
    where: { id: jobListingId },
    select: { ...listingSelect, isFlagged: true },
  });
  if (!listing || listing.isFlagged) return;

  await ensureListingVector(listing.id);

  const profiles = await db.userProfile.findMany({ where: { user: eligibleUser }, select: profileSelect });
  const alreadyMatched = new Set(
    (await db.jobMatch.findMany({ where: { jobListingId }, select: { userId: true } })).map((m) => m.userId)
  );

  let created = 0;
  for (const profile of profiles) {
    if (alreadyMatched.has(profile.userId)) continue;
    const result = await scoreListing(listing, profile);
    if (result && (await createMatch(listing, profile, result, { notifyInstantly: true }))) created++;
  }

  console.log(`[Matching] ${listing.jobTitle} @ ${listing.companyName}: ${created} matches`);
}

// ── Profile changed → re-embed and match against recent listings ──────────────
async function refreshProfile({ userId }: RefreshProfileJob) {
  const profile = await db.userProfile.findFirst({
    where: { userId, user: eligibleUser },
    select: profileSelect,
  });
  if (!profile) return;

  const hasVector = await refreshProfileVector(userId);
  // Re-read: refreshProfileVector records which engine produced the vector.
  const current = await db.userProfile.findUniqueOrThrow({ where: { userId }, select: profileSelect });

  const since = new Date(Date.now() - REFRESH_LOOKBACK_DAYS * 86_400_000);
  const listings = await db.jobListing.findMany({
    where: { isFlagged: false, discoveredAt: { gte: since }, matches: { none: { userId } } },
    orderBy: { discoveredAt: "desc" },
    take: REFRESH_MAX_LISTINGS,
    select: listingSelect,
  });

  let created = 0;
  for (const listing of listings) {
    if (hasVector) await ensureListingVector(listing.id);
    const result = await scoreListing(listing, current);
    // Backfilled matches go to the board and digests, not one Telegram
    // message per listing.
    if (result && (await createMatch(listing, current, result, { notifyInstantly: false }))) created++;
  }

  console.log(
    `[Matching] Profile refresh ${userId}: ${created} new matches from ${listings.length} recent listings` +
      (hasVector ? "" : " (keyword matching, no profile vector)")
  );
}

export const matchingWorker = new Worker(
  "matching",
  async (job: Job<MatchJobsJob | RefreshProfileJob>) => {
    if (job.name === "refresh-profile") return refreshProfile(job.data as RefreshProfileJob);
    return matchListing(job.data as MatchJobsJob);
  },
  {
    connection: redisConnection,
    concurrency: 10,
  },
);

matchingWorker.on("completed", (job) => {
  console.log(`[Matching Worker] ✓ ${job.id}`);
});

matchingWorker.on("failed", (job, err) => {
  console.error(`[Matching Worker] ✗ ${job?.id}:`, err.message);
});
