const { test } = require("node:test");
const assert = require("node:assert/strict");
const { latestScheduledSlot } = require("../src/lib/schedule-slots.ts");
const { workerHealthKeys, parseBatchReport } = require("@ojp/queue/src/worker-health");

test("interval scheduling finds the most recent UTC slot without replaying missed slots", () => {
  const now = new Date("2026-12-01T11:17:04.000Z");
  assert.equal(latestScheduledSlot("0 */4 * * *", now).toISOString(), "2026-12-01T08:00:00.000Z");
  assert.equal(latestScheduledSlot("0 */12 * * *", now).toISOString(), "2026-12-01T00:00:00.000Z");
});
test("daily source deadlines are UTC and safely catch up across midnight", () => {
  assert.equal(latestScheduledSlot("0 8 * * *", new Date("2026-12-01T03:00:00Z")).toISOString(), "2026-11-30T08:00:00.000Z");
  assert.equal(latestScheduledSlot("0 8 * * *", new Date("2026-12-01T08:00:00Z")).toISOString(), "2026-12-01T08:00:00.000Z");
  assert.equal(latestScheduledSlot("*/1 * * * *", new Date()), null);
  assert.equal(latestScheduledSlot("0 0 * * *", new Date("bad")), null);
});
test("preview health and batch leases never alias production health keys", () => {
  assert.equal(workerHealthKeys("bull").heartbeat, "ojp:worker:heartbeat");
  assert.notEqual(workerHealthKeys("ojp-phase3-qa").heartbeat, workerHealthKeys("bull").heartbeat);
  assert.notEqual(workerHealthKeys("ojp-phase3-qa").batchHeartbeat, workerHealthKeys("ojp-phase3-qa").heartbeat);
  assert.notEqual(workerHealthKeys("ojp-phase3-qa").lease, workerHealthKeys("bull").lease);
});
test("invalid or incomplete batch report is not displayed as a healthy run", () => {
  assert.equal(parseBatchReport("not JSON"), null);
  assert.equal(parseBatchReport(JSON.stringify({ status: "success" })), null);
  const report = { status: "drained", startedAt: "2026-12-01T08:00:00Z", finishedAt: "2026-12-01T08:01:00Z", scheduled: 2, completed: 8, failed: 0, remaining: 0 };
  assert.deepEqual(parseBatchReport(JSON.stringify(report)), report);
});

test("queue operations are bounded even when infrastructure never responds", async () => {
  const { withinTime } = require("../src/lib/within-time.ts");
  assert.equal(await withinTime(Promise.resolve(42), 100, "timeout"), 42);
  await assert.rejects(withinTime(new Promise(() => {}), 5, "queue timeout"), /queue timeout/);
});
