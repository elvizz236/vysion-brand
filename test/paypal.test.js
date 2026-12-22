import test from "node:test";
import assert from "node:assert/strict";
import { paypalApiBase, paypalMoney } from "../lib/paypal.js";

test("formats PayPal amounts as USD decimal strings", () => {
  assert.equal(paypalMoney(0), "0.00");
  assert.equal(paypalMoney(8800), "88.00");
  assert.equal(paypalMoney(4099), "40.99");
});

test("uses the explicitly selected PayPal environment", () => {
  const previous = process.env.PAYPAL_ENV;
  try {
    process.env.PAYPAL_ENV = "sandbox";
    assert.equal(paypalApiBase(), "https://api-m.sandbox.paypal.com");
    process.env.PAYPAL_ENV = "live";
    assert.equal(paypalApiBase(), "https://api-m.paypal.com");
    process.env.PAYPAL_ENV = "production";
    assert.throws(paypalApiBase, /PAYPAL_ENV/);
  } finally {
    if (previous === undefined) delete process.env.PAYPAL_ENV;
    else process.env.PAYPAL_ENV = previous;
  }
});
