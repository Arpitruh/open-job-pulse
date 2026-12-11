import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { z } from "zod";

// Set or clear a follow-up reminder on a tracked job. The worker sends it
// once (Telegram and/or email) when followUpAt passes. Changing the time
// re-arms a reminder that was already sent.
const Schema = z.object({
  matchId: z.string(),
  followUpAt: z.string().datetime({ offset: true }).nullable(),
  note: z.string().trim().max(500).optional(),
});

const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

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

  const match = await db.jobMatch.findFirst({
    where: { id: body.matchId, userId: session.user.id },
    select: { id: true },
  });
  if (!match) {
    return NextResponse.json({ error: "Match not found" }, { status: 404 });
  }

  let followUpAt: Date | null = null;
  if (body.followUpAt) {
    followUpAt = new Date(body.followUpAt);
    const now = Date.now();
    if (followUpAt.getTime() < now - 60_000) {
      return NextResponse.json({ error: "Pick a time in the future" }, { status: 400 });
    }
    if (followUpAt.getTime() > now + MAX_AHEAD_MS) {
      return NextResponse.json({ error: "Reminders can be at most a year ahead" }, { status: 400 });
    }
  }

  const updated = await db.jobMatch.update({
    where: { id: match.id },
    data: {
      followUpAt,
      followUpNote: followUpAt ? body.note || null : null,
      followUpSentAt: null,
      activityLog: {
        create: {
          type: followUpAt ? "reminder_set" : "reminder_cleared",
          payload: { followUpAt: followUpAt?.toISOString() ?? null, changedAt: new Date().toISOString() },
        },
      },
    },
    select: { followUpAt: true, followUpNote: true, followUpSentAt: true },
  });

  return NextResponse.json({
    success: true,
    followUpAt: updated.followUpAt?.toISOString() ?? null,
    followUpNote: updated.followUpNote,
    followUpSentAt: null,
  });
}
