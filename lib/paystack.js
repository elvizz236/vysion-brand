import { createHmac, timingSafeEqual } from "node:crypto";
import { getAdminClient } from "./server.js";

export async function paystackRequest(path, { method = "GET", body } = {}) {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret || !/^sk_(test|live)_/.test(secret)) throw new Error("PAYSTACK_SECRET_KEY must be a Paystack test or live secret key.");
  const response = await fetch(`https://api.paystack.co${path}`, {
    method,
    headers: { Authorization: `Bearer ${secret}`, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.status !== true || !result.data) {
    const error = new Error(result.message || `Paystack request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return result.data;
}

export function verifyPaystackWebhookSignature(rawBody, headers) {
  const current = Math.floor(Date.now() / 1000);
  const header = headers["paystack-signature"];
  const webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  if (header && webhookSecret) {
    const fields = String(header).split(",");
    const timestamp = fields.map((v) => v.trim()).find((v) => v.startsWith("t="))?.slice(2);
    const t = Number(timestamp);
    if (!Number.isSafeInteger(t) || Math.abs(current - t) > 300) return false;
    const expected = createHmac("sha512", webhookSecret).update(`${timestamp}.`).update(rawBody).digest();
    for (const field of fields) {
      const value = field.trim();
      if (!value.startsWith("v1=")) continue;
      const hex = value.slice(3).split(":").at(-1);
      if (!/^[0-9a-f]{128}$/i.test(hex)) continue;
      const received = Buffer.from(hex, "hex");
      if (received.length === expected.length && timingSafeEqual(expected, received)) return true;
    }
    return false;
  }
  const legacy = headers["x-paystack-signature"];
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!legacy || !secret || !/^[0-9a-f]{128}$/i.test(String(legacy))) return false;
  const expected = createHmac("sha512", secret).update(rawBody).digest();
  const received = Buffer.from(String(legacy), "hex");
  return received.length === expected.length && timingSafeEqual(expected, received);
}

export async function confirmPaystackOrder(reference) {
  const db = getAdminClient();
  const { data: order, error } = await db.from("orders")
    .select("id, paystack_reference, total_cents, currency, status, stock_reserved")
    .eq("paystack_reference", reference).maybeSingle();
  if (error) throw new Error("The store order could not be loaded.");
  if (!order) throw Object.assign(new Error("This payment reference does not match a store order."), { status: 404 });
  if (order.status === "paid") return { orderId: order.id, paid: true };
  if (order.status !== "pending" || !order.stock_reserved) throw Object.assign(new Error("This checkout has expired. Start a new order."), { status: 409 });

  const payment = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (payment.reference !== reference || payment.status !== "success" || payment.currency !== "NGN" ||
      order.currency?.toUpperCase() !== "NGN" || Number(payment.amount) !== order.total_cents) {
    throw Object.assign(new Error("Paystack has not confirmed the correct payment amount for this order."), { status: 409 });
  }

  const { data: updated, error: updateError } = await db.from("orders").update({
    status: "paid", stock_reserved: false, paystack_transaction_id: String(payment.id),
    email: payment.customer?.email || order.email,
  }).eq("id", order.id).eq("status", "pending").eq("stock_reserved", true).select("id").maybeSingle();
  if (updateError) throw new Error("Payment was verified, but the order status could not be saved.");
  if (updated) return { orderId: order.id, paid: true };

  const { data: latest, error: latestError } = await db.from("orders").select("status").eq("id", order.id).maybeSingle();
  if (latestError || latest?.status !== "paid") throw Object.assign(new Error("This order changed while payment was being confirmed. Contact the store before paying again."), { status: 409 });
  return { orderId: order.id, paid: true };
}
