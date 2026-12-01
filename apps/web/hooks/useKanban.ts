"use client";

import { useState, useCallback, useRef } from "react";
import { toast } from "sonner";
import type { MatchStatus } from "@/lib/tracker";
import { STATUS_LABELS } from "@/lib/tracker";
import type { BoardMatch } from "@/lib/board-data";
import { applyBoardSnapshot, mergeBoardMatches } from "@/lib/board-state";

export type { MatchStatus };

export interface JobMatch {
  id: string;
  status: MatchStatus;
  similarityScore: number;
  scoreBreakdown: any;
  notes: string | null;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  jobListing: {
    companyName: string;
    jobTitle: string;
    locationRaw: string;
    workMode: string;
    baseSalaryMin: number | null;
    baseSalaryMax: number | null;
    currency: string | null;
    applyUrl: string;
    sourcePortal: string;
    postedAt: string | null;
    descriptionRaw: string;
  };
  activityLog: { id: string; type: string; payload: any; createdAt: string }[];
  coverLetters: { id: string; tone: string; createdAt: string }[];
}

type MatchSnapshot = Pick<JobMatch, "id" | "status" | "updatedAt" | "appliedAt" | "notes" | "activityLog">;

export function useKanban(initialMatches: BoardMatch[]) {
  const [matches, setMatches] = useState<BoardMatch[]>(initialMatches);
  const [loading, setLoading] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const pending = useRef(false);
  const refreshInProgress = useRef(false);

  const refresh = useCallback(async (quiet = false) => {
    if (refreshInProgress.current) return;
    refreshInProgress.current = true;
    setRefreshing(true);
    try {
      const res = await fetch("/api/matches", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not refresh tracker");
      const { matches: remote } = await res.json() as { matches: BoardMatch[] };
      // A fetch that began before a successful write cannot overwrite it.
      setMatches(prev => mergeBoardMatches(prev, remote));
      setRefreshVersion(v => v + 1);
      if (!quiet) toast.success("Tracker refreshed");
    } catch {
      if (!quiet) toast.error("Could not refresh tracker");
    } finally {
      refreshInProgress.current = false;
      setRefreshing(false);
    }
  }, []);

  const mutate = useCallback(async (matchId: string, method: "PATCH" | "PUT", body: object, message: string) => {
    if (pending.current) return;
    pending.current = true;
    setLoading(matchId);
    try {
      const res = await fetch("/api/matches", {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ matchId, ...body }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Could not save this change");
      const saved = result.match as MatchSnapshot;
      // Never revert to the original page snapshot after a failed later edit.
      setMatches(prev => prev.map(m => applyBoardSnapshot(m,saved)));
      toast.success(message);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save this change");
      // Reconcile ambiguous network failures and concurrent-write conflicts.
      await refresh(true);
    } finally {
      pending.current = false;
      setLoading(null);
    }
  }, [refresh]);

  const updateStatus = useCallback((matchId: string, status: MatchStatus) =>
    mutate(matchId, "PATCH", { status }, `Moved to ${STATUS_LABELS[status]}`), [mutate]);
  const updateNotes = useCallback((matchId: string, notes: string) =>
    mutate(matchId, "PUT", { notes }, "Notes saved"), [mutate]);

  return { matches, loading, updateStatus, updateNotes, refresh, refreshing, refreshVersion };
}
