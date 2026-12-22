import test from "node:test";
import assert from "node:assert/strict";
import { validateProduct, validateSettings } from "../lib/validation.js";

test("validates product prices, stock, and image locations", () => {
  const valid = validateProduct({
    name: "Everyday Polo",
    slug: "everyday-polo",
    price_cents: 8800,
    stock: 5,
    sizes: ["S", "M"],
    images: ["/images/polo.jpg"],
    active: true,
  });
  assert.equal(valid.error, undefined);
  assert.equal(valid.value.price_cents, 8800);

  assert.match(validateProduct({
    name: "Unsafe",
    slug: "unsafe",
    price_cents: -1,
    stock: 1,
    sizes: [],
    images: [],
    active: true,
  }).error, /price/);
  assert.match(validateProduct({
    name: "Unsafe",
    slug: "unsafe",
    price_cents: 100,
    stock: 1,
    sizes: [],
    images: ["javascript:alert(1)"],
    active: true,
  }).error, /Images/);
  assert.match(validateProduct({
    name: "Bad sizes",
    slug: "bad-sizes",
    price_cents: 100,
    stock: 1,
    sizes: Array(31).fill("M"),
    images: [],
    active: true,
  }).error, /sizes/);
});

test("accepts image crop settings and rejects invalid public links", () => {
  const valid = validateSettings({
    bannerScale: "175",
    bannerHeight: "screen",
    bannerPosition: "25% 80%",
    socialInstagram: "https://instagram.com/vysion",
  });
  assert.equal(valid.error, undefined);
  assert.equal(valid.value.length, 4);

  assert.match(validateSettings({ bannerScale: "301" }).error, /scale/);
  assert.match(validateSettings({ socialInstagram: "javascript:alert(1)" }).error, /HTTPS/);
  assert.match(validateSettings({ bannerPosition: "center" }).error, /position/);
  assert.match(validateSettings({ bannerHeight: "gigantic" }).error, /banner/);
  assert.match(validateSettings({ shippingFee: "" }).error, /Shipping fee/);
  assert.match(validateSettings({ shippingFee: "4.999" }).error, /Shipping fee/);
});
