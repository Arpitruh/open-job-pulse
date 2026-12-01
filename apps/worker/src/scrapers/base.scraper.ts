import axios, { type AxiosInstance, type AxiosRequestConfig, type AxiosResponse } from "axios";
import { db, type Prisma } from "@ojp/db";
import { checkRobots } from "./robots.checker";
import crypto from "crypto";
import { safeHttpConfig } from "../lib/safe-http";
import { companyKey, inferEmploymentType, inferExperienceLevel } from "@ojp/queue/src/job-metadata";
import { canonicalJobUrl } from "@ojp/queue/src/source-policy";
import {
  detectWorkMode,
  parseSalary,
  toValidDate,
  type SalaryRange,
  type WorkMode,
} from "./text.utils";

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
  employmentHint?: string;
  deadlineAt?: Date;
  baseSalaryMin?: number;
  baseSalaryMax?: number;
  currency?: string;
  applyUrl: string;
  descriptionRaw: string;
  postedAt?: Date;
}

export interface NormalizedListing extends RawJobListing {
  contentHash: string;
  originalApplyUrl: string;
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
  abstract normalize(raw: any): RawJobListing;

  // ── Helpers available to adapters ─────────────────────────────────────────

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
    await checkRobots(this.http.getUri(cfg), ROBOTS_AGENT_TOKEN);
    const maxAttempts = Math.max(1, (this.config.maxRetries ?? 3) + 1);
    for (let attempt = 1; ; attempt++) {
      await this.throttle();
      try {
        return await this.http.request<T>({ ...cfg, ...safeHttpConfig(cfg.url ?? "") });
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
      } catch (err: any) {
        if (i === attempts - 1) throw err;
        const wait = Math.pow(2, i) * 1000;
        console.warn(`[${this.sourcePortal}] Retry ${i + 1}/${attempts - 1} after ${wait}ms: ${err.message}`);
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
      const originalApplyUrl = raw.applyUrl;
      try { raw.applyUrl = canonicalJobUrl(raw.applyUrl); } catch { result.errors++; continue; }
      const postedAt = toValidDate(raw.postedAt);
      if (postedAt && cutoff && postedAt.getTime() < cutoff) {
        result.stale++;
        continue;
      }
      const descriptionRaw = (raw.descriptionRaw ?? "").slice(0, DESCRIPTION_LIMIT);
      const contentHash = crypto.createHash("sha256").update("public|" + raw.applyUrl).digest("hex");
      if (seen.has(contentHash) || seen.has(raw.applyUrl)) {
        result.skipped++;
        continue;
      }
      seen.add(contentHash);
      seen.add(raw.applyUrl);
      candidates.push({
        ...raw,
        originalApplyUrl,
        jobTitle: raw.jobTitle.trim(),
        companyName: raw.companyName.trim() || this.config.label,
        locationRaw: raw.locationRaw?.trim() || "Not specified",
        descriptionRaw,
        postedAt,
        contentHash,
        sourcePortal: this.sourcePortal,
      });
    }

    // Batch lookup by stable public URL hash or legacy exact application URLs.
    // Existing rows keep their IDs and tracker history when the board edits a job.
    for (let i = 0; i < candidates.length; i += DB_BATCH) {
      const batch = candidates.slice(i, i + DB_BATCH);
      const existing = await db.jobListing.findMany({
        where: {
          ownerUserId: null,
          OR: [
            { contentHash: { in: batch.map((c) => c.contentHash) } },
            { applyUrl: { in: batch.flatMap((c) => [c.applyUrl, c.originalApplyUrl]) } },
          ],
        },
        select: { id: true, contentHash: true, applyUrl: true, sourcePortal: true, companyName: true, jobTitle: true, locationRaw: true, descriptionRaw: true, workMode: true, employmentType: true, experienceLevel: true, baseSalaryMin: true, baseSalaryMax: true, currency: true, postedAt: true, deadlineAt: true },
      });
      const known = new Map(existing.flatMap(e => [[e.contentHash, e], [e.applyUrl, e]] as const));
      const observedAt = new Date();
      if (existing.length) await db.jobListing.updateMany({
        where: { id: { in: existing.map(e => e.id) }, ownerUserId: null },
        data: { lastSeenAt: observedAt },
      });

      const fresh = [];
      const updates: Prisma.PrismaPromise<unknown>[] = [];
      for (const listing of batch) {
        const duplicate = known.get(listing.contentHash) ?? known.get(listing.applyUrl) ?? known.get(listing.originalApplyUrl);
        const employmentType = inferEmploymentType(listing.jobTitle, listing.employmentHint);
        const experienceLevel = inferExperienceLevel(listing.jobTitle);
        if (duplicate) {
          if (duplicate.sourcePortal === listing.sourcePortal) {
            const data = {
              companyName: listing.companyName, companyKey: companyKey(listing.companyName),
              jobTitle: listing.jobTitle, locationRaw: listing.locationRaw, descriptionRaw: listing.descriptionRaw,
              workMode: listing.workMode, employmentType, experienceLevel, applyUrl: listing.applyUrl,
              baseSalaryMin: listing.baseSalaryMin ?? null, baseSalaryMax: listing.baseSalaryMax ?? null,
              currency: listing.currency ?? null, postedAt: listing.postedAt ?? null, deadlineAt: listing.deadlineAt ?? null,
            };
            const changed = Object.entries(data).some(([key, value]) => key !== "companyKey" &&
              String(duplicate[key as keyof typeof duplicate]) !== String(value));
            if (changed) {
              const fitChanged = ["companyName", "jobTitle", "locationRaw", "descriptionRaw", "workMode", "baseSalaryMin", "baseSalaryMax", "currency"].some(key =>
                duplicate[key as keyof typeof duplicate] !== data[key as keyof typeof data]);
              updates.push(db.jobListing.update({ where: { id: duplicate.id }, data }));
              if (fitChanged) updates.push(db.$executeRaw`UPDATE job_listings SET "listingVector384" = NULL, "listingVector1536" = NULL WHERE id = ${duplicate.id}`);
            }
          }
          result.skipped++;
          continue;
        }
        fresh.push({
              contentHash: listing.contentHash,
              companyName: listing.companyName,
              companyKey: companyKey(listing.companyName),
              employmentType, experienceLevel, lastSeenAt: observedAt, deadlineAt: listing.deadlineAt,
              jobTitle: listing.jobTitle,
              locationRaw: listing.locationRaw,
              workMode: listing.workMode,
              baseSalaryMin: listing.baseSalaryMin,
              baseSalaryMax: listing.baseSalaryMax,
              currency: listing.currency ?? null,
              applyUrl: listing.applyUrl,
              sourcePortal: listing.sourcePortal,
              descriptionRaw: listing.descriptionRaw,
              postedAt: listing.postedAt,
        });
      }
      if (updates.length) await db.$transaction(updates);
      if (fresh.length) {
        const inserted = await db.jobListing.createManyAndReturn({ data: fresh, skipDuplicates: true, select: { id: true } });
        result.listingIds.push(...inserted.map(row => row.id));
        result.ingested += inserted.length;
        result.skipped += fresh.length - inserted.length;
      }
    }

    console.log(
      `[${this.sourcePortal}] Done: ${result.ingested} ingested, ${result.skipped} duplicates, ${result.stale} stale, ${result.errors} errors`
    );
    return result;
  }
}
