import type { Prisma } from "@ojp/db";

export const MATCH_STATUSES = ["DISCOVERED", "APPLIED", "INTERVIEWING", "OFFER_RECEIVED", "REJECTED", "ARCHIVED"] as const;
export type MatchStatus = typeof MATCH_STATUSES[number];
export const STATUS_LABELS: Record<MatchStatus, string> = {
  DISCOVERED: "Discovered", APPLIED: "Applied", INTERVIEWING: "Interviewing",
  OFFER_RECEIVED: "Offer received", REJECTED: "Rejected", ARCHIVED: "Archived",
};

export const matchSnapshot = {
  id: true, status: true, notes: true, appliedAt: true, updatedAt: true,
  activityLog: { orderBy: { createdAt: "desc" }, take: 10 },
} satisfies Prisma.JobMatchSelect;

export const trackerSelection = {
  id: true, status: true, similarityScore: true, scoreBreakdown: true,
  notes: true, appliedAt: true, createdAt: true, updatedAt: true,
  jobListing: { select: {
    companyName: true, jobTitle: true, locationRaw: true, workMode: true, baseSalaryMin: true,
    baseSalaryMax: true, currency: true, applyUrl: true, sourcePortal: true,
    postedAt: true, descriptionRaw: true,
  } },
  activityLog: { orderBy: { createdAt: "desc" }, take: 10 },
  coverLetters: { select: { id: true, tone: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 3 },
} satisfies Prisma.JobMatchSelect;

export function statusMutation(
  current: { status: MatchStatus; appliedAt: Date | null },
  status: MatchStatus, now: Date,
): Prisma.JobMatchUpdateInput | null {
  if (current.status === status) return null;
  return {
    status,
    appliedAt: status === "APPLIED" && !current.appliedAt ? now : current.appliedAt,
    activityLog: { create: { type: "status_change", payload: {
      from: current.status, to: status, changedAt: now.toISOString(),
    } } },
  };
}

export function trackerWhere(userId: string): Prisma.JobMatchWhereInput {
  // Even legacy records cannot expose another person's private import.
  return { userId, jobListing: { OR: [{ ownerUserId: null }, { ownerUserId: userId }] } };
}

export function trackerMatchesQuery(
  match: { id: string; status: MatchStatus; jobListing: { jobTitle: string; companyName: string; locationRaw: string; workMode: string } },
  query: string, mode: string,
): boolean {
  const text = [match.jobListing.jobTitle, match.jobListing.companyName, match.jobListing.locationRaw].join(" ").toLowerCase();
  return (!mode || match.jobListing.workMode === mode) && query.toLowerCase().trim().split(/\s+/).every(term => text.includes(term));
}

export async function changeTrackerStatus(
  database: Prisma.TransactionClient, userId: string, matchId: string, status: MatchStatus, now = new Date(),
) {
  const current = await database.jobMatch.findFirst({
    where: { ...trackerWhere(userId), id: matchId }, select: matchSnapshot,
  });
  if (!current) return null;
  const data = statusMutation(current, status, now);
  if (!data) return { match: current, changed: false };
  const match = await database.jobMatch.update({
    where: { ...trackerWhere(userId), id: matchId, updatedAt: current.updatedAt },
    data, select: matchSnapshot,
  });
  return { match, changed: true };
}

export async function changeTrackerNotes(
  database: Prisma.TransactionClient, userId: string, matchId: string, notes: string,
) {
  const current = await database.jobMatch.findFirst({
    where: { ...trackerWhere(userId), id: matchId }, select: matchSnapshot,
  });
  if (!current || current.notes === notes) return current;
  return database.jobMatch.update({
    where: { ...trackerWhere(userId), id: matchId, updatedAt: current.updatedAt },
    data: { notes, activityLog: { create: { type: "note_added", payload: { updatedAt: new Date().toISOString() } } } },
    select: matchSnapshot,
  });
}
