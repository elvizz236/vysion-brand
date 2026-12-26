import { randomUUID } from "node:crypto";
import { errorResponse, fail, getAdminClient, isMethod, readJsonBody, sendJson } from "../lib/server.js";
import { paystackRequest } from "../lib/paystack.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["POST"])) return;
  const siteUrl = process.env.SITE_URL;
  if (!process.env.PAYSTACK_SECRET_KEY || !siteUrl) {
    return fail(res, 503, "Paystack checkout is not fully configured yet.");
  }

  let callbackUrl;
  try {
    const parsedUrl = new URL(siteUrl);
    if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
      return fail(res, 503, "The store URL is not configured for secure checkout.");
    }
    callbackUrl = `${parsedUrl.origin}/success.html`;
  } catch {
    return fail(res, 503, "Paystack or the store URL is not configured correctly.");
  }

  const input = readJsonBody(req);
  const productId = typeof input?.productId === "string" ? input.productId : "";
  const size = typeof input?.size === "string" ? input.size.trim() : "";
  const email = typeof input?.email === "string" ? input.email.trim() : "";
  const customerName = typeof input?.customerName === "string" ? input.customerName.trim() : "";
  const phone = typeof input?.phone === "string" ? input.phone.trim() : "";
  const address = typeof input?.address === "string" ? input.address.trim() : "";
  const city = typeof input?.city === "string" ? input.city.trim() : "";
  const state = typeof input?.state === "string" ? input.state.trim() : "";
  const quantity = Number(input?.quantity ?? 1);
  if (!productId || !size || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !customerName || customerName.length > 120 || !/^\+?[\d\s()-]{8,20}$/.test(phone) ||
      !address || address.length > 240 || !city || city.length > 80 || !state || state.length > 80 ||
      !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
    return fail(res, 400, "Enter valid contact and delivery details, then choose a product, size, and quantity.");
  }

  let orderId;
  let stockReserved = false;
  let db;
  try {
    db = getAdminClient();
    const { error: cleanupError } = await db.rpc("release_expired_orders");
    if (cleanupError) return errorResponse(res, cleanupError, "Expired inventory could not be released.");

    const { data: shippingSetting, error: shippingError } = await db
      .from("store_settings").select("value").eq("key", "shippingFee").maybeSingle();
    const shippingFee = Number(shippingSetting?.value);
    if (shippingError) return errorResponse(res, shippingError, "Shipping settings could not be loaded.");
    if (!shippingSetting || !String(shippingSetting.value).trim() ||
        !Number.isFinite(shippingFee) || shippingFee < 0 || shippingFee > 100000) {
      return fail(res, 503, "Set a valid shipping fee in NGN in the store admin before accepting orders.");
    }
    const shippingAmount = Math.round(shippingFee * 100);

    const { data: product, error: productError } = await db.from("products")
      .select("id, slug, name, price_cents, price_currency, sizes, stock")
      .eq("id", productId).eq("active", true).maybeSingle();
    if (productError) return errorResponse(res, productError, "This product could not be checked.");
    if (!product) return fail(res, 404, "This product is no longer available.");
    if (product.price_currency !== "NGN") {
      return fail(res, 409, "This product still has a USD price. Update its price to NGN in the store admin before checkout.");
    }
    if (!Array.isArray(product.sizes) || !product.sizes.includes(size)) {
      return fail(res, 400, "Choose an available size.");
    }

    orderId = randomUUID();
    const subtotal = product.price_cents * quantity;
    const total = subtotal + shippingAmount;
    if (!Number.isSafeInteger(total) || total < 1) return fail(res, 400, "The order total is invalid.");

    const { error: insertError } = await db.from("orders").insert({
      id: orderId,
      items: [{ product_id: product.id, name: product.name, size, quantity, unit_price_cents: product.price_cents }],
      subtotal_cents: subtotal,
      shipping_cents: shippingAmount,
      total_cents: total,
      currency: "NGN",
      status: "pending",
      email,
      customer: customerName,
      shipping_details: {
        name: customerName,
        phone,
        address: { line1: address, city, state, country: "Nigeria", country_code: "NG" },
      },
    });
    if (insertError) return errorResponse(res, insertError, "Your checkout could not be started.");

    const { data: reserved, error: reserveError } = await db.rpc("reserve_order_stock", {
      order_id: orderId, product_id: product.id, quantity,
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

    const transaction = await paystackRequest("/transaction/initialize", {
      method: "POST",
      body: {
        email,
        amount: total,
        currency: "NGN",
        reference: orderId,
        callback_url: callbackUrl,
        metadata: {
          order_id: orderId,
          customer_name: customerName,
          phone,
          product_name: product.name,
          size,
          quantity,
        },
      },
    });

    const authorizationUrl = new URL(transaction.authorization_url);
    if (authorizationUrl.protocol !== "https:" || authorizationUrl.hostname !== "checkout.paystack.com" ||
        transaction.reference !== orderId) {
      throw new Error("Paystack returned an invalid checkout response.");
    }
    const { error: updateError } = await db.from("orders")
      .update({ paystack_reference: orderId }).eq("id", orderId);
    if (updateError) throw updateError;

    sendJson(res, 200, { url: authorizationUrl.href, reference: orderId });
  } catch (error) {
    if (db && orderId && stockReserved) {
      const { error: releaseError } = await db.rpc("release_reserved_order", { order_id: orderId });
      if (releaseError) console.error("Could not release reserved inventory after checkout setup failed.", releaseError);
    }
    errorResponse(res, error, "Paystack checkout could not be started. Please try again.");
  }
}
