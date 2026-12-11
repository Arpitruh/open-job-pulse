import RSSParser from "rss-parser";
import crypto from "crypto";
import { BaseScraper, type RawJobListing, type ScraperConfig } from "./base.scraper";
import { htmlToText, toValidDate } from "./text.utils";

interface RSSItem {
  title?: string;
  link?: string;
  pubDate?: string;
  isoDate?: string;
  content?: string;
  contentSnippet?: string;
  "content:encoded"?: string;
  author?: string;
  creator?: string;
  categories?: string[];
  guid?: string;
  location?: string;
  "job:location"?: string;
  company?: string;
}

const LOCATION_HINT = /\b(remote|hybrid|on-?site)\b|,\s*[A-Z][a-z]+/;

export class RssScraper extends BaseScraper {
  private parser: RSSParser;

  constructor(config: ScraperConfig) {
    super(config, "RSS");
    this.parser = new RSSParser({
      customFields: {
        item: ["content:encoded", "author", "location", "job:location", "company"],
      },
    });
  }

  async fetch(): Promise<RawJobListing[]> {
    // Fetch through the shared rate-limited client (bot User-Agent, retries)
    // instead of rss-parser's own HTTP client.
    const res = await this.request<string>({
      url: this.config.sourceUrl,
      responseType: "text",
      headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8" },
    });
    const feed = await this.parser.parseString(String(res.data ?? ""));

    const feedTitle = feed.title?.trim() || this.config.label || "Unknown Company";

    return feed.items
      .filter((item) => item.title && item.link)
      .map((item) => this.normalize({ ...(item as RSSItem), feedTitle }));
  }

  normalize(item: RSSItem & { feedTitle: string }): RawJobListing {
    const rawContent = item["content:encoded"] ?? item.content ?? item.contentSnippet ?? "";
    const description = htmlToText(rawContent);
    const title = htmlToText(item.title ?? "Untitled Position");
    const fullText = `${title}\n${description}`;
    const salary = this.parseSalary(fullText);

    const locationRaw =
      item["job:location"]?.trim() ||
      item.location?.trim() ||
      item.categories?.find((c) => LOCATION_HINT.test(c)) ||
      "See listing";

    // Stable id even without a guid (Math.random() made every run look new).
    const idSource = item.guid ?? item.link ?? `${title}|${item.pubDate ?? ""}`;
    const externalId = `rss-${crypto.createHash("sha1").update(idSource).digest("hex").slice(0, 16)}`;

    return {
      externalId,
      companyName: item.company?.trim() || item.feedTitle,
      jobTitle: title,
      locationRaw,
      workMode: this.detectWorkMode(locationRaw === "See listing" ? "" : locationRaw, fullText),
      baseSalaryMin: salary.min,
      baseSalaryMax: salary.max,
      currency: salary.currency,
      applyUrl: item.link ?? "",
      descriptionRaw: description,
      postedAt: toValidDate(item.isoDate) ?? toValidDate(item.pubDate),
    };
  }
}
