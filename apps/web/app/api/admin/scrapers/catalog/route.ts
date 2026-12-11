import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { SCRAPER_CATALOG } from "@/lib/scraper-catalog";
import { z } from "zod";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const adminId = session.user.id;
  const parsed = z.object({ id: z.string().max(100) }).safeParse(await req.json().catch(() => null));
  const item = parsed.success ? SCRAPER_CATALOG.find(p => p.id === parsed.data.id) : undefined;
  if (!item) return NextResponse.json({ error: "Unknown catalog source" }, { status: 400 });
  const membership = await db.workspaceMember.findFirst({ where: { userId: adminId }, orderBy: { joinedAt: "asc" }, select: { workspaceId: true } });
  if (!membership) return NextResponse.json({ error: "Administrator needs a workspace" }, { status: 409 });
  const result = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"catalog:" + item.id}))::text`;
    const existing = await tx.scraperConfig.findFirst({ where: { adapterType: item.adapterType, sourceUrl: item.sourceUrl }, select: { id: true } });
    if (existing) return { id: existing.id, installed: false };
    const scraper = await tx.scraperConfig.create({ data: {
      id: "catalog-" + item.id, workspaceId: membership.workspaceId, label: item.label,
      adapterType: item.adapterType, sourceUrl: item.sourceUrl, cronSchedule: item.cronSchedule,
      enabled: false, approvalStatus: "APPROVED", requestedById: adminId, reviewedById: adminId, reviewedAt: new Date(),
    } });
    await tx.adminAuditLog.create({ data: { adminId, action: "install_catalog_scraper", targetType: "scraper", targetId: scraper.id } });
    return { id: scraper.id, installed: true };
  });
  return NextResponse.json(result);
}
