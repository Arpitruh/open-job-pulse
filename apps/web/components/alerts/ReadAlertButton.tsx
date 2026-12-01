"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
export function ReadAlertButton({ id }: { id?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function mark() {
    setBusy(true);
    try {
      const res = await fetch("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { action: "read", id } : { action: "read_all" }) });
      if (!res.ok) throw new Error("Could not update alerts");
      router.refresh();
    } catch { toast.error("Could not update alerts"); }
    finally { setBusy(false); }
  }
  return <button type="button" disabled={busy} onClick={mark} className="px-3 py-2 rounded-lg border text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">{busy ? "Updating…" : id ? "Mark read" : "Mark all read"}</button>;
}
