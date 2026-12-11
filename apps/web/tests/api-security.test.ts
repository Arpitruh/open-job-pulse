import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

process.env.NEXTAUTH_SECRET ??= "test-secret";
const dbUrl = process.env.TEST_DATABASE_URL;
if (dbUrl) process.env.DATABASE_URL = dbUrl; // before @ojp/db creates its client

const headers = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });

describe("api-security", async () => {
  const sec = await import("../lib/api-security");

  test("bucket keys are HMACs that differ by scope and subject", () => {
    const a = sec.bucketKey("api", "user-1", "s");
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.notEqual(a, sec.bucketKey("api", "user-2", "s"));
    assert.notEqual(a, sec.bucketKey("admin", "user-1", "s"));
    assert.notEqual(a, sec.bucketKey("api", "user-1", "other-secret"));
  });

  test("apiPolicy picks limits per route and skips webhooks, health and NextAuth", () => {
    assert.equal(sec.apiPolicy("/api/webhooks/stripe", "POST"), null);
    assert.equal(sec.apiPolicy("/api/health/ready", "GET"), null);
    assert.equal(sec.apiPolicy("/api/auth/session", "GET"), null);
    assert.deepEqual(sec.apiPolicy("/api/auth/register", "POST"), { scope: "/api/auth/register", limit: 15, seconds: 900, public: true });
    assert.equal(sec.apiPolicy("/api/auth/phone/send-otp", "POST")?.limit, 10);
    assert.equal(sec.apiPolicy("/api/admin/users/ban", "POST")?.scope, "admin");
    assert.equal(sec.apiPolicy("/api/profile/resume", "POST")?.limit, 5);
    assert.deepEqual(sec.apiPolicy("/api/ai/cover-letter", "POST"), { scope: "/api/ai", limit: 8, seconds: 60, public: false });
    assert.equal(sec.apiPolicy("/api/matches", "GET")?.scope, "api");
  });

  test("envelopeError blocks cross-site writes and oversized bodies", () => {
    const target = "https://app.example.com";
    assert.equal(sec.envelopeError("GET", "/api/matches", target, headers({ origin: "https://evil.com" })), null);
    assert.equal(sec.envelopeError("POST", "/api/matches", target, headers({ origin: "https://evil.com" })), 403);
    assert.equal(sec.envelopeError("POST", "/api/matches", target, headers({ "sec-fetch-site": "cross-site" })), 403);
    assert.equal(sec.envelopeError("POST", "/api/matches", target, headers({ origin: target, "content-length": "500" })), null);
    assert.equal(sec.envelopeError("POST", "/api/matches", target, headers({ origin: target, "content-length": String(200 * 1024) })), 413);
    assert.equal(
      sec.envelopeError("POST", "/api/profile/resume", target, headers({ origin: target, "content-type": "multipart/form-data; boundary=x", "content-length": String(5 * 1024 * 1024) })),
      null
    );
    assert.equal(sec.envelopeError("POST", "/api/webhooks/stripe", target, headers({ origin: "https://stripe.com" })), null);
  });

  test("requestOrigin follows the Host header and rejects odd hosts", () => {
    const url = new URL("http://localhost:3000/api/x");
    assert.equal(sec.requestOrigin(url, headers({ host: "app.example.com" })), "http://app.example.com");
    assert.equal(sec.requestOrigin(url, headers({ host: "evil.com/@x" })), "http://localhost:3000");
    assert.equal(sec.requestOrigin(url, headers({})), "http://localhost:3000");
  });

  test("clientSubject ignores forwarding headers unless trusted", () => {
    const env = process.env as Record<string, string | undefined>;
    const saved = { VERCEL: env.VERCEL, TRUST_PROXY_IP_HEADER: env.TRUST_PROXY_IP_HEADER };
    try {
      delete env.VERCEL;
      delete env.TRUST_PROXY_IP_HEADER;
      assert.equal(sec.clientSubject(headers({ "x-real-ip": "1.2.3.4" })), "unknown");
      env.TRUST_PROXY_IP_HEADER = "x-real-ip";
      assert.equal(sec.clientSubject(headers({ "x-real-ip": "1.2.3.4, 5.6.7.8" })), "1.2.3.4");
      assert.equal(sec.clientSubject(headers({ "x-real-ip": "not-an-ip" })), "unknown");
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete env[k];
        else env[k] = v;
      }
    }
  });
});

describe("consumeLimit (database)", { skip: !dbUrl && "TEST_DATABASE_URL not set" }, () => {
  let sec: typeof import("../lib/api-security");
  let db: typeof import("@ojp/db").db;
  const subject = `test-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  before(async () => {
    sec = await import("../lib/api-security");
    ({ db } = await import("@ojp/db"));
  });
  after(async () => {
    await db?.apiRateBucket.deleteMany({ where: { key: { in: [sec.bucketKey("t", subject), sec.bucketKey("t2", subject)] } } });
    await db?.$disconnect();
  });

  test("allows up to the limit, then refuses until the window resets", async () => {
    const now = new Date("2026-12-11T10:00:05Z");
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await sec.consumeLimit("t", subject, 3, 60, now));
    assert.deepEqual(results.map((r) => r.allowed), [true, true, true, false, false]);
    assert.equal(results[2]!.attemptsLeft, 0);
    assert.equal(results[0]!.resetIn, 55);

    const nextWindow = new Date("2026-12-11T10:01:01Z");
    const after = await sec.consumeLimit("t", subject, 3, 60, nextWindow);
    assert.equal(after.allowed, true);
    assert.equal(after.attemptsLeft, 2);
  });

  test("parallel requests never exceed the limit", async () => {
    const now = new Date("2026-12-11T11:00:00Z");
    const results = await Promise.all(Array.from({ length: 10 }, () => sec.consumeLimit("t2", subject, 4, 60, now)));
    assert.equal(results.filter((r) => r.allowed).length, 4);
  });
});
