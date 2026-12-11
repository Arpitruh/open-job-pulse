import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { z } from "zod";

// Approve or reject a user-proposed job source. Approval enables it, so the
// worker's hourly schedule reload starts running it and its listings join
// the shared pool. Rejection keeps it disabled with an optional note that
// the proposer sees.
const Schema = z.object({
  scraperId: z.string(),
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional(),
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

  const scraper = await db.scraperConfig.findUnique({ where: { id: body.scraperId }, select: { id: true } });
  if (!scraper) {
    return NextResponse.json({ error: "Scraper not found" }, { status: 404 });
  }

  const approved = body.decision === "approve";
  await db.$transaction([
    db.scraperConfig.update({
      where: { id: body.scraperId },
      data: {
        approvalStatus: approved ? "APPROVED" : "REJECTED",
        enabled: approved,
        reviewedById: session.user.id,
        reviewedAt: new Date(),
        reviewNote: body.note || null,
      },
    }),
    db.adminAuditLog.create({
      data: {
        adminId: session.user.id,
        action: approved ? "approve_scraper" : "reject_scraper",
        targetType: "scraper",
        targetId: body.scraperId,
        metadata: body.note ? { note: body.note } : undefined,
      },
    }),
  ]);

  return NextResponse.json({ success: true });
}
