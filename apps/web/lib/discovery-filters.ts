import { z } from "zod";
import type { Prisma } from "@ojp/db";
import { MATCH_STATUSES } from "./tracker";
import { EMPLOYMENT_TYPES, EXPERIENCE_LEVELS, INDIA_LOCATION_TERMS, STALE_DAYS, companyKey } from "@ojp/queue/src/job-metadata";

import { INDIA_REGIONS, REGION_IDS } from "@ojp/queue/src/location-regions";

export const filterSchema = z.object({
  q: z.string().trim().max(120).catch(""),
  title: z.string().trim().max(100).catch(""),
  tracker: z.enum(["", "tracked", "untracked", ...MATCH_STATUSES]).catch(""),
  location: z.string().trim().max(100).catch(""),
  company: z.string().trim().max(100).catch(""),
  mode: z.enum(["", "REMOTE", "HYBRID", "ON_SITE", "UNKNOWN"]).catch(""),
  region: z.enum(["", ...REGION_IDS]).catch(""),
  type: z.enum(["", ...EMPLOYMENT_TYPES]).catch(""),
  experience: z.enum(["", ...EXPERIENCE_LEVELS]).catch(""),
  source: z.enum(["", "Greenhouse", "Lever", "Workday", "Ashby", "RSS", "Manual"]).catch(""),
  currency: z.enum(["", "INR", "USD", "EUR", "GBP"]).catch(""),
  minLpa: z.coerce.number().min(0).max(1000).catch(0),
  age: z.enum(["", "1", "7", "30"]).catch(""),
  sort: z.enum(["newest", "recent", "salary", "fit"]).catch("newest"),
  india: z.enum(["", "1"]).catch(""),
  watch: z.enum(["", "1"]).catch(""),
  stale: z.enum(["", "1"]).catch(""),
});
export type DiscoveryFilters = z.infer<typeof filterSchema>;
export const defaultFilters = filterSchema.parse({});
export const PAGE_SIZE = 24;

export function readFilters(raw: unknown): DiscoveryFilters {
  const data = filterSchema.safeParse(raw);
  return data.success ? { ...data.data, ...(data.data.minLpa > 0 ? { currency: "INR" as const } : {}) } : defaultFilters;
}
export function filterQuery(filters: DiscoveryFilters, page = 1): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v !== "" && v !== 0 && v !== defaultFilters[k as keyof DiscoveryFilters]) params.set(k, String(v));
  }
  if (page > 1) params.set("page", String(page));
  const suffix = params.toString();
  return suffix ? `?${suffix}` : "";
}

export function visibleListing(userId: string): Prisma.JobListingWhereInput {
  return { isFlagged: false, OR: [{ ownerUserId: null }, { ownerUserId: userId }] };
}

export function discoveryWhere(filters: DiscoveryFilters, userId: string, watchedCompanyKeys: string[], now = new Date()): Prisma.JobListingWhereInput {
  const and: Prisma.JobListingWhereInput[] = [visibleListing(userId)];
  if (!filters.stale) {
    and.push({ OR: [{ ownerUserId: userId }, { lastSeenAt: { gte: new Date(now.getTime() - STALE_DAYS * 86400000) } }] });
    and.push({ OR: [{ deadlineAt: null }, { deadlineAt: { gt: now } }] });
  }
  for (const term of filters.q.split(/\s+/).filter(Boolean).slice(0, 8)) {
    and.push({ OR: ["jobTitle", "companyName", "descriptionRaw"].map(field => ({ [field]: { contains: term, mode: "insensitive" } })) });
  }
  if (filters.title) and.push({ jobTitle: { contains: filters.title, mode: "insensitive" } });
  if (filters.tracker === "untracked") and.push({ matches: { none: { userId } } });
  else if (filters.tracker === "tracked") and.push({ matches: { some: { userId } } });
  else if (filters.tracker) and.push({ matches: { some: { userId, status: filters.tracker } } });
  if (filters.location) and.push({ locationRaw: { contains: filters.location, mode: "insensitive" } });
  if (filters.company) and.push({ companyKey: companyKey(filters.company) });
  if (filters.mode) and.push({ workMode: filters.mode });
  if (filters.type) and.push({ employmentType: filters.type });
  if (filters.experience) and.push({ experienceLevel: filters.experience });
  if (filters.source) and.push({ sourcePortal: filters.source });
  if (filters.region) and.push({ OR: INDIA_REGIONS[filters.region].terms.map(term => ({ locationRaw: { contains: term, mode: "insensitive" } })) });
  if (filters.india || filters.region) {
    // Country token boundaries distinguish India from Indiana/Indianapolis.
    const delimiters = [" ", ",", ";", "/", "-", "(", ")", "|"];
    const country: Prisma.JobListingWhereInput[] = [{ locationRaw: { equals: "India", mode: "insensitive" } }];
    for (const d of delimiters) {
      country.push({ locationRaw: { startsWith: "India" + d, mode: "insensitive" } }, { locationRaw: { endsWith: d + "India", mode: "insensitive" } });
      for (const end of delimiters) country.push({ locationRaw: { contains: d + "India" + end, mode: "insensitive" } });
    }
    if (filters.india) and.push({ OR: [...country, ...[...new Set([...INDIA_LOCATION_TERMS, ...Object.values(INDIA_REGIONS).flatMap(r => r.terms)])].filter(city => city !== "India").map(city => ({ locationRaw: { contains: city, mode: "insensitive" } as const }))] });
    // Unqualified Hyderabad may also refer to Pakistan. Retain explicit India
    // multi-location boards but exclude Pakistan-only results.
    and.push({ OR: [{ NOT: { locationRaw: { contains: "Pakistan", mode: "insensitive" } } }, ...country] });
  }
  if (filters.minLpa > 0) {
    const floor = Math.round(filters.minLpa * 100000);
    and.push({ currency: "INR", OR: [{ baseSalaryMax: { gte: floor } }, { baseSalaryMax: null, baseSalaryMin: { gte: floor } }] });
  } else if (filters.currency) and.push({ currency: filters.currency, OR: [{ baseSalaryMin: { not: null } }, { baseSalaryMax: { not: null } }] });
  // Salary ordering only makes sense within a single disclosed currency.
  if (filters.sort === "salary" && !filters.currency && !filters.minLpa) and.push({ currency: "INR", OR: [{ baseSalaryMin: { not: null } }, { baseSalaryMax: { not: null } }] });
  if (filters.age) {
    const cutoff = new Date(now.getTime() - Number(filters.age) * 86400000);
    and.push({ OR: [{ postedAt: { gte: cutoff } }, { postedAt: null, discoveredAt: { gte: cutoff } }] });
  }
  if (filters.watch) and.push({ companyKey: { in: watchedCompanyKeys } });
  return { AND: and };
}

export function discoveryOrder(filters: DiscoveryFilters): Prisma.JobListingOrderByWithRelationInput[] {
  if (filters.sort === "salary") return [{ baseSalaryMax: { sort: "desc", nulls: "last" } }, { baseSalaryMin: { sort: "desc", nulls: "last" } }, { id: "desc" }];
  if (filters.sort === "recent") return [{ lastSeenAt: "desc" }, { id: "desc" }];
  return [{ discoveredAt: "desc" }, { id: "desc" }];
}

export { salaryLabel } from "@ojp/queue/src/job-metadata";
