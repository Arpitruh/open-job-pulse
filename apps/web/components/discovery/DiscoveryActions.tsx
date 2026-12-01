"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Bookmark, Check, Star, Trash2, Plus, Link2, Bell, BellOff } from "lucide-react";
import { toast } from "sonner";
import { EMPLOYMENT_TYPES } from "@ojp/queue/src/job-metadata";
import type { DiscoveryFilters } from "@/lib/discovery-filters";

const input = "w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400";
const primary = "inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run(body: Record<string, unknown>, message: string) {
    setBusy(true);
    try {
      const response = await fetch("/api/discovery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Action failed");
      toast.success(message);
      router.refresh();
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action failed");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy };
}

export function SaveJobButton({ id, matchId }: { id: string; matchId?: string }) {
  const { run, busy } = useAction();
  if (matchId) return <Link className={secondary} href={`/kanban?match=${encodeURIComponent(matchId)}`}><Check size={14} /> In tracker</Link>;
  return <button type="button" className={secondary} disabled={busy} onClick={() => run({ action: "save", listingId: id }, "Job saved to your tracker")}><Bookmark size={14} /> Save job</button>;
}

export function WatchCompanyButton({ company, watched }: { company: string; watched: boolean }) {
  const { run, busy } = useAction();
  return <button className={secondary} type="button" aria-pressed={watched} disabled={busy}
    onClick={() => run({ action: watched ? "unwatch" : "watch", company }, watched ? "Company removed" : "Company added to watchlist")}>
    <Star size={14} className={watched ? "fill-amber-400 text-amber-500" : ""} />{watched ? "Watching" : "Watch company"}
  </button>;
}

export function DiscoveryControls({ filters, searches, watches, watchUrl }: {
  filters: DiscoveryFilters;
  searches: { id: string; name: string; url: string; alertEnabled: boolean; lastChecked: string | null }[];
  watches: { id: string; companyName: string; url: string }[];
  watchUrl: string;
}) {
  const { run, busy } = useAction();
  async function submit(e: FormEvent<HTMLFormElement>, action: "watch" | "save_search") {
    e.preventDefault();
    const form = e.currentTarget;
    const value = String(new FormData(form).get("name") || "");
    if (await run(action === "watch" ? { action, company: value } : { action, name: value, filters }, action === "watch" ? "Company added to watchlist" : "Current filters saved")) form.reset();
  }
  return <aside className="space-y-4 min-w-0">
    <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <h2 className="font-semibold flex items-center gap-2 text-gray-900"><Bookmark size={16} className="text-blue-600" /> Saved searches</h2>
      <p className="text-xs text-gray-500">Save filters and enable in-app alerts for newly discovered jobs. Alerts check on the next worker run.</p>
      {searches.length ? <ul className="divide-y divide-gray-100">{searches.map(s => <li key={s.id} className="py-2"><div className="flex items-center gap-2"><Link href={s.url} className="flex-1 min-w-0 break-words text-sm text-blue-700 hover:underline">{s.name}</Link><button aria-label={s.alertEnabled ? `Pause alerts for ${s.name}` : `Enable alerts for ${s.name}`} aria-pressed={s.alertEnabled} disabled={busy} className={s.alertEnabled ? "text-blue-600" : "text-gray-400 hover:text-blue-600"} onClick={() => run({ action: "search_alert", id: s.id, enabled: !s.alertEnabled }, s.alertEnabled ? "Alerts paused" : "Alerts enabled for new listings")}>{s.alertEnabled ? <Bell size={16} /> : <BellOff size={16} />}</button><button aria-label={`Delete search ${s.name}`} disabled={busy} className="text-gray-400 hover:text-red-600" onClick={() => run({ action: "delete_search", id: s.id }, "Search deleted")}><Trash2 size={14} /></button></div>{s.alertEnabled && <p className="text-xs text-gray-500 mt-1">{s.lastChecked ? "Alerts on · Checked " + new Date(s.lastChecked).toLocaleDateString() : "Alerts on · Awaiting scan"}</p>}</li>)}</ul> : <p className="text-xs text-gray-400">No saved searches yet.</p>}
      <Link href="/alerts" className="text-xs text-blue-700 font-medium hover:underline">Open alert inbox →</Link>
      <form className="flex gap-2" onSubmit={e => submit(e, "save_search")}><input className={input} aria-label="Search name" name="name" placeholder="e.g. India product jobs" required maxLength={70} /><button className={primary} disabled={busy} aria-label="Save current search"><Plus size={16} /></button></form>
    </section>
    <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <h2 className="font-semibold flex items-center gap-2 text-gray-900"><Star size={16} className="text-amber-500" /> Company watchlist</h2>
      <Link href={watchUrl} className="text-xs text-blue-700 font-medium hover:underline">Show watched companies’ jobs →</Link>
      {watches.length ? <ul className="divide-y divide-gray-100">{watches.map(w => <li key={w.id} className="flex items-center gap-2 py-2"><Link href={w.url} className="flex-1 min-w-0 break-words text-sm text-gray-800 hover:text-blue-700">{w.companyName}</Link><button aria-label={`Remove ${w.companyName}`} disabled={busy} className="text-gray-400 hover:text-red-600" onClick={() => run({ action: "unwatch", company: w.companyName }, "Company removed")}><Trash2 size={14} /></button></li>)}</ul> : <p className="text-xs text-gray-400">No watched companies yet.</p>}
      <form className="flex gap-2" onSubmit={e => submit(e,"watch")}><input className={input} aria-label="Company name" name="name" placeholder="Company name" required maxLength={100} /><button className={primary} disabled={busy} aria-label="Watch company"><Plus size={16} /></button></form>
    </section>
    <ManualImportForm />
  </aside>;
}

function ManualImportForm() {
  const { run, busy } = useAction();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (await run({ action: "import", ...data }, "Job added to your private tracker")) form.reset();
  }
  return <details className="bg-white rounded-xl border border-gray-200 p-4" id="manual-import">
    <summary className="cursor-pointer text-gray-900 font-semibold"><span className="inline-flex items-center gap-2 align-middle"><Link2 size={16} className="text-blue-600" /> Import job link</span></summary>
    <p className="text-xs text-gray-500 mt-3">Enter the job details yourself. We do not fetch the page; imports are private to your account.</p>
    <form className="space-y-3 mt-3" onSubmit={submit}>
      <label className="block text-xs font-medium text-gray-700">Job URL<input className={input} type="url" name="url" placeholder="https://…" required maxLength={2048} /></label>
      <label className="block text-xs font-medium text-gray-700">Job title<input className={input} name="title" required maxLength={160} /></label>
      <label className="block text-xs font-medium text-gray-700">Company<input className={input} name="company" required maxLength={100} /></label>
      <label className="block text-xs font-medium text-gray-700">Location<input className={input} name="location" maxLength={160} /></label>
      <label className="block text-xs font-medium text-gray-700">Work mode<select className={input} name="workMode" required defaultValue=""><option value="" disabled>Select work mode</option><option value="REMOTE">Remote</option><option value="HYBRID">Hybrid</option><option value="ON_SITE">On-site</option></select></label>
      <label className="block text-xs font-medium text-gray-700">Employment type<select className={input} name="employmentType" defaultValue="UNKNOWN">{EMPLOYMENT_TYPES.map(t => <option key={t} value={t}>{t.toLowerCase().replaceAll("_"," ")}</option>)}</select></label>
      <label className="block text-xs font-medium text-gray-700">Application deadline (UTC, optional)<input className={input} type="date" name="deadline" /></label>
      <label className="block text-xs font-medium text-gray-700">Description<textarea className={input} name="description" maxLength={20000} rows={4} placeholder="Paste the description (optional)" /></label>
      <button className={primary + " w-full"} disabled={busy}>{busy ? "Importing…" : "Import and save"}</button>
    </form>
  </details>;
}
