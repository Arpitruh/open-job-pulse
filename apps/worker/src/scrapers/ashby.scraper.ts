import { BaseScraper, type RawJobListing, type ScraperConfig } from "./base.scraper";
import { htmlToText, titleCase, toValidDate } from "./text.utils";

type Address = { addressLocality?: string; addressRegion?: string; addressCountry?: string };
type Component = { compensationType?: string; interval?: string; currencyCode?: string | null; minValue?: number | null; maxValue?: number | null };
export type AshbyPosting = {
  title: string; location?: string; secondaryLocations?: { location?: string; address?: Address }[];
  address?: { postalAddress?: Address }; workplaceType?: string; isRemote?: boolean; isListed?: boolean;
  descriptionPlain?: string; descriptionHtml?: string; publishedAt?: string; employmentType?: string;
  jobUrl: string; applyUrl?: string;
  compensation?: { summaryComponents?: Component[] };
};

export function ashbyBoardId(source: string): string {
  const url = new URL(source);
  const parts = url.pathname.split("/").filter(Boolean);
  const slug = url.hostname === "api.ashbyhq.com" && parts[0] === "posting-api" && parts[1] === "job-board" ? parts[2] : url.hostname === "jobs.ashbyhq.com" ? parts[0] : null;
  if (!slug || !/^[\w-]{1,100}$/.test(slug)) throw new Error("Use an Ashby job board URL, e.g. https://jobs.ashbyhq.com/Ashby");
  return slug;
}

export class AshbyScraper extends BaseScraper {
  constructor(config: ScraperConfig) { super(config, "Ashby"); }
  async fetch(): Promise<RawJobListing[]> {
    const board = ashbyBoardId(this.config.sourceUrl);
    const res = await this.request<{ jobs?: AshbyPosting[] }>({ url: `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true` });
    if (!Array.isArray(res.data?.jobs)) throw new Error("Ashby response did not contain a jobs array");
    return res.data.jobs.filter(job => job.isListed !== false && job.title && job.jobUrl)
      .map(job => this.normalize(job));
  }
  normalize(job: AshbyPosting): RawJobListing {
    const desc = job.descriptionPlain ?? htmlToText(job.descriptionHtml);
    const address = (a?: Address) => a ? [a.addressLocality, a.addressRegion, a.addressCountry].filter(Boolean).join(", ") : "";
    const loc = [...new Set([job.location, address(job.address?.postalAddress), ...(job.secondaryLocations ?? []).flatMap(s => [s.location, address(s.address)])].filter(Boolean))].join("; ");
    const salary = job.compensation?.summaryComponents?.find(c =>
      c.compensationType === "Salary" && c.interval === "1 YEAR" && c.currencyCode && (c.minValue != null || c.maxValue != null));
    const fallback = this.parseSalary(desc);
    return {
      externalId: job.jobUrl, companyName: titleCase(ashbyBoardId(this.config.sourceUrl)),
      jobTitle: job.title, locationRaw: loc, workMode: this.detectWorkMode(loc, desc, job.workplaceType),
      employmentHint: job.employmentType, descriptionRaw: desc,
      baseSalaryMin: salary ? salary.minValue == null ? undefined : Math.round(salary.minValue) : fallback.min,
      baseSalaryMax: salary ? salary.maxValue == null ? undefined : Math.round(salary.maxValue) : fallback.max,
      currency: salary?.currencyCode ?? fallback.currency,
      applyUrl: job.applyUrl || job.jobUrl, postedAt: toValidDate(job.publishedAt),
    };
  }
}
