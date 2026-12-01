import robotsParser from "robots-parser";
import axios from "axios";
import { safeHttpConfig } from "../lib/safe-http";

const cache = new Map<string, { robots: any; expires: number }>();
const TTL = 60 * 60 * 1000; // 1 hour

export class RobotsDisallowedError extends Error {
  constructor(url: string) {
    super(`robots.txt disallows scraping: ${url}`);
    this.name = "RobotsDisallowedError";
  }
}

export async function isAllowed(url: string, userAgent = "*"): Promise<boolean> {
  try {
    const { origin } = new URL(url);
    const robotsUrl = `${origin}/robots.txt`;
    const now = Date.now();

    let cached = cache.get(origin);
    if (!cached || cached.expires < now) {
      const res = await axios.get(robotsUrl, {
        ...safeHttpConfig(robotsUrl),
        timeout: 5000,
        responseType: "text",
        validateStatus: () => true,
      });
      if (res.status !== 200 && res.status !== 404 && res.status !== 410) return false;
      const text = res.status === 200 && typeof res.data === "string" ? res.data : "";
      const robots = robotsParser(robotsUrl, text);
      cached = { robots, expires: now + TTL };
      cache.set(origin, cached);
    }

    return cached.robots.isAllowed(url, userAgent) ?? true;
  } catch {
    // Fail closed on network or policy errors.
    return false;
  }
}

export async function checkRobots(url: string, userAgent = "*"): Promise<void> {
  const allowed = await isAllowed(url, userAgent);
  if (!allowed) throw new RobotsDisallowedError(url);
}
