import { NextRequest, NextResponse, after } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { z } from "zod";
import { MATCH_STATUSES, changeTrackerStatus, changeTrackerNotes } from "@/lib/tracker";
import { loadBoardMatches, loadBoardDetail } from "@/lib/board-data";
import { publishUserEvent } from "@ojp/queue/src/realtime-redis";

const matchId = z.string().min(1).max(100);
const UpdateSchema = z.object({ matchId, status: z.enum(MATCH_STATUSES) });
const NoteSchema = z.object({ matchId, notes: z.string().max(5000) });

function conflictOrFailure(error: unknown) {
  if (typeof error === "object" && error !== null && "code" in error && error.code === "P2025") {
    return NextResponse.json({ error: "This job changed in another session. Refresh and try again." }, { status: 409 });
  }
  console.error("[Tracker] Database update failed");
  return NextResponse.json({ error: "Could not update the tracker. Please try again." }, { status: 500 });
}

export async function PATCH(req: NextRequest) {
  const userId = (await getServerSession(authOptions))?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = UpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { matchId, status } = parsed.data;

  try {
    // Status and activity commit atomically before optional realtime delivery.
    const result = await changeTrackerStatus(db, userId, matchId, status);
    if (!result) return NextResponse.json({ error: "Match not found" }, { status: 404 });
    if (result.changed) after(async () => {
      await publishUserEvent(userId, "match_status_updated", {
        matchId, status: result.match.status, updatedAt: result.match.updatedAt.toISOString(),
      });
    });
    return NextResponse.json({ success: true, match: result.match });
  } catch (error) {
    return conflictOrFailure(error);
  }
}

export async function PUT(req: NextRequest) {
  const userId = (await getServerSession(authOptions))?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = NoteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { matchId, notes } = parsed.data;

  try {
    const match = await changeTrackerNotes(db, userId, matchId, notes);
    if (!match) return NextResponse.json({ error: "Match not found" }, { status: 404 });
    return NextResponse.json({ success: true, match });
  } catch (error) {
    return conflictOrFailure(error);
  }
}

export async function GET(req: NextRequest) {
  const userId = (await getServerSession(authOptions))?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = req.nextUrl.searchParams.get("match");
  const headers = { "Cache-Control": "private, no-store" };
  if (id !== null) {
    if (!matchId.safeParse(id).success) return NextResponse.json({ error: "Invalid match" }, { status: 400, headers });
    const match = await loadBoardDetail(db,userId,id);
    if (!match) return NextResponse.json({ error: "Match not found" }, { status: 404, headers });
    return NextResponse.json({ match }, { headers });
  }
  return NextResponse.json({ matches: await loadBoardMatches(db,userId) }, { headers });
}
