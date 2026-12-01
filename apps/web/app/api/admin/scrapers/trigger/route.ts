import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { queueScraper } from "@/lib/discovery-queue";
import { z } from "zod";

const Schema = z.object({ scraperId: z.string().min(1).max(100) });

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

  const scraper = await db.scraperConfig.findUnique({
    where: { id: body.scraperId },
  });

  if (!scraper) {
    return NextResponse.json({ error: "Scraper not found" }, { status: 404 });
  }

  if (!scraper.enabled) return NextResponse.json({ error: "Scraper disabled" }, { status: 409 });
  if (scraper.lastRunAt && Date.now() - scraper.lastRunAt.getTime() < 300000)
    return NextResponse.json({ error: "Scraper cooldown active" }, { status: 429, headers: { "Retry-After": "300" } });
  if (!(await queueScraper(scraper))) return NextResponse.json({ error: "Queue temporarily unavailable" }, { status: 503 });

  await db.adminAuditLog.create({
    data: {
      adminId: session.user.id,
      action: "trigger_scraper",
      targetType: "scraper",
      targetId: body.scraperId,
    },
  });

  return NextResponse.json({ success: true });
}