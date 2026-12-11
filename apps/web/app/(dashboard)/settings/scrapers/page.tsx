import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db, allowedScraperPortals } from "@ojp/db";
import { loadScraperAccess } from "@/lib/scraper-access";
import SourceAccessCatalog from "@/components/settings/SourceAccessCatalog";
import { redirect } from "next/navigation";
import ScraperSettings from "@/components/settings/ScraperSettings";

export default async function ScrapersPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");

  const access = await loadScraperAccess(session.user.id);
  const counts = await db.scraperConfig.groupBy({ by: ["adapterType"], where: { enabled: true, approvalStatus: "APPROVED" }, _count: { _all: true } });
  const workspace = await db.workspaceMember.findFirst({
    where: { userId: session.user.id },
    select: { workspaceId: true },
  });

  const scrapers = workspace
    ? await db.scraperConfig.findMany({
        where: { workspaceId: workspace.workspaceId },
        orderBy: { createdAt: "desc" },
      })
    : [];

  const serialized = scrapers.map((s) => ({
    id: s.id,
    label: s.label,
    adapterType: s.adapterType,
    sourceUrl: s.sourceUrl,
    cronSchedule: s.cronSchedule,
    enabled: s.enabled,
    lastRunAt: s.lastRunAt?.toISOString() ?? null,
    lastRunStatus: s.lastRunStatus,
    jobsIngested: s.jobsIngested,
    consecutiveFails: s.consecutiveFails,
    approvalStatus: s.approvalStatus,
    reviewNote: s.reviewNote,
  }));

  return (
    <div className="max-w-6xl mx-auto space-y-8"><SourceAccessCatalog access={access} counts={Object.fromEntries(counts.map(c => [c.adapterType, c._count._all]))}/><ScraperSettings
      scrapers={serialized}
      allowedPortals={allowedScraperPortals(access)}
      workspaceId={workspace?.workspaceId ?? null}
    /></div>
  );
}