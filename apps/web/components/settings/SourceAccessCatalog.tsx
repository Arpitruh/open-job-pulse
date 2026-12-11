import Link from "next/link";
import { Lock, CheckCircle2, Radio } from "lucide-react";
import { SCRAPER_PROVIDERS, canAccessScraperPortal, type ScraperAccess } from "@ojp/db";

export default function SourceAccessCatalog({ access, counts }: { access: ScraperAccess; counts: Record<string, number> }) {
  return <section className="space-y-4">
    <div className="pulse-glass border rounded-xl p-5"><p className="text-xs uppercase tracking-widest text-gray-500">Source entitlement</p><h2 className="text-xl font-bold text-gray-900 capitalize">{access === "admin" ? "Administrator — all sources" : access + " access"}</h2><p className="text-sm text-gray-600 mt-2">Free: Greenhouse and RSS. Seven-day signup trial: adds Lever. Paid: all supported providers. Existing saved applications stay in your tracker after expiry.</p>{access !== "admin" && access !== "paid" && <Link href="/settings/billing" className="inline-block mt-3 bg-blue-600 text-white text-sm font-medium px-4 py-2 rounded-lg">Upgrade to all sources</Link>}</div>
    <div className="grid sm:grid-cols-2 gap-3">{SCRAPER_PROVIDERS.map(provider => {
      const allowed = canAccessScraperPortal(access, provider.portal), active = counts[provider.adapterType] ?? 0;
      return <article key={provider.adapterType} className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><Radio size={18} className="text-blue-600"/><h3 className="font-semibold text-gray-900">{provider.portal}</h3></div><span className="text-xs capitalize text-gray-500">{provider.tier}</span></div>
        <p className="text-xs text-gray-500">{provider.description}</p><p className="text-xs text-gray-600">{active} enabled source{active === 1 ? "" : "s"}</p>
        {allowed ? <Link href={"/discover?source="+encodeURIComponent(provider.portal)} className="inline-flex gap-2 items-center text-sm font-medium text-blue-600"><CheckCircle2 size={15}/> Browse jobs</Link> : <Link href="/settings/billing" className="inline-flex gap-2 items-center text-sm font-medium text-gray-600"><Lock size={15}/> Upgrade to unlock</Link>}
      </article>;
    })}</div>
  </section>;
}
