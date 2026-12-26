import { errorResponse, isMethod, sendJson } from "../../lib/server.js";
import { confirmPaystackOrder, verifyPaystackWebhookSignature } from "../../lib/paystack.js";

export const config = { api: { bodyParser: false } };

async function readRawBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > 1024 * 1024) throw new Error("Webhook payload is too large.");
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  if (!isMethod(req, res, ["POST"])) return;
  try {
    const rawBody = await readRawBody(req);
    if (!verifyPaystackWebhookSignature(rawBody, req.headers)) return sendJson(res, 401, { error: "Invalid Paystack webhook signature." });
    const event = JSON.parse(rawBody.toString("utf8"));
    if (event.event === "charge.success" && typeof event.data?.reference === "string") {
      await confirmPaystackOrder(event.data.reference);
    }
    return sendJson(res, 200, { received: true });
  } catch (error) {
    errorResponse(res, error, "Paystack webhook could not be processed.");
  }
}
