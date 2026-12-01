import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { inboxWhere } from "@/lib/alerts";
import { z } from "zod";
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read"), id: z.string().min(1).max(100) }),
  z.object({ action: z.literal("read_all") }),
]);
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  const where = { ...inboxWhere(session.user.id), readAt: null, ...(parsed.data.action === "read" ? { id: parsed.data.id } : {}) };
  await db.jobAlert.updateMany({ where, data: { readAt: new Date() } });
  return NextResponse.json({ ok: true });
}
