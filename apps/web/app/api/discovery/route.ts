import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { db, Prisma, canAccessScraperPortal } from "@ojp/db";
import { loadScraperAccess } from "@/lib/scraper-access";
import { companyKey, scoreListing, similaritiesForProfile } from "@ojp/ai";
import { filterSchema } from "@/lib/discovery";

// Discover page actions. Ported from the phase3/worker-operations branch
// (private imports and saved-search alerts are not part of this port).

const MAX_WATCHES = 50;
const MAX_SEARCHES = 30;

const text = (max: number) => z.string().trim().min(1).max(max);
const Schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), listingId: text(100) }),
  z.object({ action: z.literal("watch"), company: text(100) }),
  z.object({ action: z.literal("unwatch"), company: text(100) }),
  z.object({ action: z.literal("save_search"), name: text(70), filters: filterSchema }),
  z.object({ action: z.literal("delete_search"), id: text(100) }),
]);

const listingSelect = {
  id: true, jobTitle: true, companyName: true, descriptionRaw: true, workMode: true, baseSalaryMax: true, sourcePortal: true,
} as const;

const profileSelect = {
  userId: true, minimumSalary: true, preferredMode: true, excludedTerms: true,
  targetTitles: true, parsedSkills: true, embeddingEngine: true,
} as const;

/** Add a listing to the user's board, scored with the same rules as automatic matches. */
async function saveListing(userId: string, listingId: string) {
  const [listing, profile, membership, access] = await Promise.all([
    
    db.jobListing.findFirst({ where: { id: listingId, isFlagged: false }, select: listingSelect }),
    db.userProfile.findUnique({ where: { userId }, select: profileSelect }),
    db.workspaceMember.findFirst({ where: { userId }, orderBy: { joinedAt: "asc" }, select: { workspaceId: true } }),
    loadScraperAccess(userId),
  ]);
  if (!listing) return { status: 404 as const, error: "Listing not found." };
  if (!canAccessScraperPortal(access, listing.sourcePortal)) return { status: 403 as const, error: "Upgrade to access this job source." };
  if (!membership) return { status: 409 as const, error: "Your account has no workspace." };

  const similarity = profile ? (await similaritiesForProfile(userId, [listing.id])).get(listing.id) ?? null : null;
  const scored = profile ? scoreListing(listing, profile, similarity) : null;
  // A deliberate save is kept even if automatic matching would have skipped it.
  const similarityScore = scored?.similarityScore ?? Math.max(0, Math.min(1, similarity ?? 0));
  const scoreBreakdown: Prisma.InputJsonValue = {
    ...(scored?.scoreBreakdown ?? { matched: [], penalised: [], method: similarity === null ? "keyword" : "semantic" }),
    savedManually: true,
  };

  const match = await db.jobMatch.upsert({
    where: { userId_jobListingId: { userId, jobListingId: listing.id } },
    update: {}, // keep an existing card and its status
    create: {
      userId,
      jobListingId: listing.id,
      workspaceId: membership.workspaceId,
      similarityScore,
      scoreBreakdown,
      activityLog: {
        create: {
          type: "status_change",
          payload: { from: null, to: "DISCOVERED", changedAt: new Date().toISOString(), autoMatched: false },
        },
      },
    },
    select: { id: true },
  });
  return { status: 200 as const, matchId: match.id };
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the required fields and try again." }, { status: 400 });
  const body = parsed.data;

  try {
    switch (body.action) {
      case "save": {
        const result = await saveListing(userId, body.listingId);
        if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
        return NextResponse.json({ ok: true, matchId: result.matchId });
      }
      case "watch": {
        const key = companyKey(body.company);
        const [count, existing] = await Promise.all([
          db.companyWatch.count({ where: { userId } }),
          db.companyWatch.findUnique({ where: { userId_companyKey: { userId, companyKey: key } }, select: { id: true } }),
        ]);
        if (!existing && count >= MAX_WATCHES) {
          return NextResponse.json({ error: `You can watch up to ${MAX_WATCHES} companies.` }, { status: 400 });
        }
        await db.companyWatch.upsert({
          where: { userId_companyKey: { userId, companyKey: key } },
          create: { userId, companyKey: key, companyName: body.company },
          update: {},
        });
        break;
      }
      case "unwatch":
        await db.companyWatch.deleteMany({ where: { userId, companyKey: companyKey(body.company) } });
        break;
      case "save_search": {
        const [count, existing] = await Promise.all([
          db.savedSearch.count({ where: { userId } }),
          db.savedSearch.findUnique({ where: { userId_name: { userId, name: body.name } }, select: { id: true } }),
        ]);
        if (!existing && count >= MAX_SEARCHES) {
          return NextResponse.json({ error: `You can save up to ${MAX_SEARCHES} searches.` }, { status: 400 });
        }
        await db.savedSearch.upsert({
          where: { userId_name: { userId, name: body.name } },
          create: { userId, name: body.name, filters: body.filters },
          update: { filters: body.filters },
        });
        break;
      }
      case "delete_search":
        await db.savedSearch.deleteMany({ where: { id: body.id, userId } });
        break;
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[Discovery] Action failed:", body.action, error);
    return NextResponse.json({ error: "Could not complete this action. Please retry." }, { status: 500 });
  }
}
