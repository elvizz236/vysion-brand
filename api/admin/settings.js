import { errorResponse, fail, isMethod, readJsonBody, requireAdmin, sendJson } from "../../lib/server.js";
import { validateSettings } from "../../lib/validation.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["GET", "PUT"])) return;
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    if (req.method === "GET") {
      const { data, error } = await admin.client.from("store_settings").select("key, value");
      if (error) return errorResponse(res, error);
      return sendJson(res, 200, {
        settings: Object.fromEntries(data.map(({ key, value }) => [key, value])),
      });
    }

    const validated = validateSettings(readJsonBody(req));
    if (validated.error) return fail(res, 400, validated.error);
    if (!validated.value.length) return sendJson(res, 200, { ok: true });
    const { error } = await admin.client.from("store_settings").upsert(validated.value, { onConflict: "key" });
    if (error) return errorResponse(res, error);
    sendJson(res, 200, { ok: true });
  } catch (error) {
    errorResponse(res, error);
  }
}
