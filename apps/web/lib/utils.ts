import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from now until `date` (rounded up, never negative). */
export function daysUntil(date: Date): number {
  return Math.max(0, Math.ceil((date.getTime() - Date.now()) / DAY_MS));
}

/** The moment `days` days ago. */
export function daysAgo(days: number): Date {
  return new Date(Date.now() - days * DAY_MS);
}

/** True if an ISO timestamp is valid and no older than `maxAgeMs`. */
export function isRecent(iso: string | null, maxAgeMs: number): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && Date.now() - t < maxAgeMs;
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}