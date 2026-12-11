import { db } from "@ojp/db";

// Readiness: the database answers within 3 seconds and the latest
// migrations are applied (checked via tables they create). Returns 503
// otherwise so a load balancer or uptime check can tell. No details are
// exposed to anonymous callers.
export const dynamic = "force-dynamic";

const TIMEOUT_MS = 3000;

async function databaseReady(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const probe = db.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('public.api_rate_buckets') IS NOT NULL
         AND to_regclass('public.stripe_webhook_events') IS NOT NULL AS ready`;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("readiness probe timed out")), TIMEOUT_MS);
    });
    const [row] = await Promise.race([probe, timeout]);
    return row?.ready === true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET() {
  const ready = await databaseReady();
  return Response.json(
    { status: ready ? "ready" : "unavailable" },
    { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
