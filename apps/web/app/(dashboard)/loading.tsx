export default function DashboardLoading() {
  return <div role="status" aria-label="Loading page" className="mx-auto max-w-7xl space-y-5 motion-safe:animate-pulse">
    <div className="sr-only">Loading your workspace…</div>
    <div className="h-7 w-48 rounded bg-gray-200"/><div className="h-4 w-64 max-w-full rounded bg-gray-100"/>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[0,1,2,3].map(i=><div key={i} className="rounded-xl border border-gray-200 bg-white p-4"><div className="h-8 w-8 rounded-lg bg-gray-100"/><div className="mt-4 h-6 w-16 rounded bg-gray-200"/><div className="mt-2 h-3 w-24 max-w-full rounded bg-gray-100"/></div>)}</div>
    <div className="rounded-xl border border-gray-200 bg-white p-5 space-y-4">{[0,1,2,3].map(i=><div key={i} className="flex gap-3 items-center"><div className="h-10 w-10 shrink-0 rounded-lg bg-gray-100"/><div className="flex-1 space-y-2"><div className="h-4 w-2/3 rounded bg-gray-200"/><div className="h-3 w-1/2 rounded bg-gray-100"/></div></div>)}</div>
  </div>;
}
