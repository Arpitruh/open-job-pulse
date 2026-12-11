// Integration test: the discovery migration's backfill SQL must agree with
// the TypeScript inference used by scrapers. Needs TEST_DATABASE_URL.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

const TITLES = [
  "Staff Engineer", "Engineering Manager", "Senior Backend Engineer", "Sr. Data Scientist", "Junior Developer",
  "Software Engineer I", "Software Engineer II", "Software Engineer", "Backend Contractor (6 months)",
  "Summer Internship 2027", "Part-time Support Agent", "Freelance Designer", "Seasonal Warehouse Associate",
  "Permanent Full-time Analyst", "Associate Product Manager",
];

describe("discovery backfill SQL (database)", { skip: !url && "TEST_DATABASE_URL not set" }, () => {
  let db: typeof import("../src/index").db;
  let meta: typeof import("../../ai/src/job-metadata");
  const tag = `bf-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  before(async () => {
    ({ db } = await import("../src/index"));
    meta = await import("../../ai/src/job-metadata");
    for (const [i, jobTitle] of TITLES.entries()) {
      await db.jobListing.create({
        data: {
          contentHash: `${tag}-${i}`, companyName: `  Acme   ${tag} `, jobTitle, locationRaw: "Remote",
          applyUrl: `https://example.test/${tag}/${i}`, sourcePortal: "test", descriptionRaw: "x",
          discoveredAt: new Date("2026-11-01T00:00:00Z"),
        },
      });
    }
  });

  after(async () => {
    await db?.jobListing.deleteMany({ where: { contentHash: { startsWith: tag } } });
    await db?.$disconnect();
  });

  test("backfill matches companyKey, inferExperienceLevel and inferEmploymentType", async () => {
    const sql = readFileSync(join(__dirname, "../prisma/migrations/20261211150000_discovery/migration.sql"), "utf8");
    const update = sql.slice(sql.indexOf('UPDATE "job_listings"'));
    // Re-run the backfill, scoped to this test's rows.
    await db.$executeRawUnsafe(update.trim().replace(/;\s*$/, "") + ` WHERE "contentHash" LIKE '${tag}-%'`);
    const rows = await db.jobListing.findMany({
      where: { contentHash: { startsWith: tag } },
      select: { jobTitle: true, companyName: true, companyKey: true, experienceLevel: true, employmentType: true, lastSeenAt: true, discoveredAt: true },
    });
    assert.equal(rows.length, TITLES.length);
    for (const r of rows) {
      assert.equal(r.companyKey, meta.companyKey(r.companyName), `companyKey for ${r.companyName}`);
      assert.equal(r.experienceLevel, meta.inferExperienceLevel(r.jobTitle), `experience for "${r.jobTitle}"`);
      assert.equal(r.employmentType, meta.inferEmploymentType(r.jobTitle), `employment for "${r.jobTitle}"`);
      assert.equal(r.lastSeenAt.getTime(), r.discoveredAt.getTime());
    }
  });
});
