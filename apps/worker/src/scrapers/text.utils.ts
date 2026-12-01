// Shared text helpers for scraper adapters: HTML → plain text, salary parsing
// (USD/EUR/GBP and Indian LPA / ₹ formats) and work-mode detection.

export type WorkMode = "REMOTE" | "HYBRID" | "ON_SITE" | "UNKNOWN";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  bull: "•",
  middot: "·",
  rupee: "₹",
  euro: "€",
  pound: "£",
  copy: "©",
  reg: "®",
  trade: "™",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === "#") {
      const isHex = body[1] === "x" || body[1] === "X";
      const code = parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

/**
 * Convert an HTML fragment to readable plain text, keeping paragraph and
 * list breaks. Handles entity-escaped HTML (Greenhouse returns `&lt;p&gt;…`),
 * which the old `replace(/<[^>]+>/g, " ")` approach left as literal markup.
 */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  let src = html;
  // Entity-escaped markup: decode once so the tags become real tags.
  if (/&lt;\/?[a-z][^&]*&gt;/i.test(src)) src = decodeEntities(src);

  const text = src
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/(p|div|ul|ol|h[1-6]|tr|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return decodeEntities(text)
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface SalaryRange {
  min?: number;
  max?: number;
  currency?: string;
}

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const SEP = String.raw`\s*(?:-|–|—|to)\s*`;

function finish(min: number, max: number | undefined, currency: string): SalaryRange {
  let lo = Math.round(min);
  let hi = max !== undefined ? Math.round(max) : undefined;
  if (hi !== undefined && hi < lo) [lo, hi] = [hi, lo];
  // Ignore obviously bogus values (e.g. "2-3 years" mis-read as salary).
  if (lo < 1000) return {};
  return { min: lo, max: hi, currency };
}

/** Parse a yearly salary range from free text. Returns {} when nothing credible is found. */
export function parseSalary(text: string): SalaryRange {
  if (!text) return {};
  const t = text.replace(/ /g, " ");
  // Require an annual label near a free-text amount; do not label a contract,
  // monthly or hourly amount as yearly compensation. LPA itself is annual.
  const annual = (m: RegExpMatchArray) => {
    const i = m.index ?? 0;
    const window = t.slice(Math.max(0, i - 45), i + m[0].length + 45);
    if (/\b(hourly|monthly|weekly|daily|per (hour|month|week|day))\b|\/\s*(hr|hour|mo|month|wk|week|day)\b/i.test(window)) return false;
    return /\b(LPA|annual(?:ly)?|yearly|per (year|annum))\b|\/\s*(yr|year|annum)\b/i.test(window);
  };

  // ── India: "12-18 LPA", "₹12 – 18 Lakhs", "Rs. 8 to 10 lakh per annum"
  let m = t.match(new RegExp(String.raw`(?:₹|INR|Rs\.?)?\s*${NUM}${SEP}(?:₹|INR|Rs\.?)?\s*${NUM}\s*(?:LPA|lakhs?|lacs?)\b`, "i"));
  if (m?.[1] && m[2] && annual(m)) return finish(parseFloat(m[1]) * 100_000, parseFloat(m[2]) * 100_000, "INR");

  m = t.match(new RegExp(String.raw`(?:₹|INR|Rs\.?)?\s*${NUM}\s*(?:LPA|lakhs? per annum)\b`, "i"));
  if (m?.[1] && annual(m)) return finish(parseFloat(m[1]) * 100_000, undefined, "INR");

  // ₹ / INR with full numbers: "₹15,00,000 - ₹25,00,000", "INR 1200000 to 1800000"
  m = t.match(/(?:₹|INR|Rs\.?)\s*([\d,]{5,})\s*(?:-|–|—|to)\s*(?:₹|INR|Rs\.?)?\s*([\d,]{5,})/i);
  if (m?.[1] && m[2] && annual(m)) return finish(+m[1].replace(/,/g, ""), +m[2].replace(/,/g, ""), "INR");

  // ── USD / EUR / GBP
  const symbols: Record<string, string> = { $: "USD", "€": "EUR", "£": "GBP" };

  // "$120k - $150k", "€80K–95K"
  m = t.match(/([$€£])\s*(\d{2,3}(?:\.\d)?)\s*[kK]\s*(?:-|–|—|to)\s*[$€£]?\s*(\d{2,3}(?:\.\d)?)\s*[kK]/);
  if (m?.[1] && m[2] && m[3] && annual(m)) return finish(parseFloat(m[2]) * 1000, parseFloat(m[3]) * 1000, symbols[m[1]] ?? "USD");

  // "$120,000 - $150,000", "£55,000 to £65,000"
  m = t.match(/([$€£])\s*(\d{1,3}(?:,\d{3})+)\s*(?:-|–|—|to)\s*[$€£]?\s*(\d{1,3}(?:,\d{3})+)/);
  if (m?.[1] && m[2] && m[3] && annual(m)) return finish(+m[2].replace(/,/g, ""), +m[3].replace(/,/g, ""), symbols[m[1]] ?? "USD");

  // "$120k" alone
  m = t.match(/([$€£])\s*(\d{2,3})\s*[kK]\b/);
  if (m?.[1] && m[2] && annual(m)) return finish(parseInt(m[2], 10) * 1000, undefined, symbols[m[1]] ?? "USD");

  return {};
}

const REMOTE_RE = /\b(remote|work from home|wfh|telecommute)\b/i;
const HYBRID_RE = /\bhybrid\b/i;
const ONSITE_RE = /\b(on[-_ ]?site|in[- ]office|office[- ]based|work from office|wfo)\b/i;

/**
 * Detect work mode. Structured location text wins over the description, because
 * descriptions often mention "remote" in passing ("our remote-friendly culture").
 * Unspecified arrangements remain unknown rather than assuming office attendance.
 */
export function detectWorkMode(locationText: string, description = "", hint?: string | null): WorkMode {
  const h = (hint ?? "").toLowerCase();
  if (HYBRID_RE.test(h)) return "HYBRID";
  if (ONSITE_RE.test(h)) return "ON_SITE";
  if (REMOTE_RE.test(h) && !/\b(?:not|no) remote\b/.test(h)) return "REMOTE";

  const explicit = description.slice(0, 3000).match(/(?:work(?:place|ing)? (?:mode|arrangement|model|location)|this (?:role|position|job) is|work mode)\s*[:–-]?\s*(?:fully |100% )?(remote|hybrid|on[-_ ]?site|in[- ]office|office[- ]based)\b/i)?.[1];
  for (const text of [locationText, explicit]) {
    if (!text) continue;
    const hybrid = HYBRID_RE.test(text);
    const remote = REMOTE_RE.test(text);
    if (hybrid) return "HYBRID";
    if (remote) return "REMOTE";
    if (ONSITE_RE.test(text)) return "ON_SITE";
  }
  return "UNKNOWN";
}

export function titleCase(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

export function toValidDate(value: string | number | Date | null | undefined): Date | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}
