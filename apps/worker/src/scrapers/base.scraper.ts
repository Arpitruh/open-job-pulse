import axios, { type AxiosInstance, type AxiosRequestConfig, type AxiosResponse } from "axios";
import { db } from "@ojp/db";
import { checkRobots } from "./robots.checker";
import crypto from "crypto";
import {
  detectWorkMode,
  parseSalary,
  toValidDate,
  type SalaryRange,
  type WorkMode,
} from "./text.utils";
import { errorMessage, errorCode, companyKey, inferEmploymentType, inferExperienceLevel } from "@ojp/ai";

export const SCRAPER_USER_AGENT = "OpenJobPulse/1.0 (+https://openjobpulse.com/bot)";
/** Product token matched against robots.txt User-agent groups. */
const ROBOTS_AGENT_TOKEN = "OpenJobPulse";

/** Postings older than this (by postedAt) are skipped. Override with SCRAPER_MAX_AGE_DAYS. */
const MAX_AGE_DAYS = Number(process.env.SCRAPER_MAX_AGE_DAYS ?? 60);
const DESCRIPTION_LIMIT = 20_000;
const DB_BATCH = 200;

export interface RawJobListing {
  externalId: string;
  companyName: string;
  jobTitle: string;
  locationRaw: string;
  workMode: WorkMode;
  baseSalaryMin?: number;
  baseSalaryMax?: number;
  currency?: string;
  applyUrl: string;
  descriptionRaw: string;
  postedAt?: Date;
  /** Structured employment hint from the source (e.g. "Full-time"), if any. */
  employmentHint?: string;
}

export interface NormalizedListing extends RawJobListing {
  contentHash: string;
  sourcePortal: string;
}

export interface ScraperConfig {
  id: string;
  label: string;
  sourceUrl: string;
  workspaceId: string;
  requestsPerMin: number;
  delayMs: number;
  maxRetries: number;
}

export interface ScrapeResult {
  ingested: number;
  skipped: number;
  stale: number;
  errors: number;
  listingIds: string[];
}

export abstract class BaseScraper {
  protected config: ScraperConfig;
  protected http: AxiosInstance;
  protected sourcePortal: string;
  private lastRequestAt = 0;

  constructor(config: ScraperConfig, sourcePortal: string) {
    this.config = config;
    this.sourcePortal = sourcePortal;
    this.http = axios.create({
      timeout: 20_000,
      headers: {
        "User-Agent": SCRAPER_USER_AGENT,
        Accept: "application/json, text/html;q=0.9, */*;q=0.8",
      },
    });
  }

  // Abstract methods — implement in each adapter
  abstract fetch(): Promise<RawJobListing[]>;
  // Each adapter declares its own source shape (method parameters are bivariant).
  abstract normalize(raw: unknown): RawJobListing;

  // ── Helpers available to adapters ─────────────────────────────────────────

  /** SHA-256 content hash used for de-duplication. */
  protected computeHash(companyName: string, jobTitle: string, description: string): string {
    const normalized = [
      companyName.toLowerCase().trim(),
      jobTitle.toLowerCase().trim(),
      description.replace(/\s+/g, " ").slice(0, 500).toLowerCase().trim(),
    ].join("|");
    return crypto.createHash("sha256").update(normalized).digest("hex");
  }

  protected detectWorkMode(locationText: string, description = "", hint?: string | null): WorkMode {
    return detectWorkMode(locationText, description, hint);
  }

  protected parseSalary(text: string): SalaryRange {
    return parseSalary(text);
  }

  protected async sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Minimum gap between HTTP requests, from the scraper's requestsPerMin and delayMs. */
  private get minRequestGapMs(): number {
    const perMin = Math.max(1, this.config.requestsPerMin || 10);
    return Math.max(this.config.delayMs || 0, Math.ceil(60_000 / perMin));
  }

  private async throttle(): Promise<void> {
    const wait = this.lastRequestAt + this.minRequestGapMs - Date.now();
    if (wait > 0) await this.sleep(wait);
    this.lastRequestAt = Date.now();
  }

  private parseRetryAfter(value: unknown): number | undefined {
    if (typeof value !== "string" && typeof value !== "number") return undefined;
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return Math.min(120_000, Math.max(0, seconds * 1000));
    const date = Date.parse(String(value));
    return Number.isNaN(date) ? undefined : Math.min(120_000, Math.max(0, date - Date.now()));
  }

  /**
   * Rate-limited HTTP request with retries. Rate limiting applies to every
   * request (previously the sleep ran per DB insert, which slowed ingestion
   * without protecting the source). Retries only network errors, 429 and 5xx,
   * honours Retry-After, and uses the scraper's configured maxRetries.
   */
  protected async request<T = unknown>(cfg: AxiosRequestConfig): Promise<AxiosResponse<T>> {
    const maxAttempts = Math.max(1, (this.config.maxRetries ?? 3) + 1);
    for (let attempt = 1; ; attempt++) {
      await this.throttle();
      try {
        return await this.http.request<T>(cfg);
      } catch (err) {
        if (!axios.isAxiosError(err)) throw err;
        const status = err.response?.status;
        const retryable = status === undefined || status === 429 || status >= 500;
        if (!retryable || attempt >= maxAttempts) throw err;
        const retryAfter = this.parseRetryAfter(err.response?.headers?.["retry-after"]);
        const backoff = Math.min(30_000, 1000 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 250);
        const wait = retryAfter ?? backoff;
        console.warn(
          `[${this.sourcePortal}] ${cfg.method ?? "GET"} ${cfg.url} failed (${status ?? err.code}); retry ${attempt}/${maxAttempts - 1} in ${wait}ms`
        );
        await this.sleep(wait);
      }
    }
  }

  /** Generic retry wrapper for non-axios calls. */
  protected async withRetry<T>(fn: () => Promise<T>, retries = this.config.maxRetries + 1): Promise<T> {
    const attempts = Math.max(1, retries);
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        if (i === attempts - 1) throw err;
        const wait = Math.pow(2, i) * 1000;
        console.warn(`[${this.sourcePortal}] Retry ${i + 1}/${attempts - 1} after ${wait}ms: ${errorMessage(err)}`);
        await this.sleep(wait);
      }
    }
    throw new Error("Max retries exceeded");
  }

  // ── Main run method — called by the ingestion worker ──────────────────────

  async run(): Promise<ScrapeResult> {
    await checkRobots(this.config.sourceUrl, ROBOTS_AGENT_TOKEN);

    console.log(`[${this.sourcePortal}] Starting scrape: ${this.config.sourceUrl}`);

    const result: ScrapeResult = { ingested: 0, skipped: 0, stale: 0, errors: 0, listingIds: [] };
    const fetched = await this.fetch();
    console.log(`[${this.sourcePortal}] Fetched ${fetched.length} raw listings`);

    const cutoff = MAX_AGE_DAYS > 0 ? Date.now() - MAX_AGE_DAYS * 86_400_000 : 0;

    // Clean up, drop stale/invalid rows and de-duplicate within this run.
    const seen = new Set<string>();
    const candidates: NormalizedListing[] = [];
    for (const raw of fetched) {
      if (!raw.jobTitle?.trim() || !raw.applyUrl?.trim()) {
        result.errors++;
        continue;
      }
      const postedAt = toValidDate(raw.postedAt);
      if (postedAt && cutoff && postedAt.getTime() < cutoff) {
        result.stale++;
        continue;
      }
      const descriptionRaw = (raw.descriptionRaw ?? "").slice(0, DESCRIPTION_LIMIT);
      const contentHash = this.computeHash(raw.companyName, raw.jobTitle, descriptionRaw);
      if (seen.has(contentHash) || seen.has(raw.applyUrl)) {
        result.skipped++;
        continue;
      }
      seen.add(contentHash);
      seen.add(raw.applyUrl);
      candidates.push({
        ...raw,
        jobTitle: raw.jobTitle.trim(),
        companyName: raw.companyName.trim() || this.config.label,
        locationRaw: raw.locationRaw?.trim() || "Not specified",
        descriptionRaw,
        postedAt,
        contentHash,
        sourcePortal: this.sourcePortal,
      });
    }

    // Batched de-duplication against the DB — one query per 200 listings
    // instead of one per listing. Matching on applyUrl as well as contentHash
    // stops a re-ingest when a company edits a description.
    for (let i = 0; i < candidates.length; i += DB_BATCH) {
      const batch = candidates.slice(i, i + DB_BATCH);
      const existing = await db.jobListing.findMany({
        where: {
          OR: [
            { contentHash: { in: batch.map((c) => c.contentHash) } },
            { applyUrl: { in: batch.map((c) => c.applyUrl) } },
          ],
        },
        select: { id: true, contentHash: true, applyUrl: true },
      });
      // Still listed at the source: refresh lastSeenAt so Discover can tell
      // live jobs from stale ones.
      if (existing.length) {
        await db.jobListing.updateMany({
          where: { id: { in: existing.map((e) => e.id) } },
          data: { lastSeenAt: new Date() },
        });
      }
      const known = new Set<string>();
      for (const e of existing) {
        known.add(e.contentHash);
        known.add(e.applyUrl);
      }

      for (const listing of batch) {
        if (known.has(listing.contentHash) || known.has(listing.applyUrl)) {
          result.skipped++;
          continue;
        }
        try {
          const created = await db.jobListing.create({
            data: {
              contentHash: listing.contentHash,
              companyName: listing.companyName,
              companyKey: companyKey(listing.companyName),
              jobTitle: listing.jobTitle,
              employmentType: inferEmploymentType(listing.jobTitle, listing.employmentHint),
              experienceLevel: inferExperienceLevel(listing.jobTitle),
              locationRaw: listing.locationRaw,
              workMode: listing.workMode,
              baseSalaryMin: listing.baseSalaryMin,
              baseSalaryMax: listing.baseSalaryMax,
              currency: listing.currency ?? "USD",
              applyUrl: listing.applyUrl,
              sourcePortal: listing.sourcePortal,
              descriptionRaw: listing.descriptionRaw,
              postedAt: listing.postedAt,
            },
            select: { id: true },
          });
          result.listingIds.push(created.id);
          result.ingested++;
        } catch (err) {
          // A concurrent run inserted the same listing first — not an error.
          if (errorCode(err) === "P2002") {
            result.skipped++;
            continue;
          }
          console.error(`[${this.sourcePortal}] Error saving "${listing.jobTitle}":`, errorMessage(err));
          result.errors++;
        }
      }
    }

    console.log(
      `[${this.sourcePortal}] Done: ${result.ingested} ingested, ${result.skipped} duplicates, ${result.stale} stale, ${result.errors} errors`
    );
    return result;
  }
}
