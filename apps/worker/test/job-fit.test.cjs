const { test } = require("node:test");
const assert = require("node:assert/strict");
const { prepareFitProfile, scoreJobFit, containsSkill, isRecommended, storedFit, fitLabel } = require("@ojp/queue/src/job-fit");
const { rankCandidates, MAX_RANK_CANDIDATES } = require("../../web/lib/recommendations.ts");
const { readFilters, filterQuery, discoveryWhere } = require("../../web/lib/discovery-filters.ts");

const profile = (patch = {}) => ({
  targetTitles: ["*frontend*engineer"], parsedSkills: ["React", "Next.js", "TypeScript", "Java", "Go", "C++"],
  preferredMode: "REMOTE", preferredLocations: ["India", "Noida"], minimumSalary: 1200000,
  minimumSalaryCurrency: "INR", excludedTerms: ["security clearance"], ...patch,
});
const listing = (patch = {}) => ({
  id: "job-a", discoveredAt: new Date("2026-12-01"), jobTitle: "Front-end Software Engineer",
  descriptionRaw: "ReactJS, NextJS and TypeScript. JavaScript and ongoing learning; C++ optional.",
  workMode: "REMOTE", locationRaw: "Noida, India", currency: "INR", baseSalaryMin: 1500000, baseSalaryMax: 2000000,
  ...patch,
});
const fit = (p, l, vector = null) => scoreJobFit(prepareFitProfile(p), l, vector);

test("literal skill matches respect word boundaries, symbols and common aliases", () => {
  assert.ok(containsSkill("NextJS and React.js", "Next.js"));
  assert.ok(containsSkill("C++ and .NET", "C++"));
  assert.ok(containsSkill("C# and .NET", ".NET"));
  assert.equal(containsSkill("JavaScript", "Java"), false);
  assert.equal(containsSkill("ongoing", "Go"), false);
  assert.equal(containsSkill("C++ and C#", "C"), false);
  assert.equal(containsSkill("SCSS", "CSS"), false);
});
test("fit explains matched titles, skill evidence, salary and location without a vector", () => {
  const result = fit(profile(), listing());
  assert.equal(result.breakdown.method, "profile");
  assert.deepEqual(result.breakdown.matchedTitles, ["*frontend*engineer"]);
  assert.deepEqual(result.breakdown.matchedSkills, ["React", "Next.js", "TypeScript", "C++"]);
  assert.deepEqual(result.breakdown.profileSkillsNotMentioned, ["Java", "Go"]);
  assert.ok(result.breakdown.preferences.includes("Disclosed minimum meets salary preference"));
  assert.ok(isRecommended(result));
  assert.ok(result.score > 0.75 && result.score <= 1);
  assert.ok(storedFit(result.score, result.breakdown));
  assert.match(fitLabel(result.score, result.breakdown), /estimated fit/);
});
test("blank profile and wildcard-only title do not manufacture a fit score", () => {
  const result = fit(profile({ targetTitles: ["***"], parsedSkills: [], excludedTerms: [] }), listing());
  assert.equal(result.score, null);
  assert.equal(result.breakdown.unscored, true);
  assert.equal(isRecommended(result), false);
  assert.equal(fitLabel(0, result.breakdown), "Not yet scored");
});
test("salary hard exclusion applies only to a known annual same-currency maximum", () => {
  const result = fit(profile(), listing({ baseSalaryMin: 800000, baseSalaryMax: 1000000 }));
  assert.equal(result.breakdown.blocked, true);
  assert.equal(isRecommended(result), false);
  assert.equal(fitLabel(0, result.breakdown), "Excluded by preference");
  for (const l of [listing({ currency: "USD", baseSalaryMax: 100000 }), listing({ baseSalaryMin: null, baseSalaryMax: null }), listing({ baseSalaryMin: 900000, baseSalaryMax: null })]) {
    const other = fit(profile(), l);
    assert.equal(other.breakdown.blocked, false);
    assert.ok(other.breakdown.unknown.length);
  }
});
test("exclusions and remote preference prevent recommendations; location does not imply eligibility", () => {
  assert.equal(fit(profile(), listing({ descriptionRaw: "Security clearance is required." })).breakdown.blocked, true);
  assert.equal(fit(profile(), listing({ workMode: "ON_SITE" })).breakdown.blocked, true);
  const different = fit(profile(), listing({ locationRaw: "Indiana, United States" }));
  assert.ok(different.breakdown.unknown.some(t => t.includes("verify eligibility")));
  assert.equal(different.breakdown.preferences.some(t => t.includes("Listed location")), false);
});
test("hybrid is reported only using a valid stored vector, not NaN or a fake default", () => {
  const hybrid = fit(profile(), listing(), 0.7);
  assert.equal(hybrid.breakdown.method, "hybrid");
  assert.equal(hybrid.breakdown.semanticSimilarity, 0.7);
  assert.equal(fit(profile(), listing(), NaN).breakdown.method, "profile");
  assert.equal(fit(profile(), listing(), null).breakdown.semanticSimilarity, null);
  assert.equal(fit(profile({ targetTitles: [], parsedSkills: [] }), listing(), 0.6).breakdown.method, "hybrid");
});
test("rank excludes blocked or irrelevant jobs, orders consistently and retains private filters", () => {
  const candidates = [
    listing({ id: "b", descriptionRaw: "Sales only", jobTitle: "Sales Specialist" }),
    listing({ id: "a" }), listing({ id: "c", workMode: "ON_SITE" }),
    listing({ id: "d", discoveredAt: new Date("2026-12-02") }),
  ];
  const ranked = rankCandidates(candidates, { ...profile(), embeddingEngine: "LOCAL_MINILM" }, new Map(), true);
  assert.deepEqual(ranked.map(r => r.id), ["d", "a"]);
  assert.equal(MAX_RANK_CANDIDATES, 400);
  const filters = readFilters({ sort: "fit", tracker: "untracked" });
  assert.equal(readFilters(Object.fromEntries(new URLSearchParams(filterQuery(filters).slice(1)))).sort, "fit");
  const where = discoveryWhere(filters, "owner", []);
  assert.deepEqual(where.AND[0].OR, [{ ownerUserId: null }, { ownerUserId: "owner" }]);
  assert.ok(where.AND.some(v => v.matches?.none?.userId === "owner"));
});

test("unknown work mode is evidence to verify, not an on-site exclusion", () => {
  const result = fit(profile(), listing({ workMode: "UNKNOWN" }));
  assert.equal(result.breakdown.blocked, false);
  assert.ok(result.breakdown.unknown.some(t => t.includes("Work mode not specified")));
});
