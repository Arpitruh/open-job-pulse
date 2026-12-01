import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { z } from "zod";

const Schema = z.object({
  telegramChatId: z.string().nullable(),
  emailDigest: z.enum(["instant", "daily", "weekly", "none"]),
  profileAlerts: z.boolean().optional(),
});

export async function PUT(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: z.infer<typeof Schema>;
  try {
    body = Schema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const userId = session.user.id;
  const profile = await db.userProfile.findUnique({ where: { userId }, select: { id: true, emailDigest: true } });
  if (!profile) return NextResponse.json({ error: "Complete your profile first." }, { status: 409 });
  await db.$transaction(async tx => {
    await tx.userProfile.update({ where: { userId }, data: { telegramChatId: body.telegramChatId, emailDigest: body.emailDigest } });
    if (profile.emailDigest !== body.emailDigest) await tx.emailDigestBatch.updateMany({
      where: { userId, status: "pending", digestType: { not: body.emailDigest } }, data: { status: "cancelled" },
    });
    if (body.profileAlerts !== undefined) {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { profileAlertSince: true } });
      if (!!user.profileAlertSince !== body.profileAlerts) await tx.user.updateMany({
        where: { id: userId, profileAlertSince: user.profileAlertSince },
        data: { profileAlertSince: body.profileAlerts ? new Date() : null, profileAlertCursorAt: null, profileAlertCursorId: null, profileAlertLastCheckedAt: null },
      });
    }
  });

  return NextResponse.json({ success: true });
}