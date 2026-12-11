import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, test } from "node:test";
import { deliverWebhook, signWebhookBody, WebhookRejectedError } from "../src/notifications/webhook";

describe("webhook signing", () => {
  test("signs timestamp.body with HMAC-SHA256", () => {
    const body = JSON.stringify({ event: "job.matched", matchId: "m1" });
    const expected = crypto.createHmac("sha256", "whsec_test").update(`1700000000.${body}`).digest("hex");
    assert.equal(signWebhookBody("whsec_test", body, 1700000000), `t=1700000000,v1=${expected}`);
  });

  test("a different body or secret gives a different signature", () => {
    const a = signWebhookBody("s1", "{}", 1);
    assert.notEqual(a, signWebhookBody("s2", "{}", 1));
    assert.notEqual(a, signWebhookBody("s1", "{ }", 1));
  });
});

describe("webhook delivery guard", () => {
  test("refuses non-public or non-https URLs without making a request", async () => {
    for (const url of ["http://example.com/hook", "https://localhost/hook", "https://169.254.169.254/"]) {
      await assert.rejects(
        deliverWebhook({ url, secret: "s", event: "job.matched", deliveryId: "d1", payload: {} }),
        WebhookRejectedError,
        url
      );
    }
  });
});
