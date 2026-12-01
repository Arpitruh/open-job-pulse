import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { z } from "zod";
import { createHash } from "node:crypto";
import { safePublicUrl } from "@ojp/queue/src/source-policy";
import { companyKey, EMPLOYMENT_TYPES, inferExperienceLevel } from "@ojp/queue/src/job-metadata";
import { prepareFitProfile, scoreJobFit } from "@ojp/queue/src/job-fit";
import { fitProfileSelection } from "@/lib/recommendations";
import { enabledSearchReset } from "@/lib/alerts";
import { filterSchema, visibleListing } from "@/lib/discovery-filters";

const str = (max: number) => z.string().trim().min(1).max(max);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), listingId: str(100) }),
  z.object({ action: z.literal("import"), url: str(2048), title: str(160), company: str(100),
    location: z.string().trim().max(160).default(""),
    description: z.string().max(20000).default(""),
    workMode: z.enum(["REMOTE", "HYBRID", "ON_SITE"]),
    employmentType: z.enum(EMPLOYMENT_TYPES).default("UNKNOWN"),
    deadline: z.union([z.literal(""), z.iso.date()]).default(""),
  }),
  z.object({ action: z.literal("watch"), company: str(100) }),
  z.object({ action: z.literal("unwatch"), company: str(100) }),
  z.object({ action: z.literal("save_search"), name: str(70), filters: filterSchema }),
  z.object({ action: z.literal("search_alert"), id: str(100), enabled: z.boolean() }),
  z.object({ action: z.literal("delete_search"), id: str(100) }),
]);

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the required fields and try again." }, { status: 400 });
  const body = parsed.data;
  try {
    if (body.action === "watch") {
      const key = companyKey(body.company);
      if (await db.companyWatch.count({ where: { userId } }) >= 50 &&
          !await db.companyWatch.findUnique({ where: { userId_companyKey: { userId, companyKey: key } } }))
        return NextResponse.json({ error: "Maximum 50 watched companies." }, { status: 400 });
      await db.companyWatch.upsert({
        where: { userId_companyKey: { userId, companyKey: key } },
        create: { userId, companyKey: key, companyName: body.company }, update: {},
      });
    } else if (body.action === "unwatch") {
      await db.companyWatch.deleteMany({ where: { userId, companyKey: companyKey(body.company) } });
    } else if (body.action === "save_search") {
      if (await db.savedSearch.count({ where: { userId } }) >= 30 &&
          !await db.savedSearch.findUnique({ where: { userId_name: { userId, name: body.name } } }))
        return NextResponse.json({ error: "Maximum 30 saved searches." }, { status: 400 });
      const previous = await db.savedSearch.findUnique({ where: { userId_name: { userId, name: body.name } } });
      await db.savedSearch.upsert({
        where: { userId_name: { userId, name: body.name } },
        create: { userId, name: body.name, filters: body.filters },
        update: { filters: body.filters, ...enabledSearchReset(!!previous?.alertSince) },
      });
    } else if (body.action === "search_alert") {
      const search = await db.savedSearch.findFirst({ where: { id: body.id, userId }, select: { alertSince: true } });
      if (!search) return NextResponse.json({ error: "Saved search not found." }, { status: 404 });
      if (!!search.alertSince !== body.enabled) await db.savedSearch.updateMany({ where: { id: body.id, userId, alertSince: search.alertSince }, data: enabledSearchReset(body.enabled) });
    } else if (body.action === "delete_search") {
      await db.savedSearch.deleteMany({ where: { id: body.id, userId } });
    } else {
      const membership = await db.workspaceMember.findFirst({ where: { userId }, orderBy: { joinedAt: "asc" }, select: { workspaceId: true } });
      if (!membership) return NextResponse.json({ error: "Your account has no workspace." }, { status: 409 });
      const listingId = await db.$transaction(async tx => {
        let id: string;
        if (body.action === "save") {
          const listing = await tx.jobListing.findFirst({ where: { ...visibleListing(userId), id: body.listingId }, select: { id: true } });
          if (!listing) return null;
          id = listing.id;
        } else {
          const url = safePublicUrl(body.url);
          url.hash = "";
          const applyUrl = url.toString();
          const existing = await tx.jobListing.findFirst({ where: { ...visibleListing(userId), applyUrl }, select: { id: true } });
          if (existing) id = existing.id;
          else {
            // A private hash prevents a manually entered description from overwriting a shared source.
            const contentHash = createHash("sha256").update(JSON.stringify(["private", userId, applyUrl])).digest("hex");
            const listing = await tx.jobListing.upsert({
              where: { contentHash }, update: {},
              create: { contentHash, ownerUserId: userId, sourcePortal: "Manual", applyUrl,
                companyName: body.company, companyKey: companyKey(body.company), jobTitle: body.title,
                descriptionRaw: body.description, locationRaw: body.location || "Not specified", workMode: body.workMode,
                employmentType: body.employmentType, experienceLevel: inferExperienceLevel(body.title), currency: null,
                deadlineAt: body.deadline ? new Date(body.deadline + "T23:59:59.999Z") : null },
              select: { id: true },
            });
            id = listing.id;
          }
        }
        // Preserve any existing application. Score a new save from the current
        // profile immediately; browsing alone never creates tracking records.
        const [profile, job] = await Promise.all([
          tx.userProfile.findUnique({ where: { userId }, select: fitProfileSelection }),
          tx.jobListing.findFirst({ where: { ...visibleListing(userId), id }, select: {
            jobTitle: true, descriptionRaw: true, locationRaw: true, workMode: true,
            currency: true, baseSalaryMin: true, baseSalaryMax: true,
          } }),
        ]);
        if (!job) return null;
        const fit = profile ? scoreJobFit(prepareFitProfile(profile), job) : null;
        await tx.jobMatch.upsert({
          where: { userId_jobListingId: { userId, jobListingId: id } }, update: {},
          create: { userId, jobListingId: id, workspaceId: membership.workspaceId, similarityScore: fit?.score ?? 0,
            scoreBreakdown: fit?.breakdown ?? { unscored: true, matched: [], penalised: [] },
            activityLog: { create: { type: "status_change", payload: { from: null, to: "DISCOVERED", changedAt: new Date().toISOString(), autoMatched: false } } } },
        });
        return id;
      });
      if (!listingId) return NextResponse.json({ error: "Listing not found." }, { status: 404 });
      return NextResponse.json({ ok: true, listingId });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (body.action === "import" && error instanceof Error && (error.message.includes("public HTTPS") || error instanceof TypeError))
      return NextResponse.json({ error: "Use a valid public HTTPS job link." }, { status: 400 });
    console.error("[Discovery] Request failed", error instanceof Error ? error.name : "Unknown");
    return NextResponse.json({ error: "Could not complete this action. Please retry." }, { status: 500 });
  }
}
