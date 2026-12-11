import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { db } from "@ojp/db";

// API request guards used by proxy.ts. Ported from the
// phase3/worker-operations branch:
// - envelopeError: rejects cross-site writes (CSRF) and oversized bodies
// - apiPolicy + consumeLimit: fixed-window rate limits stored in Postgres

/** HMAC of scope + subject, so buckets never store raw IPs or user ids. */
export function bucketKey(scope: string, subject: string, secret = process.env.NEXTAUTH_SECRET): string {
  if (!secret) throw new Error("Rate limit secret unavailable");
  return createHmac("sha256", secret).update(JSON.stringify([scope, subject])).digest("hex");
}

/**
 * Count one request against a fixed window, atomically. The conditional
 * upsert only increments while under the limit (or resets an expired
 * window), so concurrent requests cannot overshoot it.
 */
export async function consumeLimit(
  scope: string,
  subject: string,
  limit: number,
  seconds: number,
  now = new Date(),
  database: Pick<typeof db, "$queryRaw"> = db
): Promise<{ allowed: boolean; attemptsLeft: number; resetIn: number }> {
  const windowMs = seconds * 1000;
  const expiresAt = new Date(Math.floor(now.getTime() / windowMs) * windowMs + windowMs);
  const key = bucketKey(scope, subject);
  const rows = await database.$queryRaw<{ count: number; expiresAt: Date }[]>`
    INSERT INTO api_rate_buckets ("key", "count", "expiresAt")
    VALUES (${key}, 1, ${expiresAt})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN api_rate_buckets."expiresAt" <= ${now} THEN 1 ELSE api_rate_buckets."count" + 1 END,
      "expiresAt" = CASE WHEN api_rate_buckets."expiresAt" <= ${now} THEN EXCLUDED."expiresAt" ELSE api_rate_buckets."expiresAt" END
    WHERE api_rate_buckets."expiresAt" <= ${now} OR api_rate_buckets."count" < ${limit}
    RETURNING "count", "expiresAt"`;
  const row = rows[0];
  return {
    allowed: rows.length === 1,
    attemptsLeft: row ? Math.max(0, limit - row.count) : 0,
    resetIn: Math.max(1, Math.ceil(((row?.expiresAt ?? expiresAt).getTime() - now.getTime()) / 1000)),
  };
}

/**
 * Client IP for anonymous limits. Forwarding headers are only trusted on
 * Vercel's edge (or behind a proxy you control, via TRUST_PROXY_IP_HEADER);
 * otherwise all anonymous callers share one bucket.
 */
export function clientSubject(headers: Pick<Headers, "get">): string {
  const header =
    process.env.VERCEL === "1" ? "x-vercel-forwarded-for" : process.env.TRUST_PROXY_IP_HEADER || null;
  const ip = header ? headers.get(header)?.split(",")[0]?.trim() : undefined;
  return ip && isIP(ip) ? ip : "unknown";
}

/**
 * The origin the browser actually used. Next's internal URL may carry a
 * different hostname (localhost or a deployment host), so use the Host header.
 */
export function requestOrigin(url: URL, headers: Pick<Headers, "get">): string {
  const host = headers.get("host");
  if (!host || /[\s/@\\?#,]/.test(host)) return url.origin;
  try {
    const protocol = process.env.VERCEL === "1" ? "https:" : url.protocol;
    return new URL(protocol + "//" + host).origin;
  } catch {
    return url.origin;
  }
}

/** 403 for cross-site writes, 413 for oversized bodies, otherwise null. */
export function envelopeError(method: string, path: string, target: string, headers: Pick<Headers, "get">): number | null {
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return null;
  // Stripe and NextAuth's own form posts carry their own protections.
  if (path === "/api/webhooks/stripe" || /^\/api\/auth\/(callback|signin|signout)(\/|$)/.test(path)) return null;
  const origin = headers.get("origin");
  const site = headers.get("sec-fetch-site");
  if ((origin && origin !== target) || site === "cross-site" || site === "same-site") return 403;
  const length = headers.get("content-length");
  const max = headers.get("content-type")?.startsWith("multipart/form-data") ? 6 * 1024 * 1024 : 100 * 1024;
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max)) return 413;
  return null;
}

export interface ApiPolicy {
  scope: string;
  limit: number;
  seconds: number;
  /** Public policies apply to anonymous callers (keyed by IP); others need a session. */
  public: boolean;
}

/** Rate-limit policy for an API route, or null when the route is not limited. */
export function apiPolicy(path: string, method: string): ApiPolicy | null {
  if (method === "OPTIONS" || path.startsWith("/api/health/") || path === "/api/webhooks/stripe") return null;
  if (/^\/api\/auth\/(register|forgot-password|reset-password)$/.test(path) && method === "POST") {
    return { scope: path, limit: 15, seconds: 900, public: true };
  }
  if (path.startsWith("/api/auth/phone/")) return { scope: path, limit: 10, seconds: 900, public: false };
  if (path.startsWith("/api/auth/")) return null;
  if (path.startsWith("/api/admin/")) return { scope: "admin", limit: 60, seconds: 60, public: false };
  if (["/api/profile/resume", "/api/profile/ai-key", "/api/profile/ai-key/test"].includes(path) && method !== "GET") {
    return { scope: path, limit: 5, seconds: 60, public: false };
  }
  if (/^\/api\/(ai|billing)(\/|$)/.test(path) && method !== "GET") {
    return { scope: path.split("/").slice(0, 3).join("/"), limit: 8, seconds: 60, public: false };
  }
  return { scope: "api", limit: 120, seconds: 60, public: false };
}
