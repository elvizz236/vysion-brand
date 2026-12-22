import { randomUUID } from "node:crypto";
import { errorResponse, fail, isMethod, readJsonBody, requireAdmin, sendJson } from "../../lib/server.js";

const extensions = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export default async function handler(req, res) {
  if (!isMethod(req, res, ["POST"])) return;
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
    const { contentType, size } = readJsonBody(req) || {};
    const extension = extensions.get(contentType);
    if (!extension) return fail(res, 400, "Choose a JPG, PNG, or WebP image.");
    if (!Number.isSafeInteger(size) || size < 1 || size > 10 * 1024 * 1024) {
      return fail(res, 400, "Images must be 10 MB or smaller.");
    }

    const path = `store/${randomUUID()}.${extension}`;
    const { data, error } = await admin.client.storage.from("store-assets").createSignedUploadUrl(path);
    if (error) return errorResponse(res, error, "Image upload could not be prepared.");
    const { data: publicData } = admin.client.storage.from("store-assets").getPublicUrl(path);
    sendJson(res, 200, { signedUrl: data.signedUrl, publicUrl: publicData.publicUrl });
  } catch (error) {
    errorResponse(res, error, "Image upload could not be prepared.");
  }
}
