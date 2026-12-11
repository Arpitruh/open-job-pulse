"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Check, Loader2 } from "lucide-react";
import { SCRAPER_CATALOG } from "@/lib/scraper-catalog";

export default function ScraperCatalog({ installed }: { installed: string[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function install(id: string) {
    setBusy(id);
    try {
      const res = await fetch("/api/admin/scrapers/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Install failed");
      toast.success(data.installed ? "Template installed. Review and enable it below." : "Source already installed");
      router.refresh();
    } catch (err) { toast.error(err instanceof Error ? err.message : "Install failed"); }
    finally { setBusy(null); }
  }
  return <section className="pulse-glass rounded-xl border p-5 space-y-4">
    <div><h2 className="font-semibold text-gray-900">Predefined scraper catalog</h2><p className="text-xs text-gray-500 mt-1">Install a starter template without scheduling requests. Review its URL and enable it in Scraper Health. Templates are not verified live feeds.</p></div>
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">{SCRAPER_CATALOG.map(item => {
      const exists = installed.includes(item.id);
      return <article key={item.id} className="bg-white rounded-xl border border-gray-200 p-4 space-y-2"><p className="text-sm font-semibold text-gray-900">{item.label}</p><p className="text-xs text-gray-500 break-all">{item.sourceUrl}</p><p className="text-xs text-gray-500">Every 8 hours when enabled</p><button type="button" disabled={exists || busy !== null} onClick={()=>install(item.id)} className="inline-flex items-center gap-2 text-xs rounded-lg px-3 py-2 bg-blue-600 text-white disabled:opacity-60">{exists ? <Check size={14}/> : busy===item.id ? <Loader2 className="animate-spin" size={14}/> : <Plus size={14}/>} {exists ? "Installed" : "Install template"}</button></article>;
    })}</div>
  </section>;
}
