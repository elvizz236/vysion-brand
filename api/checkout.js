import { randomUUID } from "node:crypto";
import { errorResponse, fail, getAdminClient, isMethod, readJsonBody, sendJson } from "../lib/server.js";
import { paypalApiBase, paypalMoney, paypalRequest } from "../lib/paypal.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["POST"])) return;
  const siteUrl = process.env.SITE_URL;
  const countries = (process.env.STORE_ALLOWED_COUNTRIES || "")
    .split(",")
    .map((country) => country.trim().toUpperCase())
    .filter(Boolean);
  if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET ||
      !["sandbox", "live"].includes(process.env.PAYPAL_ENV) || !siteUrl || !countries.length) {
    return fail(res, 503, "PayPal checkout is not fully configured yet.");
  }
  if (countries.some((country) => !/^[A-Z]{2}$/.test(country))) {
    return fail(res, 503, "Checkout shipping countries are not configured correctly.");
  }

  let origin;
  try {
    const parsedUrl = new URL(siteUrl);
    if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
      return fail(res, 503, "The store URL is not configured for secure checkout.");
    }
    origin = parsedUrl.origin;
    paypalApiBase();
  } catch {
    return fail(res, 503, "PayPal or the store URL is not configured correctly.");
  }

  const input = readJsonBody(req);
  const productId = typeof input?.productId === "string" ? input.productId : "";
  const size = typeof input?.size === "string" ? input.size.trim() : "";
  const quantity = Number(input?.quantity ?? 1);
  if (!productId || !size || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
    return fail(res, 400, "Choose a product, size, and valid quantity.");
  }

  let orderId;
  let stockReserved = false;
  let db;
  try {
    db = getAdminClient();
    const { error: cleanupError } = await db.rpc("release_expired_orders");
    if (cleanupError) return errorResponse(res, cleanupError, "Expired inventory could not be released.");

    const { data: shippingSetting, error: shippingError } = await db
      .from("store_settings")
      .select("value")
      .eq("key", "shippingFee")
      .maybeSingle();
    const shippingFee = Number(shippingSetting?.value);
    if (shippingError) return errorResponse(res, shippingError, "Shipping settings could not be loaded.");
    if (!shippingSetting || !Number.isFinite(shippingFee) || shippingFee < 0) {
      return fail(res, 503, "Shipping has not been configured for this store.");
    }
    const shippingAmount = Math.round(shippingFee * 100);

    const { data: product, error: productError } = await db
      .from("products")
      .select("id, slug, name, description, price_cents, sizes, stock, images")
      .eq("id", productId)
      .eq("active", true)
      .maybeSingle();
    if (productError) return errorResponse(res, productError, "This product could not be checked.");
    if (!product) return fail(res, 404, "This product is no longer available.");
    if (!product.sizes.includes(size)) return fail(res, 400, "Choose an available size.");

    orderId = randomUUID();
    const subtotal = product.price_cents * quantity;
    const total = subtotal + shippingAmount;
    const { error: insertError } = await db.from("orders").insert({
      id: orderId,
      items: [{ product_id: product.id, name: product.name, size, quantity, unit_price_cents: product.price_cents }],
      subtotal_cents: subtotal,
      shipping_cents: shippingAmount,
      total_cents: total,
      currency: "usd",
      status: "pending",
    });
    if (insertError) return errorResponse(res, insertError, "Your checkout could not be started.");

    const { data: reserved, error: reserveError } = await db.rpc("reserve_order_stock", {
      order_id: orderId,
      product_id: product.id,
      quantity,
    });
    if (reserveError) {
      await db.from("orders").delete().eq("id", orderId);
      return errorResponse(res, reserveError, "Inventory could not be reserved.");
    }
    if (!reserved) {
      await db.from("orders").delete().eq("id", orderId);
      return fail(res, 409, "This item is currently out of stock.");
    }
    stockReserved = true;

    const currency = "USD";
    const amount = (cents) => ({ currency_code: currency, value: paypalMoney(cents) });
    const itemName = `${product.name} (${size})`.slice(0, 127);
    const paypalOrder = await paypalRequest("/v2/checkout/orders", {
      method: "POST",
      requestId: `create-${orderId}`,
      prefer: "return=representation",
      body: {
        intent: "CAPTURE",
        purchase_units: [{
          reference_id: orderId,
          custom_id: orderId,
          invoice_id: orderId,
          amount: {
            ...amount(total),
            breakdown: {
              item_total: amount(subtotal),
              shipping: amount(shippingAmount),
            },
          },
          items: [{
            name: itemName,
            quantity: String(quantity),
            unit_amount: amount(product.price_cents),
            category: "PHYSICAL_GOODS",
            sku: product.id.slice(0, 127),
          }],
        }],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: "VYSION",
              user_action: "PAY_NOW",
              shipping_preference: "GET_FROM_FILE",
              return_url: `${origin}/success.html`,
              cancel_url: `${origin}/product?slug=${encodeURIComponent(product.slug)}&checkout=cancelled`,
            },
          },
        },
      },
    });
    const approvalLink = paypalOrder.links?.find((link) => ["payer-action", "approve"].includes(link.rel));
    if (!paypalOrder.id || !approvalLink?.href) {
      throw new Error("PayPal did not provide an approval link.");
    }
    const { error: updateError } = await db.from("orders")
      .update({ paypal_order_id: paypalOrder.id })
      .eq("id", orderId);
    if (updateError) {
      const { error: releaseError } = await db.rpc("release_reserved_order", { order_id: orderId });
      if (releaseError) console.error("Could not release inventory after checkout setup failed.", releaseError);
      else stockReserved = false;
      throw updateError;
    }
    sendJson(res, 200, { url: approvalLink.href });
  } catch (error) {
    if (db && orderId && stockReserved) {
      const { error: releaseError } = await db.rpc("release_reserved_order", { order_id: orderId });
      if (releaseError) console.error("Could not release reserved inventory.", releaseError);
    }
    errorResponse(res, error, "PayPal checkout could not be started. Please try again.");
  }
}
