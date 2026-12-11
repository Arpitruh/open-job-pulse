import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";

export const dynamic = "force-dynamic";

// GDPR data export: everything stored about the signed-in user, as one JSON
// download. Secrets are never included — not the password hash, the
// encrypted AI key, the webhook signing secret or Stripe identifiers — only
// whether they are set.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const userId = session.user.id;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true, email: true, role: true, phoneNumber: true, phoneVerified: true,
      linkedinId: true, linkedinProfileUrl: true, linkedinName: true,
      identityLockedAt: true, createdAt: true, updatedAt: true,
      passwordHash: true,
      profile: {
        select: {
          fullName: true, headline: true, rawResumeText: true, parsedSkills: true,
          targetTitles: true, excludedTerms: true, minimumSalary: true, preferredMode: true,
          embeddingEngine: true, aiProvider: true, aiApiKey: true, creditBalance: true,
          creditsLifetime: true, telegramChatId: true, emailDigest: true, webhookUrl: true,
          updatedAt: true,
        },
      },
      subscription: {
        select: {
          status: true, trialEnd: true, currentPeriodStart: true, currentPeriodEnd: true,
          cancelAtPeriodEnd: true, createdAt: true, plan: { select: { name: true, interval: true } },
        },
      },
      matches: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true, status: true, similarityScore: true, scoreBreakdown: true, notes: true,
          appliedAt: true, followUpAt: true, followUpNote: true, createdAt: true, updatedAt: true,
          jobListing: { select: { jobTitle: true, companyName: true, locationRaw: true, applyUrl: true, sourcePortal: true } },
          activityLog: { orderBy: { createdAt: "asc" }, select: { type: true, payload: true, createdAt: true } },
        },
      },
      coverLetters: {
        orderBy: { createdAt: "asc" },
        select: { jobMatchId: true, tone: true, length: true, openingStyle: true, content: true, versions: true, aiModel: true, createdAt: true },
      },
      optimizationRuns: {
        orderBy: { createdAt: "asc" },
        select: { jobMatchId: true, status: true, overallScore: true, atsScore: true, report: true, aiModel: true, createdAt: true, completedAt: true },
      },
      skillsGapReports: {
        orderBy: { createdAt: "asc" },
        select: { status: true, listingsAnalyzed: true, report: true, triggerType: true, createdAt: true, completedAt: true },
      },
      creditTransactions: {
        orderBy: { createdAt: "asc" },
        select: { type: true, amount: true, balance: true, description: true, createdAt: true },
      },
      notifications: {
        orderBy: { sentAt: "asc" },
        select: { channel: true, destination: true, delivered: true, sentAt: true },
      },
    },
  });

  if (!user) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const proposedSources = await db.scraperConfig.findMany({
    where: { requestedById: userId },
    select: { label: true, adapterType: true, sourceUrl: true, approvalStatus: true, createdAt: true },
  });

  const { passwordHash, profile, ...account } = user;
  const { aiApiKey, ...profileData } = profile ?? ({} as NonNullable<typeof profile>);

  const body = {
    exportedAt: new Date().toISOString(),
    account: { ...account, hasPassword: !!passwordHash },
    profile: profile ? { ...profileData, aiApiKeyConfigured: !!aiApiKey } : null,
    proposedSources,
  };

  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="openjobpulse-export-${date}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
