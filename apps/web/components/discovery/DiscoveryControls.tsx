"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Bookmark, Check, Plus, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { DiscoveryFilters } from "@/lib/discovery";

// Client controls for the Discover page. Ported from phase3/worker-operations
// (without saved-search alerts and private job imports).

const input =
  "w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400";
const primary =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50";
const secondary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50";

function useDiscoveryAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run(body: Record<string, unknown>, success: string): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch("/api/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Action failed");
      toast.success(success);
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

export function SaveJobButton({ listingId, onBoard }: { listingId: string; onBoard: boolean }) {
  const { run, busy } = useDiscoveryAction();
  if (onBoard) {
    return (
      <Link className={secondary} href="/kanban">
        <Check size={14} /> On your board
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={secondary}
      disabled={busy}
      onClick={() => run({ action: "save", listingId }, "Saved to your job board")}
    >
      <Bookmark size={14} /> Save to board
    </button>
  );
}

export function WatchCompanyButton({ company, watched }: { company: string; watched: boolean }) {
  const { run, busy } = useDiscoveryAction();
  return (
    <button
      type="button"
      className={secondary}
      aria-pressed={watched}
      disabled={busy}
      onClick={() =>
        run({ action: watched ? "unwatch" : "watch", company }, watched ? "Company removed" : "Company added to watchlist")
      }
    >
      <Star size={14} className={watched ? "fill-amber-400 text-amber-500" : ""} />
      {watched ? "Watching" : "Watch company"}
    </button>
  );
}

export function DiscoverySidebar({
  filters,
  searches,
  watches,
  watchUrl,
}: {
  filters: DiscoveryFilters;
  searches: { id: string; name: string; url: string }[];
  watches: { id: string; companyName: string; url: string }[];
  watchUrl: string;
}) {
  const { run, busy } = useDiscoveryAction();

  async function submit(e: FormEvent<HTMLFormElement>, action: "watch" | "save_search") {
    e.preventDefault();
    const form = e.currentTarget;
    const value = String(new FormData(form).get("name") || "").trim();
    if (!value) return;
    const ok = await run(
      action === "watch" ? { action, company: value } : { action, name: value, filters },
      action === "watch" ? "Company added to watchlist" : "Search saved"
    );
    if (ok) form.reset();
  }

  return (
    <aside className="space-y-4 min-w-0">
      <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2 text-gray-900">
          <Bookmark size={16} className="text-blue-600" /> Saved searches
        </h2>
        <p className="text-xs text-gray-500">Save the current filters to reopen them in one click.</p>
        {searches.length ? (
          <ul className="divide-y divide-gray-100">
            {searches.map((s) => (
              <li key={s.id} className="flex items-center gap-2 py-2">
                <Link href={s.url} className="flex-1 min-w-0 break-words text-sm text-blue-700 hover:underline">
                  {s.name}
                </Link>
                <button
                  aria-label={`Delete search ${s.name}`}
                  disabled={busy}
                  className="text-gray-400 hover:text-red-600"
                  onClick={() => run({ action: "delete_search", id: s.id }, "Search deleted")}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-gray-400">No saved searches yet.</p>
        )}
        <form className="flex gap-2" onSubmit={(e) => submit(e, "save_search")}>
          <input className={input} aria-label="Search name" name="name" placeholder="e.g. Remote backend roles" required maxLength={70} />
          <button className={primary} disabled={busy} aria-label="Save current search">
            <Plus size={16} />
          </button>
        </form>
      </section>

      <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2 text-gray-900">
          <Star size={16} className="text-amber-500" /> Company watchlist
        </h2>
        <Link href={watchUrl} className="text-xs text-blue-700 font-medium hover:underline">
          Show watched companies&apos; jobs →
        </Link>
        {watches.length ? (
          <ul className="divide-y divide-gray-100">
            {watches.map((w) => (
              <li key={w.id} className="flex items-center gap-2 py-2">
                <Link href={w.url} className="flex-1 min-w-0 break-words text-sm text-gray-800 hover:text-blue-700">
                  {w.companyName}
                </Link>
                <button
                  aria-label={`Remove ${w.companyName}`}
                  disabled={busy}
                  className="text-gray-400 hover:text-red-600"
                  onClick={() => run({ action: "unwatch", company: w.companyName }, "Company removed")}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-gray-400">No watched companies yet.</p>
        )}
        <form className="flex gap-2" onSubmit={(e) => submit(e, "watch")}>
          <input className={input} aria-label="Company name" name="name" placeholder="Company name" required maxLength={100} />
          <button className={primary} disabled={busy} aria-label="Watch company">
            <Plus size={16} />
          </button>
        </form>
      </section>
    </aside>
  );
}
