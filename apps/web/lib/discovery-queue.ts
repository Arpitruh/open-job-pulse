import { ingestionQueue, matchingQueue } from "@ojp/queue";
import type { ScraperConfig } from "@prisma/client";

async function attempt(task: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Queue unavailable")), 3000);
    })]);
    return true;
  } catch (error) {
    console.warn("[Discovery] Queue submission will be reconciled by worker", error instanceof Error ? error.message : "");
    return false;
  } finally { if (timer) clearTimeout(timer); }
}

export function queueScraper(scraper: Pick<ScraperConfig, "id" | "workspaceId" | "adapterType" | "sourceUrl">) {
  return attempt(ingestionQueue.add("run-scraper", {
    scraperConfigId: scraper.id, workspaceId: scraper.workspaceId,
    adapterType: scraper.adapterType, sourceUrl: scraper.sourceUrl,
  }, { jobId: `scraper-${scraper.id}-${Math.floor(Date.now() / 300000)}` }));
}

export function queueProfileRematch(userId: string, updatedAt: Date) {
  return attempt(matchingQueue.add("rematch-profile", {
    profileUserId: userId, revision: updatedAt.toISOString(),
  }, { jobId: `profile-${userId}-${updatedAt.getTime()}` }));
}
