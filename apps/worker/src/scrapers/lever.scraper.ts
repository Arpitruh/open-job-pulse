import { BaseScraper, type RawJobListing, type ScraperConfig } from "./base.scraper";
import { htmlToText, titleCase, toValidDate } from "./text.utils";

interface LeverPosting {
  id: string;
  text: string; // job title
  categories?: {
    location?: string;
    allLocations?: string[];
    team?: string;
    commitment?: string;
  };
  country?: string;
  workplaceType?: "remote" | "hybrid" | "onsite" | "unspecified" | string;
  description?: string;
  descriptionPlain?: string;
  lists?: Array<{ text: string; content: string }>;
  additional?: string;
  additionalPlain?: string;
  hostedUrl: string;
  applyUrl?: string;
  createdAt?: number;
  salaryRange?: {
    min?: number;
    max?: number;
    currency?: string;
    interval?: string;
  };
}

const PAGE_SIZE = 100;
const MAX_PAGES = 20;

export class LeverScraper extends BaseScraper {
  constructor(config: ScraperConfig) {
    super(config, "Lever");
  }

  async fetch(): Promise<RawJobListing[]> {
    // Lever public Postings API (EU-hosted boards use api.eu.lever.co):
    // https://api.lever.co/v0/postings/{company}?mode=json&skip=0&limit=100
    const company = this.extractCompanySlug(this.config.sourceUrl);
    const host = new URL(this.config.sourceUrl).hostname.includes(".eu.lever.co") ? "api.eu.lever.co" : "api.lever.co";
    const postings: LeverPosting[] = [];

    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await this.request<LeverPosting[]>({
        url: `https://${host}/v0/postings/${encodeURIComponent(company)}`,
        params: { mode: "json", skip: page * PAGE_SIZE, limit: PAGE_SIZE },
      });
      const batch = Array.isArray(res.data) ? res.data : [];
      postings.push(...batch);
      if (batch.length < PAGE_SIZE) break;
    }

    return postings.map((job) => this.normalize(job));
  }

  normalize(job: LeverPosting): RawJobListing {
    const locations = job.categories?.allLocations?.length
      ? job.categories.allLocations
      : [job.categories?.location].filter((l): l is string => Boolean(l));
    const locationText = locations.join("; ");

    // Build full description from all sections
    const descParts = [
      job.descriptionPlain ?? htmlToText(job.description),
      ...(job.lists ?? []).map((l) => `${l.text}:\n${htmlToText(l.content)}`),
      job.additionalPlain ?? htmlToText(job.additional),
    ].filter(Boolean);
    const description = descParts.join("\n\n");

    // Lever's structured salary only when it is yearly; otherwise parse the text.
    const interval = job.salaryRange?.interval?.toLowerCase() ?? "";
    const structured =
      job.salaryRange?.min && job.salaryRange.currency && (interval.includes("year") || interval.includes("annual"))
        ? job.salaryRange
        : undefined;
    const parsed = structured ? undefined : this.parseSalary(description);

    return {
      externalId: `lever-${job.id}`,
      companyName: this.config.label || titleCase(this.extractCompanySlug(this.config.sourceUrl)),
      jobTitle: job.text,
      locationRaw: locationText,
      employmentHint: job.categories?.commitment,
      workMode: this.detectWorkMode(
        `${locationText} ${job.categories?.commitment ?? ""}`,
        description,
        job.workplaceType === "unspecified" ? undefined : job.workplaceType
      ),
      baseSalaryMin: structured?.min ?? parsed?.min,
      baseSalaryMax: structured?.max ?? parsed?.max,
      currency: structured?.currency ?? parsed?.currency,
      applyUrl: job.hostedUrl,
      descriptionRaw: description,
      postedAt: toValidDate(job.createdAt),
    };
  }

  private extractCompanySlug(url: string): string {
    // Handles https://jobs.lever.co/company, https://jobs.eu.lever.co/company
    // and https://api.lever.co/v0/postings/company (previously parsed as "v0").
    const api = url.match(/lever\.co\/v0\/postings\/([^/?#]+)/);
    if (api?.[1]) return api[1];
    const match = url.match(/lever\.co\/([^/?#]+)/);
    return match?.[1] ?? url.trim();
  }
}
