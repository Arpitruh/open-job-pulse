import { db } from "@ojp/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import ScraperHealth from "@/components/admin/ScraperHealth";
import { Redis } from "ioredis";
import { workerHealthKeys, parseBatchReport, type BatchReport } from "@ojp/queue/src/worker-health";

export default async function AdminScrapersPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.role !== "ADMIN") redirect("/dashboard");

  // A Redis TTL heartbeat comes from the background process, not the web app.
  let workerHeartbeat: string | null = null;
  let redisConnected = false;
  let workerBatch: BatchReport | null = null;
  let batchActive = false;
  const connection = process.env.REDIS_URL
    ? new Redis(process.env.REDIS_URL, { lazyConnect: true, connectTimeout: 3000, maxRetriesPerRequest: 1, retryStrategy: () => null })
    : null;
  if (connection) {
    try {
      await connection.connect();
      const response = await connection.ping();
      redisConnected = response === "PONG";
      const keys = workerHealthKeys();
      const [persistent, batchHeartbeat, batchRaw] = await connection.mget(keys.heartbeat, keys.batchHeartbeat, keys.batch);
      workerHeartbeat = persistent ?? batchHeartbeat ?? null;
      batchActive = !!batchHeartbeat;
      workerBatch = parseBatchReport(batchRaw ?? null);
    } catch (error) {
      console.error("[Admin Scrapers] Worker health check failed:", error);
    } finally {
      connection.disconnect();
    }
  }

  const scrapers = await db.scraperConfig.findMany({
    orderBy: [{ consecutiveFails: "desc" }, { lastRunAt: "desc" }],
    include: {
      workspace: { select: { name: true, slug: true } },
    },
  });

  const serialized = scrapers.map((s) => ({
    id: s.id,
    label: s.label,
    adapterType: s.adapterType,
    sourceUrl: s.sourceUrl,
    cronSchedule: s.cronSchedule,
    enabled: s.enabled,
    lastRunAt: s.lastRunAt?.toISOString() ?? null,
    lastRunStatus: s.lastRunStatus,
    lastRunError: s.lastRunError,
    jobsIngested: s.jobsIngested,
    consecutiveFails: s.consecutiveFails,
    workspaceName: s.workspace.name,
    requestsPerMin: s.requestsPerMin,
  }));

  return <ScraperHealth scrapers={serialized} workerHeartbeat={workerHeartbeat} redisConnected={redisConnected} workerBatch={workerBatch} batchActive={batchActive} />;
}