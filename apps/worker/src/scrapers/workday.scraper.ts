import { db } from "@ojp/db";
import { BaseScraper, type RawJobListing, type ScraperConfig } from "./base.scraper";
import { htmlToText, titleCase, toValidDate } from "./text.utils";
import { errorMessage } from "@ojp/ai";
import { isAxiosError } from "axios";

// Workday career sites ("{tenant}.wd{N}.myworkdayjobs.com/{locale}/{site}") are
// backed by a public JSON API (the "CXS" API the careers page itself calls):
//   POST /wday/cxs/{tenant}/{site}/jobs              → paginated list
//   GET  /wday/cxs/{tenant}/{site}{externalPath}     → one posting with description
//
// Filters: a `q` query param on the source URL becomes the search text, and any
// other query params (e.g. ?locations=…&jobFamilyGroup=…, copied from a filtered
// careers page) are sent as Workday facets. This lets you scrape only relevant
// roles from very large tenants.

interface WorkdayListItem {
  title?: string;
  externalPath?: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
}

interface WorkdayListResponse {
  total?: number;
  jobPostings?: WorkdayListItem[];
}

interface WorkdayDetail {
  jobPostingInfo?: {
    id?: string;
    title?: string;
    jobDescription?: string;
    location?: string;
    additionalLocations?: string[];
    postedOn?: string;
    startDate?: string;
    timeType?: string;
    remoteType?: string;
    jobReqId?: string;
    externalUrl?: string;
  };
  hiringOrganization?: { name?: string };
}

interface WorkdaySite {
  origin: string;
  tenant: string;
  site: string;
  searchText: string;
  facets: Record<string, string[]>;
}

const PAGE_SIZE = 20; // Workday rejects larger page sizes
const MAX_LIST_PAGES = Number(process.env.WORKDAY_MAX_PAGES ?? 25);
const MAX_DETAIL_FETCHES = Number(process.env.WORKDAY_MAX_DETAILS_PER_RUN ?? 100);
const MAX_AGE_DAYS = Number(process.env.SCRAPER_MAX_AGE_DAYS ?? 60);

/** Turn "Posted Today" / "Posted Yesterday" / "Posted 3 Days Ago" / "Posted 30+ Days Ago" into a date. */
export function parseWorkdayPostedOn(text: string | undefined, now = new Date()): Date | undefined {
  if (!text) return undefined;
  const t = text.toLowerCase();
  const day = 86_400_000;
  if (t.includes("today")) return now;
  if (t.includes("yesterday")) return new Date(now.getTime() - day);
  const m = t.match(/(\d+)\+?\s*days?\s*ago/);
  if (m?.[1]) return new Date(now.getTime() - parseInt(m[1], 10) * day);
  return undefined;
}

export class WorkdayScraper extends BaseScraper {
  private site: WorkdaySite;

  constructor(config: ScraperConfig) {
    super(config, "Workday");
    this.site = WorkdayScraper.parseSourceUrl(config.sourceUrl);
  }

  static parseSourceUrl(sourceUrl: string): WorkdaySite {
    const url = new URL(sourceUrl);
    if (!/\.myworkdayjobs\.com$/i.test(url.hostname) && !/\.myworkdaysite\.com$/i.test(url.hostname)) {
      throw new Error(`Not a Workday careers URL: ${sourceUrl}`);
    }
    const tenant = url.hostname.split(".")[0] ?? "";
    const segments = url.pathname.split("/").filter(Boolean);
    // Drop a leading locale segment like "en-US".
    if (segments[0] && /^[a-z]{2}(-[A-Z]{2})?$/.test(segments[0])) segments.shift();
    // Skip a "/wday/cxs/{tenant}/" prefix if someone pasted the API URL.
    if (segments[0] === "wday" && segments[1] === "cxs") segments.splice(0, 3);
    const site = segments[0];
    if (!tenant || !site) {
      throw new Error(`Workday URL must look like https://{tenant}.wd1.myworkdayjobs.com/{site}: ${sourceUrl}`);
    }

    const facets: Record<string, string[]> = {};
    let searchText = "";
    for (const [key, value] of url.searchParams) {
      if (key === "q") searchText = value;
      else (facets[key] ??= []).push(value);
    }
    return { origin: url.origin, tenant, site, searchText, facets };
  }

  private get apiBase(): string {
    return `${this.site.origin}/wday/cxs/${this.site.tenant}/${this.site.site}`;
  }

  /** Public, shareable posting URL (stable, so it doubles as the dedup key). */
  private publicUrl(externalPath: string): string {
    return `${this.site.origin}/${this.site.site}${externalPath}`;
  }

  async fetch(): Promise<RawJobListing[]> {
    const items = await this.fetchList();
    const cutoff = MAX_AGE_DAYS > 0 ? Date.now() - MAX_AGE_DAYS * 86_400_000 : 0;

    // Only fetch details for postings that are recent enough and not stored yet —
    // each detail is a separate request, and this runs every few hours.
    const recent = items.filter((i) => {
      if (!i.externalPath) return false;
      if (/30\+/.test(i.postedOn ?? "") && MAX_AGE_DAYS <= 30) return false;
      const posted = parseWorkdayPostedOn(i.postedOn);
      return !(posted && cutoff && posted.getTime() < cutoff);
    });
    const urls = recent.map((i) => this.publicUrl(i.externalPath!));
    const known = new Set<string>();
    for (let i = 0; i < urls.length; i += 200) {
      const rows = await db.jobListing.findMany({
        where: { applyUrl: { in: urls.slice(i, i + 200) } },
        select: { applyUrl: true },
      });
      rows.forEach((r) => known.add(r.applyUrl));
    }
    const fresh = recent.filter((i) => !known.has(this.publicUrl(i.externalPath!)));
    const toFetch = fresh.slice(0, MAX_DETAIL_FETCHES);
    console.log(
      `[Workday] ${this.site.tenant}/${this.site.site}: ${items.length} listed, ${recent.length} recent, ` +
        `${known.size} already stored, fetching ${toFetch.length} new`
    );

    const listings: RawJobListing[] = [];
    for (const item of toFetch) {
      try {
        const res = await this.request<WorkdayDetail>({
          url: `${this.apiBase}${item.externalPath}`,
          headers: { Accept: "application/json" },
        });
        listings.push(this.normalize({ item, detail: res.data ?? {} }));
      } catch (err) {
        const status = isAxiosError(err) ? err.response?.status : undefined;
        // 404/410: posting closed between list and detail — skip quietly.
        if (status === 404 || status === 410) continue;
        console.warn(`[Workday] Detail fetch failed for ${item.externalPath}: ${status ?? errorMessage(err)}`);
      }
    }
    return listings;
  }

  private async fetchList(): Promise<WorkdayListItem[]> {
    const all: WorkdayListItem[] = [];
    let total = Infinity;
    for (let page = 0; page < MAX_LIST_PAGES && all.length < total; page++) {
      const res = await this.request<WorkdayListResponse>({
        method: "POST",
        url: `${this.apiBase}/jobs`,
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        data: {
          appliedFacets: this.site.facets,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
          searchText: this.site.searchText,
        },
      });
      const postings = res.data?.jobPostings ?? [];
      // Workday only reports `total` reliably on the first page.
      if (page === 0 && typeof res.data?.total === "number") total = res.data.total;
      all.push(...postings);
      if (postings.length < PAGE_SIZE) break;
    }
    return all;
  }

  normalize({ item, detail }: { item: WorkdayListItem; detail: WorkdayDetail }): RawJobListing {
    const info = detail.jobPostingInfo ?? {};
    const description = htmlToText(info.jobDescription);
    const locations = [info.location, ...(info.additionalLocations ?? [])].filter(
      (l): l is string => Boolean(l?.trim())
    );
    const locationText = locations.length ? locations.join("; ") : item.locationsText ?? "";
    const salary = this.parseSalary(description);
    const externalPath = item.externalPath ?? "";

    return {
      externalId: `workday-${this.site.tenant}-${info.jobReqId ?? item.bulletFields?.[0] ?? externalPath}`,
      employmentHint: info.timeType,
      companyName: detail.hiringOrganization?.name?.trim() || titleCase(this.site.tenant),
      jobTitle: info.title ?? item.title ?? "Untitled Position",
      locationRaw: locationText,
      workMode: this.detectWorkMode(locationText, description, info.remoteType),
      baseSalaryMin: salary.min,
      baseSalaryMax: salary.max,
      currency: salary.currency,
      applyUrl: this.publicUrl(externalPath),
      descriptionRaw: description,
      // startDate is the ISO posting date; fall back to the relative "Posted N Days Ago".
      postedAt: toValidDate(info.startDate) ?? parseWorkdayPostedOn(info.postedOn ?? item.postedOn),
    };
  }
}
