import { errorResponse, getAdminClient, isMethod, sendJson } from "../lib/server.js";

export default async function handler(req, res) {
  if (!isMethod(req, res, ["GET"])) return;
  try {
    const { data, error } = await getAdminClient().from("store_settings").select("key, value");
    if (error) return errorResponse(res, error, "Store settings are temporarily unavailable.");
    sendJson(res, 200, {
      settings: Object.fromEntries(data.map(({ key, value }) => [key, value])),
    });
  } catch (error) {
    errorResponse(res, error, "Store settings are temporarily unavailable.");
  }
}
