import { NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { SSE_HEADERS } from "@/lib/sse";
import { bounded, createEventRedis } from "@ojp/queue/src/realtime-redis";
import { userEventChannel } from "@ojp/queue/src/realtime";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const userId = (await getServerSession(authOptions))?.user?.id;
  if (!userId) return new Response("Unauthorized", { status: 401 });
  const channel = userEventChannel(userId);
  const subscriber = createEventRedis();
  if (!subscriber) return new Response("Realtime unavailable", { status: 503 });
  const encoder = new TextEncoder();

  let cleanup = () => subscriber.disconnect();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      let heartbeat: ReturnType<typeof setInterval> | undefined;
      // Subscription failure, disconnect, and cancellation use the same cleanup.
      const send = (event: string, data: unknown) => {
        if (!closed) controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        req.signal.removeEventListener("abort", cleanup);
        subscriber.disconnect();
        try { controller.close(); } catch { /* client canceled */ }
      };
      req.signal.addEventListener("abort", cleanup, { once: true });
      if (req.signal.aborted) { cleanup(); return; }
      try {
        subscriber.on("message", (ch, message) => {
          if (ch !== channel || closed) return;
          try {
            const parsed = JSON.parse(message);
            if (typeof parsed.event === "string" && /^[a-z][a-z0-9_]*$/.test(parsed.event)) send(parsed.event, parsed.data);
          } catch { /* invalid publish payload */ }
        });
        await bounded((async () => {
          await subscriber.connect();
          await subscriber.subscribe(channel);
        })());
        if (closed) return;
        subscriber.once("end", cleanup);
        send("connected", {});
        heartbeat = setInterval(() => {
          try { send("heartbeat", { ts: Date.now() }); } catch { cleanup(); }
        }, 30_000);
      } catch {
        try { send("unavailable", {}); } finally { cleanup(); }
      }
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: SSE_HEADERS });
}
