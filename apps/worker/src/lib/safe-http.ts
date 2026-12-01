import dns from "node:dns";
import https from "node:https";
import type { AxiosRequestConfig } from "axios";
import { safePublicUrl } from "@ojp/queue/src/source-policy";

/** Restrict crawler sockets to public IPv4 addresses, including DNS rebinding. */
export function isPublicIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a,b,c] = parts as [number,number,number,number];
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113));
}

const agent = new https.Agent({
  keepAlive: true,
  lookup(host, options, callback) {
    dns.lookup(host, { family: 4, all: true }, (error, addresses) => {
      if (error || !addresses.length || addresses.some(a => !isPublicIpv4(a.address))) {
        callback(error ?? Object.assign(new Error("Non-public DNS destination blocked"), { code: "EHOSTUNREACH" }), "", 4);
        return;
      }
      if (options.all) callback(null, addresses);
      else callback(null, addresses[0]!.address, 4);
    });
  },
});

export function safeHttpConfig(url: string): AxiosRequestConfig {
  safePublicUrl(url);
  return { httpsAgent: agent, maxRedirects: 0, proxy: false, maxContentLength: 12 * 1024 * 1024, timeout: 20_000 };
}
