/** One-time phase 5 QA migration and ranking test. The schema change persists
 * only on the existing QA branch; all synthetic test records roll back. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

async function main() {
  const host = process.env.OJP_QA_DB_HOST;
  const direct = new URL(process.env.DIRECT_URL || "");
  // QA's older direct variable used the pooled hostname too. Derive the
  // same Neon endpoint's verified direct hostname without fetching credentials.
  const expectedDirectHost = host?.replace(/-pooler\./, ".");
  if (process.env.OJP_QA_FIT_SMOKE !== "1" ||
      process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== "phase3/worker-operations" ||
      process.env.QUEUE_PREFIX !== "ojp-phase3-qa" || !host || !expectedDirectHost ||
      ![host, expectedDirectHost].includes(direct.hostname) ||
      new URL(process.env.DATABASE_URL || "").hostname !== host)
    throw new Error("QA fit guard rejected environment");
  direct.hostname = expectedDirectHost;
  direct.searchParams.delete("pgbouncer");
  console.log("[QA Fit] Isolated QA endpoint guard passed; using direct endpoint");
  const { PrismaClient } = await import("@prisma/client");
  const directDb = new PrismaClient({ datasources: { db: { url: direct.href } } });
  // The pre-existing QA clone has no Prisma migration ledger. Apply the exact
  // checked-in additive SQL once on the direct endpoint, not migrate dev/reset.
  try {
    const columns = await directDb.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema='public' AND table_name='user_profiles'
        AND column_name IN ('minimumSalaryCurrency', 'preferredLocations')
    `;
    if (columns.length === 0) {
      const sql = readFileSync("packages/db/prisma/migrations/20261201112000_profile_fit/migration.sql", "utf8");
      await directDb.$executeRawUnsafe(sql);
      console.log("[QA Fit] Additive profile migration applied");
    } else assert.equal(columns.length, 2, "Partial profile migration requires review");
  } finally { await directDb.$disconnect(); }

  const { db } = await import("@ojp/db");
  const { loadDiscoveryResults } = await import("../apps/web/lib/recommendations");
  const { readFilters } = await import("../apps/web/lib/discovery-filters");
  const id = randomUUID();
  const email = `fit-qa-${id}@example.test`;
  const rollback = new Error("Rollback QA sample");
  try {
    const publicCount = await db.jobListing.count({ where: { ownerUserId: null } });
    assert.ok(publicCount > 0);
    let report: object | undefined;
    try {
      await db.$transaction(async tx => {
        const [seed] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM job_listings
          WHERE "ownerUserId" IS NULL AND NOT "isFlagged" AND "listingVector384" IS NOT NULL
            AND length("jobTitle") <= 100 AND "lastSeenAt" >= now() - interval '30 days'
            AND ("deadlineAt" IS NULL OR "deadlineAt" > now()) LIMIT 1`;
        assert.ok(seed, "Expected one actual QA listing vector");
        const listing = await tx.jobListing.findUniqueOrThrow({ where: { id: seed.id } });
        const [owner, other] = await Promise.all([
          tx.user.create({ data: { email } }),
          tx.user.create({ data: { email: `other-${email}` } }),
        ]);
        await tx.userProfile.create({ data: {
          userId: owner.id, fullName: "Rolled back recommendation test", targetTitles: [listing.jobTitle, "*Frontend*", "*Software Engineer*"],
          parsedSkills: [], preferredMode: listing.workMode, preferredLocations: [listing.locationRaw.slice(0, 100)],
          minimumSalaryCurrency: "INR", emailDigest: "none",
        } });
        const privateListing = await tx.jobListing.create({ data: {
          contentHash: `private-qa-${id}`, ownerUserId: other.id, companyName: listing.companyName, companyKey: listing.companyKey,
          jobTitle: listing.jobTitle, descriptionRaw: listing.descriptionRaw, locationRaw: listing.locationRaw,
          workMode: listing.workMode, sourcePortal: "Manual", applyUrl: "https://example.test/qa-private",
        } });
        const filters = readFilters({ sort: "fit", tracker: "untracked", title: listing.jobTitle, company: listing.companyName });
        const full = await loadDiscoveryResults(tx, owner.id, readFilters({ sort: "fit", tracker: "untracked" }), 1, []);
        assert.ok(full.considered > 0 && full.considered <= 400);
        assert.ok(full.count > 0 && full.count <= full.considered);
        assert.ok(!full.jobs.some(j => j.id === privateListing.id));
        const result = await loadDiscoveryResults(tx, owner.id, filters, 1, []);
        const target = result.jobs.find(j => j.id === listing.id);
        assert.ok(target?.fit && target.fit.score !== null && target.fit.score > 0.8);
        assert.equal(target.fit.breakdown.method, "profile");
        assert.equal(result.vectorCount, 0);
        assert.ok(!result.jobs.some(j => j.id === privateListing.id));
        // Use an identical-vector fixture only to validate SQL dimension and
        // user scoping; this is not a generated profile semantic embedding.
        await tx.$executeRaw`UPDATE user_profiles SET "profileVector384" =
          (SELECT "listingVector384" FROM job_listings WHERE id = ${listing.id}) WHERE "userId" = ${owner.id}`;
        const hybrid = await loadDiscoveryResults(tx, owner.id, filters, 1, []);
        const hybridTarget = hybrid.jobs.find(j => j.id === listing.id);
        assert.ok(hybridTarget?.fit?.breakdown.method === "hybrid");
        assert.ok((hybridTarget.fit.breakdown.semanticSimilarity ?? 0) > .99);
        assert.ok(!hybrid.jobs.some(j => j.id === privateListing.id));
        report = { realListings: publicCount, consideredWithoutRedis: full.considered, recommendedWithoutRedis: full.count, profileFit: target.fit.score,
          vectorQueryFixtureVerified: true, privateListingExcluded: true, testRecordsRolledBack: true };
        throw rollback;
      }, { timeout: 50000, maxWait: 5000 });
      assert.fail("Rollback expected");
    } catch (error) { if (error !== rollback) throw error; }
    assert.equal(await db.user.count({ where: { email: { in: [email, `other-${email}`] } } }), 0);
    assert.equal(await db.jobListing.count({ where: { contentHash: `private-qa-${id}` } }), 0);
    assert.equal(await db.jobListing.count({ where: { ownerUserId: null } }), publicCount);
    console.log("[QA Fit] PASS", JSON.stringify(report));
  } finally { await db.$disconnect(); }
}

void main().catch(error => {
  console.error("[QA Fit] Failed:", error instanceof Error ? error.name : "Unknown", error instanceof assert.AssertionError ? error.message : error instanceof Error && error.message === "QA fit guard rejected environment" ? error.message : (typeof error === "object" && error !== null && "code" in error ? error.code : ""));
  process.exitCode = 1;
});
