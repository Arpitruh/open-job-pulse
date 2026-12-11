import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { scoreListing, type Listing, type Profile } from "../src/matching/scoring";

const listing: Listing = {
  id: "l1",
  jobTitle: "Backend Engineer",
  companyName: "Acme",
  descriptionRaw: "Node.js and TypeScript services on Postgres. Kubernetes. Internal tools for the platform team.",
  workMode: "REMOTE",
  baseSalaryMax: 150_000,
};

const profile: Profile = {
  userId: "u1",
  minimumSalary: null,
  preferredMode: "REMOTE",
  excludedTerms: [],
  targetTitles: [],
  parsedSkills: ["typescript", "node.js", "postgresql", "kubernetes"],
  embeddingEngine: "LOCAL_MINILM",
};

describe("hard filters", () => {
  test("salary below the profile minimum rejects the listing", () => {
    assert.equal(scoreListing(listing, { ...profile, minimumSalary: 200_000 }, 0.9), null);
  });

  test("on-site roles are rejected for remote-only profiles", () => {
    assert.equal(scoreListing({ ...listing, workMode: "ON_SITE" }, profile, 0.9), null);
    assert.ok(scoreListing({ ...listing, workMode: "ON_SITE" }, { ...profile, preferredMode: "HYBRID" }, 0.9));
  });

  test("excluded terms reject whole-word mentions only", () => {
    assert.equal(scoreListing(listing, { ...profile, excludedTerms: ["kubernetes"] }, 0.9), null);
    assert.ok(scoreListing(listing, { ...profile, excludedTerms: ["intern"] }, 0.9), "'internal' is not 'intern'");
  });
});

describe("semantic scoring", () => {
  test("uses the similarity when one is given", () => {
    const result = scoreListing(listing, profile, 0.6);
    assert.ok(result);
    assert.equal(result.scoreBreakdown.method, "semantic");
    assert.equal(result.similarityScore, 0.6);
  });

  test("rejects scores below the semantic minimum (0.3)", () => {
    assert.equal(scoreListing(listing, profile, 0.25), null);
  });

  test("target titles add 0.2 when matched and subtract 0.1 when not", () => {
    const hit = scoreListing(listing, { ...profile, targetTitles: ["*backend*"] }, 0.5);
    const miss = scoreListing(listing, { ...profile, targetTitles: ["*designer*"] }, 0.5);
    assert.ok(hit && miss);
    assert.ok(Math.abs(hit.similarityScore - 0.7) < 1e-9);
    assert.ok(Math.abs(miss.similarityScore - 0.4) < 1e-9);
    assert.ok(hit.scoreBreakdown.matched.includes("*backend*"));
  });

  test("scores are clamped to 1", () => {
    const result = scoreListing(listing, { ...profile, targetTitles: ["*backend*"] }, 0.95);
    assert.equal(result?.similarityScore, 1);
  });
});

describe("keyword fallback (no vectors)", () => {
  test("scores the share of profile skills the listing mentions", () => {
    const result = scoreListing(listing, { ...profile, parsedSkills: ["typescript", "node.js", "react", "go"] }, null);
    assert.ok(result);
    assert.equal(result.scoreBreakdown.method, "keyword");
    assert.equal(result.similarityScore, 0.5);
    assert.deepEqual(result.scoreBreakdown.matched, ["typescript", "node.js"]);
  });

  test("never invents a match for a profile with no skills or titles", () => {
    assert.equal(scoreListing(listing, { ...profile, parsedSkills: [] }, null), null);
  });

  test("rejects keyword scores below 0.15", () => {
    const skills = ["typescript", "react", "vue", "angular", "svelte", "django", "kafka", "go"];
    assert.equal(scoreListing(listing, { ...profile, parsedSkills: skills }, null), null);
  });
});
