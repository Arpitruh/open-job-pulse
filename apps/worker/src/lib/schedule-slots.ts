/** Most recent valid user-configured schedule boundary, in UTC. Invalid expressions fail closed.
 * A missed schedule is caught up once, rather than replaying every missed trigger. */
export function latestScheduledSlot(schedule: string, now: Date): Date | null {
  const time = now.getTime();
  if (!Number.isFinite(time)) return null;
  const hourly = /^0 \*\/(2|4|6|12) \* \* \*$/.exec(schedule);
  if (hourly) {
    const interval = Number(hourly[1]) * 3600_000;
    return new Date(Math.floor(time / interval) * interval);
  }
  const daily = /^0 (0|8) \* \* \*$/.exec(schedule);
  if (daily) {
    const slot = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), Number(daily[1]));
    return new Date(slot > time ? slot - 86400_000 : slot);
  }
  return null;
}
