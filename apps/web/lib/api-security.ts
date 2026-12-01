import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { db } from "@ojp/db";

export function bucketKey(scope: string, subject: string, secret = process.env.NEXTAUTH_SECRET) {
  if (!secret) throw new Error("Rate limit secret unavailable");
  return createHmac("sha256", secret).update(JSON.stringify([scope, subject])).digest("hex");
}

export async function consumeLimit(scope: string, subject: string, limit: number, seconds: number, now = new Date(), database: Pick<typeof db, "$queryRaw"> = db) {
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
  return { allowed: rows.length === 1, attemptsLeft: rows.length ? Math.max(0, limit - (rows[0]?.count ?? limit)) : 0,
    resetIn: Math.max(1, Math.ceil(((rows[0]?.expiresAt ?? expiresAt).getTime() - now.getTime()) / 1000)) };
}

// Do not trust client-supplied forwarding headers outside the Vercel edge.
export function clientSubject(headers: Pick<Headers, "get">) {
  const ip = process.env.VERCEL === "1" ? headers.get("x-vercel-forwarded-for")?.trim() : undefined;
  return ip && isIP(ip) ? ip : "unknown";
}

export function sessionIsCurrent(version: unknown, current: number) {
  return typeof version === "number" && version === current;
}

// Next's internal URL may use a different hostname (localhost or a deployment
// hostname). Browser Origin must match the actual HTTP Host instead.
export function requestOrigin(url: URL, headers: Pick<Headers, "get">) {
  const host = headers.get("host");
  if (!host || /[\s/@\\?#,]/.test(host)) return url.origin;
  try {
    const protocol = process.env.VERCEL === "1" ? "https:" : url.protocol;
    return new URL(protocol + "//" + host).origin;
  } catch { return url.origin; }
}

export function envelopeError(method: string, path: string, target: string, headers: Pick<Headers, "get">): number | null {
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return null;
  if (path === "/api/webhooks/stripe" || /^\/api\/auth\/(callback|signin|signout)(\/|$)/.test(path)) return null;
  const origin = headers.get("origin");
  const site = headers.get("sec-fetch-site");
  if ((origin && origin !== target) || site === "cross-site" || site === "same-site") return 403;
  const length = headers.get("content-length");
  const max = headers.get("content-type")?.startsWith("multipart/form-data") ? 6 * 1024 * 1024 : 100 * 1024;
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > max)) return 413;
  return null;
}

export function apiPolicy(path: string, method: string): { scope: string; limit: number; seconds: number; public: boolean } | null {
  if (method === "OPTIONS" || path.startsWith("/api/health/") || path === "/api/webhooks/stripe") return null;
  if (/^\/api\/auth\/(register|forgot-password|reset-password)$/.test(path) && method === "POST")
    return { scope: path, limit: 15, seconds: 900, public: true };
  if (path.startsWith("/api/auth/") && !path.startsWith("/api/auth/phone/")) return null;
  if (path.startsWith("/api/auth/phone/")) return { scope: path, limit: 10, seconds: 900, public: false };
  if (path.startsWith("/api/admin/")) return { scope: "admin", limit: 60, seconds: 60, public: false };
  if (["/api/profile/resume", "/api/profile/ai-key", "/api/profile/ai-key/test"].includes(path) && method !== "GET")
    return { scope: path, limit: 5, seconds: 60, public: false };
  if (/^\/api\/(ai|billing|resume)(\/|$)/.test(path) && method !== "GET")
    return { scope: path.split("/").slice(0, 3).join("/"), limit: 8, seconds: 60, public: false };
  return { scope: "api", limit: 120, seconds: 60, public: false };
}
