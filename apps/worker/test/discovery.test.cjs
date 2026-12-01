const { test } = require("node:test");
const assert = require("node:assert/strict");
const { companyKey, inferEmploymentType, inferExperienceLevel, salaryLabel } = require("@ojp/queue/src/job-metadata");
const { validateSource } = require("@ojp/queue/src/source-policy");
const { readFilters, filterQuery, discoveryWhere, discoveryOrder } = require("../../web/lib/discovery-filters.ts");
const { ashbyBoardId, AshbyScraper } = require("../src/scrapers/ashby.scraper.ts");

test("structured employment and title estimates don't guess unspecified values", () => {
  assert.equal(inferEmploymentType("Developer", "FullTime"), "FULL_TIME");
  assert.equal(inferEmploymentType("Freelance designer"), "FREELANCE");
  assert.equal(inferEmploymentType("Software engineer"), "UNKNOWN");
  assert.equal(inferExperienceLevel("Senior engineer"), "SENIOR");
  assert.equal(inferExperienceLevel("Developer"), "UNKNOWN");
  assert.equal(companyKey("  Example   Company "), "example company");
  assert.equal(salaryLabel(1200000, 1800000, "INR"), "₹12L – ₹18L / yr");
});
test("Ashby supports public boards but rejects spoofed hosts", () => {
  assert.equal(ashbyBoardId("https://jobs.ashbyhq.com/Ashby"), "Ashby");
  assert.equal(ashbyBoardId("https://api.ashbyhq.com/posting-api/job-board/Ashby"), "Ashby");
  assert.throws(() => validateSource("ASHBY", "https://jobs.ashbyhq.com.attacker.org/Ashby"));
});
test("Ashby normalizes disclosed annual compensation and secondary locations", () => {
  const scraper = new AshbyScraper({ id: "test", sourceUrl: "https://jobs.ashbyhq.com/Ashby" });
  const item = scraper.normalize({ title: "Engineer", jobUrl: "https://jobs.ashbyhq.com/Ashby/test", location: "London", secondaryLocations: [{ location: "Bengaluru" }], workplaceType: "Remote", employmentType: "FullTime", compensation: { summaryComponents: [{ compensationType: "Salary", interval: "1 YEAR", currencyCode: "INR", minValue: 1200000, maxValue: 2400000 }] } });
  assert.equal(item.baseSalaryMin, 1200000);
  assert.equal(item.currency, "INR");
  assert.ok(item.locationRaw.includes("Bengaluru"));
  assert.equal(item.employmentHint,"FullTime");
});
test("search predicates enforce owner scope and annual INR, even with stored filters", () => {
  const filters = readFilters({ q: "software engineer", india: "1", minLpa: "12", watch: "1", mode: "REMOTE" });
  const where = discoveryWhere(filters, "user-a", ["acme"], new Date("2026-12-01"));
  assert.deepEqual(where.AND[0], { isFlagged: false, OR: [{ ownerUserId: null }, { ownerUserId: "user-a" }] });
  assert.ok(where.AND.some(v => v.currency === "INR" && v.OR[0].baseSalaryMax.gte === 1200000));
  assert.ok(where.AND.some(v => v.companyKey?.in?.includes("acme")));
  assert.ok(where.AND.some(v => v.OR?.some(x => x.locationRaw?.equals === "India")));
  assert.ok(!where.AND.some(v => v.OR?.some(x => x.locationRaw?.contains === "India")));
  assert.deepEqual(readFilters(Object.fromEntries(new URLSearchParams(filterQuery(filters).slice(1)))), filters);
  assert.ok(discoveryOrder(readFilters({sort:"salary"}))[0].baseSalaryMax);
});
test("stale jobs are hidden by default while explicit stale toggle retains private scope", () => {
  const d = new Date("2026-12-01T00:00:00Z");
  const normal = discoveryWhere(readFilters({}),"owner",[],d);
  const expanded = discoveryWhere(readFilters({stale:"1"}),"owner",[],d);
  assert.equal(normal.AND.length,3);
  assert.equal(expanded.AND.length,1);
  assert.equal(normal.AND[1].OR[1].lastSeenAt.gte.toISOString(),"2026-11-01T00:00:00.000Z");
});

test("free-text salaries require evidence of an annual pay period", () => {
  const { parseSalary } = require("../src/scrapers/text.utils.ts");
  assert.deepEqual(parseSalary("Salary: 12–18 LPA"), { min: 1200000, max: 1800000, currency: "INR" });
  assert.deepEqual(parseSalary("₹15,00,000 - ₹25,00,000 per year"), { min: 1500000, max: 2500000, currency: "INR" });
  assert.deepEqual(parseSalary("₹1,00,000 - ₹2,00,000 per month"), {});
  assert.deepEqual(parseSalary("₹1,00,000 - ₹2,00,000"), {});
  assert.deepEqual(parseSalary("Annual salary: $120k - $150k"), { min: 120000, max: 150000, currency: "USD" });
});

test("regional discovery round-trips aliases and unknown work mode", () => {
  const filters = readFilters({ region: "NCR", mode: "UNKNOWN" });
  assert.deepEqual(readFilters(Object.fromEntries(new URLSearchParams(filterQuery(filters).slice(1)))), filters);
  const where = discoveryWhere(filters, "owner", []);
  assert.ok(where.AND.some(v => v.OR?.some(t => t.locationRaw?.contains === "Noida")));
  assert.ok(where.AND.some(v => v.OR?.some(t => t.locationRaw?.contains === "Gurgaon")));
  assert.ok(where.AND.some(v => v.workMode === "UNKNOWN"));
});
test("job metadata does not confuse distributed systems or updated dates with evidence", () => {
  const { detectWorkMode } = require("../src/scrapers/text.utils.ts");
  const { GreenhouseScraper } = require("../src/scrapers/greenhouse.scraper.ts");
  assert.equal(detectWorkMode("Bengaluru", "Build distributed systems and remote procedures"), "UNKNOWN");
  assert.equal(detectWorkMode("Bengaluru (Hybrid)", ""), "HYBRID");
  assert.equal(detectWorkMode("Bengaluru", "Work arrangement: remote"), "REMOTE");
  assert.equal(detectWorkMode("Pune", "", "on_site"), "ON_SITE");
  const scraper = new GreenhouseScraper({ sourceUrl: "https://boards-api.greenhouse.io/v1/boards/stripe/jobs" });
  assert.equal(scraper.normalize({ id: 1, title: "Engineer", absolute_url: "https://example.org/apply/1", updated_at: "2026-11-30" }).postedAt, undefined);
});
