import { randomUUID } from "node:crypto";
import { errorResponse, fail, isMethod, readJsonBody, requireAdmin, sendJson } from "../../lib/server.js";
import { validateProduct } from "../../lib/validation.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["GET", "POST", "PUT", "DELETE"])) return;
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const { client } = admin;

    if (req.method === "GET") {
      const { data, error } = await client.from("products").select("*").order("name");
      if (error) return errorResponse(res, error);
      return sendJson(res, 200, { products: data });
    }

    const id = typeof req.query?.id === "string" ? req.query.id : "";
    if (req.method === "DELETE") {
      if (!id) return fail(res, 400, "A product ID is required.");
      const { error } = await client.from("products").update({ active: false }).eq("id", id);
      if (error) return errorResponse(res, error);
      return sendJson(res, 200, { ok: true });
    }

    const validated = validateProduct(readJsonBody(req));
    if (validated.error) return fail(res, 400, validated.error);
    const product = validated.value;
    if (req.method === "POST") {
      const { error } = await client.from("products").insert({ id: randomUUID(), ...product });
      if (error?.code === "23505") return fail(res, 409, "That product slug is already in use.");
      if (error) return errorResponse(res, error);
      return sendJson(res, 201, { ok: true });
    }

    if (!id) return fail(res, 400, "A product ID is required.");
    const { error } = await client.from("products").update(product).eq("id", id);
    if (error?.code === "23505") return fail(res, 409, "That product slug is already in use.");
    if (error) return errorResponse(res, error);
    return sendJson(res, 200, { ok: true });
  } catch (error) {
    errorResponse(res, error);
  }
}
