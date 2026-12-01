import { Redis } from "ioredis";
import { userEventChannel } from "./realtime";

// A realtime delivery is optional; persisted tracker state is authoritative.
// No connection is opened on module import or during a Next build.
export function createEventRedis() {
  if (!process.env.REDIS_URL) return null;
  const redis = new Redis(process.env.REDIS_URL, {
    lazyConnect: true, connectTimeout: 1200, commandTimeout: 1500,
    maxRetriesPerRequest: 0, enableOfflineQueue: false, retryStrategy: () => null,
  });
  redis.on("error", () => { /* handled by the awaited command */ });
  return redis;
}

export async function bounded<T>(operation: Promise<T>, ms = 1800): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Realtime unavailable")), ms);
    })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function publishUserEvent(userId: string, event: string, data: unknown): Promise<boolean> {
  let redis: Redis | null = null;
  try {
    redis = createEventRedis();
    if (!redis) return false;
    const connection = redis;
    await bounded((async () => {
      await connection.connect();
      return connection.publish(userEventChannel(userId), JSON.stringify({ event, data }));
    })());
    return true;
  } catch {
    return false;
  } finally {
    redis?.disconnect();
  }
}
