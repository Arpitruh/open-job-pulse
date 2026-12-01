export type BatchStatus = "running" | "drained" | "partial" | "failed";
export interface BatchReport {
  status: BatchStatus;
  startedAt: string;
  finishedAt?: string;
  scheduled: number;
  completed: number;
  failed: number;
  remaining?: number;
  sourcesFailed?: number;
}

/** Preserve the default heartbeat key, isolate each non-production queue namespace. */
export function workerHealthKeys(prefix = process.env.QUEUE_PREFIX || "bull") {
  const base = prefix === "bull" ? "ojp:worker" : "ojp:" + prefix + ":worker";
  return { heartbeat: base + ":heartbeat", batch: base + ":batch", batchHeartbeat: base + ":batch-heartbeat", lease: base + ":batch-lease" };
}

export function parseBatchReport(raw: string | null): BatchReport | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!["running", "drained", "partial", "failed"].includes(v.status) ||
        !Number.isFinite(Date.parse(v.startedAt)) ||
        (v.finishedAt && !Number.isFinite(Date.parse(v.finishedAt))) ||
        ![v.scheduled, v.completed, v.failed].every(n => Number.isSafeInteger(n) && n >= 0) ||
        [v.remaining, v.sourcesFailed].some(n => n !== undefined && (!Number.isSafeInteger(n) || n < 0))) return null;
    return v;
  } catch { return null; }
}
