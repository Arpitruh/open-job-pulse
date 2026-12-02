import assert from "node:assert/strict";
import { test } from "node:test";
import { notificationResetConfig, sendNotificationPasswordReset } from "../lib/password-reset-email.ts";

const env = { NOTIFICATION_SERVICE_URL: "https://example.com", NOTIFICATION_SERVICE_API_KEY: "test-key", NODE_ENV: "production" };
const email = { recipient: "test@example.com", resetUrl: "https://app.example.com/reset-password?token=signed", expiresAt: Date.now() + 900_000, idempotencyKey: "password-reset:example" };

test("only a complete HTTPS configuration enables notification delivery", () => {
  assert.equal(notificationResetConfig({}), null);
  assert.throws(() => notificationResetConfig({ NOTIFICATION_SERVICE_URL: env.NOTIFICATION_SERVICE_URL }));
  assert.throws(() => notificationResetConfig({ ...env, NOTIFICATION_SERVICE_URL: "http://example.com" }));
  assert.equal(notificationResetConfig(env)?.templateId, "openjobpulse-password-reset");
});

test("submits a scoped template with expiry and rejects redirects", async () => {
  const fakeFetch: typeof fetch = async (url, init) => {
    assert.equal(String(url), "https://example.com/api/v1/notifications/send");
    assert.equal(new Headers(init?.headers).get("x-api-key"), "test-key");
    assert.equal(init?.redirect, "error");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.recipient, email.recipient);
    assert.equal(body.payloadData.resetUrl, email.resetUrl);
    assert.equal(body.expiresAt, new Date(email.expiresAt).toISOString());
    assert.equal(body.idempotencyKey, email.idempotencyKey);
    return Response.json({ notificationId: "123", status: "queued" }, { status: 202 });
  };
  await sendNotificationPasswordReset(notificationResetConfig(env)!, email, fakeFetch);
});

test("does not treat rejected or invalid deliveries as accepted", async () => {
  await assert.rejects(sendNotificationPasswordReset(notificationResetConfig(env)!, email, async () => new Response("denied", { status: 401 })), /HTTP 401/);
  await assert.rejects(sendNotificationPasswordReset(notificationResetConfig(env)!, email, async () => Response.json({ status: "failed", notificationId: "abc" })), /did not accept/);
});
