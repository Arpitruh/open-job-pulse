const { test } = require("node:test");
const assert = require("node:assert/strict");
const { searchAlertWhere, activePublicListing, inboxWhere, enabledSearchReset } = require("@ojp/queue/src/alerts");
const { digestFloor } = require("../src/lib/email-digest.ts");

test("alert predicates enforce public active listings even when saved search includes stale or private jobs", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const since = new Date("2026-12-01T11:00:00Z");
  const cursor = new Date("2026-12-01T11:30:00Z");
  const where = searchAlertWhere({ stale: "1", region: "NCR", mode: "UNKNOWN" }, "owner", [], since, cursor, "last", now);
  assert.ok(where.AND.some(v => v.ownerUserId === null && v.isFlagged === false));
  assert.ok(where.AND.some(v => v.discoveredAt?.gte?.getTime() === since.getTime() && v.discoveredAt?.lte === now));
  assert.ok(where.AND.some(v => v.jobAlerts?.none?.userId === "owner"));
  assert.ok(where.AND.some(v => v.OR?.some(x => x.discoveredAt === cursor && x.id?.gt === "last")));
  assert.ok(activePublicListing(now).OR.some(x => x.deadlineAt?.gt === now));
});
test("alert reset is opt-in and clears cursor, inbox is owner scoped", () => {
  const now = new Date();
  assert.deepEqual(enabledSearchReset(true, now), { alertSince: now, alertCursorAt:null, alertCursorId:null, alertLastCheckedAt:null });
  assert.equal(enabledSearchReset(false,now).alertSince,null);
  assert.deepEqual(inboxWhere("one"), { userId:"one", jobListing:{ ownerUserId:null,isFlagged:false } });
});
test("alert monitoring limits inactive backlog to seven days", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const where=searchAlertWhere({}, "one", [], new Date("2026-01-01"),null,null,now);
  assert.equal(where.AND.find(x=>x.discoveredAt).discoveredAt.gte.toISOString(),"2026-11-24T00:00:00.000Z");
});
test("daily/instant and weekly digest recovery windows are bounded", () => {
  const now=new Date("2026-12-01T09:00:00Z");
  assert.equal(digestFloor("instant",now).toISOString(),"2026-11-30T09:00:00.000Z");
  assert.equal(digestFloor("weekly",now).toISOString(),"2026-11-24T09:00:00.000Z");
});
