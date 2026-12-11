import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

const dbUrl = process.env.TEST_DATABASE_URL;
if (dbUrl) process.env.DATABASE_URL = dbUrl; // before @ojp/db creates its client

describe("discovery filters", async () => {
  const d = await import("../lib/discovery");

  test("invalid values fall back to defaults instead of failing", () => {
    const f = d.readFilters({ sort: "nonsense", mode: "MOON", minLpa: "-5", q: "  react  " });
    assert.equal(f.sort, "newest");
    assert.equal(f.mode, "");
    assert.equal(f.minLpa, 0);
    assert.equal(f.q, "react");
    assert.deepEqual(d.readFilters(null), d.defaultFilters);
  });

  test("a rupee salary target implies INR", () => {
    assert.equal(d.readFilters({ minLpa: "12" }).currency, "INR");
  });

  test("filterQuery omits defaults and round-trips", () => {
    assert.equal(d.filterQuery(d.defaultFilters), "");
    const f = d.readFilters({ q: "backend", india: "1", sort: "match" });
    const qs = d.filterQuery(f, 3);
    assert.equal(qs, "?q=backend&sort=match&india=1&page=3");
    assert.deepEqual(d.readFilters(Object.fromEntries(new URLSearchParams(qs))), f);
  });

  test("stale means not seen for 30 days", () => {
    const now = Date.parse("2026-12-11T00:00:00Z");
    assert.equal(d.isStale(new Date("2026-11-30T00:00:00Z"), now), false);
    assert.equal(d.isStale(new Date("2026-11-01T00:00:00Z"), now), true);
  });

  test("where clause always hides flagged listings and, by default, stale ones", () => {
    const where = d.discoveryWhere(d.defaultFilters, "u1", []) as { AND: object[] };
    assert.deepEqual(where.AND[0], { isFlagged: false });
    assert.ok(JSON.stringify(where.AND[1]).includes("lastSeenAt"));
    const withStale = d.discoveryWhere(d.readFilters({ stale: "1" }), "u1", []) as { AND: object[] };
    assert.equal(withStale.AND.length, 1);
  });
});

describe("discovery queries (database)", { skip: !dbUrl && "TEST_DATABASE_URL not set" }, () => {
  let d: typeof import("../lib/discovery");
  let db: typeof import("@ojp/db").db;
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const company = `Disco ${tag}`;
  const ids: string[] = [];
  let userId = "";

  before(async () => {
    d = await import("../lib/discovery");
    ({ db } = await import("@ojp/db"));
    const user = await db.user.create({ data: { email: `disco-${tag}@example.test`, profile: { create: { fullName: "Disco" } } } });
    userId = user.id;
    const ws = await db.workspace.create({ data: { name: "WS", slug: `disco-${tag}`, members: { create: { userId, role: "owner" } } } });
    const make = (n: number, data: Record<string, unknown>) =>
      db.jobListing.create({
        data: {
          contentHash: `disco-${tag}-${n}`, companyName: company, companyKey: company.toLowerCase(), jobTitle: `Role ${n}`,
          locationRaw: "Remote", applyUrl: `https://example.test/${tag}/${n}`, sourcePortal: "Greenhouse",
          descriptionRaw: "x", ...data,
        },
      });
    ids.push((await make(1, { jobTitle: "Senior Backend Engineer", locationRaw: "Bengaluru, India", experienceLevel: "SENIOR", currency: "INR", baseSalaryMin: 2000000, baseSalaryMax: 3000000 })).id);
    ids.push((await make(2, { jobTitle: "Frontend Engineer", locationRaw: "Indianapolis, IN" })).id);
    ids.push((await make(3, { jobTitle: "Old Listing", lastSeenAt: new Date(Date.now() - 60 * 86_400_000) })).id);
    ids.push((await make(4, { jobTitle: "Flagged Listing", isFlagged: true })).id);
    await db.jobMatch.create({ data: { workspaceId: ws.id, userId, jobListingId: ids[1]!, similarityScore: 0.4 } });
    await db.jobMatch.create({ data: { workspaceId: ws.id, userId, jobListingId: ids[0]!, similarityScore: 0.9 } });
  });

  after(async () => {
    if (!db) return;
    await db.jobListing.deleteMany({ where: { id: { in: ids } } });
    await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
  });

  const titles = async (raw: Record<string, string>) =>
    (await d.loadDiscoveryResults(db, userId, d.readFilters({ company, ...raw }), 1, [])).jobs.map((j) => j.jobTitle).sort();

  test("hides flagged and stale listings unless asked", async () => {
    assert.deepEqual(await titles({}), ["Frontend Engineer", "Senior Backend Engineer"]);
    assert.deepEqual(await titles({ stale: "1" }), ["Frontend Engineer", "Old Listing", "Senior Backend Engineer"]);
  });

  test("India matches the country token, not Indianapolis", async () => {
    assert.deepEqual(await titles({ india: "1" }), ["Senior Backend Engineer"]);
    assert.deepEqual(await titles({ region: "BENGALURU" }), ["Senior Backend Engineer"]);
  });

  test("experience, salary and tracker filters", async () => {
    assert.deepEqual(await titles({ experience: "SENIOR" }), ["Senior Backend Engineer"]);
    assert.deepEqual(await titles({ minLpa: "25" }), ["Senior Backend Engineer"]);
    assert.deepEqual(await titles({ minLpa: "35" }), []);
    assert.deepEqual(await titles({ tracker: "untracked", stale: "1" }), ["Old Listing"]);
  });

  test("best-match sort lists only this user's matches, highest score first", async () => {
    const res = await d.loadDiscoveryResults(db, userId, d.readFilters({ company, sort: "match" }), 1, []);
    assert.deepEqual(res.jobs.map((j) => j.jobTitle), ["Senior Backend Engineer", "Frontend Engineer"]);
    assert.equal(res.count, 2);
    assert.equal(res.jobs[0]!.matches[0]!.similarityScore, 0.9);
  });

  test("watched-companies filter uses company keys", async () => {
    const res = await d.loadDiscoveryResults(db, userId, d.readFilters({ watch: "1" }), 1, [company.toLowerCase()]);
    assert.equal(res.count, 2);
    const none = await d.loadDiscoveryResults(db, userId, d.readFilters({ watch: "1" }), 1, []);
    assert.equal(none.jobs.filter((j) => j.companyName === company).length, 0);
  });
});
