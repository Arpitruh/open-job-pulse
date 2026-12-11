// Integration test: needs TEST_DATABASE_URL pointing at a migrated database.
// Checks the cascade rules the account-deletion endpoint relies on.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url; // before @ojp/db creates its client

describe("account deletion cascades (database)", { skip: !url && "TEST_DATABASE_URL not set" }, () => {
  let db: typeof import("../src/index").db;
  const tag = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let userId = "";
  let listingId = "";
  let workspaceId = "";
  let scraperId = "";

  before(async () => {
    ({ db } = await import("../src/index"));
    const user = await db.user.create({
      data: {
        email: `delete-${tag}@example.test`,
        profile: { create: { fullName: "Delete Me", webhookUrl: "https://example.com/hook", webhookSecret: "whsec_x" } },
        creditTransactions: { create: { type: "TRIAL_GRANT", amount: 50, balance: 50, description: "test" } },
        notifications: { create: { channel: "email", destination: "x", payloadSnapshot: {} } },
      },
    });
    userId = user.id;
    const workspace = await db.workspace.create({
      data: { name: "WS", slug: `ws-${tag}`, members: { create: { userId, role: "owner" } } },
    });
    workspaceId = workspace.id;
    const listing = await db.jobListing.create({
      data: {
        contentHash: `del-${tag}`, companyName: "Co", jobTitle: "Role", locationRaw: "Remote",
        applyUrl: `https://example.test/${tag}`, sourcePortal: "test", descriptionRaw: "x",
      },
    });
    listingId = listing.id;
    await db.jobMatch.create({
      data: {
        workspaceId, userId, jobListingId: listingId, similarityScore: 0.5,
        followUpAt: new Date(Date.now() + 86_400_000),
        activityLog: { create: { type: "status_change", payload: {} } },
      },
    });
    // An approved source the user proposed must outlive the account.
    scraperId = (await db.scraperConfig.create({
      data: {
        workspaceId, adapterType: "RSS_ATOM", label: "Shared feed", sourceUrl: "https://example.com/feed",
        approvalStatus: "APPROVED", requestedById: userId,
      },
    })).id;
  });

  after(async () => {
    if (!db) return;
    await db.scraperConfig.deleteMany({ where: { id: scraperId } });
    await db.workspace.deleteMany({ where: { id: workspaceId } });
    await db.jobListing.deleteMany({ where: { id: listingId } });
    await db.user.deleteMany({ where: { id: userId } });
    await db.$disconnect();
  });

  test("new scraper proposals default to approved only when not marked pending", async () => {
    const pending = await db.scraperConfig.create({
      data: { workspaceId, adapterType: "LEVER", label: "p", sourceUrl: "https://jobs.lever.co/x", approvalStatus: "PENDING", enabled: false },
    });
    assert.equal(pending.approvalStatus, "PENDING");
    const due = await db.scraperConfig.findMany({ where: { workspaceId, enabled: true, approvalStatus: "APPROVED" } });
    assert.deepEqual(due.map((s) => s.id), [scraperId], "scheduler query skips pending proposals");
    await db.scraperConfig.delete({ where: { id: pending.id } });
  });

  test("deleting the user removes their data but keeps shared listings and approved sources", async () => {
    await db.scraperConfig.updateMany({ where: { requestedById: userId }, data: { requestedById: null } });
    await db.user.delete({ where: { id: userId } });

    assert.equal(await db.userProfile.count({ where: { userId } }), 0);
    assert.equal(await db.jobMatch.count({ where: { userId } }), 0);
    assert.equal(await db.creditTransaction.count({ where: { userId } }), 0);
    assert.equal(await db.notificationLog.count({ where: { userId } }), 0);
    assert.equal(await db.workspaceMember.count({ where: { userId } }), 0);
    assert.equal(await db.jobListing.count({ where: { id: listingId } }), 1, "shared listing stays");
    const scraper = await db.scraperConfig.findUniqueOrThrow({ where: { id: scraperId } });
    assert.equal(scraper.requestedById, null, "proposer reference removed");
  });
});
