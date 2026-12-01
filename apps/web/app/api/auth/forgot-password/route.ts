import { NextRequest, NextResponse } from "next/server";
import { db } from "@ojp/db";
import { Resend } from "resend";
import crypto from "crypto";
import { consumeLimit } from "@/lib/api-security";

export async function POST(req: NextRequest) {
  const generic = { message: "If that email is registered, a reset link will be sent." };
  const { email } = await req.json().catch(() => ({ email: null }));
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  }
  const secret = process.env.PASSWORD_RESET_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || !process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) {
    console.error("Password reset email configuration missing");
    return NextResponse.json({ error: "Password recovery is temporarily unavailable." }, { status: 503 });
  }
  try {
    const limit = await consumeLimit("recovery-account", email.trim().toLowerCase(), 3, 900);
    if (!limit.allowed) return NextResponse.json(generic);
  } catch { return NextResponse.json({ error: "Password recovery is temporarily unavailable." }, { status: 503 }); }
  const user = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (user) {
    const expires = Date.now() + 15 * 60_000;
    const payload = Buffer.from(JSON.stringify({ userId: user.id, expires })).toString("base64url");
    const signature = crypto.createHmac("sha256", secret).update(payload + "." + (user.passwordHash || "")).digest("hex");
    const origin = process.env.NEXTAUTH_URL;
    if (!origin) return NextResponse.json({ error: "Password recovery is temporarily unavailable." }, { status: 503 });
    const url = new URL("/reset-password", origin);
    url.searchParams.set("token", payload + "." + signature);
    try {
      const resend = new Resend(process.env.RESEND_API_KEY);
      const result = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL,
        to: user.email,
        subject: "Reset your Open Job Pulse password",
        text: "Reset your password using this link (expires in 15 minutes): " + url.toString() + "\nIf you did not request this, ignore this email.",
      });
      if (result.error) throw new Error(result.error.message);
    } catch (error) {
      console.error("Password reset email delivery failed");
    }
  }
  return NextResponse.json(generic);
}
