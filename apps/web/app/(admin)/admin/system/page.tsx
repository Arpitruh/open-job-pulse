import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Redis } from "ioredis";
import { workerHealthKeys, parseBatchReport } from "@ojp/queue/src/worker-health";
import { authOptions } from "@/lib/auth";
import { bounded, databaseReadiness, operationalCounts } from "@/lib/system-health";

async function workerReadiness() {
  if (!process.env.REDIS_URL) return { redis: false, active: false, batch: null };
  const connection = new Redis(process.env.REDIS_URL, { lazyConnect: true, connectTimeout: 2500, maxRetriesPerRequest: 0, retryStrategy: () => null });
  connection.on("error", () => {});
  try {
    await bounded(connection.connect());
    const keys = workerHealthKeys();
    const [heartbeat, batchHeartbeat, report] = await bounded(connection.mget(keys.heartbeat, keys.batchHeartbeat, keys.batch));
    const now = Date.now();
    const active = [heartbeat, batchHeartbeat].some(v => v && now - Date.parse(v) >= 0 && now - Date.parse(v) <= 90000);
    return { redis: true, active, batch: parseBatchReport(report ?? null) };
  } catch { return { redis: false, active: false, batch: null }; }
  finally { connection.disconnect(); }
}

function Card({ label, value, detail, healthy }: {label:string;value:string|number;detail:string;healthy?:boolean}) {
  return <div className="rounded-xl border border-gray-200 bg-white p-5">
    <p className="text-sm font-medium text-gray-500">{label}</p>
    <p className={"mt-2 text-2xl font-semibold " + (healthy === undefined ? "text-gray-900" : healthy ? "text-emerald-700" : "text-amber-700")}>{value}</p>
    <p className="mt-2 text-xs text-gray-500">{detail}</p>
  </div>;
}

export default async function SystemPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.role !== "ADMIN") redirect("/dashboard");
  const [database, worker, counts] = await Promise.all([
    databaseReadiness(), workerReadiness(), operationalCounts().catch(() => null),
  ]);
  const sourceCount = (status: string) => counts?.sources.find(s => s.lastRunStatus === status)?._count ?? 0;
  return <main className="mx-auto max-w-6xl space-y-6 p-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="text-xs font-semibold uppercase tracking-widest text-purple-600">Operations</p><h1 className="mt-2 text-2xl font-bold text-gray-900">System health</h1><p className="mt-1 text-sm text-gray-500">Read-only snapshot · {new Date().toISOString()}</p></div>
      <Link href="/admin/scrapers" className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700">Source details →</Link>
    </header>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Card label="Database" value={database.ready ? "Ready" : "Unavailable"} detail={database.ready ? "Schema check passed · " + database.latencyMs + " ms" : "Connection or schema check failed"} healthy={database.ready}/>
      <Card label="Redis queue" value={worker.redis ? "Connected" : "Unavailable"} detail="Background jobs and delivery" healthy={worker.redis}/>
      <Card label="Worker" value={worker.active ? "Active" : "Idle / offline"} detail={worker.batch ? "Last batch: " + worker.batch.status : "No recent batch report"} healthy={worker.active}/>
    </div>
    {counts ? <>
      <h2 className="text-lg font-semibold text-gray-900">Source and pipeline overview</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card label="Live public listings" value={counts.live} detail="Seen within 30 days, not flagged"/>
        <Card label="Stale listings" value={counts.stale} detail="Not seen within 30 days"/>
        <Card label="Unindexed live listings" value={counts.unindexed} detail="Waiting for matching vectors"/>
        <Card label="Healthy sources" value={sourceCount("success")} detail={sourceCount("failed") + " failed · " + sourceCount("running") + " running"}/>
        <Card label="Pending digest batches" value={counts.pendingDigests} detail="Waiting for notification delivery"/>
        <Card label="Planner events" value={counts.plannerEvents} detail="All application planner events"/>
        <Card label="Expired rate buckets" value={counts.expiredBuckets} detail="Eligible for routine worker cleanup"/>
      </div>
    </> : <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Operational counts are temporarily unavailable.</p>}
  </main>;
}
