// Server-only transactional email transport. Keep credentials and reset URLs
// out of browser bundles and logs.
type Environment = Record<string, string | undefined>;
type ResetEmail = {
  recipient: string;
  resetUrl: string;
  expiresAt: number;
  idempotencyKey: string;
};

export function notificationResetConfig(env: Environment = process.env) {
  const url = env.NOTIFICATION_SERVICE_URL?.trim();
  const apiKey = env.NOTIFICATION_SERVICE_API_KEY?.trim();
  if (!url && !apiKey) return null;
  if (!url || !apiKey) throw new Error("Incomplete Notification Service configuration");
  const endpoint = new URL("/api/v1/notifications/send", url);
  if (endpoint.username || endpoint.password ||
      (endpoint.protocol !== "https:" &&
        !(env.NODE_ENV !== "production" && endpoint.protocol === "http:" && endpoint.hostname === "localhost"))) {
    throw new Error("Invalid Notification Service endpoint");
  }
  return { endpoint, apiKey, templateId: env.NOTIFICATION_SERVICE_PASSWORD_RESET_TEMPLATE?.trim() || "openjobpulse-password-reset" };
}

export async function sendNotificationPasswordReset(
  config: NonNullable<ReturnType<typeof notificationResetConfig>>,
  email: ResetEmail,
  request: typeof fetch = fetch,
) {
  const response = await request(config.endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": config.apiKey },
    body: JSON.stringify({
      recipient: email.recipient,
      channel: "email",
      templateId: config.templateId,
      payloadData: { resetUrl: email.resetUrl, expiryMinutes: 15 },
      idempotencyKey: email.idempotencyKey,
      expiresAt: new Date(email.expiresAt).toISOString(),
      priority: 1,
    }),
    cache: "no-store",
    redirect: "error",
    // The existing Render service can take time to wake from sleep.
    signal: AbortSignal.timeout(65_000),
  });
  if (!response.ok) throw new Error("Notification Service rejected reset request (HTTP " + response.status + ")");
  const result: unknown = await response.json();
  if (!result || typeof result !== "object" ||
      !("notificationId" in result) || typeof result.notificationId !== "string" ||
      !("status" in result) || typeof result.status !== "string" ||
      !["pending", "queued", "processing", "sent", "delivered"].includes(result.status)) {
    throw new Error("Notification Service did not accept reset request");
  }
  return result;
}
