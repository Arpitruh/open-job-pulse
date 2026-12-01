import { Queue } from "bullmq";
import { Redis } from "ioredis";

const connection = new Redis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

export const ingestionQueue = new Queue("ingestion", {
  connection,
  prefix: process.env.QUEUE_PREFIX || "bull",
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 100,
    removeOnFail: 200,
  },
});

export const matchingQueue = new Queue("matching", {
  connection,
  prefix: process.env.QUEUE_PREFIX || "bull",
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: 100,
    removeOnFail: 200,
  },
});

export const dispatchQueue = new Queue("dispatch", {
  connection,
  prefix: process.env.QUEUE_PREFIX || "bull",
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 3000 },
    removeOnComplete: 200,
    removeOnFail: 500,
  },
});

export const aiQueue = new Queue("ai", {
  connection,
  prefix: process.env.QUEUE_PREFIX || "bull",
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: "fixed", delay: 10000 },
    removeOnComplete: 100,
    removeOnFail: 100,
  },
});

export const schedulerQueue = new Queue("scheduler", {
  connection,
  prefix: process.env.QUEUE_PREFIX || "bull",
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: 50,
    removeOnFail: 50,
  },
});

export { connection as redisConnection };