import type { SubscriptionState } from "./plan";

export type ScraperAccess = "free" | "trial" | "paid" | "admin";
export const SCRAPER_TRIAL_DAYS = 7;
export const SCRAPER_PROVIDERS = [
  { adapterType: "GREENHOUSE", portal: "Greenhouse", tier: "free", description: "Company career boards and public ATS listings" },
  { adapterType: "RSS_ATOM", portal: "RSS", tier: "free", description: "Public job feeds" },
  { adapterType: "LEVER", portal: "Lever", tier: "trial", description: "Additional company career boards" },
  { adapterType: "ASHBY", portal: "Ashby", tier: "paid", description: "Startup and technology company boards" },
  { adapterType: "WORKDAY", portal: "Workday", tier: "paid", description: "Enterprise career sites" },
] as const;

export function starterTrialEnd(createdAt: Date): Date {
  return new Date(createdAt.getTime() + SCRAPER_TRIAL_DAYS * 86400000);
}

export function scraperAccess(role: string | null | undefined, subscription: SubscriptionState | null | undefined, createdAt?: Date, now = new Date()): ScraperAccess {
  if (role === "ADMIN") return "admin";
  if (subscription?.status === "ACTIVE") return "paid";
  if (subscription?.status === "TRIALING" && subscription.trialEnd && subscription.trialEnd > now) return "trial";
  // Existing email signup is Stripe-independent. Give new accounts one fixed
  // signup-based trial, never a renewable one. Explicit lapsed billing wins.
  if (!subscription && createdAt && starterTrialEnd(createdAt) > now) return "trial";
  return "free";
}

export function allowedScraperPortals(access: ScraperAccess): string[] {
  return SCRAPER_PROVIDERS.filter(p => access === "admin" || access === "paid" || p.tier === "free" || (access === "trial" && p.tier === "trial")).map(p => p.portal);
}
export function canAccessScraperPortal(access: ScraperAccess, portal: string): boolean {
  return access === "admin" || allowedScraperPortals(access).includes(portal);
}
export function canAccessScraperAdapter(access: ScraperAccess, adapter: string): boolean {
  const provider = SCRAPER_PROVIDERS.find(p => p.adapterType === adapter);
  return !!provider && canAccessScraperPortal(access, provider.portal);
}
