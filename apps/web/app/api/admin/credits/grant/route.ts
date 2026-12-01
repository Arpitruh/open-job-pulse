import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { z } from "zod";
import { grantCredits } from "@/lib/credit-ledger";

const Schema = z.object({
  userId: z.string().min(1).max(100),
  amount: z.number().int().min(1).max(10000),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: z.infer<typeof Schema>;
  try {
    body = Schema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const profile = await db.userProfile.findUnique({
    where: { userId: body.userId },
    select: { creditBalance: true },
  });

  if (!profile) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const newBalance = await db.$transaction(async tx => {
    const grant = await grantCredits(tx, { userId: body.userId, amount: body.amount, type: "ADMIN_GRANT",
      description: "Admin credit grant", metadata: { adminId: session.user.id } });
    await tx.adminAuditLog.create({ data: {
      adminId: session.user.id, action: "grant_credits", targetType: "user", targetId: body.userId,
      metadata: { amount: body.amount, newBalance: grant.balance },
    } });
    return grant.balance;
  });

  return NextResponse.json({ success: true, newBalance });
}