import { matchingQueue, type RefreshProfileJob } from "@ojp/queue";

/**
 * Ask the worker to re-embed this user's profile and match it against recent
 * listings. Matching otherwise only runs when a new listing arrives, so
 * without this a profile change would not surface any existing jobs.
 *
 * The fixed job id collapses rapid repeated saves into one pending refresh,
 * and the short delay lets a profile save and a resume upload land together.
 * Failure to enqueue never fails the user's request: the save already
 * succeeded and the next new listing will still be matched.
 */
export async function enqueueProfileRefresh(userId: string): Promise<void> {
  try {
    const data: RefreshProfileJob = { userId };
    await matchingQueue.add("refresh-profile", data, {
      jobId: `refresh-profile-${userId}`,
      delay: 5_000,
      removeOnComplete: true,
      removeOnFail: true,
    });
  } catch (error) {
    console.error(`[Profile] Could not queue profile refresh for ${userId}:`, error);
  }
}
