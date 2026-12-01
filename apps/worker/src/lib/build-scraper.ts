import { validateSource } from "@ojp/queue/src/source-policy";
import { GreenhouseScraper } from "../scrapers/greenhouse.scraper";
import { LeverScraper } from "../scrapers/lever.scraper";
import { RssScraper } from "../scrapers/rss.scraper";
import { AshbyScraper } from "../scrapers/ashby.scraper";
import { WorkdayScraper } from "../scrapers/workday.scraper";

export function buildScraper(config: any) {
  const scraperConfig = {
    id: config.scraperConfigId,
    label: config.label ?? config.adapterType,
    sourceUrl: validateSource(config.adapterType, config.sourceUrl),
    workspaceId: config.workspaceId,
    requestsPerMin: config.requestsPerMin ?? 10,
    delayMs: config.delayMs ?? 1000,
    maxRetries: config.maxRetries ?? 3,
  };

  switch (config.adapterType) {
    case "GREENHOUSE":
      return new GreenhouseScraper(scraperConfig);
    case "LEVER":
      return new LeverScraper(scraperConfig);
    case "RSS_ATOM":
      return new RssScraper(scraperConfig);
    case "ASHBY":
      return new AshbyScraper(scraperConfig);
    case "WORKDAY":
      return new WorkdayScraper(scraperConfig);
    default:
      throw new Error(`Unknown adapter type: ${config.adapterType}`);
  }
}

