import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { freeTierWindowStart, planTier, hasUnlimitedMatching } from "../src/plan";

const now = new Date("2026-12-11T12:00:00Z");
const future = new Date("2026-12-20T00:00:00Z");
const past = new Date("2026-12-01T00:00:00Z");

describe("planTier", () => {
  test("no subscription is the free tier", () => {
    assert.equal(planTier(null, now), "free");
    assert.equal(planTier(undefined, now), "free");
  });

  test("active subscriptions are paid", () => {
    assert.equal(planTier({ status: "ACTIVE", trialEnd: null }, now), "paid");
    assert.equal(planTier({ status: "ACTIVE", trialEnd: past }, now), "paid");
  });

  test("trials are paid until the trial ends, then free", () => {
    assert.equal(planTier({ status: "TRIALING", trialEnd: future }, now), "paid");
    assert.equal(planTier({ status: "TRIALING", trialEnd: null }, now), "paid");
    assert.equal(planTier({ status: "TRIALING", trialEnd: past }, now), "free");
  });

  test("lapsed subscriptions fall back to free instead of losing access", () => {
    for (const status of ["PAST_DUE", "CANCELLED", "INCOMPLETE"]) {
      assert.equal(planTier({ status, trialEnd: null }, now), "free", status);
    }
  });
});

describe("freeTierWindowStart", () => {
  test("is exactly seven days earlier", () => {
    assert.equal(freeTierWindowStart(now).toISOString(), "2026-12-04T12:00:00.000Z");
  });
});

describe("admin matching entitlement", () => {
  test("admins have unlimited matching regardless of payment status", () => {
    for (const subscription of [null, { status: "PAST_DUE", trialEnd: null }, { status: "TRIALING", trialEnd: past }]) {
      assert.equal(hasUnlimitedMatching(subscription, "ADMIN", now), true);
      assert.equal(hasUnlimitedMatching(subscription, "USER", now), false);
    }
    assert.equal(hasUnlimitedMatching({ status: "ACTIVE", trialEnd: null }, "USER", now), true);
  });
});
