import type { Prisma, PrismaClient } from "@ojp/db";
import { ALERT_PAGE_SIZE, ALERT_LOOKBACK_DAYS, activePublicListing, searchAlertWhere } from "@ojp/queue/src/alerts";
import { readFilters } from "@ojp/queue/src/discovery-filters";
import { fitProfileSelection, rankCandidates, vectorSimilarities } from "@ojp/queue/src/recommendations";

type Database = PrismaClient | Prisma.TransactionClient;
export async function transaction<T>(db: Database, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return "$transaction" in db ? db.$transaction(fn) : fn(db);
}
const candidateSelection = {
  id: true, discoveredAt: true, jobTitle: true, descriptionRaw: true, locationRaw: true,
  workMode: true, currency: true, baseSalaryMin: true, baseSalaryMax: true,
} satisfies Prisma.JobListingSelect;

// Cursor advances over examined listings, including non-recommended ones.
// Each pass is capped and does not replay jobs discovered before opt-in.
export async function scanSavedSearch(db: Database, searchId: string, now = new Date()) {
  const search = await db.savedSearch.findUnique({ where: { id: searchId } });
  if (!search?.alertSince) return 0;
  const filters = readFilters(search.filters);
  const watches = filters.watch ? await db.companyWatch.findMany({ where: { userId: search.userId }, select: { companyKey: true } }) : [];
  const rows = await db.jobListing.findMany({
    where: searchAlertWhere(search.filters, search.userId, watches.map(w => w.companyKey), search.alertSince,
      search.alertCursorAt, search.alertCursorId, now),
    orderBy: [{ discoveredAt: "asc" }, { id: "asc" }], take: ALERT_PAGE_SIZE, select: candidateSelection,
  });
  let qualified = rows;
  if (filters.sort === "fit") {
    const profile = await db.userProfile.findUnique({ where: { userId: search.userId }, select: fitProfileSelection });
    // Don't consume a cursor until the user actually has profile evidence.
    if (!profile || (!profile.targetTitles.length && !profile.parsedSkills.length)) {
      await db.savedSearch.updateMany({ where: { id: searchId, alertSince: search.alertSince }, data: { alertLastCheckedAt: now } });
      return 0;
    }
    const vectors = await vectorSimilarities(db, search.userId, profile, rows.map(row => row.id));
    qualified = rankCandidates(rows, profile, vectors, true);
  }
  return transaction(db, async tx => {
    const last = rows.at(-1);
    // Compare-and-set the configuration revision and cursor so a concurrent
    // toggle/edit or another worker cannot commit an obsolete scan.
    const claim = await tx.savedSearch.updateMany({
      where: { id: searchId, alertSince: search.alertSince, alertCursorAt: search.alertCursorAt, alertCursorId: search.alertCursorId },
      data: { alertLastCheckedAt: now, ...(last ? { alertCursorAt: last.discoveredAt, alertCursorId: last.id } : {}) },
    });
    if (!claim.count || !qualified.length) return 0;
    return (await tx.jobAlert.createMany({ skipDuplicates: true, data: qualified.map(job => ({
      userId: search.userId, jobListingId: job.id, reason: "saved_search", searchName: search.name,
    })) })).count;
  });
}

export async function scanProfileAlerts(db: Database, userId: string, now = new Date()) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { profileAlertSince: true, profileAlertCursorAt: true, profileAlertCursorId: true } });
  if (!user?.profileAlertSince) return 0;
  const floor = new Date(Math.max(user.profileAlertSince.getTime(), now.getTime() - ALERT_LOOKBACK_DAYS * 86400000));
  const profile = await db.userProfile.findUnique({ where: { userId }, select: fitProfileSelection });
  if (!profile || (!profile.targetTitles.length && !profile.parsedSkills.length)) {
    await db.user.updateMany({ where: { id: userId, profileAlertSince: user.profileAlertSince }, data: { profileAlertLastCheckedAt: now } });
    return 0;
  }
  const jobs = await db.jobListing.findMany({
    where: { AND: [activePublicListing(now), { discoveredAt: { gte: floor, lte: now } }, { jobAlerts: { none: { userId } } },
      ...(user.profileAlertCursorAt && user.profileAlertCursorId ? [{ OR: [{ discoveredAt: { gt: user.profileAlertCursorAt } }, { discoveredAt: user.profileAlertCursorAt, id: { gt: user.profileAlertCursorId } }] }] : [])] },
    orderBy: [{ discoveredAt: "asc" }, { id: "asc" }], take: ALERT_PAGE_SIZE, select: candidateSelection,
  });
  const vectors = await vectorSimilarities(db, userId, profile, jobs.map(row => row.id));
  const recommended = rankCandidates(jobs, profile, vectors, true).slice(0, ALERT_PAGE_SIZE);
  return transaction(db, async tx => {
    const last = jobs.at(-1);
    const claim = await tx.user.updateMany({ where: { id: userId, profileAlertSince: user.profileAlertSince, profileAlertCursorAt: user.profileAlertCursorAt, profileAlertCursorId: user.profileAlertCursorId },
      data: { profileAlertLastCheckedAt: now, ...(last ? { profileAlertCursorAt: last.discoveredAt, profileAlertCursorId: last.id } : {}) } });
    if (!claim.count || !recommended.length) return 0;
    return (await tx.jobAlert.createMany({ skipDuplicates: true, data: recommended.map(job => ({
      userId, jobListingId: job.id, reason: "profile",
    })) })).count;
  });
}

// Sequential, bounded and oldest-check-first so low-volume scheduled batches
// eventually reach all configured searches/profiles. No external sends.
export async function scanJobAlerts(db: Database, now = new Date(), deadline = Date.now() + 30000) {
  let created = 0, checked = 0, failed = 0;
  const searches = await db.savedSearch.findMany({ where: { alertSince: { not: null } },
    orderBy: [{ alertLastCheckedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }], take: 50, select: { id: true } });
  const users = await db.user.findMany({ where: { profileAlertSince: { not: null } },
    orderBy: [{ profileAlertLastCheckedAt: { sort: "asc", nulls: "first" } }, { id: "asc" }], take: 50, select: { id: true } });
  // Alternate types so large search lists don't starve profile scans.
  for (let i = 0; i < Math.max(searches.length, users.length) && Date.now() < deadline; i++) {
    for (const [item, run] of [[searches[i], scanSavedSearch], [users[i], scanProfileAlerts]] as const) {
      if (!item || Date.now() >= deadline) continue;
      try { created += await run(db, item.id, now); checked++; }
      catch { failed++; console.warn("[Job Alerts] Scan failed; will retry", item.id); }
    }
  }
  return { created, checked, failed };
}
