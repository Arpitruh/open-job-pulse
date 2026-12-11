import { db, type JobListing, type UserProfile } from "@ojp/db";
import { containsTerm, matchesSkill } from "@ojp/ai";

// Pure scoring for one listing against one profile: hard filters, target
// titles, then semantic similarity (or keyword overlap without vectors).
// Kept apart from the BullMQ worker so it can be used and tested without Redis.

// Minimum score for a match. Semantic (cosine) scores and keyword-overlap
// scores live on different scales: unrelated MiniLM pairs still score ~0.1.
const MIN_SEMANTIC_SCORE = Number(process.env.MATCH_MIN_SEMANTIC_SCORE ?? 0.3);
const MIN_KEYWORD_SCORE = 0.15;

export type Listing = Pick<
  JobListing,
  "id" | "jobTitle" | "companyName" | "descriptionRaw" | "workMode" | "baseSalaryMax"
>;
export type Profile = Pick<
  UserProfile,
  "userId" | "minimumSalary" | "preferredMode" | "excludedTerms" | "targetTitles" | "parsedSkills" | "embeddingEngine"
>;

export interface MatchResult {
  similarityScore: number;
  scoreBreakdown: { matched: string[]; penalised: string[]; method: "semantic" | "keyword" };
}

// ── Stage 1: hard filters ─────────────────────────────────────────────────────
function hardFilterFailures(listing: Listing, profile: Profile): string[] {
  const penalised: string[] = [];

  if (profile.minimumSalary && listing.baseSalaryMax && listing.baseSalaryMax < profile.minimumSalary) {
    penalised.push(`Salary below minimum ($${profile.minimumSalary / 1000}k)`);
  }

  if (profile.preferredMode === "REMOTE" && listing.workMode === "ON_SITE") {
    penalised.push("On-site role (remote required)");
  }

  // Whole-word match, so excluding "intern" no longer rejects "internal".
  const text = `${listing.jobTitle}\n${listing.descriptionRaw}`;
  for (const term of profile.excludedTerms ?? []) {
    if (containsTerm(text, term)) penalised.push(`Excluded term: "${term}"`);
  }

  return penalised;
}

// ── Stage 1b: target titles (soft) ────────────────────────────────────────────
function matchedTargetTitles(jobTitle: string, targetTitles: string[]): string[] {
  const matched: string[] = [];
  for (const pattern of targetTitles ?? []) {
    const cleaned = pattern.replace(/\*/g, ".*").replace(/\?/g, ".");
    try {
      if (new RegExp(cleaned, "i").test(jobTitle)) matched.push(pattern);
    } catch {
      if (containsTerm(jobTitle, pattern.replace(/\*/g, ""))) matched.push(pattern);
    }
  }
  return matched;
}

// ── Stage 2: semantic similarity ──────────────────────────────────────────────
async function semanticSimilarity(profile: Profile, listingId: string): Promise<number | null> {
  try {
    const rows = profile.embeddingEngine === "LOCAL_MINILM"
      ? await db.$queryRaw<Array<{ similarity: number | null }>>`
          SELECT 1 - (p."profileVector384" <=> j."listingVector384") AS similarity
          FROM user_profiles p CROSS JOIN job_listings j
          WHERE p."userId" = ${profile.userId} AND j.id = ${listingId}
            AND p."profileVector384" IS NOT NULL
            AND j."listingVector384" IS NOT NULL`
      : await db.$queryRaw<Array<{ similarity: number | null }>>`
          SELECT 1 - (p."profileVector1536" <=> j."listingVector1536") AS similarity
          FROM user_profiles p CROSS JOIN job_listings j
          WHERE p."userId" = ${profile.userId} AND j.id = ${listingId}
            AND p."profileVector1536" IS NOT NULL
            AND j."listingVector1536" IS NOT NULL`;
    const value = rows[0]?.similarity;
    return value != null && Number.isFinite(Number(value)) ? Number(value) : null;
  } catch (error) {
    console.warn(`[Matching] Vector lookup unavailable for ${profile.userId}:`, error);
    return null;
  }
}

/** Score one listing for one profile, or null if it should not be a match. */
export async function scoreListing(listing: Listing, profile: Profile): Promise<MatchResult | null> {
  const penalised = hardFilterFailures(listing, profile);
  if (penalised.length) return null;

  const titles = matchedTargetTitles(listing.jobTitle, profile.targetTitles);
  const titleBoost = profile.targetTitles.length === 0 ? 0 : titles.length ? 0.2 : -0.1;

  // Skills the listing mentions are shown in the breakdown either way.
  const text = `${listing.jobTitle}\n${listing.descriptionRaw}`;
  const skills = profile.parsedSkills ?? [];
  const matchedSkills = skills.filter((skill) => matchesSkill(text, skill));

  const semantic = await semanticSimilarity(profile, listing.id);
  let base: number;
  let method: "semantic" | "keyword";
  if (semantic !== null) {
    base = semantic;
    method = "semantic";
  } else {
    // No vectors: transparent keyword overlap, never an invented score.
    if (!skills.length && !titles.length) return null;
    base = skills.length ? matchedSkills.length / skills.length : 0;
    method = "keyword";
  }

  const similarityScore = Math.max(0, Math.min(1, base + titleBoost));
  const minimum = method === "semantic" ? MIN_SEMANTIC_SCORE : MIN_KEYWORD_SCORE;
  if (similarityScore < minimum) return null;

  return {
    similarityScore,
    scoreBreakdown: { matched: [...titles, ...matchedSkills], penalised: [], method },
  };
}
