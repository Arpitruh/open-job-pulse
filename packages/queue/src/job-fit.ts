/** Deterministic profile evidence. No model calls, credentials or database reads. */
export const SALARY_CURRENCIES = ["USD", "INR", "EUR", "GBP"] as const;
export const FIT_VERSION = 2;
export const MIN_RECOMMENDED_FIT = 0.25;
export type FitProfile = {
  targetTitles: string[]; parsedSkills: string[]; excludedTerms: string[];
  preferredLocations?: string[]; preferredMode: string; minimumSalary: number | null;
  minimumSalaryCurrency?: string; updatedAt?: Date;
};
export type FitListing = {
  jobTitle: string; descriptionRaw: string; locationRaw: string; workMode: string;
  currency: string | null; baseSalaryMin: number | null; baseSalaryMax: number | null;
};
type SemanticMethod = "profile" | "hybrid" | "unscored";
export type FitBreakdown = {
  version: number; method: SemanticMethod; unscored: boolean; blocked: boolean; matched: string[];
  penalised: string[]; matchedTitles: string[]; matchedSkills: string[];
  profileSkillsNotMentioned: string[]; preferences: string[]; unknown: string[];
  semanticSimilarity: number | null; profileRevision: string | null;
};
export type JobFit = { score: number | null; breakdown: FitBreakdown };

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase()
    .replace(/[‐‑‒–—]/g, "-")
    .replace(/\bfront[\s-]+end\b/g, "frontend")
    .replace(/\bback[\s-]+end\b/g, "backend")
    .replace(/\bfull[\s-]+stack\b/g, "fullstack")
    .replace(/\bnext[\s.]?js\b/g, "next.js")
    .replace(/\bnode[\s.]?js\b/g, "node.js")
    .replace(/\breact[\s.]?js\b/g, "react")
    .replace(/\s+/g, " ").trim();
}
const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function phraseMatcher(term: string) {
  const normalized = normalize(term);
  // Boundary detection prevents Java matching JavaScript, Go matching ongoing,
  // and C matching C++/C#. Literal punctuation (C++, .NET) is supported.
  if (!/[\p{L}\p{N}]/u.test(normalized)) return (_: string) => false;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_+#])${escape(normalized)}(?=$|[^\\p{L}\\p{N}_+#])`, "u");
  return (text: string) => re.test(text);
}
const distinctTerms = (terms: readonly string[]) => {
  const seen = new Set<string>();
  return terms.map(t => t.trim().slice(0, 100)).filter(t => {
    const normalized = normalize(t);
    if (!/[\p{L}\p{N}]/u.test(normalized) || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  }).slice(0, 100);
};

/** Wildcards are literal ordered segments, not user-supplied regular expressions. */
function titleMatcher(pattern: string) {
  const segments = normalize(pattern).split("*").map(s => s.trim()).filter(Boolean);
  if (!segments.length) return (_: string) => false;
  const checks = segments.map(phraseMatcher);
  return (title: string) => {
    if (segments.length === 1) return checks[0]!(title);
    let offset = 0;
    for (const segment of segments) {
      const matcher = phraseMatcher(segment);
      let pos = title.indexOf(segment, offset);
      while (pos >= 0 && !matcher(title.slice(Math.max(0, pos - 1), pos + segment.length + 1))) {
        pos = title.indexOf(segment, pos + 1);
      }
      if (pos < 0) return false;
      offset = pos + segment.length;
    }
    return true;
  };
}

export function containsSkill(text: string, skill: string): boolean {
  return phraseMatcher(skill)(normalize(text));
}
const clamp = (n: number) => Math.max(0, Math.min(1, n));

export function prepareFitProfile(profile: FitProfile) {
  const titles = distinctTerms(profile.targetTitles).map(term => ({ term, test: titleMatcher(term) }));
  const skills = distinctTerms(profile.parsedSkills).map(term => ({ term, test: phraseMatcher(term) }));
  const excluded = distinctTerms(profile.excludedTerms).map(term => ({ term, test: phraseMatcher(term) }));
  const locations = distinctTerms(profile.preferredLocations ?? []).map(term => ({ term, test: phraseMatcher(term) }));
  return { profile, titles, skills, excluded, locations, hasRoleSignals: titles.length > 0 || skills.length > 0 };
}

export function scoreJobFit(prepared: ReturnType<typeof prepareFitProfile>, listing: FitListing, semantic: number | null = null): JobFit {
  const { profile, titles, skills, excluded, locations } = prepared;
  const title = normalize(listing.jobTitle);
  const description = normalize(listing.descriptionRaw.slice(0, 25000));
  const combined = `${title} ${description}`;
  const matchedTitles = titles.filter(t => t.test(title)).map(t => t.term);
  const matchedSkills: string[] = [], notMentioned: string[] = [];
  for (const skill of skills) (skill.test(combined) ? matchedSkills : notMentioned).push(skill.term);
  const penalised = excluded.filter(t => t.test(combined)).map(t => `Excluded term: ${t.term}`);
  const preferences: string[] = [];
  const unknown: string[] = [];
  let blocked = penalised.length > 0;
  if (listing.workMode === "UNKNOWN") unknown.push("Work mode not specified; verify arrangement");
  else if (profile.preferredMode === listing.workMode) preferences.push("Preferred work mode");
  else if (profile.preferredMode === "REMOTE" && listing.workMode === "ON_SITE") {
    blocked = true; penalised.push("On-site role; remote preference");
  } else penalised.push("Different work mode");

  const location = normalize(listing.locationRaw);
  const preferredLocations = locations.filter(l => l.test(location)).map(l => l.term);
  if (preferredLocations.length) preferences.push(`Listed location: ${preferredLocations.join(", ")}`);
  else if (locations.length) unknown.push("Preferred location not explicitly listed; verify eligibility");

  if (profile.minimumSalary && profile.minimumSalary > 0) {
    const currency = profile.minimumSalaryCurrency || "USD";
    const salary = profile.minimumSalary;
    if (!listing.currency || (listing.baseSalaryMin === null && listing.baseSalaryMax === null)) {
      unknown.push("Annual salary not disclosed");
    } else if (listing.currency !== currency) {
      unknown.push("Salary currency differs; no conversion assumed");
    } else if (listing.baseSalaryMax !== null && listing.baseSalaryMax < salary) {
      blocked = true; penalised.push(`Disclosed maximum below ${currency} salary preference`);
    } else if (listing.baseSalaryMin !== null && listing.baseSalaryMin >= salary) {
      preferences.push("Disclosed minimum meets salary preference");
    } else if (listing.baseSalaryMax !== null && listing.baseSalaryMax >= salary) {
      unknown.push("Salary range may meet preference; confirm actual offer");
    } else unknown.push("Salary upper bound unknown");
  }

  const vector = semantic !== null && Number.isFinite(semantic) ? clamp(semantic) : null;
  const available = prepared.hasRoleSignals || vector !== null;
  let points = 0, weights = 0;
  // Target titles are alternatives, not a requirement to match every title.
  if (titles.length) { weights += 45; points += matchedTitles.length ? 45 : 0; }
  if (skills.length) { weights += 40; points += 40 * matchedSkills.length / skills.length; }
  if (vector !== null) { weights += 25; points += 25 * vector; }
  const roleEvidence = points > 0;
  // Preferences only adjust a genuine role signal. Unknown pay/location
  // never creates evidence and missing fields never imply ineligibility.
  const base = weights > 0 ? points / weights : 0;
  const score = blocked ? 0 : available ? clamp(base * 0.9 + (roleEvidence && listing.workMode === profile.preferredMode ? 0.06 : 0) + (roleEvidence && preferredLocations.length ? 0.04 : 0)) : null;
  return { score, breakdown: {
    version: FIT_VERSION, method: !available ? "unscored" : vector !== null ? "hybrid" : "profile",
    unscored: !available && !blocked, blocked, matched: [...matchedTitles, ...matchedSkills],
    penalised, matchedTitles, matchedSkills, profileSkillsNotMentioned: notMentioned,
    preferences, unknown, semanticSimilarity: vector,
    profileRevision: profile.updatedAt?.toISOString() ?? null,
  } };
}
export function isRecommended(fit: JobFit) {
  return !fit.breakdown.blocked && fit.score !== null && fit.score >= MIN_RECOMMENDED_FIT;
}

export function storedFit(score: number, breakdown: unknown): JobFit | null {
  if (typeof breakdown !== "object" || breakdown === null) return null;
  const b = breakdown as Partial<FitBreakdown>;
  if (b.version !== FIT_VERSION || !["profile", "hybrid", "unscored"].includes(b.method ?? "") ||
      !["matched", "penalised", "matchedSkills", "matchedTitles", "profileSkillsNotMentioned", "preferences", "unknown"].every(key =>
        Array.isArray(b[key as keyof FitBreakdown]) && (b[key as keyof FitBreakdown] as unknown[]).every(x => typeof x === "string"))) return null;
  return { score: b.unscored ? null : clamp(Number.isFinite(score) ? score : 0), breakdown: b as FitBreakdown };
}
export function fitLabel(score: number, breakdown: unknown) {
  const b = breakdown as Partial<FitBreakdown> | null;
  if (b?.blocked) return "Excluded by preference";
  if (b?.unscored || !Number.isFinite(score)) return "Not yet scored";
  return `${Math.round(clamp(score)*100)}% ${b?.version === FIT_VERSION ? "estimated fit" : "previous match"}`;
}
