import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { db } from "@ojp/db";
import { redirect } from "next/navigation";
import Board from "@/components/kanban/Board";
import { trackerSelection, trackerWhere } from "@/lib/tracker";

export default async function KanbanPage({ searchParams }: { searchParams: Promise<{ match?: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  const params = await searchParams;
  const [matches, profile] = await Promise.all([
    db.jobMatch.findMany({
      where: trackerWhere(userId), orderBy: [{ updatedAt: "desc" }, { id: "desc" }], select: trackerSelection,
    }),
    db.userProfile.findUnique({
      where: { userId }, select: { aiApiKey: true, creditBalance: true },
    }),
  ]);

  const serialized = matches.map(m => ({
    ...m,
    createdAt: m.createdAt.toISOString(), updatedAt: m.updatedAt.toISOString(),
    appliedAt: m.appliedAt?.toISOString() ?? null,
    activityLog: m.activityLog.map(a => ({ ...a, createdAt: a.createdAt.toISOString() })),
    coverLetters: m.coverLetters.map(c => ({ ...c, createdAt: c.createdAt.toISOString() })),
    jobListing: { ...m.jobListing, postedAt: m.jobListing.postedAt?.toISOString() ?? null },
  }));
  const selected = typeof params.match === "string" && matches.some(m => m.id === params.match) ? params.match : null;

  return <div className="h-full flex flex-col">
    <Board key={selected ?? "board"} initialMatches={serialized} initialSelectedId={selected} hasAiKey={!!profile?.aiApiKey} creditBalance={profile?.creditBalance ?? 0} />
  </div>;
}
