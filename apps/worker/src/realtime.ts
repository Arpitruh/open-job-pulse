import { Redis } from "ioredis";

// Pushes events to a user's open browser tabs. The web app's /api/stream
// route subscribes to `sse:<userId>` and forwards each message as an SSE
// event. One shared, lazily connected publisher for the whole worker.
let publisher: Redis | null = null;

function getPublisher(): Redis {
  publisher ??= new Redis(process.env.REDIS_URL!, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    lazyConnect: true,
  });
  return publisher;
}

/** Best effort: a missed live update is recovered on the next page load. */
export async function notifyUser(userId: string, event: string, data: object): Promise<void> {
  try {
    await getPublisher().publish(`sse:${userId}`, JSON.stringify({ event, data }));
  } catch (error) {
    console.warn(`[Realtime] Could not publish ${event} to ${userId}:`, error);
  }
}

export function closeRealtime(): void {
  publisher?.disconnect();
  publisher = null;
}
