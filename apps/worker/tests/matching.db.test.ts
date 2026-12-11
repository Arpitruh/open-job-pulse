// Integration test: needs TEST_DATABASE_URL pointing at a migrated database
// with pgvector. Uses the real local MiniLM model, downloaded on first run
// (~23 MB) into MODEL_CACHE_DIR. Skipped without TEST_DATABASE_URL.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url; // before @ojp/db creates its client

describe("embeddings and matching (database)", { skip: !url && "TEST_DATABASE_URL not set", timeout: 300_000 }, () => {
  let db: typeof import("@ojp/db").db;
  let embeddings: typeof import("../src/embeddings");
  let similarity: typeof import("@ojp/ai");
  let scoring: typeof import("@ojp/ai");

  const tag = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const ids = { engineer: "", nurse: "", empty: "", backend: "", nursing: "" };

  const profileSelect = {
    userId: true, minimumSalary: true, preferredMode: true, excludedTerms: true,
    targetTitles: true, parsedSkills: true, embeddingEngine: true,
  } as const;
  const listingSelect = {
    id: true, jobTitle: true, companyName: true, descriptionRaw: true, workMode: true, baseSalaryMax: true,
  } as const;

  before(async () => {
    ({ db } = await import("@ojp/db"));
    embeddings = await import("../src/embeddings");
    similarity = await import("@ojp/ai");
    scoring = similarity;

    const user = (name: string, profile: Record<string, unknown>) =>
      db.user.create({ data: { email: `${name}-${tag}@example.test`, profile: { create: { fullName: name, ...profile } } } });
    const listing = (jobTitle: string, descriptionRaw: string, n: number) =>
      db.jobListing.create({
        data: {
          contentHash: `test-${tag}-${n}`, jobTitle, companyName: "Test Co", descriptionRaw, locationRaw: "Remote",
          applyUrl: `https://example.test/${tag}/${n}`, sourcePortal: "test", workMode: "REMOTE",
        },
      });

    ids.engineer = (await user("engineer", {
      headline: "Senior backend engineer",
      targetTitles: ["*backend*"],
      parsedSkills: ["typescript", "node.js", "postgresql", "kubernetes"],
      rawResumeText: "Built Node.js and TypeScript microservices on PostgreSQL and Kubernetes. Led API design.",
    })).id;
    ids.nurse = (await user("nurse", {
      headline: "Registered nurse",
      rawResumeText: "Registered nurse with 6 years in pediatric intensive care and medication administration.",
    })).id;
    ids.empty = (await user("empty", {})).id;
    ids.backend = (await listing("Backend Engineer",
      "Design and run Node.js services in TypeScript on Postgres and Kubernetes for our platform team.", 1)).id;
    ids.nursing = (await listing("Pediatric ICU Nurse",
      "Care for critically ill children. Patient assessment, medication administration, night shifts.", 2)).id;
  });

  after(async () => {
    if (!db) return;
    await db.jobListing.deleteMany({ where: { id: { in: [ids.backend, ids.nursing].filter(Boolean) } } });
    await db.user.deleteMany({ where: { id: { in: [ids.engineer, ids.nurse, ids.empty].filter(Boolean) } } });
    await db.$disconnect();
  });

  test("listings and profiles are embedded; empty profiles get no vector", async () => {
    assert.equal(await embeddings.ensureListingVector(ids.backend), true);
    assert.equal(await embeddings.ensureListingVector(ids.nursing), true);
    assert.equal(await embeddings.ensureListingVector(ids.backend), true, "idempotent");
    assert.equal(await embeddings.refreshProfileVector(ids.engineer), true);
    assert.equal(await embeddings.refreshProfileVector(ids.nurse), true);
    assert.equal(await embeddings.refreshProfileVector(ids.empty), false);
  });

  test("one query returns similarities for every profile with a vector", async () => {
    const forBackend = await similarity.similaritiesForListing(ids.backend);
    assert.ok(forBackend.has(ids.engineer) && forBackend.has(ids.nurse));
    assert.ok(!forBackend.has(ids.empty), "no vector -> absent -> keyword fallback");
    assert.ok(forBackend.get(ids.engineer)! > forBackend.get(ids.nurse)!);

    const forEngineer = await similarity.similaritiesForProfile(ids.engineer, [ids.backend, ids.nursing]);
    assert.equal(forEngineer.size, 2);
    assert.ok(Math.abs(forEngineer.get(ids.backend)! - forBackend.get(ids.engineer)!) < 1e-6);
  });

  test("profiles are never compared across embedding engines", async () => {
    await db.userProfile.update({ where: { userId: ids.nurse }, data: { embeddingEngine: "OPENAI_SMALL" } });
    try {
      assert.ok(!(await similarity.similaritiesForListing(ids.backend)).has(ids.nurse));
    } finally {
      await db.userProfile.update({ where: { userId: ids.nurse }, data: { embeddingEngine: "LOCAL_MINILM" } });
    }
  });

  test("related roles match and unrelated roles do not", async () => {
    const profile = (userId: string) => db.userProfile.findUniqueOrThrow({ where: { userId }, select: profileSelect });
    const listing = (id: string) => db.jobListing.findUniqueOrThrow({ where: { id }, select: listingSelect });
    const [engineer, nurse] = [await profile(ids.engineer), await profile(ids.nurse)];
    const [backend, nursing] = [await listing(ids.backend), await listing(ids.nursing)];
    const simBackend = await similarity.similaritiesForListing(ids.backend);
    const simNursing = await similarity.similaritiesForListing(ids.nursing);

    assert.ok(scoring.scoreListing(backend, engineer, simBackend.get(ids.engineer) ?? null));
    assert.ok(scoring.scoreListing(nursing, nurse, simNursing.get(ids.nurse) ?? null));
    assert.equal(scoring.scoreListing(nursing, engineer, simNursing.get(ids.engineer) ?? null), null);
    assert.equal(scoring.scoreListing(backend, nurse, simBackend.get(ids.nurse) ?? null), null);
  });
});
