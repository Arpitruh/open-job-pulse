// Keep production's existing channel compatible while isolating preview traffic.
export function userEventChannel(userId: string, prefix = process.env.QUEUE_PREFIX || "bull"): string {
  return prefix === "bull" ? `sse:${userId}` : `${prefix}:sse:${userId}`;
}
