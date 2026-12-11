import crypto from "crypto";
import dns from "dns";
import https from "https";
import type { LookupAddress } from "dns";
import axios from "axios";
import { isPrivateAddress, publicHttpsUrlError } from "@ojp/ai";

// Outbound webhook delivery for user-configured URLs.
//
// SSRF protection happens at connection time: the agent's DNS lookup rejects
// private, loopback and link-local addresses, so a hostname that resolves
// (or re-resolves) to an internal IP is refused. Redirects are not followed.
//
// Signature: X-OJP-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">
// using the user's webhook secret, so receivers can verify origin and age.

const publicOnlyLookup = ((
  hostname: string,
  options: dns.LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void
) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as LookupAddress[];
    const blocked = list.find((a) => isPrivateAddress(a.address));
    if (blocked || !list.length) {
      const error = new Error(`Webhook host ${hostname} resolves to a non-public address`) as NodeJS.ErrnoException;
      error.code = "EPRIVATEADDR";
      return callback(error, "", 0);
    }
    if (options.all) return callback(null, list);
    const first = list[0]!;
    callback(null, first.address, first.family);
  });
}) as unknown as typeof dns.lookup;

const agent = new https.Agent({ lookup: publicOnlyLookup, keepAlive: false });

export function signWebhookBody(secret: string, body: string, timestamp: number): string {
  const digest = crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

export class WebhookRejectedError extends Error {}

/** POST a signed JSON payload. Throws on network errors and non-2xx responses. */
export async function deliverWebhook(options: {
  url: string;
  secret: string | null;
  event: string;
  deliveryId: string;
  payload: object;
}): Promise<number> {
  const urlError = publicHttpsUrlError(options.url);
  // A bad URL will never succeed: do not retry it.
  if (urlError) throw new WebhookRejectedError(urlError);

  const body = JSON.stringify(options.payload);
  const timestamp = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "OpenJobPulse-Webhooks/1.0",
    "X-OJP-Event": options.event,
    "X-OJP-Delivery": options.deliveryId,
  };
  if (options.secret) headers["X-OJP-Signature"] = signWebhookBody(options.secret, body, timestamp);

  const response = await axios.post(options.url, body, {
    headers,
    httpsAgent: agent,
    timeout: 10_000,
    maxRedirects: 0,
    maxContentLength: 64 * 1024,
    // Treat only 2xx as delivered; anything else throws and is retried.
    validateStatus: (status) => status >= 200 && status < 300,
    transformRequest: [(data) => data], // body is already serialized and signed
  });
  return response.status;
}
