import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { z } from "zod";
import cron from "node-cron";
import { validateSource } from "@ojp/queue/src/source-policy";
import { queueScraper } from "@/lib/discovery-queue";

const CreateSchema = z.object({
  label: z.string().min(1).max(100),
  adapterType: z.enum(["GREENHOUSE", "LEVER", "RSS_ATOM", "WORKDAY", "ASHBY"]),
  sourceUrl: z.string().url(),
  cronSchedule: z.string().default("0 */4 * * *"),
  workspaceId: z.string(),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: z.infer<typeof CreateSchema>;
  try {
    body = CreateSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  let sourceUrl: string;
  try {
    sourceUrl = validateSource(body.adapterType, body.sourceUrl);
    if (!cron.validate(body.cronSchedule) || !["0 */4 * * *", "0 */6 * * *", "0 */12 * * *", "0 8 * * *", "0 0 * * *", "0 */2 * * *"].includes(body.cronSchedule)) {
      return NextResponse.json({ error: "Select a supported schedule (at least two hours apart)." }, { status: 400 });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid source" }, { status: 400 });
  }
  // Verify user is member of workspace
  const membership = await db.workspaceMember.findFirst({
    where: { userId: session.user.id, workspaceId: body.workspaceId },
  });

  if (!membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const count = await db.scraperConfig.count({ where: { workspaceId: body.workspaceId } });
  if (count >= 15) return NextResponse.json({ error: "Maximum 15 sources per workspace." }, { status: 400 });
  const configured = await db.scraperConfig.findMany({ where: { workspaceId: body.workspaceId }, select: { adapterType: true, sourceUrl: true } });
  const existing = configured.some(source => {
    try { return source.adapterType === body.adapterType && validateSource(source.adapterType, source.sourceUrl) === sourceUrl; } catch { return false; }
  });
  if (existing) return NextResponse.json({ error: "This source is already configured." }, { status: 409 });
  const scraper = await db.scraperConfig.create({
    data: {
      workspaceId: body.workspaceId,
      label: body.label,
      adapterType: body.adapterType,
      sourceUrl,
      cronSchedule: body.cronSchedule,
    },
  });

  const queued = await queueScraper(scraper);
  return NextResponse.json({ success: true, scraper, queued });
}

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "ID required" }, { status: 400 });
  }

  // Verify ownership
  const scraper = await db.scraperConfig.findFirst({
    where: {
      id,
      workspace: { members: { some: { userId: session.user.id } } },
    },
  });

  if (!scraper) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await db.scraperConfig.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = z.object({ id: z.string().min(1) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const scraper = await db.scraperConfig.findFirst({
    where: { id: parsed.data.id, enabled: true, workspace: { members: { some: { userId: session.user.id } } } },
  });
  if (!scraper) return NextResponse.json({ error: "Enabled source not found" }, { status: 404 });
  if (scraper.lastRunAt && Date.now() - scraper.lastRunAt.getTime() < 300000)
    return NextResponse.json({ error: "Please wait five minutes before running this source again." }, { status: 429 });
  const queued = await queueScraper(scraper);
  return NextResponse.json({ queued }, { status: queued ? 202 : 503 });
}
