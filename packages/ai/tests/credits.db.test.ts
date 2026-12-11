// Integration test: needs TEST_DATABASE_URL pointing at a migrated database
// (`npm run db:migrate:prod` against it). Skipped otherwise.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url; // before @ojp/db creates its client

describe("credits (database)", { skip: !url && "TEST_DATABASE_URL not set" }, () => {
  let db: typeof import("@ojp/db").db;
  let Prisma: typeof import("@ojp/db").Prisma;
  let credits: typeof import("../src/credits");
  let userId: string;

  before(async () => {
    ({ db, Prisma } = await import("@ojp/db"));
    credits = await import("../src/credits");
    const user = await db.user.create({
      data: {
        email: `credits-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
        profile: { create: { fullName: "Credit Test", creditBalance: 30, creditsLifetime: 30 } },
      },
    });
    userId = user.id;
  });

  after(async () => {
    if (userId) await db.user.delete({ where: { id: userId } }).catch(() => {});
    await db?.$disconnect();
  });

  test("parallel deductions never overspend", async () => {
    const attempts = await Promise.all(
      Array.from({ length: 10 }, () => credits.checkAndDeductCredits(userId, "COVER_LETTER_GENERATE", "test"))
    );
    assert.equal(attempts.filter((a) => a.success).length, 3, "exactly 3 x 10 credits fit in 30");
    for (const failed of attempts.filter((a) => !a.success)) assert.match(failed.error ?? "", /Insufficient credits/);

    const profile = await db.userProfile.findUniqueOrThrow({ where: { userId } });
    assert.equal(profile.creditBalance, 0);
    const ledger = await db.creditTransaction.findMany({
      where: { userId, type: "FEATURE_DEDUCT" },
      orderBy: { balance: "desc" },
    });
    assert.deepEqual(ledger.map((t) => t.balance), [20, 10, 0], "ledger balances are consistent");
  });

  test("parallel grants all land and count toward lifetime credits", async () => {
    await Promise.all(
      Array.from({ length: 5 }, () =>
        credits.grantCredits({ userId, amount: 7, type: "ADMIN_GRANT", description: "test", countLifetime: true })
      )
    );
    const profile = await db.userProfile.findUniqueOrThrow({ where: { userId } });
    assert.equal(profile.creditBalance, 35);
    assert.equal(profile.creditsLifetime, 65);
  });

  test("refunds add to the balance but not to lifetime credits", async () => {
    await credits.refundCredits(userId, 5, "refund test");
    const profile = await db.userProfile.findUniqueOrThrow({ where: { userId } });
    assert.equal(profile.creditBalance, 40);
    assert.equal(profile.creditsLifetime, 65);
  });

  test("unknown users are reported, not created", async () => {
    assert.equal(await credits.grantCredits({ userId: "missing", amount: 5, type: "ADMIN_GRANT", description: "x" }), null);
    const result = await credits.checkAndDeductCredits("missing", "RESUME_OPTIMIZE", "x");
    assert.deepEqual(result, { success: false, balance: 0, error: "Profile not found" });
  });

  test("admins with zero balance can use every feature without debit or refund", async () => {
    const admin = await db.user.create({ data: { email: `admin-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`, role: "ADMIN", profile: { create: { fullName: "Admin Test", creditBalance: 0, creditsLifetime: 0 } } } });
    try {
      for (const feature of Object.keys(credits.CREDIT_COSTS) as (keyof typeof credits.CREDIT_COSTS)[]) {
        assert.deepEqual(await credits.checkAndDeductCredits(admin.id, feature, "test"), { success: true, balance: 0, charged: 0 });
      }
      await credits.refundCredits(admin.id, 0, "no charge");
      const profile = await db.userProfile.findUniqueOrThrow({ where: { userId: admin.id } });
      assert.equal(profile.creditBalance, 0);
      assert.equal(await db.creditTransaction.count({ where: { userId: admin.id } }), 0);
      await db.user.update({ where: { id: admin.id }, data: { role: "USER" } });
      assert.equal((await credits.checkAndDeductCredits(admin.id, "RESUME_OPTIMIZE", "test")).success, false);
    } finally { await db.user.delete({ where: { id: admin.id } }); }
  });

  test("a Stripe event id can only be claimed once", async () => {
    const id = `evt_test_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    await db.stripeWebhookEvent.create({ data: { id, type: "payment_intent.succeeded" } });
    await assert.rejects(
      db.stripeWebhookEvent.create({ data: { id, type: "payment_intent.succeeded" } }),
      (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
    );
    await db.stripeWebhookEvent.delete({ where: { id } });
  });
});
