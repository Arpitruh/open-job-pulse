/** Syntax and provider validation, shared by web API and worker. DNS is checked at connection time by the worker. */
export function safePublicUrl(input: string): URL {
  const url = new URL(input);
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !host.includes(".") || host.endsWith(".") ||
      /^(\d+\.){3}\d+$/.test(host) || host.includes(":") ||
      /\.(localhost|local|internal|test|invalid|example|onion)$/.test(host)) {
    throw new Error("Use a public HTTPS URL without credentials or a custom port.");
  }
  return url;
}

/** Official board URLs map to one API identity, without search/tracking options. */
export function validateSource(adapter: string, input: string): string {
  const url = safePublicUrl(input);
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  const matches = (domain: string) => host === domain || host.endsWith("." + domain);
  const board = (token: string | null | undefined) => {
    if (!token || !/^[a-zA-Z0-9_-]+$/.test(token)) throw new Error("Enter an official employer board URL.");
    return token;
  };
  if (adapter === "GREENHOUSE") {
    if (host === "boards-api.greenhouse.io" && parts[0] === "v1" && parts[1] === "boards")
      return `https://boards-api.greenhouse.io/v1/boards/${board(parts[2])}/jobs`;
    if (["boards.greenhouse.io", "job-boards.greenhouse.io"].includes(host))
      return `https://boards-api.greenhouse.io/v1/boards/${board(parts[0] === "embed" ? url.searchParams.get("for") : parts[0])}/jobs`;
    throw new Error("Enter an official Greenhouse board URL.");
  }
  if (adapter === "LEVER") {
    if (!["jobs.lever.co", "api.lever.co", "jobs.eu.lever.co", "api.eu.lever.co"].includes(host))
      throw new Error("Enter an official Lever board URL.");
    const api = host.startsWith("api.");
    if (api && (parts[0] !== "v0" || parts[1] !== "postings")) throw new Error("Enter an official Lever board URL.");
    return `https://${host.includes(".eu.") ? "api.eu.lever.co" : "api.lever.co"}/v0/postings/${board(api ? parts[2] : parts[0])}`;
  }
  if (adapter === "WORKDAY" && !(matches("myworkdayjobs.com") || matches("myworkdaysite.com")) ||
      adapter === "ASHBY" && !(host === "jobs.ashbyhq.com" || host === "api.ashbyhq.com") ||
      !["WORKDAY", "ASHBY", "RSS_ATOM"].includes(adapter)) {
    throw new Error("URL does not match a supported job source.");
  }
  url.hash = "";
  return url.toString();
}

/** Remove only known tracking parameters; keep posting IDs and all other query data. */
export function canonicalJobUrl(input: string): string {
  const url = safePublicUrl(input);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key) || ["gh_src", "lever-source"].includes(key.toLowerCase())) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.toString();
}
