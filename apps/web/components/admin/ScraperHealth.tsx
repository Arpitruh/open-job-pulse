"use client";
import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, XCircle, AlertTriangle, Clock, Play, Power, RefreshCw, Check, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useRouter } from "next/navigation";

interface Scraper {
  id: string; label: string; adapterType: string; sourceUrl: string;
  cronSchedule: string; enabled: boolean; lastRunAt: string | null;
  lastRunStatus: string | null; lastRunError: string | null;
  jobsIngested: number; consecutiveFails: number; workspaceName: string; requestsPerMin: number;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED"; requestedBy: string | null;
  reviewNote: string | null; createdAt: string;
}

function StatusIcon({ status, fails }: { status: string | null; fails: number }) {
  if (fails >= 3) return <XCircle className="w-4 h-4 text-red-500" />;
  if (status === "success") return <CheckCircle2 className="w-4 h-4 text-green-500" />;
  if (status === "running") return <RefreshCw className="w-4 h-4 text-blue-500 animate-spin" />;
  if (status === "failed") return <AlertTriangle className="w-4 h-4 text-amber-500" />;
  return <Clock className="w-4 h-4 text-gray-400" />;
}

export default function ScraperHealth({ scrapers, workerHeartbeat, redisConnected }: {
  scrapers: Scraper[];
  workerHeartbeat: string | null;
  redisConnected: boolean;
}) {
  const router = useRouter();
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [triggeringId, setTriggeringId] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  async function handleReview(id: string, decision: "approve" | "reject") {
    const note = decision === "reject" ? window.prompt("Reason shown to the user (optional):") ?? undefined : undefined;
    setReviewingId(id);
    try {
      const res = await fetch("/api/admin/scrapers/review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scraperId: id, decision, note }) });
      if (!res.ok) throw new Error();
      toast.success(decision === "approve" ? "Source approved and enabled" : "Source rejected");
      router.refresh();
    } catch { toast.error("Failed to review source"); }
    finally { setReviewingId(null); }
  }

  const pending = scrapers.filter((s) => s.approvalStatus === "PENDING");
  const reviewed = scrapers.filter((s) => s.approvalStatus !== "PENDING");

  async function handleToggle(id: string, enabled: boolean) {
    setTogglingId(id);
    try {
      const res = await fetch("/api/admin/scrapers/toggle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scraperId: id, enabled: !enabled }) });
      if (!res.ok) throw new Error();
      toast.success(enabled ? "Scraper disabled" : "Scraper enabled");
      router.refresh();
    } catch { toast.error("Failed to toggle scraper"); }
    finally { setTogglingId(null); }
  }

  async function handleTrigger(id: string, label: string) {
    setTriggeringId(id);
    try {
      const res = await fetch("/api/admin/scrapers/trigger", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scraperId: id }) });
      if (!res.ok) throw new Error();
      toast.success(`${label} triggered`);
    } catch { toast.error("Failed to trigger scraper"); }
    finally { setTriggeringId(null); }
  }

  const heartbeatDate = workerHeartbeat ? new Date(workerHeartbeat) : null;
  const heartbeatValid = !!heartbeatDate && !Number.isNaN(heartbeatDate.getTime()) &&
    Date.now() - heartbeatDate.getTime() < 90_000;

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl font-bold text-gray-900">Scraper Health</h1>
        <p className="text-sm text-gray-500 mt-0.5">{reviewed.length} scrapers · {reviewed.filter(s => s.consecutiveFails >= 3).length} failing · {pending.length} awaiting review</p>
      </div>
      {pending.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-3">
          <h2 className="font-semibold text-gray-900 text-sm">Proposed sources awaiting review</h2>
          <p className="text-xs text-gray-600">Approved sources feed the shared listing pool that is matched against every user.</p>
          {pending.map((s) => (
            <div key={s.id} className="flex items-start justify-between gap-3 rounded-lg bg-white border border-amber-100 p-3">
              <div className="min-w-0">
                <p className="font-medium text-gray-900 text-sm">{s.label} <span className="text-xs text-gray-500">· {s.adapterType}</span></p>
                <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-xs text-blue-600 break-all">{s.sourceUrl}</a>
                <p className="text-xs text-gray-500 mt-0.5">Proposed by {s.requestedBy ?? "unknown"} · {formatDistanceToNow(new Date(s.createdAt), { addSuffix: true })}</p>
              </div>
              <div className="flex gap-1.5 flex-shrink-0">
                <button onClick={() => handleReview(s.id, "approve")} disabled={reviewingId === s.id} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700 disabled:opacity-60"><Check className="w-3.5 h-3.5" />Approve</button>
                <button onClick={() => handleReview(s.id, "reject")} disabled={reviewingId === s.id} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-700 text-xs font-medium hover:bg-gray-50 disabled:opacity-60"><X className="w-3.5 h-3.5" />Reject</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="font-semibold text-gray-900 text-sm">Background worker readiness</h2>
        <p className="mt-1 text-sm text-gray-700">
          Redis: {redisConnected ? "Connected" : "Unavailable"} · Worker: {heartbeatValid ? "Heartbeat active" : "No recent heartbeat"}
        </p>
        <p className="mt-1 text-xs text-gray-500">
          {heartbeatDate && !Number.isNaN(heartbeatDate.getTime())
            ? `Last worker heartbeat: ${formatDistanceToNow(heartbeatDate, { addSuffix: true })}`
            : "No worker heartbeat recorded. The worker may be offline, misconfigured, or not yet deployed."}
        </p>
      </div>
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50">
              <th className="text-left px-5 py-3 font-medium text-gray-500">Scraper</th>
              <th className="text-left px-5 py-3 font-medium text-gray-500">Status</th>
              <th className="text-left px-5 py-3 font-medium text-gray-500">Last Run</th>
              <th className="text-left px-5 py-3 font-medium text-gray-500">Ingested</th>
              <th className="text-left px-5 py-3 font-medium text-gray-500">Workspace</th>
              <th className="text-left px-5 py-3 font-medium text-gray-500">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {reviewed.length === 0 && <tr><td colSpan={6} className="px-5 py-12 text-center text-gray-400 text-sm">No scrapers configured yet</td></tr>}
            {reviewed.map((s) => (
              <tr key={s.id} className={`hover:bg-gray-50 transition-colors ${s.consecutiveFails >= 3 ? "bg-red-50" : ""}`}>
                <td className="px-5 py-4">
                  <p className="font-medium text-gray-900">{s.label}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{s.adapterType} · {s.requestsPerMin} req/min</p>
                  {s.approvalStatus === "REJECTED" && <p className="text-xs text-red-600 mt-0.5">Rejected{s.reviewNote ? `: ${s.reviewNote}` : ""}</p>}
                </td>
                <td className="px-5 py-4">
                  <div className="flex items-center gap-2">
                    <StatusIcon status={s.lastRunStatus} fails={s.consecutiveFails} />
                    <span className="text-gray-700 capitalize">{s.consecutiveFails >= 3 ? "Critical" : s.lastRunStatus ?? "Never run"}</span>
                  </div>
                  {s.lastRunError && s.consecutiveFails > 0 && <p className="text-xs text-red-500 mt-1 max-w-xs truncate">{s.lastRunError}</p>}
                </td>
                <td className="px-5 py-4 text-gray-500 text-xs">{s.lastRunAt ? formatDistanceToNow(new Date(s.lastRunAt), { addSuffix: true }) : "Never"}</td>
                <td className="px-5 py-4 text-gray-700 font-medium">{s.jobsIngested.toLocaleString()}</td>
                <td className="px-5 py-4 text-gray-500 text-xs">{s.workspaceName}</td>
                <td className="px-5 py-4">
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => handleTrigger(s.id, s.label)} disabled={triggeringId === s.id || s.approvalStatus !== "APPROVED"} className="p-1.5 rounded-lg hover:bg-blue-50 text-gray-400 hover:text-blue-600 transition-colors" title="Run now"><Play className="w-4 h-4" /></button>
                    {s.approvalStatus === "REJECTED" && <button onClick={() => handleReview(s.id, "approve")} disabled={reviewingId === s.id} className="p-1.5 rounded-lg hover:bg-green-50 text-gray-400 hover:text-green-600 transition-colors" title="Approve"><Check className="w-4 h-4" /></button>}
                    <button onClick={() => handleToggle(s.id, s.enabled)} disabled={togglingId === s.id || (s.approvalStatus !== "APPROVED" && !s.enabled)} className={`p-1.5 rounded-lg transition-colors ${s.enabled ? "hover:bg-red-50 text-gray-400 hover:text-red-600" : "hover:bg-green-50 text-gray-400 hover:text-green-600"}`} title={s.enabled ? "Disable" : "Enable"}><Power className="w-4 h-4" /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}