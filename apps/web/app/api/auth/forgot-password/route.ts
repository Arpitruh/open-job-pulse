import { after, NextRequest, NextResponse } from "next/server";
import { db } from "@ojp/db";
import { Resend } from "resend";
import crypto from "crypto";
import { Redis } from "ioredis";
import { notificationResetConfig, observeNotificationStatus, sendNotificationPasswordReset } from "@/lib/password-reset-email";

export const maxDuration = 90;

export async function POST(req: NextRequest) {
  const generic = { message: "If that email is registered, a reset link will be sent. Check your inbox and spam folder." };
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  }
  if (!process.env.REDIS_URL) return NextResponse.json({ error: "Recovery unavailable." }, { status: 503 });
  const redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, connectTimeout: 2000, maxRetriesPerRequest: 1 });
  try {
    const key = "reset:" + crypto.createHash("sha256").update(email).digest("hex");
    const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const ipKey = "reset-ip:" + crypto.createHash("sha256").update(ip).digest("hex");
    const increment = "local n = redis.call('INCR', KEYS[1]); if n == 1 or redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], 900) end; return n";
    const count = Number(await redis.eval(increment, 1, key));
    const ipCount = Number(await redis.eval(increment, 1, ipKey));
    if (count > 3 || ipCount > 10) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  } catch {
    return NextResponse.json({ error: "Recovery unavailable." }, { status: 503 });
  } finally {
    redis.disconnect();
  }
  const secret = process.env.PASSWORD_RESET_SECRET || process.env.NEXTAUTH_SECRET;
  let notificationConfig: ReturnType<typeof notificationResetConfig>;
  let resetOrigin: URL;
  try {
    notificationConfig = notificationResetConfig();
    if (!secret || (!notificationConfig && (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL))) {
      throw new Error("Missing recovery configuration");
    }
    resetOrigin = new URL(process.env.NEXTAUTH_URL || "");
    if (resetOrigin.protocol !== "https:" &&
        !(process.env.NODE_ENV !== "production" && resetOrigin.hostname === "localhost")) {
      throw new Error("Invalid reset origin");
    }
  } catch {
    console.error("Password reset email configuration missing or invalid");
    return NextResponse.json({ error: "Password recovery is temporarily unavailable." }, { status: 503 });
  }
  const user = await db.user.findUnique({ where: { email } });
  if (user) {
    const expires = Date.now() + 15 * 60_000;
    const payload = Buffer.from(JSON.stringify({ userId: user.id, expires })).toString("base64url");
    const signature = crypto.createHmac("sha256", secret!).update(payload + "." + (user.passwordHash || "")).digest("hex");
    const url = new URL("/reset-password", resetOrigin);
    url.searchParams.set("token", payload + "." + signature);
    try {
      if (notificationConfig) {
        const config = notificationConfig;
        const notification = await sendNotificationPasswordReset(config, {
          recipient: user.email,
          resetUrl: url.toString(),
          expiresAt: expires,
          idempotencyKey: "password-reset:" + crypto.createHash("sha256").update(payload).digest("hex"),
        });
        console.info("Password reset notification accepted", notification.notificationId, notification.status);
        after(async () => {
          const status = await observeNotificationStatus(config, notification.notificationId, notification.status);
          console.info("Password reset notification status", notification.notificationId, status);
        });
      } else {
        const resend = new Resend(process.env.RESEND_API_KEY);
        const result = await resend.emails.send({
          from: process.env.RESEND_FROM_EMAIL!,
          to: user.email,
          subject: "Reset your Open Job Pulse password",
          text: "Reset your password using this link (expires in 15 minutes): " + url.toString() + "\nIf you did not request this, ignore this email.",
        });
        if (result.error) throw new Error("Resend rejected reset request");
      }
    } catch {
      // Keep the externally observable response uniform for registered and
      // unregistered addresses. Never log reset tokens or recipient addresses.
      console.error("Password reset email delivery failed via " + (notificationConfig ? "Notification Service" : "Resend"));
    }
  }
  return NextResponse.json(generic);
}
