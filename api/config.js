import { fail, isMethod, sendJson } from "../lib/server.js";

export default function handler(req, res) {
  if (!isMethod(req, res, ["GET"])) return;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return fail(res, 503, "Store authentication is not configured yet.");
  sendJson(res, 200, { supabaseUrl: url, supabaseAnonKey: key });
}
