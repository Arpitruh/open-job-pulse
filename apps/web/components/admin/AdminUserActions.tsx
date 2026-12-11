"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

export default function AdminUserActions({ userId, email, name, isAdmin, canEdit, canUnban }: { userId: string; email: string; name: string; isAdmin: boolean; canEdit: boolean; canUnban: boolean }) {
  const router = useRouter();
  const [fullName, setFullName] = useState(name);
  const [busy, setBusy] = useState(false);
  async function manage(action: "update_name" | "unban") {
    if (!confirm(action === "unban" ? "Restore sign-in access for " + email + "? This does not restore a cancelled subscription." : "Update display name for " + email + "?")) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/users/manage", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId, action, ...(action === "update_name" ? { fullName } : {}) }) });
      const data = await res.json();
      if (!res.ok) { toast.error(data.error ?? "Operation failed"); return; }
      toast.success(action === "unban" ? "Sign-in access restored" : "Display name updated");
      router.refresh();
    } catch { toast.error("Operation failed"); } finally { setBusy(false); }
  }
  return <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-4">
    <h2 className="font-semibold">Manage account</h2>
    {canEdit && <form onSubmit={(e) => { e.preventDefault(); void manage("update_name"); }} className="flex flex-wrap items-end gap-3"><label className="flex-1 min-w-48 text-sm text-gray-600">Display name<input value={fullName} onChange={(e) => setFullName(e.target.value)} minLength={2} maxLength={100} required className="mt-1 w-full rounded-lg border border-gray-200 p-2 text-gray-900" /></label><button disabled={busy || fullName.trim() === name} className="rounded-lg bg-purple-600 text-white px-4 py-2 text-sm disabled:opacity-50" type="submit">Save name</button></form>}
    {canUnban && <button type="button" disabled={busy} onClick={() => void manage("unban")} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium">Restore access</button>}
    <p className="text-xs text-gray-500">{isAdmin ? "Administrators have unlimited credits and are protected from bans." : "Credit grants and bans are available in the Users table. Restoring access does not restore cancelled billing."}</p>
  </section>;
}
