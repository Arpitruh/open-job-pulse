import { getPageSession } from "@/lib/server-session";
import { db } from "@ojp/db";
import { redirect } from "next/navigation";
import Board from "@/components/kanban/Board";
import { loadBoardMatches } from "@/lib/board-data";
import { getDashboardContext } from "@/lib/dashboard-context";

export default async function KanbanPage({ searchParams }: { searchParams: Promise<{ match?: string }> }) {
  const session = await getPageSession();
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  const params = await searchParams;
  const [matches, { profile }] = await Promise.all([
    loadBoardMatches(db,userId),
    getDashboardContext(userId),
  ]);
  const selected = typeof params.match === "string" && matches.some(m => m.id === params.match) ? params.match : null;

  return <div className="h-auto sm:h-full flex flex-col">
    <Board key={selected ?? "board"} initialMatches={matches} initialSelectedId={selected} hasAiKey={!!profile?.aiApiKey} creditBalance={profile?.creditBalance ?? 0} />
  </div>;
}
