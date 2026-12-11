import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { grantCreditsInTx } from "@ojp/ai";
import { z } from "zod";

const Schema = z.object({
  userId: z.string(),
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

  const adminId = session.user.id;
  const adminEmail = session.user.email;

  // Grant and audit entry commit together; the balance update itself is atomic.
  const newBalance = await db.$transaction(async (tx) => {
    const balance = await grantCreditsInTx(tx, {
      userId: body.userId,
      amount: body.amount,
      type: "ADMIN_GRANT",
      description: `Admin credit grant by ${adminEmail}`,
      metadata: { adminId },
      countLifetime: true,
    });
    if (balance === null) return null;

    await tx.adminAuditLog.create({
      data: {
        adminId,
        action: "grant_credits",
        targetType: "user",
        targetId: body.userId,
        metadata: { amount: body.amount, newBalance: balance },
      },
    });
    return balance;
  });

  if (newBalance === null) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true, newBalance });
}