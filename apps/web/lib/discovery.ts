import { z } from "zod";
import { allowedScraperPortals, type ScraperAccess, type Prisma, type PrismaClient } from "@ojp/db";
import {
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  INDIA_LOCATION_TERMS,
  INDIA_REGIONS,
  REGION_IDS,
  STALE_DAYS,
  companyKey,
} from "@ojp/ai";

// Discover page: search and filter the shared listing pool. Ported from the
// phase3/worker-operations branch, minus private imports, deadlines and
// saved-search alerts (not part of this port). The "match" sort ranks by the
// scores the matching worker already computed for this user.

const DAY_MS = 86_400_000;
export const PAGE_SIZE = 24;
export const MAX_PAGE = 500;

export const MATCH_STATUSES = ["DISCOVERED", "APPLIED", "INTERVIEWING", "OFFER_RECEIVED", "REJECTED", "ARCHIVED"] as const;
export const SOURCES = ["Greenhouse", "Lever", "Workday", "Ashby", "RSS"] as const;
export const CURRENCIES = ["INR", "USD", "EUR", "GBP"] as const;

export const filterSchema = z.object({
  q: z.string().trim().max(120).catch(""),
  title: z.string().trim().max(100).catch(""),
  tracker: z.enum(["", "tracked", "untracked", ...MATCH_STATUSES]).catch(""),
  location: z.string().trim().max(100).catch(""),
  company: z.string().trim().max(100).catch(""),
  mode: z.enum(["", "REMOTE", "HYBRID", "ON_SITE"]).catch(""),
  region: z.enum(["", ...REGION_IDS]).catch(""),
  type: z.enum(["", ...EMPLOYMENT_TYPES]).catch(""),
  experience: z.enum(["", ...EXPERIENCE_LEVELS]).catch(""),
  source: z.enum(["", ...SOURCES]).catch(""),
  currency: z.enum(["", ...CURRENCIES]).catch(""),
  minLpa: z.coerce.number().min(0).max(1000).catch(0),
  age: z.enum(["", "1", "7", "30"]).catch(""),
  sort: z.enum(["newest", "recent", "salary", "match"]).catch("newest"),
  india: z.enum(["", "1"]).catch(""),
  watch: z.enum(["", "1"]).catch(""),
  stale: z.enum(["", "1"]).catch(""),
});
export type DiscoveryFilters = z.infer<typeof filterSchema>;
export const defaultFilters: DiscoveryFilters = filterSchema.parse({});

/** Parse filters from query params or a saved search; invalid values fall back to defaults. */
export function readFilters(raw: unknown): DiscoveryFilters {
  const parsed = filterSchema.safeParse(raw ?? {});
  if (!parsed.success) return defaultFilters;
  // A rupee target implies INR salaries.
  return parsed.data.minLpa > 0 ? { ...parsed.data, currency: "INR" } : parsed.data;
}

/** Query string for filters (defaults omitted) and page. */
export function filterQuery(filters: DiscoveryFilters, page = 1): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== "" && value !== 0 && value !== defaultFilters[key as keyof DiscoveryFilters]) params.set(key, String(value));
  }
  if (page > 1) params.set("page", String(page));
  const suffix = params.toString();
  return suffix ? `?${suffix}` : "";
}

export function isStale(lastSeenAt: Date, now = Date.now()): boolean {
  return lastSeenAt.getTime() < now - STALE_DAYS * DAY_MS;
}

const ci = (value: string) => ({ contains: value, mode: "insensitive" as const });

// "India" as a whole token, so Indiana/Indianapolis do not match.
function indiaCountryClauses(): Prisma.JobListingWhereInput[] {
  const delimiters = [" ", ",", ";", "/", "-", "(", ")", "|"];
  const clauses: Prisma.JobListingWhereInput[] = [{ locationRaw: { equals: "India", mode: "insensitive" } }];
  for (const d of delimiters) {
    clauses.push(
      { locationRaw: { startsWith: "India" + d, mode: "insensitive" } },
      { locationRaw: { endsWith: d + "India", mode: "insensitive" } }
    );
    for (const end of delimiters) clauses.push({ locationRaw: ci(d + "India" + end) });
  }
  return clauses;
}

export function discoveryWhere(
  filters: DiscoveryFilters,
  userId: string,
  watchedCompanyKeys: string[],
  now = new Date()
): Prisma.JobListingWhereInput {
  const and: Prisma.JobListingWhereInput[] = [{ isFlagged: false }];
  if (!filters.stale) and.push({ lastSeenAt: { gte: new Date(now.getTime() - STALE_DAYS * DAY_MS) } });

  for (const term of filters.q.split(/\s+/).filter(Boolean).slice(0, 8)) {
    and.push({ OR: [{ jobTitle: ci(term) }, { companyName: ci(term) }, { descriptionRaw: ci(term) }] });
  }
  if (filters.title) and.push({ jobTitle: ci(filters.title) });
  if (filters.tracker === "untracked") and.push({ matches: { none: { userId } } });
  else if (filters.tracker === "tracked") and.push({ matches: { some: { userId } } });
  else if (filters.tracker) and.push({ matches: { some: { userId, status: filters.tracker } } });
  if (filters.location) and.push({ locationRaw: ci(filters.location) });
  if (filters.company) and.push({ companyKey: companyKey(filters.company) });
  if (filters.mode) and.push({ workMode: filters.mode });
  if (filters.type) and.push({ employmentType: filters.type });
  if (filters.experience) and.push({ experienceLevel: filters.experience });
  if (filters.source) and.push({ sourcePortal: filters.source });
  if (filters.region) and.push({ OR: INDIA_REGIONS[filters.region].terms.map((term) => ({ locationRaw: ci(term) })) });
  if (filters.india || filters.region) {
    const country = indiaCountryClauses();
    if (filters.india) {
      const cities = [...new Set([...INDIA_LOCATION_TERMS, ...Object.values(INDIA_REGIONS).flatMap((r) => r.terms)])]
        .filter((city) => city !== "India")
        .map((city) => ({ locationRaw: ci(city) }));
      and.push({ OR: [...country, ...cities] });
    }
    // Unqualified Hyderabad can also mean Pakistan; keep explicit India boards.
    and.push({ OR: [{ NOT: { locationRaw: ci("Pakistan") } }, ...country] });
  }
  if (filters.minLpa > 0) {
    const floor = Math.round(filters.minLpa * 100_000);
    and.push({ currency: "INR", OR: [{ baseSalaryMax: { gte: floor } }, { baseSalaryMax: null, baseSalaryMin: { gte: floor } }] });
  } else if (filters.currency) {
    and.push({ currency: filters.currency, OR: [{ baseSalaryMin: { not: null } }, { baseSalaryMax: { not: null } }] });
  }
  // Salary ordering only makes sense within one disclosed currency.
  if (filters.sort === "salary" && !filters.currency && !filters.minLpa) {
    and.push({ currency: "INR", OR: [{ baseSalaryMin: { not: null } }, { baseSalaryMax: { not: null } }] });
  }
  if (filters.age) {
    const cutoff = new Date(now.getTime() - Number(filters.age) * DAY_MS);
    and.push({ OR: [{ postedAt: { gte: cutoff } }, { postedAt: null, discoveredAt: { gte: cutoff } }] });
  }
  if (filters.watch) and.push({ companyKey: { in: watchedCompanyKeys } });
  return { AND: and };
}

export function discoveryOrder(filters: DiscoveryFilters): Prisma.JobListingOrderByWithRelationInput[] {
  if (filters.sort === "salary") {
    return [{ baseSalaryMax: { sort: "desc", nulls: "last" } }, { baseSalaryMin: { sort: "desc", nulls: "last" } }, { id: "desc" }];
  }
  if (filters.sort === "recent") return [{ lastSeenAt: "desc" }, { id: "desc" }];
  return [{ discoveredAt: "desc" }, { id: "desc" }];
}

const listingSelect = (userId: string) =>
  ({
    id: true, jobTitle: true, companyName: true, companyKey: true, descriptionRaw: true,
    locationRaw: true, workMode: true, employmentType: true, experienceLevel: true,
    sourcePortal: true, applyUrl: true, baseSalaryMin: true, baseSalaryMax: true,
    currency: true, lastSeenAt: true, postedAt: true, discoveredAt: true,
    matches: {
      where: { userId },
      take: 1,
      select: { id: true, status: true, similarityScore: true, scoreBreakdown: true },
    },
  }) satisfies Prisma.JobListingSelect;

export type DiscoveryJob = Prisma.JobListingGetPayload<{ select: ReturnType<typeof listingSelect> }>;

type Database = Pick<PrismaClient, "jobListing" | "jobMatch">;

/**
 * One page of results. "match" lists only jobs the matching worker scored for
 * this user, best first; the other sorts browse the whole filtered pool.
 */
export async function loadDiscoveryResults(
  database: Database,
  userId: string,
  filters: DiscoveryFilters,
  page: number,
  watchedCompanyKeys: string[],
  access: ScraperAccess = "free"
): Promise<{ jobs: DiscoveryJob[]; count: number }> {
  const base = discoveryWhere(filters, userId, watchedCompanyKeys);
  const where: Prisma.JobListingWhereInput = access === "admin" ? base : { AND: [base, { sourcePortal: { in: allowedScraperPortals(access) } }] };
  const skip = (page - 1) * PAGE_SIZE;

  if (filters.sort === "match") {
    const matchWhere: Prisma.JobMatchWhereInput = { userId, jobListing: where };
    const [rows, count] = await Promise.all([
      database.jobMatch.findMany({
        where: matchWhere,
        orderBy: [{ similarityScore: "desc" }, { createdAt: "desc" }],
        skip,
        take: PAGE_SIZE,
        select: { jobListing: { select: listingSelect(userId) } },
      }),
      database.jobMatch.count({ where: matchWhere }),
    ]);
    return { jobs: rows.map((r) => r.jobListing), count };
  }

  const [jobs, count] = await Promise.all([
    database.jobListing.findMany({ where, orderBy: discoveryOrder(filters), skip, take: PAGE_SIZE, select: listingSelect(userId) }),
    database.jobListing.count({ where }),
  ]);
  return { jobs, count };
}
