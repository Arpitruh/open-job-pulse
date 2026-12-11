import { Queue, type QueueOptions } from "bullmq";
import { Redis } from "ioredis";

// Nothing here touches Redis until it is used. Importing @ojp/queue used to
// open a connection immediately, so `next build` (which imports API routes)
// and any process without Redis spammed connection errors. ioredis waits for
// the first command with lazyConnect, and each BullMQ Queue — which connects
// as soon as it is constructed — is created on first use.

const connection = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
});

function lazyQueue(name: string, options: Omit<QueueOptions, "connection">): Queue {
  let queue: Queue | undefined;
  const instance = () => (queue ??= new Queue(name, { ...options, connection }));
  return new Proxy({} as Queue, {
    get(_target, prop) {
      const q = instance();
      const value = Reflect.get(q, prop, q);
      return typeof value === "function" ? value.bind(q) : value;
    },
    set(_target, prop, value) {
      return Reflect.set(instance(), prop, value);
    },
    has(_target, prop) {
      return prop in instance();
    },
  });
}

export const ingestionQueue = lazyQueue("ingestion", {
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 100,
    removeOnFail: 200,
  },
});

export const matchingQueue = lazyQueue("matching", {
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: 100,
    removeOnFail: 200,
  },
});

export const dispatchQueue = lazyQueue("dispatch", {
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 3000 },
    removeOnComplete: 200,
    removeOnFail: 500,
  },
});

export const aiQueue = lazyQueue("ai", {
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: "fixed", delay: 10000 },
    removeOnComplete: 100,
    removeOnFail: 100,
  },
});

export const schedulerQueue = lazyQueue("scheduler", {
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: 50,
    removeOnFail: 50,
  },
});

export { connection as redisConnection };
