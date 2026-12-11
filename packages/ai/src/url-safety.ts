// Checks for URLs that users give us and that our servers then fetch or post
// to (scraper sources, outbound webhooks). Without them a user could point
// the worker at internal services (SSRF), e.g. http://169.254.169.254 or
// http://localhost:6379. These checks are synchronous and look only at the
// URL text; the worker repeats the check against the resolved IP address
// right before each request, which also defeats DNS tricks.

const BLOCKED_HOSTNAMES = new Set(["localhost", "metadata.google.internal", "metadata"]);
const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa"];

/** True for loopback, private, link-local, CGNAT, multicast and reserved addresses. */
export function isPrivateAddress(address: string): boolean {
  const ip = address.toLowerCase().replace(/^\[|\]$/g, "");

  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  const parts = v4.split(".");
  if (parts.length === 4 && parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) {
    const [a, b] = parts.map(Number) as [number, number, number, number];
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT
      (a === 169 && b === 254) ||           // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224                               // multicast and reserved
    );
  }

  if (ip.includes(":")) {
    return (
      ip === "::" || ip === "::1" ||
      ip.startsWith("fc") || ip.startsWith("fd") || // unique local
      /^fe[89ab]/.test(ip) ||                       // link-local
      ip.startsWith("ff")                           // multicast
    );
  }
  return false;
}

/**
 * Returns an error message if the URL must not be fetched by our servers,
 * or null if it is acceptable. Requires https and a public hostname.
 */
export function publicHttpsUrlError(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Enter a valid URL";
  }
  if (url.protocol !== "https:") return "URL must start with https://";
  if (url.username || url.password) return "URL must not contain credentials";
  if (url.port && url.port !== "443") return "URL must use the standard HTTPS port";

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return "Enter a valid URL";
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    return "URL must point to a public internet address";
  }
  if (isPrivateAddress(host)) return "URL must point to a public internet address";
  // Bare hostnames without a dot (e.g. "redis") only resolve on internal networks.
  if (!host.includes(".") && !host.includes(":")) return "URL must point to a public internet address";
  return null;
}
