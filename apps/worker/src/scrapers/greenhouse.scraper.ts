import { BaseScraper, type RawJobListing, type ScraperConfig } from "./base.scraper";
import { htmlToText, titleCase, toValidDate } from "./text.utils";

interface GreenhouseJob {
  id: number;
  title: string;
  location?: { name?: string };
  offices?: Array<{ name?: string; location?: string | null }>;
  content?: string;
  absolute_url: string;
  updated_at?: string;
  first_published?: string;
  metadata?: Array<{ name: string; value: unknown }> | null;
}

interface GreenhouseResponse {
  jobs: GreenhouseJob[];
}

interface GreenhouseBoard {
  name?: string;
}

export class GreenhouseScraper extends BaseScraper {
  private companyName = "";

  constructor(config: ScraperConfig) {
    super(config, "Greenhouse");
  }

  async fetch(): Promise<RawJobListing[]> {
    // Greenhouse public Job Board API:
    // https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true
    const boardToken = this.extractBoardToken(this.config.sourceUrl);
    const base = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}`;

    // The board endpoint gives the real company name ("Stripe", not "stripe").
    try {
      const board = await this.request<GreenhouseBoard>({ url: base });
      this.companyName = board.data?.name?.trim() || titleCase(boardToken);
    } catch {
      this.companyName = titleCase(boardToken);
    }

    const res = await this.request<GreenhouseResponse>({ url: `${base}/jobs?content=true` });
    return (res.data?.jobs ?? []).map((job) => this.normalize(job));
  }

  normalize(job: GreenhouseJob): RawJobListing {
    const locationText =
      job.location?.name?.trim() ||
      (job.offices ?? []).map((o) => o.location || o.name).filter(Boolean).join("; ");

    // Greenhouse returns entity-escaped HTML; htmlToText decodes it properly.
    const description = htmlToText(job.content);
    const workplaceHint = (job.metadata ?? [])
      .filter((m) => /workplace|remote|location type|work type/i.test(m.name))
      .map((m) => String(m.value ?? ""))
      .join(" ");
    const salary = this.parseSalary(description);

    return {
      externalId: `greenhouse-${job.id}`,
      employmentHint: (job.metadata ?? [])
        .filter((m) => /employment|commitment|time type/i.test(m.name))
        .map((m) => String(m.value ?? ""))
        .join(" "),
      companyName: this.companyName || titleCase(this.extractBoardToken(this.config.sourceUrl)),
      jobTitle: job.title,
      locationRaw: locationText,
      workMode: this.detectWorkMode(locationText, description, workplaceHint),
      baseSalaryMin: salary.min,
      baseSalaryMax: salary.max,
      currency: salary.currency,
      applyUrl: job.absolute_url,
      descriptionRaw: description,
      // first_published is the real posting date; updated_at changes on every edit.
      postedAt: toValidDate(job.first_published) ?? toValidDate(job.updated_at),
    };
  }

  private extractBoardToken(url: string): string {
    // Handles:
    //   https://boards.greenhouse.io/company
    //   https://job-boards.greenhouse.io/company
    //   https://boards.greenhouse.io/embed/job_board?for=company
    //   https://boards-api.greenhouse.io/v1/boards/company/jobs
    try {
      const forParam = new URL(url).searchParams.get("for");
      if (forParam) return forParam;
    } catch {
      // not a URL — fall through and treat the input as a bare token
    }
    const match = url.match(/greenhouse\.io\/(?:v1\/boards\/)?([^/?#]+)/);
    return match?.[1] ?? url.trim();
  }
}
