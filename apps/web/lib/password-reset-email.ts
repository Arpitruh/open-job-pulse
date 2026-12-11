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
      !/^[a-zA-Z0-9_-]{1,100}$/.test(result.notificationId) ||
      !("status" in result) || typeof result.status !== "string" ||
      !["pending", "queued", "processing", "sent", "delivered"].includes(result.status)) {
    throw new Error("Notification Service did not accept reset request");
  }
  return { notificationId: result.notificationId, status: result.status };
}

// Status is scoped to the calling application. Only return known status values;
// never log the response body, email address, or password reset URL.
export async function getNotificationStatus(
  config: NonNullable<ReturnType<typeof notificationResetConfig>>,
  notificationId: string,
  request: typeof fetch = fetch,
): Promise<string> {
  const endpoint = new URL("/api/v1/notifications/" + encodeURIComponent(notificationId), config.endpoint);
  const response = await request(endpoint, {
    headers: { "x-api-key": config.apiKey },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(3_000),
  });
  if (!response.ok) throw new Error("Notification status unavailable");
  const result = await response.json();
  const status = result?.notification?.status;
  if (result?.notification?.id !== notificationId ||
      !["pending", "queued", "processing", "retry_scheduled", "sent", "delivered", "failed", "dead_letter", "expired", "cancelled", "suppressed", "unknown"].includes(status)) {
    throw new Error("Invalid notification status");
  }
  return status;
}

export async function observeNotificationStatus(
  config: NonNullable<ReturnType<typeof notificationResetConfig>>,
  notificationId: string,
  initialStatus: string,
) {
  let status = initialStatus;
  for (let attempt = 0; attempt < 3 && ["pending", "queued", "processing", "retry_scheduled"].includes(status); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 2_000));
    try {
      status = await getNotificationStatus(config, notificationId);
    } catch {
      // Keep the last known state if the status service is unavailable.
    }
  }
  return status;
}
