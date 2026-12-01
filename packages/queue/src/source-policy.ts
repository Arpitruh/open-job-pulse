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

export function validateSource(adapter: string, input: string): string {
  const url = safePublicUrl(input);
  const host = url.hostname.toLowerCase();
  const matches = (domain: string) => host === domain || host.endsWith("." + domain);
  if (adapter === "GREENHOUSE" && !matches("greenhouse.io") ||
      adapter === "LEVER" && !matches("lever.co") ||
      adapter === "WORKDAY" && !(matches("myworkdayjobs.com") || matches("myworkdaysite.com")) ||
      adapter === "ASHBY" && !(host === "jobs.ashbyhq.com" || host === "api.ashbyhq.com") ||
      !["GREENHOUSE", "LEVER", "WORKDAY", "ASHBY", "RSS_ATOM"].includes(adapter)) {
    throw new Error("URL does not match a supported job source.");
  }
  url.hash = "";
  return url.toString();
}
