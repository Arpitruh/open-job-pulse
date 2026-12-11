import { db, scraperAccess } from "@ojp/db";

export async function loadScraperAccess(userId: string) {
  const account = await db.user.findUnique({
    where: { id: userId },
    select: { role: true, createdAt: true, subscription: { select: { status: true, trialEnd: true } } },
  });
  return scraperAccess(account?.role, account?.subscription, account?.createdAt);
}
