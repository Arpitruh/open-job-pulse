import type { Prisma } from "@ojp/db";
import { readFilters, discoveryWhere } from "./discovery-filters";
import { STALE_DAYS } from "./job-metadata";

export const ALERT_PAGE_SIZE = 100;
export const ALERT_LOOKBACK_DAYS = 7;
export function activePublicListing(now: Date): Prisma.JobListingWhereInput {
  return {
    ownerUserId: null, isFlagged: false, lastSeenAt: { gte: new Date(now.getTime() - STALE_DAYS * 86400000) },
    OR: [{ deadlineAt: null }, { deadlineAt: { gt: now } }],
  };
}
export function searchAlertWhere(filters: unknown, userId: string, watched: string[], since: Date,
  cursorAt: Date | null, cursorId: string | null, now = new Date()): Prisma.JobListingWhereInput {
  const floor = new Date(Math.max(since.getTime(), now.getTime() - ALERT_LOOKBACK_DAYS * 86400000));
  return { AND: [
    discoveryWhere({ ...readFilters(filters), stale: "" }, userId, watched, now),
    activePublicListing(now),
    { discoveredAt: { gte: floor, lte: now } },
    ...(cursorAt && cursorId ? [{ OR: [{ discoveredAt: { gt: cursorAt } }, { discoveredAt: cursorAt, id: { gt: cursorId } }] }] : []),
    { jobAlerts: { none: { userId } } },
  ] };
}
export function inboxWhere(userId: string): Prisma.JobAlertWhereInput {
  return { userId, jobListing: { ownerUserId: null, isFlagged: false } };
}
export const enabledSearchReset = (enabled: boolean, now = new Date()) => ({
  alertSince: enabled ? now : null, alertCursorAt: null, alertCursorId: null, alertLastCheckedAt: null,
});
