/** Exercise the exact tracker database operations against real QA listings.
 * Synthetic test records exist only inside a deliberately rolled-back transaction.
 * No credential, email, notification, payment, or production DB access. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { changeTrackerStatus, changeTrackerNotes, trackerWhere } from "../apps/web/lib/tracker";
import { readFilters, discoveryWhere } from "../apps/web/lib/discovery-filters";

async function main() {
  const dbHost = process.env.OJP_QA_DB_HOST;
  if (process.env.OJP_QA_TRACKER_SMOKE !== "1" ||
      process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "phase3/worker-operations" ||
      process.env.QUEUE_PREFIX !== "ojp-phase3-qa" || !dbHost ||
      new URL(process.env.DATABASE_URL || "").hostname !== dbHost ||
      new URL(process.env.DIRECT_URL || "").hostname !== dbHost) throw new Error("QA tracker guard rejected environment");
  const { db } = await import("@ojp/db");
  const id = randomUUID();
  const email = `tracker-qa-${id}@example.test`;
  const rollback = new Error("QA tracker rollback");
  try {
    const publicCount = await db.jobListing.count({ where: { ownerUserId: null } });
    assert.ok(publicCount > 0, "Expected actual QA listings");
    try {
      await db.$transaction(async tx => {
        const [owner, other, workspace, listing] = await Promise.all([
          tx.user.create({ data: { email } }),
          tx.user.create({ data: { email: `other-${email}` } }),
          tx.workspace.create({ data: { name: "Rolled back tracker check", slug: `tracker-qa-${id}` } }),
          tx.jobListing.findFirstOrThrow({ where: { ownerUserId: null, isFlagged: false, lastSeenAt: { gte: new Date(Date.now() - 30*86400000) } } }),
        ]);
        const match = await tx.jobMatch.create({ data: { userId: owner.id, workspaceId: workspace.id, jobListingId: listing.id, similarityScore: 0, scoreBreakdown: { unscored: true } } });
        const viewerScope = (userId: string, tracker: string) => ({ id: listing.id, ...discoveryWhere(readFilters({ tracker, stale: "1" }), userId, []) });
        assert.equal(await tx.jobListing.count({ where: viewerScope(owner.id, "tracked") }), 1);
        assert.equal(await tx.jobListing.count({ where: viewerScope(other.id, "untracked") }), 1);
        assert.equal(await changeTrackerStatus(tx, other.id, match.id, "APPLIED"), null);
        const applied = await changeTrackerStatus(tx, owner.id, match.id, "APPLIED");
        assert.equal(applied?.match.status, "APPLIED");
        assert.ok(applied?.match.appliedAt);
        assert.equal(applied?.match.activityLog.length, 1);
        const repeated = await changeTrackerStatus(tx, owner.id, match.id, "APPLIED");
        assert.equal(repeated?.changed, false);
        assert.equal(repeated?.match.activityLog.length, 1);
        const interviewing = await changeTrackerStatus(tx, owner.id, match.id, "INTERVIEWING");
        assert.equal(interviewing?.match.appliedAt?.getTime(), applied.match.appliedAt.getTime());
        assert.equal(await tx.jobListing.count({ where: viewerScope(owner.id, "INTERVIEWING") }), 1);
        assert.equal(await changeTrackerNotes(tx, other.id, match.id, "not authorized"), null);
        const note = await changeTrackerNotes(tx, owner.id, match.id, "QA transaction note");
        assert.equal(note?.notes, "QA transaction note");
        assert.equal(note?.activityLog.length, 3);
        const sameNote = await changeTrackerNotes(tx, owner.id, match.id, "QA transaction note");
        assert.equal(sameNote?.activityLog.length, 3);
        assert.equal(await tx.jobMatch.count({ where: { ...trackerWhere(other.id), id: match.id } }), 0);
        throw rollback;
      }, { timeout: 35000, maxWait: 5000 });
      assert.fail("Rollback expected");
    } catch (error) { if (error !== rollback) throw error; }
    assert.equal(await db.user.count({ where: { email: { in: [email, `other-${email}`] } } }), 0);
    assert.equal(await db.workspace.count({ where: { slug: `tracker-qa-${id}` } }), 0);
    assert.equal(await db.jobListing.count({ where: { ownerUserId: null } }), publicCount);
    console.log("[QA Tracker] PASS", JSON.stringify({ realListings: publicCount, ownerIsolation: true, trackerFilters: true, statusAndActivity: true, idempotent: true, notes: true, firstAppliedPreserved: true, testRecordsRolledBack: true }));
  } finally { await db.$disconnect(); }
}

void main().catch(error => {
  console.error("[QA Tracker] Failed:", error instanceof Error ? error.name : "Unknown");
  process.exitCode = 1;
});
