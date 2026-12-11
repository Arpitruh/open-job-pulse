import type { JobListing, UserProfile } from "@ojp/db";
import { containsTerm, matchesSkill } from "../skills";

// Pure scoring for one listing against one profile: hard filters, target
// titles, then semantic similarity (or keyword overlap without vectors).
// No database or Redis access, so it can be batched and tested in isolation.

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

/**
 * Score one listing for one profile, or null if it should not be a match.
 * `semantic` is the cosine similarity of the two vectors, or null when either
 * side has no vector (keyword overlap is used instead). Pure: no I/O, so the
 * caller can fetch every similarity for a job in one query.
 */
export function scoreListing(listing: Listing, profile: Profile, semantic: number | null): MatchResult | null {
  const penalised = hardFilterFailures(listing, profile);
  if (penalised.length) return null;

  const titles = matchedTargetTitles(listing.jobTitle, profile.targetTitles);
  const titleBoost = profile.targetTitles.length === 0 ? 0 : titles.length ? 0.2 : -0.1;

  // Skills the listing mentions are shown in the breakdown either way.
  const text = `${listing.jobTitle}\n${listing.descriptionRaw}`;
  const skills = profile.parsedSkills ?? [];
  const matchedSkills = skills.filter((skill) => matchesSkill(text, skill));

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
