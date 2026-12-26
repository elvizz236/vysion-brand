import { errorResponse, fail, getAdminClient, isMethod, sendJson } from "../lib/server.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["GET"])) return;
  try {
    const client = getAdminClient();
    const { error: cleanupError } = await client.rpc("release_expired_orders");
    if (cleanupError) return errorResponse(res, cleanupError, "Inventory could not be refreshed.");
    const { data, error } = await client
      .from("products")
      .select("id, slug, name, category, description, price_cents, price_currency, sizes, stock, images")
      .eq("active", true)
      .order("category")
      .order("name");
    if (error) return errorResponse(res, error, "Products are temporarily unavailable.");
    sendJson(res, 200, { products: data });
  } catch (error) {
    errorResponse(res, error, "Products are temporarily unavailable.");
  }
}
