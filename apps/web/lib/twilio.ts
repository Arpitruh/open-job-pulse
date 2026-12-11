import twilio from "twilio";
import { Redis } from "ioredis";
import { errorMessage } from "@ojp/ai";

const client = twilio(
  process.env.TWILIO_ACCOUNT_SID!,
  process.env.TWILIO_AUTH_TOKEN!
);

// lazyConnect: no connection until the first command, so importing this
// module during `next build` does not try to reach Redis.
const redis = new Redis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: 3,
  lazyConnect: true,
});

const SERVICE_SID = process.env.TWILIO_VERIFY_SERVICE_SID!;
const MAX_ATTEMPTS = 3;
const WINDOW_SECONDS = 15 * 60; // 15 minutes

// ── Rate Limiting ────────────────────────────────────────────────────────────

export async function checkOtpRateLimit(phone: string): Promise<{
  allowed: boolean;
  attemptsLeft: number;
  resetIn: number;
}> {
  const key = `otp:rate:${phone}`;
  const attempts = await redis.incr(key);

  if (attempts === 1) {
    await redis.expire(key, WINDOW_SECONDS);
  }

  const ttl = await redis.ttl(key);

  if (attempts > MAX_ATTEMPTS) {
    return { allowed: false, attemptsLeft: 0, resetIn: ttl };
  }

  return {
    allowed: true,
    attemptsLeft: MAX_ATTEMPTS - attempts,
    resetIn: ttl,
  };
}

// ── Send OTP ─────────────────────────────────────────────────────────────────

export type OtpChannel = "sms" | "whatsapp";

export async function sendOtp(
  phone: string,
  channel: OtpChannel = "sms"
): Promise<{ success: boolean; error?: string }> {
  try {
    await client.verify.v2
      .services(SERVICE_SID)
      .verifications.create({ to: phone, channel });
    return { success: true };
  } catch (err) {
    console.error("[Twilio] sendOtp error:", errorMessage(err));
    return { success: false, error: errorMessage(err) };
  }
}

// ── Verify OTP ───────────────────────────────────────────────────────────────

export async function verifyOtp(
  phone: string,
  code: string
): Promise<{ valid: boolean; error?: string }> {
  try {
    const check = await client.verify.v2
      .services(SERVICE_SID)
      .verificationChecks.create({ to: phone, code });
    return { valid: check.status === "approved" };
  } catch (err) {
    console.error("[Twilio] verifyOtp error:", errorMessage(err));
    return { valid: false, error: errorMessage(err) };
  }
}

// ── Normalize to E.164 ───────────────────────────────────────────────────────

export function normalizePhone(phone: string): string {
  // Strip everything except digits and leading +
  const cleaned = phone.replace(/[^\d+]/g, "");
  if (!cleaned.startsWith("+")) return `+${cleaned}`;
  return cleaned;
}