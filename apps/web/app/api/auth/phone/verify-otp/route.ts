import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { verifyOtp, normalizePhone } from "@/lib/twilio";
import { consumeLimit } from "@/lib/api-security";
import { createHash } from "node:crypto";

const Schema = z.object({
  phone: z.string().min(7).max(20),
  code: z.string().regex(/^\d{6}$/),
});

export async function POST(req: NextRequest) {
  // ── Auth check ────────────────────────────────────────────────────────────
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const userId = session.user.id;

  // ── Parse body ────────────────────────────────────────────────────────────
  let body: z.infer<typeof Schema>;
  try {
    body = Schema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const phone = normalizePhone(body.phone);

  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return NextResponse.json({ error: "Invalid phone number" }, { status: 400 });
  const phoneHash = createHash("sha256").update(phone).digest("hex");
  const [owner, existing, blocked] = await Promise.all([
    db.user.findUnique({ where: { id: userId } }),
    db.user.findUnique({ where: { phoneNumber: phone } }),
    db.blockedIdentity.findUnique({ where: { phoneHash } }),
  ]);
  if (!owner || owner.phoneVerified || (existing && existing.id !== userId) || blocked)
    return NextResponse.json({ error: "This phone cannot be verified" }, { status: 409 });
  const limit = await consumeLimit("otp-phone-verify", phone, 8, 900).catch(() => null);
  if (!limit) return NextResponse.json({ error: "Verification temporarily unavailable" }, { status: 503 });
  if (!limit.allowed) return NextResponse.json({ error: "Too many attempts" }, { status: 429, headers: { "Retry-After": String(limit.resetIn) } });

  // ── Verify OTP ────────────────────────────────────────────────────────────
  const result = await verifyOtp(phone, body.code);
  if (!result.valid) {
    return NextResponse.json(
      { error: "Invalid or expired code. Please try again." },
      { status: 400 }
    );
  }

  let identityLocked: boolean;
  try {
    identityLocked = await db.$transaction(async (tx) => {
      if (await tx.blockedIdentity.findUnique({ where: { phoneHash } })) throw new Error("Phone unavailable");
      const changed = await tx.user.updateMany({ where: { id: userId, phoneVerified: false }, data: { phoneNumber: phone, phoneVerified: true } });
      if (changed.count !== 1) throw new Error("Phone unavailable");
      await tx.user.updateMany({ where: { id: userId, linkedinId: { not: null }, identityLockedAt: null }, data: { identityLockedAt: new Date() } });
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { identityLockedAt: true } });
      return !!user.identityLockedAt;
    });
  } catch {
    return NextResponse.json({ error: "This phone cannot be verified" }, { status: 409 });
  }

  return NextResponse.json({
    success: true,
    phoneVerified: true,
    identityLocked,
    nextStep: identityLocked ? "/dashboard" : "/onboarding/connect-linkedin",
  });
}