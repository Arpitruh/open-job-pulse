import { Prisma, type PrismaClient } from "@ojp/db";
import { prepareFitProfile, scoreJobFit, isRecommended, type FitProfile, type JobFit, type FitListing } from "@ojp/queue/src/job-fit";
import { discoveryWhere, discoveryOrder, type DiscoveryFilters, PAGE_SIZE } from "./discovery-filters";

export const MAX_RANK_CANDIDATES = 400;
export const fitProfileSelection = {
  targetTitles: true, parsedSkills: true, excludedTerms: true, preferredLocations: true,
  preferredMode: true, minimumSalary: true, minimumSalaryCurrency: true,
  updatedAt: true, embeddingEngine: true,
} satisfies Prisma.UserProfileSelect;
export type RecommendationProfile = FitProfile & { embeddingEngine: string };

type Database = Pick<PrismaClient, "userProfile" | "jobListing" | "$queryRaw">;
const jobSelect = (userId: string) => ({
  id: true, jobTitle: true, companyName: true, companyKey: true, descriptionRaw: true,
  locationRaw: true, workMode: true, employmentType: true, experienceLevel: true,
  sourcePortal: true, applyUrl: true, baseSalaryMin: true, baseSalaryMax: true,
  currency: true, lastSeenAt: true, postedAt: true, discoveredAt: true,
  deadlineAt: true, ownerUserId: true,
  matches: { where: { userId }, take: 1, select: { id: true, similarityScore: true, scoreBreakdown: true, status: true } },
} satisfies Prisma.JobListingSelect);

export async function vectorSimilarities(database: Database, userId: string, profile: RecommendationProfile, ids: string[]) {
  const values = new Map<string, number>();
  if (!ids.length || !profile.updatedAt) return values;
  // Restricted to the authenticated viewer, profile revision, visible candidate
  // IDs, and matching vector dimensions. No runtime model or external API calls.
  const vector = profile.embeddingEngine === "OPENAI_SMALL" ? Prisma.sql`p."profileVector1536"` : Prisma.sql`p."profileVector384"`;
  const listingVector = profile.embeddingEngine === "OPENAI_SMALL" ? Prisma.sql`j."listingVector1536"` : Prisma.sql`j."listingVector384"`;
  try {
    const rows = await database.$queryRaw<Array<{ id: string; similarity: number }>>(Prisma.sql`
      SELECT j.id, (1 - (${vector} <=> ${listingVector}))::double precision AS similarity
      FROM user_profiles p CROSS JOIN job_listings j
      WHERE p."userId" = ${userId} AND p."updatedAt" = ${profile.updatedAt}
        AND j.id IN (${Prisma.join(ids)}) AND NOT j."isFlagged"
        AND (j."ownerUserId" IS NULL OR j."ownerUserId" = ${userId})
        AND ${vector} IS NOT NULL AND ${listingVector} IS NOT NULL
    `);
    for (const r of rows) if (Number.isFinite(r.similarity)) values.set(r.id, r.similarity);
  } catch { console.warn("[Recommendations] Stored vectors unavailable; using profile evidence"); }
  return values;
}

export type FitJob<T extends FitListing> = T & { fit: JobFit | null };
export function rankCandidates<T extends FitListing & { id: string; discoveredAt: Date }>(
  candidates: T[], profile: RecommendationProfile | null, vectors: Map<string, number>, recommendedOnly: boolean,
): FitJob<T>[] {
  const prepared = profile ? prepareFitProfile(profile) : null;
  const scored = candidates.map(job => ({ ...job, fit: prepared ? scoreJobFit(prepared, job, vectors.get(job.id) ?? null) : null }));
  if (!recommendedOnly) return scored;
  return scored.filter(job => job.fit && isRecommended(job.fit)).sort((a, b) =>
    (b.fit!.score! - a.fit!.score!) || b.discoveredAt.getTime() - a.discoveredAt.getTime() || b.id.localeCompare(a.id));
}

export async function loadDiscoveryResults(database: Database, userId: string, filters: DiscoveryFilters, page: number, watched: string[]) {
  const where = discoveryWhere(filters, userId, watched);
  const recommended = filters.sort === "fit";
  const totalPromise = database.jobListing.count({ where });
  const profilePromise = database.userProfile.findUnique({ where: { userId }, select: fitProfileSelection });
  if (!recommended) {
    const [profile, jobs, total] = await Promise.all([
      profilePromise,
      database.jobListing.findMany({ where, orderBy: discoveryOrder(filters), skip: (page-1)*PAGE_SIZE, take: PAGE_SIZE, select: jobSelect(userId) }),
      totalPromise,
    ]);
    const vectors = profile ? await vectorSimilarities(database, userId, profile, jobs.map(j => j.id)) : new Map<string, number>();
    return { jobs: rankCandidates(jobs, profile, vectors, false), count: total, total, considered: jobs.length,
      truncated: false, hasProfile: !!profile && (prepareFitProfile(profile).hasRoleSignals || vectors.size > 0), vectorCount: vectors.size };
  }
  const [profile, total] = await Promise.all([profilePromise, totalPromise]);
  if (!profile) return { jobs: [] as FitJob<Prisma.JobListingGetPayload<{ select: ReturnType<typeof jobSelect> }>>[], count: 0, total,
    considered: 0, truncated: false, hasProfile: false, vectorCount: 0 };
  const candidates = await database.jobListing.findMany({ where, orderBy: discoveryOrder(filters), take: MAX_RANK_CANDIDATES,
    select: { id: true, jobTitle: true, descriptionRaw: true, locationRaw: true, workMode: true,
      currency: true, baseSalaryMin: true, baseSalaryMax: true, discoveredAt: true } });
  const vectors = profile ? await vectorSimilarities(database, userId, profile, candidates.map(j => j.id)) : new Map<string, number>();
  const ranked = rankCandidates(candidates, profile, vectors, true);
  const visible = ranked.slice((page-1)*PAGE_SIZE, page*PAGE_SIZE);
  const details = visible.length ? await database.jobListing.findMany({
    where: { AND: [where, { id: { in: visible.map(j => j.id) } }] }, select: jobSelect(userId),
  }) : [];
  const byId = new Map(details.map(job => [job.id, job]));
  const jobs = visible.flatMap(job => { const detail = byId.get(job.id); return detail ? [{ ...detail, fit: job.fit }] : []; });
  return { jobs, count: ranked.length, total, considered: candidates.length, truncated: total > MAX_RANK_CANDIDATES,
    hasProfile: !!profile && (prepareFitProfile(profile).hasRoleSignals || vectors.size > 0), vectorCount: vectors.size };
}
