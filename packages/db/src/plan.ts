// Plan tiers, shared by the web app and the worker.
//
// - paid: an ACTIVE subscription, or a TRIALING one whose trial has not ended.
//   Unlimited job matching.
// - free: everyone else — no subscription, an expired trial, PAST_DUE,
//   CANCELLED or INCOMPLETE. Job matching continues, capped per rolling week.
//   Subscribers whose plan lapses drop back to free instead of losing access.

export type PlanTier = "paid" | "free";

export const FREE_WEEKLY_MATCH_LIMIT = Math.max(0, Number(process.env.FREE_WEEKLY_MATCH_LIMIT ?? 25));

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export interface SubscriptionState {
  status: string;
  trialEnd: Date | null;
}

export function planTier(subscription: SubscriptionState | null | undefined, now: Date = new Date()): PlanTier {
  if (!subscription) return "free";
  if (subscription.status === "ACTIVE") return "paid";
  if (subscription.status === "TRIALING") {
    return !subscription.trialEnd || subscription.trialEnd > now ? "paid" : "free";
  }
  return "free";
}

/** Start of the rolling seven-day window used for the free-tier cap. */
export function freeTierWindowStart(now: Date = new Date()): Date {
  return new Date(now.getTime() - WEEK_MS);
}

/** Administrators have unlimited matching without a paid subscription. */
export function hasUnlimitedMatching(subscription: SubscriptionState | null | undefined, role: string | null | undefined, now: Date = new Date()): boolean {
  return role === "ADMIN" || planTier(subscription, now) === "paid";
}
