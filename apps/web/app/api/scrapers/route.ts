import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db, canAccessScraperAdapter } from "@ojp/db";
import { loadScraperAccess } from "@/lib/scraper-access";
import { publicHttpsUrlError } from "@ojp/ai";
import { z } from "zod";

// Listings from every approved scraper feed one shared pool that is matched
// against eligible users, so a user's new source is a proposal: it stays disabled
// until an admin approves it. Admins' own sources are approved immediately.

const CreateSchema = z.object({
  label: z.string().trim().min(1).max(100),
  // CUSTOM_PLUGIN has no worker adapter, so it cannot be proposed.
  adapterType: z.enum(["GREENHOUSE", "LEVER", "RSS_ATOM", "WORKDAY", "ASHBY"]),
  sourceUrl: z.string().url().max(2000),
  cronSchedule: z.enum(["0 */1 * * *", "0 */4 * * *", "0 */8 * * *", "0 8 * * *"]).default("0 */4 * * *"),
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

  const access = await loadScraperAccess(session.user.id);
  if (!canAccessScraperAdapter(access, body.adapterType)) return NextResponse.json({ error: "Upgrade to propose a source from this provider." }, { status: 403 });
  const urlError = publicHttpsUrlError(body.sourceUrl);
  if (urlError) {
    return NextResponse.json({ error: urlError }, { status: 400 });
  }
  // Ashby boards are read through Ashby's API, so only its own hosts make sense.
  if (body.adapterType === "ASHBY" && !["jobs.ashbyhq.com", "api.ashbyhq.com"].includes(new URL(body.sourceUrl).hostname)) {
    return NextResponse.json({ error: "Use an Ashby job board URL, e.g. https://jobs.ashbyhq.com/Ashby" }, { status: 400 });
  }

  // Verify user is member of workspace
  const membership = await db.workspaceMember.findFirst({
    where: { userId: session.user.id, workspaceId: body.workspaceId },
  });

  if (!membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const isAdmin = session.user.role === "ADMIN";

  const scraper = await db.scraperConfig.create({
    data: {
      workspaceId: body.workspaceId,
      label: body.label,
      adapterType: body.adapterType,
      sourceUrl: body.sourceUrl,
      cronSchedule: body.cronSchedule,
      requestedById: session.user.id,
      ...(isAdmin
        ? { approvalStatus: "APPROVED", enabled: true, reviewedById: session.user.id, reviewedAt: new Date() }
        : { approvalStatus: "PENDING", enabled: false }),
    },
  });

  return NextResponse.json({ success: true, scraper, pendingReview: !isAdmin });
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

  // Approved sources feed every user's matches; only admins remove them.
  if (scraper.approvalStatus === "APPROVED" && session.user.role !== "ADMIN") {
    return NextResponse.json(
      { error: "Approved sources are shared with eligible users. Ask an admin to remove it." },
      { status: 403 }
    );
  }

  await db.scraperConfig.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
