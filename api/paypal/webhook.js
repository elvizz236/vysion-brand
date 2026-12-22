import { errorResponse, getAdminClient, isMethod, readJsonBody, sendJson } from "../../lib/server.js";
import { captureStoreOrder } from "../../lib/paypal-order.js";
import { verifyPayPalWebhook } from "../../lib/paypal.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["POST"])) return;
  const event = readJsonBody(req);
  if (!event || typeof event.event_type !== "string") {
    return sendJson(res, 400, { error: "Invalid PayPal notification." });
  }

  try {
    const verified = await verifyPayPalWebhook(event, req.headers);
    if (!verified) return sendJson(res, 400, { error: "PayPal notification signature is invalid." });

    if (["CHECKOUT.ORDER.APPROVED", "PAYMENT.CAPTURE.COMPLETED"].includes(event.event_type)) {
      const paypalOrderId = event.event_type === "CHECKOUT.ORDER.APPROVED"
        ? event.resource?.id
        : event.resource?.supplementary_data?.related_ids?.order_id;
      if (typeof paypalOrderId === "string") {
        try {
          await captureStoreOrder(paypalOrderId);
        } catch (error) {
          if (![400, 404, 409].includes(error.status)) throw error;
        }
      }
    } else if (event.event_type === "CHECKOUT.ORDER.VOIDED") {
      const paypalOrderId = event.resource?.id;
      if (typeof paypalOrderId === "string") {
        const db = getAdminClient();
        const { data: order, error: orderError } = await db.from("orders")
          .select("id")
          .eq("paypal_order_id", paypalOrderId)
          .maybeSingle();
        if (orderError) return errorResponse(res, orderError, "Voided order could not be located.");
        if (order) {
          const { error } = await db.rpc("release_reserved_order", { order_id: order.id });
          if (error) return errorResponse(res, error, "Voided order inventory could not be released.");
        }
      }
    }

    sendJson(res, 200, { received: true });
  } catch (error) {
    errorResponse(res, error, "PayPal notification could not be processed.");
  }
}
