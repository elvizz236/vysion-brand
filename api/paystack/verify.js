import { errorResponse, fail, isMethod, readJsonBody, sendJson } from "../../lib/server.js";
import { confirmPaystackOrder } from "../../lib/paystack.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["POST"])) return;
  const { reference } = readJsonBody(req) || {};
  if (typeof reference !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference)) {
    return fail(res, 400, "A valid payment reference is required.");
  }
  try {
    sendJson(res, 200, await confirmPaystackOrder(reference));
  } catch (error) {
    if ([400, 404, 409].includes(error.status)) return fail(res, error.status, error.message);
    errorResponse(res, error, "Paystack could not confirm this payment. Please try again.");
  }
}
