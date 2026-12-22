import { errorResponse, fail, isMethod, readJsonBody, sendJson } from "../../lib/server.js";
import { captureStoreOrder } from "../../lib/paypal-order.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["POST"])) return;
  const { paypalOrderId } = readJsonBody(req) || {};
  if (typeof paypalOrderId !== "string" || !/^[A-Z0-9-]{10,40}$/i.test(paypalOrderId)) {
    return fail(res, 400, "A valid PayPal order ID is required.");
  }

  try {
    const result = await captureStoreOrder(paypalOrderId);
    sendJson(res, 200, result);
  } catch (error) {
    if ([400, 404, 409].includes(error.status)) return fail(res, error.status, error.message);
    errorResponse(res, error, "PayPal could not confirm the payment. Please try again.");
  }
}
