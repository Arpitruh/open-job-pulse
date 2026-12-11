import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AshbyScraper, ashbyBoardId } from "../src/scrapers/ashby.scraper";

const config = {
  id: "test", label: "Ashby", sourceUrl: "https://jobs.ashbyhq.com/Ashby", workspaceId: "w",
  requestsPerMin: 10, delayMs: 0, maxRetries: 0,
};

describe("ashbyBoardId", () => {
  test("reads the board from public board and API URLs", () => {
    assert.equal(ashbyBoardId("https://jobs.ashbyhq.com/Ashby"), "Ashby");
    assert.equal(ashbyBoardId("https://jobs.ashbyhq.com/acme-labs/"), "acme-labs");
    assert.equal(ashbyBoardId("https://api.ashbyhq.com/posting-api/job-board/Ashby"), "Ashby");
  });

  test("rejects look-alike hosts, other paths and http", () => {
    assert.throws(() => ashbyBoardId("https://jobs.ashbyhq.com.attacker.org/Ashby"));
    assert.throws(() => ashbyBoardId("https://evil.com/jobs.ashbyhq.com/Ashby"));
    assert.throws(() => ashbyBoardId("https://api.ashbyhq.com/other/Ashby"));
    assert.throws(() => ashbyBoardId("http://jobs.ashbyhq.com/Ashby"));
    assert.throws(() => ashbyBoardId("https://jobs.ashbyhq.com/"));
  });
});

describe("AshbyScraper.normalize", () => {
  const scraper = new AshbyScraper(config);

  test("uses disclosed annual salary and merges locations", () => {
    const job = scraper.normalize({
      title: "Engineer",
      jobUrl: "https://jobs.ashbyhq.com/Ashby/1",
      location: "London",
      secondaryLocations: [{ location: "Bengaluru" }, { location: "London" }],
      workplaceType: "Remote",
      descriptionPlain: "Build things.",
      compensation: {
        summaryComponents: [
          { compensationType: "Salary", interval: "1 YEAR", currencyCode: "INR", minValue: 1200000.4, maxValue: 2400000 },
        ],
      },
    });
    assert.equal(job.companyName, "Ashby");
    assert.equal(job.locationRaw, "London; Bengaluru");
    assert.equal(job.workMode, "REMOTE");
    assert.equal(job.baseSalaryMin, 1200000);
    assert.equal(job.baseSalaryMax, 2400000);
    assert.equal(job.currency, "INR");
    assert.equal(job.applyUrl, "https://jobs.ashbyhq.com/Ashby/1");
  });

  test("ignores non-annual compensation and prefers the apply URL", () => {
    const job = scraper.normalize({
      title: "Contractor",
      jobUrl: "https://jobs.ashbyhq.com/Ashby/2",
      applyUrl: "https://jobs.ashbyhq.com/Ashby/2/application",
      descriptionHtml: "<p>Hourly contract role.</p>",
      compensation: { summaryComponents: [{ compensationType: "Salary", interval: "1 HOUR", currencyCode: "USD", minValue: 80 }] },
    });
    assert.equal(job.descriptionRaw.includes("Hourly contract role."), true);
    assert.equal(job.applyUrl, "https://jobs.ashbyhq.com/Ashby/2/application");
    assert.notEqual(job.baseSalaryMin, 80);
  });
});
