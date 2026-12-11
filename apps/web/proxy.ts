import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";
import { apiPolicy, clientSubject, consumeLimit, envelopeError, requestOrigin } from "@/lib/api-security";

export async function proxy(req: NextRequest) {
  const raw = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
  // A token whose id was cleared (deleted or banned user) counts as signed out;
  // otherwise /login and /dashboard would redirect to each other forever.
  const token = raw?.id ? raw : null;
  const { pathname } = req.nextUrl;

  // ── API guards: cross-site writes, body size, rate limits ─────
  if (pathname.startsWith("/api/")) {
    const invalid = envelopeError(req.method, pathname, requestOrigin(req.nextUrl, req.headers), req.headers);
    if (invalid) {
      return NextResponse.json(
        { error: invalid === 403 ? "Request origin rejected" : "Request too large" },
        { status: invalid }
      );
    }
    const policy = apiPolicy(pathname, req.method);
    if (policy && (policy.public || token?.id)) {
      try {
        const subject = policy.public ? clientSubject(req.headers) : String(token!.id);
        const result = await consumeLimit(policy.scope, subject, policy.limit, policy.seconds);
        if (!result.allowed) {
          return NextResponse.json(
            { error: "Too many requests" },
            { status: 429, headers: { "Retry-After": String(result.resetIn) } }
          );
        }
      } catch (error) {
        console.error("[Proxy] Rate limit check failed:", error);
        return NextResponse.json({ error: "Service temporarily unavailable" }, { status: 503 });
      }
    }
    return NextResponse.next();
  }

  // ── Admin route guard ─────────────────────────────────────────
  if (pathname.startsWith("/admin")) {
    if (!token || token.role !== "ADMIN") {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }
    return NextResponse.next();
  }

  // ── Dashboard route guard ─────────────────────────────────────
  if (
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/kanban") ||
    pathname.startsWith("/discover") ||
    pathname.startsWith("/skills-gap") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/analytics")
  ) {
    if (!token) {
      return NextResponse.redirect(new URL("/login", req.url));
    }
    return NextResponse.next();
  }

  // Auth pages stay reachable even with a session cookie. A cookie can outlive
  // its user (banned or deleted account): redirecting /login to /dashboard
  // then bounced between the two pages forever, because the dashboard finds
  // no user and sends the browser back to /login.
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/api/:path*",
    "/dashboard/:path*",
    "/kanban/:path*",
    "/discover/:path*",
    "/skills-gap/:path*",
    "/settings/:path*",
    "/analytics/:path*",
    "/admin/:path*",
    "/login",
    "/register",
    "/onboarding/:path*",
  ],
};