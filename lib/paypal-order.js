import { getAdminClient } from "./server.js";
import { paypalRequest } from "./paypal.js";

export async function captureStoreOrder(paypalOrderId) {
  const db = getAdminClient();
  const { error: cleanupError } = await db.rpc("release_expired_orders");
  if (cleanupError) throw new Error("Expired inventory could not be released.");

  const { data: order, error: orderError } = await db.from("orders")
    .select("id, paypal_order_id, items, subtotal_cents, shipping_cents, total_cents, status, stock_reserved")
    .eq("paypal_order_id", paypalOrderId)
    .maybeSingle();
  if (orderError) throw new Error("The store order could not be loaded.");
  if (!order) throw Object.assign(new Error("This PayPal order was not found."), { status: 404 });
  if (order.status === "paid") return { orderId: order.id, paid: true };
  if (order.status !== "pending" || !order.stock_reserved) {
    throw Object.assign(new Error("This checkout has expired. Start a new order."), { status: 409 });
  }

  let paypalOrder = await paypalRequest(`/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`);
  if (paypalOrder.status === "APPROVED") {
    try {
      validateApprovedOrder(order, paypalOrder);
    } catch (error) {
      if (error.status === 400) {
        const { error: releaseError } = await db.rpc("release_reserved_order", { order_id: order.id });
        if (releaseError) throw new Error("Inventory could not be released after the shipping check.");
      }
      throw error;
    }
    try {
      paypalOrder = await paypalRequest(`/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
        method: "POST",
        body: {},
        requestId: `capture-${order.id}`,
        prefer: "return=representation",
      });
    } catch (error) {
      const currentOrder = await paypalRequest(`/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`);
      if (currentOrder.status !== "COMPLETED") throw error;
      paypalOrder = currentOrder;
    }
  }

  const completion = completedOrderValues(order, paypalOrder);
  const { error: updateError } = await db.from("orders").update({
    status: "paid",
    stock_reserved: false,
    paypal_capture_id: completion.captureId,
    email: completion.email,
    customer: completion.customer,
    shipping_details: completion.shippingDetails,
    total_cents: completion.totalCents,
  }).eq("id", order.id).eq("status", "pending");
  if (updateError) throw new Error("PayPal captured the payment, but the order status could not be saved.");
  return { orderId: order.id, paid: true };
}

function validateApprovedOrder(order, paypalOrder) {
  const purchaseUnit = findPurchaseUnit(order, paypalOrder);
  const country = purchaseUnit.shipping?.address?.country_code;
  const allowedCountries = (process.env.STORE_ALLOWED_COUNTRIES || "")
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean);
  if (!country || !allowedCountries.includes(country.toUpperCase())) {
    throw Object.assign(new Error("We can't ship to the selected country. Payment was not captured."), { status: 400 });
  }
}

function completedOrderValues(order, paypalOrder) {
  if (paypalOrder.status !== "COMPLETED") {
    throw Object.assign(new Error("PayPal has not confirmed this payment yet. Please try again."), { status: 409 });
  }
  const purchaseUnit = findPurchaseUnit(order, paypalOrder);
  const capture = purchaseUnit.payments?.captures?.find((entry) => entry.status === "COMPLETED");
  if (!capture) {
    throw Object.assign(new Error("PayPal has not confirmed this payment yet. Please try again."), { status: 409 });
  }
  const amount = capture.amount;
  const paidCents = Math.round(Number(amount.value) * 100);
  if (amount.currency_code !== "USD" || paidCents !== order.total_cents) {
    throw new Error("The PayPal payment amount did not match the store order.");
  }
  return {
    captureId: capture.id,
    totalCents: paidCents,
    email: paypalOrder.payer?.email_address || null,
    customer: [paypalOrder.payer?.name?.given_name, paypalOrder.payer?.name?.surname].filter(Boolean).join(" ") || null,
    shippingDetails: purchaseUnit.shipping || null,
  };
}

function findPurchaseUnit(order, paypalOrder) {
  const purchaseUnit = paypalOrder.purchase_units?.find((unit) => unit.custom_id === order.id);
  if (!purchaseUnit) throw new Error("The PayPal order did not match the store order.");
  return purchaseUnit;
}
