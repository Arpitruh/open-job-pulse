import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  // Redirect relative to the deployed site, not a hardcoded localhost URL.
  const base = process.env.NEXTAUTH_URL ?? req.nextUrl.origin;
  const response = NextResponse.redirect(new URL("/login", base));
  response.cookies.delete("next-auth.session-token");
  response.cookies.delete("next-auth.csrf-token");
  response.cookies.delete("next-auth.callback-url");
  response.cookies.delete("__Secure-next-auth.session-token");
  response.cookies.delete("__Secure-next-auth.callback-url");
  response.cookies.delete("__Host-next-auth.csrf-token");
  return response;
}
