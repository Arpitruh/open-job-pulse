import twilio from "twilio";
import { consumeLimit } from "./api-security";

const client = twilio(
  process.env.TWILIO_ACCOUNT_SID!,
  process.env.TWILIO_AUTH_TOKEN!
);

const SERVICE_SID = process.env.TWILIO_VERIFY_SERVICE_SID!;
const MAX_ATTEMPTS = 3;
const WINDOW_SECONDS = 15 * 60; // 15 minutes

// ── Rate Limiting ────────────────────────────────────────────────────────────

export async function checkOtpRateLimit(phone: string): Promise<{
  allowed: boolean;
  attemptsLeft: number;
  resetIn: number;
}> {
  return consumeLimit("otp-phone-send", phone, MAX_ATTEMPTS, WINDOW_SECONDS);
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
  } catch (err: any) {
    console.error("[Twilio] sendOtp failed");
    return { success: false, error: "Verification provider unavailable" };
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
  } catch (err: any) {
    console.error("[Twilio] verifyOtp failed");
    return { valid: false, error: "Verification provider unavailable" };
  }
}

// ── Normalize to E.164 ───────────────────────────────────────────────────────

export function normalizePhone(phone: string): string {
  // Strip everything except digits and leading +
  const cleaned = phone.replace(/[^\d+]/g, "");
  if (!cleaned.startsWith("+")) return `+${cleaned}`;
  return cleaned;
}