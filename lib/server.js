import { createClient } from "@supabase/supabase-js";

let adminClient;

export function getAdminClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be configured.");
  }
  if (!adminClient) {
    adminClient = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return adminClient;
}

export function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(value));
}

export function fail(res, status, message) {
  sendJson(res, status, { error: message });
}

export function readJsonBody(req) {
  const body = req.body;
  if (body && typeof body === "object" && !Buffer.isBuffer(body)) return body;
  if (typeof body === "string" || Buffer.isBuffer(body)) {
    try {
      return JSON.parse(body.toString());
    } catch {
      return null;
    }
  }
  return null;
}

export async function requireAdmin(req, res) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) {
    fail(res, 401, "Please sign in with an administrator account.");
    return null;
  }

  const client = getAdminClient();
  const { data: { user }, error } = await client.auth.getUser(token);
  if (error || !user?.email) {
    fail(res, 401, "Your sign-in has expired. Please sign in again.");
    return null;
  }

  const administrators = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  if (!administrators.includes(user.email.toLowerCase())) {
    fail(res, 403, "This account is not permitted to manage the store.");
    return null;
  }
  return { client, user };
}

export function isMethod(req, res, allowed) {
  if (allowed.includes(req.method)) return true;
  res.setHeader("Allow", allowed.join(", "));
  fail(res, 405, "Method not allowed.");
  return false;
}

export function errorResponse(res, error, message = "The request could not be completed.") {
  console.error(error);
  fail(res, 500, message);
}
