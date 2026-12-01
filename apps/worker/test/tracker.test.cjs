const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFilters, filterQuery, discoveryWhere } = require("../../web/lib/discovery-filters.ts");
const { statusMutation, trackerWhere, trackerMatchesQuery, changeTrackerStatus } = require("../../web/lib/tracker.ts");
const { userEventChannel } = require("@ojp/queue/src/realtime");
const { bounded, publishUserEvent } = require("@ojp/queue/src/realtime-redis");

test("discovery title and tracker filters are persisted and scoped to the viewer", () => {
  const filters = readFilters({ title: "Software Engineer", tracker: "APPLIED" });
  assert.deepEqual(readFilters(Object.fromEntries(new URLSearchParams(filterQuery(filters).slice(1)))), filters);
  const where = discoveryWhere(filters, "user-a", []);
  assert.ok(where.AND.some(v => v.jobTitle?.contains === "Software Engineer"));
  assert.ok(where.AND.some(v => v.matches?.some?.userId === "user-a" && v.matches.some.status === "APPLIED"));
  const unseen = discoveryWhere(readFilters({ tracker: "untracked" }), "user-a", []);
  assert.ok(unseen.AND.some(v => v.matches?.none?.userId === "user-a"));
  assert.equal(readFilters({ tracker: "invalid" }).tracker, "");
});

test("status changes are idempotent and preserve the first application time", () => {
  const now = new Date("2026-12-01T09:00:00Z");
  assert.equal(statusMutation({ status: "APPLIED", appliedAt: now }, "APPLIED", new Date()), null);
  const first = statusMutation({ status: "DISCOVERED", appliedAt: null }, "APPLIED", now);
  assert.equal(first.appliedAt, now);
  assert.equal(first.activityLog.create.payload.from, "DISCOVERED");
  const retry = statusMutation({ status: "INTERVIEWING", appliedAt: now }, "APPLIED", new Date());
  assert.equal(retry.appliedAt, now);
  assert.equal(statusMutation({ status: "DISCOVERED", appliedAt: null }, "ARCHIVED", now).appliedAt, null);
});

test("tracker mutations use owner scope and do not write an unchanged status", async () => {
  const match = { id: "m", status: "APPLIED", appliedAt: new Date(), updatedAt: new Date(), notes: null, activityLog: [] };
  const db = { jobMatch: {
    findFirst({ where }) { assert.deepEqual(where, { ...trackerWhere("owner"), id: "m" }); return match; },
    update() { assert.fail("Unchanged status must not create an activity entry"); }
  }};
  assert.equal((await changeTrackerStatus(db, "owner", "m", "APPLIED")).changed, false);
  assert.deepEqual(trackerWhere("owner"), { userId: "owner", jobListing: { OR: [{ ownerUserId: null }, { ownerUserId: "owner" }] } });
});

test("tracker search matches multiple terms across title, company and location", () => {
  const m = { id: "m", status: "APPLIED", jobListing: { jobTitle: "Frontend Engineer", companyName: "Stripe", locationRaw: "Bengaluru, India", workMode: "HYBRID" } };
  assert.equal(trackerMatchesQuery(m, "frontend india", "HYBRID"), true);
  assert.equal(trackerMatchesQuery(m, "stripe frontend", ""), true);
  assert.equal(trackerMatchesQuery(m, "frontend", "REMOTE"), false);
  assert.equal(trackerMatchesQuery(m, "backend", ""), false);
});

test("preview realtime channels are isolated and production remains compatible", () => {
  assert.equal(userEventChannel("user", "bull"), "sse:user");
  assert.equal(userEventChannel("user", "ojp-phase3-qa"), "ojp-phase3-qa:sse:user");
});

test("realtime failure is bounded and unavailable Redis is best effort", async () => {
  await assert.rejects(bounded(new Promise(() => {}), 15), /unavailable/);
  const backup = process.env.REDIS_URL;
  try {
    delete process.env.REDIS_URL;
    assert.equal(await publishUserEvent("demo", "test", {}), false);
    process.env.REDIS_URL = "redis://127.0.0.1:1";
    const started = Date.now();
    assert.equal(await publishUserEvent("demo", "test", {}), false);
    assert.ok(Date.now() - started < 3000);
  } finally {
    if (backup === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = backup;
  }
});
