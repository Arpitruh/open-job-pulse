import { cache } from "react";
import { db } from "@ojp/db";

/** Request-local only; never persist a user's billing or profile data across requests. */
export const getDashboardContext = cache(async (userId: string) => {
  const [subscription, profile] = await Promise.all([
    db.subscription.findUnique({ where: { userId }, select: { status: true, trialEnd: true, plan: { select: { name: true } } } }),
    db.userProfile.findUnique({ where: { userId }, select: { creditBalance: true, fullName: true, parsedSkills: true, targetTitles: true, aiApiKey: true } }),
  ]);
  return { subscription, profile };
});
