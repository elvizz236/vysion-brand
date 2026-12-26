import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyPaystackWebhookSignature } from "../lib/paystack.js";

test("verifies the current timestamped Paystack webhook signature", () => {
  const oldSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  const oldApiKey = process.env.PAYSTACK_SECRET_KEY;
  try {
    const secret = "whsec_test_signing_secret";
    const raw = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: "abc" } }));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha512", secret).update(`${timestamp}.`).update(raw).digest("hex");
    process.env.PAYSTACK_WEBHOOK_SECRET = secret;
    delete process.env.PAYSTACK_SECRET_KEY;
    assert.equal(verifyPaystackWebhookSignature(raw, { "paystack-signature": `t=${timestamp},v1=whk_test:${signature}` }), true);
    assert.equal(verifyPaystackWebhookSignature(Buffer.from("tampered"), { "paystack-signature": `t=${timestamp},v1=whk_test:${signature}` }), false);
    const stale = String(Number(timestamp) - 301);
    const staleSignature = createHmac("sha512", secret).update(`${stale}.`).update(raw).digest("hex");
    assert.equal(verifyPaystackWebhookSignature(raw, { "paystack-signature": `t=${stale},v1=whk_test:${staleSignature}` }), false);
  } finally {
    if (oldSecret === undefined) delete process.env.PAYSTACK_WEBHOOK_SECRET;
    else process.env.PAYSTACK_WEBHOOK_SECRET = oldSecret;
    if (oldApiKey === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = oldApiKey;
  }
});

test("supports legacy X-Paystack-Signature during signing-secret transition", () => {
  const oldSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  const oldApiKey = process.env.PAYSTACK_SECRET_KEY;
  try {
    const secret = "sk_test_legacy_secret";
    const raw = Buffer.from(JSON.stringify({ event: "charge.success" }));
    const signature = createHmac("sha512", secret).update(raw).digest("hex");
    delete process.env.PAYSTACK_WEBHOOK_SECRET;
    process.env.PAYSTACK_SECRET_KEY = secret;
    assert.equal(verifyPaystackWebhookSignature(raw, { "x-paystack-signature": signature }), true);
    assert.equal(verifyPaystackWebhookSignature(raw, { "x-paystack-signature": "invalid" }), false);
  } finally {
    if (oldSecret === undefined) delete process.env.PAYSTACK_WEBHOOK_SECRET;
    else process.env.PAYSTACK_WEBHOOK_SECRET = oldSecret;
    if (oldApiKey === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = oldApiKey;
  }
});
