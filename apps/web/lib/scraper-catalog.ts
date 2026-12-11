// Curated starter templates from the supported adapter examples. Installation
// does not fetch anything; an administrator reviews the URL and enables it.
export const SCRAPER_CATALOG = [
  { id: "stripe-greenhouse", label: "Stripe — Greenhouse", adapterType: "GREENHOUSE", sourceUrl: "https://boards.greenhouse.io/stripe", cronSchedule: "0 */8 * * *" },
  { id: "wwr-programming", label: "We Work Remotely — Programming", adapterType: "RSS_ATOM", sourceUrl: "https://weworkremotely.com/categories/remote-programming-jobs.rss", cronSchedule: "0 */8 * * *" },
  { id: "netflix-lever", label: "Netflix — Lever template", adapterType: "LEVER", sourceUrl: "https://jobs.lever.co/netflix", cronSchedule: "0 */8 * * *" },
  { id: "ashby-board", label: "Ashby — Careers", adapterType: "ASHBY", sourceUrl: "https://jobs.ashbyhq.com/Ashby", cronSchedule: "0 */8 * * *" },
  { id: "zeiss-workday", label: "ZEISS — Workday", adapterType: "WORKDAY", sourceUrl: "https://zeissgroup.wd3.myworkdayjobs.com/External", cronSchedule: "0 */8 * * *" },
] as const;
