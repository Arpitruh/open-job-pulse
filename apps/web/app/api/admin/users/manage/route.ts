import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { createHash } from "node:crypto";
import { z } from "zod";

const Schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("update_name"), userId: z.string().min(1), fullName: z.string().trim().min(2).max(100) }).strict(),
  z.object({ action: z.literal("unban"), userId: z.string().min(1) }).strict(),
]);
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const body = parsed.data;
  const actor = session.user.id;
  const result = await db.$transaction(async tx => {
    const user = await tx.user.findUnique({ where: { id: body.userId }, select: { id: true, email: true, role: true } });
    if (!user) return { status: 404, error: "User not found" };
    if (user.role === "ADMIN" && (body.action === "unban" || user.id !== actor)) return { status: 403, error: "Protected admin account" };
    if (body.action === "update_name") {
      const changed = await tx.userProfile.updateMany({ where: { userId: user.id }, data: { fullName: body.fullName } });
      if (!changed.count) return { status: 404, error: "Profile not found" };
    } else {
      const emailHash = createHash("sha256").update(user.email.toLowerCase()).digest("hex");
      // Only reverse an explicit admin block, not automated fraud controls.
      const removed = await tx.blockedIdentity.deleteMany({ where: { emailHash, blockedBy: { not: null } } });
      if (!removed.count) return { status: 409, error: "No reversible administrative block found" };
    }
    await tx.adminAuditLog.create({ data: { adminId: actor, targetType: "user", targetId: user.id, action: body.action === "update_name" ? "update_display_name" : "unban_user" } });
    return { status: 200, error: null };
  });
  return result.status === 200 ? NextResponse.json({ success: true }) : NextResponse.json({ error: result.error }, { status: result.status });
}
