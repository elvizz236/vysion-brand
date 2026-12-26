import { errorResponse, isMethod, requireAdmin, sendJson } from "../../lib/server.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["GET"])) return;
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const { error: cleanupError } = await admin.client.rpc("release_expired_orders");
    if (cleanupError) return errorResponse(res, cleanupError, "Expired inventory could not be released.");
    const { data, error } = await admin.client.from("orders")
      .select("id, email, customer, items, subtotal_cents, shipping_cents, total_cents, currency, status, shipping_details, paystack_reference, paystack_transaction_id, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return errorResponse(res, error);
    sendJson(res, 200, { orders: data });
  } catch (error) {
    errorResponse(res, error);
  }
}
