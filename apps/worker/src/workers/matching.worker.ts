import { Worker, type Job } from "bullmq";
import { redisConnection, dispatchQueue } from "@ojp/queue";
import { db, FREE_WEEKLY_MATCH_LIMIT, freeTierWindowStart, hasUnlimitedMatching, scraperAccess, canAccessScraperPortal, allowedScraperPortals } from "@ojp/db";
import type { MatchJobsJob, RefreshProfileJob } from "@ojp/queue";
import { ensureListingVector, refreshProfileVector } from "../embeddings";
import {
  scoreListing,
  similaritiesForListing,
  similaritiesForProfile,
  type Listing,
  type MatchResult,
  type Profile,
} from "@ojp/ai";
import { notifyUser } from "../realtime";
import { errorCode } from "@ojp/ai";

// How far back a profile refresh looks for existing listings, and how many.
const REFRESH_LOOKBACK_DAYS = Number(process.env.MATCH_REFRESH_LOOKBACK_DAYS ?? 30);
const REFRESH_MAX_LISTINGS = Number(process.env.MATCH_REFRESH_MAX_LISTINGS ?? 500);

// Fields the board needs to render a card (mirrors the kanban page query).
const boardListingSelect = {
  companyName: true, jobTitle: true, workMode: true, baseSalaryMin: true, baseSalaryMax: true,
  currency: true, applyUrl: true, sourcePortal: true, postedAt: true, descriptionRaw: true,
} as const;

const listingSelect = {
  id: true, jobTitle: true, companyName: true, descriptionRaw: true, workMode: true, baseSalaryMax: true, sourcePortal: true,
} as const;

const profileSelect = {
  userId: true, minimumSalary: true, preferredMode: true, excludedTerms: true,
  targetTitles: true, parsedSkills: true, embeddingEngine: true,
  telegramChatId: true, emailDigest: true, webhookUrl: true,
  user: { select: { role: true, createdAt: true, subscription: { select: { status: true, trialEnd: true } } } },
} as const;

type MatchProfile = Profile & {
  telegramChatId: string | null;
  emailDigest: string;
  webhookUrl: string | null;
  user: { role: string; createdAt: Date; subscription: { status: string; trialEnd: Date | null } | null };
};

/**
 * Matches each free-tier user may still receive this rolling week, keyed by
 * userId. Paid users are absent (unlimited). Every user is eligible for
 * matching; lapsed subscribers fall back to the free cap instead of losing it.
 */
async function freeTierAllowance(profiles: MatchProfile[]): Promise<Map<string, number>> {
  const freeIds = profiles.filter((p) => !hasUnlimitedMatching(p.user.subscription, p.user.role)).map((p) => p.userId);
  const allowance = new Map<string, number>(freeIds.map((id) => [id, FREE_WEEKLY_MATCH_LIMIT]));
  if (!freeIds.length) return allowance;
  const used = await db.jobMatch.groupBy({
    by: ["userId"],
    where: { userId: { in: freeIds }, createdAt: { gte: freeTierWindowStart() } },
    _count: { _all: true },
  });
  for (const row of used) allowance.set(row.userId, Math.max(0, FREE_WEEKLY_MATCH_LIMIT - row._count._all));
  return allowance;
}

/** userId → workspaceId (oldest membership), loaded in one query. */
async function workspaceByUser(where: object): Promise<Map<string, string>> {
  const rows = await db.workspaceMember.findMany({
    where,
    select: { userId: true, workspaceId: true },
    orderBy: { joinedAt: "asc" },
  });
  const map = new Map<string, string>();
  for (const row of rows) if (!map.has(row.userId)) map.set(row.userId, row.workspaceId);
  return map;
}

async function createMatch(
  listing: Listing,
  profile: MatchProfile,
  workspaceId: string,
  result: MatchResult,
  options: { notifyInstantly: boolean }
): Promise<boolean> {
  let match;
  try {
    match = await db.jobMatch.create({
      data: {
        workspaceId,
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
      include: {
        jobListing: { select: boardListingSelect },
        activityLog: { orderBy: { createdAt: "desc" }, take: 10 },
      },
    });
  } catch (error) {
    // A listing job and a profile refresh can race to create the same match.
    if (errorCode(error) === "P2002") return false;
    throw error;
  }

  // Show the new card on any open board without a reload.
  await notifyUser(profile.userId, "match_created", { ...match, coverLetters: [] });

  if (!options.notifyInstantly) return true;

  if (profile.telegramChatId) {
    await dispatchQueue.add(
      "send-telegram",
      { userId: profile.userId, jobMatchId: match.id, chatId: profile.telegramChatId },
      { jobId: `telegram-${match.id}`, attempts: 3 },
    );
  }

  if (profile.emailDigest === "instant") {
    await dispatchQueue.add(
      "send-email-digest",
      { userId: profile.userId, digestType: "instant" },
      { jobId: `email-instant-${match.id}`, attempts: 3 },
    );
  }

  if (profile.webhookUrl) {
    await dispatchQueue.add(
      "send-webhook",
      { userId: profile.userId, jobMatchId: match.id, webhookUrl: profile.webhookUrl },
      { jobId: `webhook-${match.id}`, attempts: 5 },
    );
  }
  return true;
}

// ── New listing → match against every eligible profile ────────────────────────
// A fixed number of queries per listing however many users there are: profiles,
// existing matches, workspaces, and one vector query for all similarities.
async function matchListing({ jobListingId }: MatchJobsJob) {
  const listing = await db.jobListing.findUnique({
    where: { id: jobListingId },
    select: { ...listingSelect, isFlagged: true },
  });
  if (!listing || listing.isFlagged) return;

  await ensureListingVector(listing.id);

  const [profiles, existing, workspaces, similarities] = await Promise.all([
    db.userProfile.findMany({ select: profileSelect }),
    db.jobMatch.findMany({ where: { jobListingId }, select: { userId: true } }),
    workspaceByUser({}),
    similaritiesForListing(listing.id),
  ]);
  const alreadyMatched = new Set(existing.map((m) => m.userId));
  const allowance = await freeTierAllowance(profiles);

  let created = 0;
  let capped = 0;
  for (const profile of profiles) {
    if (alreadyMatched.has(profile.userId)) continue;
    if (!canAccessScraperPortal(scraperAccess(profile.user.role, profile.user.subscription, profile.user.createdAt), listing.sourcePortal)) continue;
    const workspaceId = workspaces.get(profile.userId);
    if (!workspaceId) continue;
    const result = scoreListing(listing, profile, similarities.get(profile.userId) ?? null);
    if (!result) continue;
    const remaining = allowance.get(profile.userId);
    if (remaining !== undefined && remaining <= 0) { capped++; continue; }
    if (await createMatch(listing, profile, workspaceId, result, { notifyInstantly: true })) {
      created++;
      if (remaining !== undefined) allowance.set(profile.userId, remaining - 1);
    }
  }

  console.log(
    `[Matching] ${listing.jobTitle} @ ${listing.companyName}: ${created} matches from ${profiles.length} profiles` +
      (capped ? ` (${capped} free-tier users at their weekly limit)` : "")
  );
}

// ── Profile changed → re-embed and match against recent listings ──────────────
async function refreshProfile({ userId }: RefreshProfileJob) {
  const hasVector = await refreshProfileVector(userId);
  // Read after refreshProfileVector, which records the engine it used.
  const profile = await db.userProfile.findUniqueOrThrow({ where: { userId }, select: profileSelect });
  const workspaceId = (await workspaceByUser({ userId })).get(userId);
  if (!workspaceId) return;

  const since = new Date(Date.now() - REFRESH_LOOKBACK_DAYS * 86_400_000);
  const access = scraperAccess(profile.user.role, profile.user.subscription, profile.user.createdAt);
  const listings = await db.jobListing.findMany({
    where: { isFlagged: false, discoveredAt: { gte: since }, matches: { none: { userId } }, ...(access === "admin" ? {} : { sourcePortal: { in: allowedScraperPortals(access) } }) },
    orderBy: { discoveredAt: "desc" },
    take: REFRESH_MAX_LISTINGS,
    select: listingSelect,
  });

  // Listings ingested before embeddings existed get a vector now.
  if (hasVector) for (const listing of listings) await ensureListingVector(listing.id);
  const similarities = hasVector
    ? await similaritiesForProfile(userId, listings.map((l) => l.id))
    : new Map<string, number>();

  // Free tier: keep only the best-scoring matches that fit this week's allowance.
  const remaining = (await freeTierAllowance([profile])).get(userId) ?? Infinity;
  const scored = listings
    .map((listing) => ({ listing, result: scoreListing(listing, profile, similarities.get(listing.id) ?? null) }))
    .filter((s): s is { listing: (typeof listings)[number]; result: MatchResult } => s.result !== null)
    .sort((a, b) => b.result.similarityScore - a.result.similarityScore);

  let created = 0;
  for (const { listing, result } of scored) {
    if (created >= remaining) break;
    // Backfilled matches go to the board and digests, not one Telegram
    // message (or webhook call) per listing.
    if (await createMatch(listing, profile, workspaceId, result, { notifyInstantly: false })) created++;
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
