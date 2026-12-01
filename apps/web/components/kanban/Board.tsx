"use client";

import { useState, useCallback, useMemo, useDeferredValue, useEffect } from "react";
import Link from "next/link";
import { DragDropContext, type DropResult } from "@hello-pangea/dnd";
import Column from "./Column";
import JobDetailPanel from "./JobDetailPanel";
import { useKanban, type JobMatch, type MatchStatus } from "@/hooks/useKanban";
import { useSSE } from "@/hooks/useSSE";
import { trackerMatchesQuery, STATUS_LABELS } from "@/lib/tracker";
import { Filter, RefreshCw, Search, Plus, CalendarDays } from "lucide-react";

const COLUMNS: { status: MatchStatus; color: string }[] = [
  { status: "DISCOVERED", color: "bg-blue-400" },
  { status: "APPLIED", color: "bg-indigo-400" },
  { status: "INTERVIEWING", color: "bg-amber-400" },
  { status: "OFFER_RECEIVED", color: "bg-green-400" },
  { status: "REJECTED", color: "bg-red-400" },
  { status: "ARCHIVED", color: "bg-gray-400" },
];

interface Props {
  initialMatches: JobMatch[];
  initialSelectedId: string | null;
  hasAiKey: boolean;
  creditBalance: number;
}

export default function Board({ initialMatches, initialSelectedId, hasAiKey, creditBalance }: Props) {
  const { matches, loading, updateStatus, updateNotes, refresh, refreshing } = useKanban(initialMatches);
  const [selectedId, setSelectedId] = useState(initialSelectedId);
  const [hideArchived, setHideArchived] = useState(() => !initialMatches.some(m => m.id === initialSelectedId && m.status === "ARCHIVED"));
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState("");
  const [live, setLive] = useState(false);
  const deferredQuery = useDeferredValue(query);

  // Event payloads are hints only; reload authoritative state from PostgreSQL.
  const sync = useCallback(() => { void refresh(true); }, [refresh]);
  useSSE({ match_status_updated: sync, connected: () => { setLive(true); sync(); }, unavailable: () => setLive(false), disconnected: () => setLive(false) });
  // Works even without Redis; refresh whenever a user returns to the tab.
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === "visible") sync(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [sync]);
  useEffect(() => {
    if (live) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") sync(); }, 60000);
    return () => window.clearInterval(timer);
  }, [live, sync]);

  function onDragEnd(result: DropResult) {
    if (!result.destination || loading || result.destination.droppableId === result.source.droppableId) return;
    void updateStatus(result.draggableId, result.destination.droppableId as MatchStatus);
  }

  const visibleColumns = hideArchived ? COLUMNS.filter(c => c.status !== "ARCHIVED") : COLUMNS;
  const grouped = useMemo(() => {
    const groups = new Map<MatchStatus, JobMatch[]>();
    for (const match of matches) {
      if (!trackerMatchesQuery(match, deferredQuery, mode)) continue;
      const group = groups.get(match.status);
      if (group) group.push(match); else groups.set(match.status, [match]);
    }
    return groups;
  }, [matches, deferredQuery, mode]);
  const shown = visibleColumns.reduce((count, col) => count + (grouped.get(col.status)?.length ?? 0), 0);
  const applications = matches.filter(m => ["APPLIED", "INTERVIEWING", "OFFER_RECEIVED"].includes(m.status)).length;
  const selected = matches.find(m => m.id === selectedId);

  return <div className="flex flex-col min-h-0 h-full">
    <header className="space-y-4 mb-5 flex-shrink-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-gray-900">Job Board</h1>
          <p className="text-sm text-gray-500 mt-0.5">{matches.length} tracked · {applications} active application{applications !== 1 ? "s" : ""}</p>
          <p className="text-xs text-gray-500 mt-1" role="status">{live ? "Live sync connected" : "Database sync · auto-refresh every minute while visible"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => refresh()} disabled={refreshing || !!loading}
            className="inline-flex items-center gap-1.5 border border-gray-200 rounded-lg bg-white px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} /> Refresh
          </button>
          <Link href="/planner" className="inline-flex items-center gap-1.5 border border-blue-200 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-700"><CalendarDays size={16}/> Planner</Link>
          <Link href="/discover" className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm text-white font-medium hover:bg-blue-700"><Plus size={16} /> Discover jobs</Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[155px] max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input aria-label="Search tracked jobs" placeholder="Title, company or location" value={query} maxLength={120}
            onChange={e => setQuery(e.target.value)} className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm focus:ring-2 focus:ring-blue-400 focus:outline-none" />
        </label>
        <select aria-label="Filter work mode" value={mode} onChange={e => setMode(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
          <option value="">All work modes</option><option value="REMOTE">Remote</option><option value="HYBRID">Hybrid</option><option value="ON_SITE">On-site</option><option value="UNKNOWN">Unspecified</option>
        </select>
        <button type="button" onClick={() => setHideArchived(v => !v)} aria-pressed={!hideArchived}
          className={`flex items-center gap-1.5 border rounded-lg px-3 py-2 text-sm ${hideArchived ? "bg-white border-gray-200 text-gray-600" : "bg-blue-50 border-blue-200 text-blue-700"}`}>
          <Filter size={14} /> {hideArchived ? "Show archived" : "Hide archived"}
        </button>
        <span className="text-xs text-gray-500" aria-live="polite">{shown} shown</span>
      </div>
      {matches.length === 0 ? <div className="rounded-lg border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-600">No tracked jobs yet. <Link className="text-blue-700 font-medium" href="/discover">Discover and save your first opportunity →</Link></div>
        : shown === 0 ? <div className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-600">No jobs match these filters. <button className="text-blue-700 font-medium" onClick={() => { setQuery(""); setMode(""); setHideArchived(false); }}>Clear filters</button></div> : null}
    </header>
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="flex gap-4 overflow-x-auto pb-4 flex-1 min-h-0">
        {visibleColumns.map(col => <Column key={col.status} status={col.status} label={STATUS_LABELS[col.status]} color={col.color}
          matches={grouped.get(col.status) ?? []} onCardClick={match => setSelectedId(match.id)} loadingId={loading} />)}
      </div>
    </DragDropContext>
    {selected && <JobDetailPanel match={selected} busy={!!loading} onClose={() => setSelectedId(null)}
      onStatusChange={updateStatus} onNotesSave={updateNotes} hasAiKey={hasAiKey} creditBalance={creditBalance} />}
  </div>;
}
