"use strict";

const http = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const bcrypt = require("bcryptjs");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const PAGES_DIR = path.join(ROOT, "pages");
const UPLOAD_DIR = path.join(PUBLIC_DIR, "uploads");

function loadEnvironment() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || match[1] in process.env) continue;
    const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
    process.env[match[1]] = value;
  }
}

loadEnvironment();

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/+$/, "");
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || "admin@vysion").trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const DATABASE_PATH = path.resolve(ROOT, process.env.DATABASE_PATH || "./data/vysion.sqlite");
const PAYPAL_ENV = process.env.PAYPAL_ENV === "live" ? "live" : "sandbox";
const PAYPAL_API =
  PAYPAL_ENV === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";

if (ADMIN_PASSWORD.length < 10) {
  throw new Error("Set ADMIN_PASSWORD in .env to a value of at least 10 characters.");
}
if (SESSION_SECRET.length < 32) {
  throw new Error("Set SESSION_SECRET in .env to a random value of at least 32 characters.");
}
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}

fs.mkdirSync(path.dirname(DATABASE_PATH), { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = new DatabaseSync(DATABASE_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    price REAL NOT NULL CHECK(price >= 0),
    sizes TEXT NOT NULL,
    stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
    images TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    customer TEXT NOT NULL,
    items TEXT NOT NULL,
    subtotal REAL NOT NULL,
    shipping REAL NOT NULL,
    total REAL NOT NULL,
    status TEXT NOT NULL,
    paypal_order_id TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    visitor_id TEXT NOT NULL,
    type TEXT NOT NULL,
    product_id TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS events_created_at ON events(created_at);
  CREATE INDEX IF NOT EXISTS events_type ON events(type);
  CREATE TABLE IF NOT EXISTS login_attempts (
    key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    window_started INTEGER NOT NULL,
    blocked_until INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    role TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
`);

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn("products", "reserved", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("orders", "visitor_id", "TEXT NOT NULL DEFAULT ''");

const products = [
  ["polo-leopard", "vysion-leopard-polo", "Leopard Panel Polo", "Tops", "A sharp short-sleeve polo with a deep wine leopard panel, VYSION shoulder tape and embroidered chest mark.", 88, ["S", "M", "L", "XL"], 24, ["/images/1000067940.jpg"]],
  ["polo-crest", "vysion-crest-polo", "Crest Panel Polo", "Tops", "Clean white performance jersey framed by a rich burgundy cross and the VYSION four-point crest.", 84, ["S", "M", "L", "XL"], 24, ["/images/1000067941.jpg", "/images/1000067943.jpg"]],
  ["polo-after-dark", "vysion-after-dark-polo", "After Dark Polo", "Tops", "A black-on-wine statement polo with a tonal crest and signature VYSION chest graphic.", 86, ["S", "M", "L", "XL"], 20, ["/images/1000067942.jpg"]],
  ["beanie-knit", "vysion-knit-beanie", "Knit Crest Beanie", "Accessories", "A soft rib-knit beanie in black and wine, finished with a raised VYSION crest.", 42, ["One size"], 30, ["/images/1000067944.jpg"]],
  ["beanie-panel", "vysion-panel-beanie", "Panel Knit Beanie", "Accessories", "A close-fitting black knit cap with fine burgundy seam detailing and embroidered branding.", 42, ["One size"], 30, ["/images/1000067945.jpg"]],
  ["skull-cap", "vysion-pace-cap", "Pace Skull Cap", "Accessories", "A lightweight white and burgundy cap with a clean four-point crest and tailored fit.", 38, ["One size"], 30, ["/images/1000067946.jpg"]],
  ["track-hoodie", "vysion-track-hoodie", "Track Zip Hoodie", "Layers", "A substantial heather-grey zip hoodie, detailed with a deep wine VYSION sleeve stripe.", 128, ["S", "M", "L", "XL"], 18, ["/images/1000067948.jpg"]],
  ["polo-cross", "vysion-cross-polo", "Cross Crest Polo", "Tops", "An athletic white polo with burgundy cross-panel construction and embroidered crest details.", 84, ["S", "M", "L", "XL"], 20, ["/images/1000067943.jpg"]],
];

if (!db.prepare("SELECT value FROM settings WHERE key = 'catalog_seeded'").get()) {
  db.exec("BEGIN");
  try {
    const insert = db.prepare(`
      INSERT OR IGNORE INTO products (id, slug, name, category, description, price, sizes, stock, images, active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    for (const product of products) {
      insert.run(
        product[0],
        product[1],
        product[2],
        product[3],
        product[4],
        product[5],
        JSON.stringify(product[6]),
        product[7],
        JSON.stringify(product[8]),
      );
    }
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('catalog_seeded', 'true')").run();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const defaults = {
  banner: "/images/banner.jpg",
  entryBanner: "/images/1000067941.jpg",
  shippingFee: "12",
  logo: "",
  logoPosition: "center",
  headerDesktopSize: "148",
  headerMobileSize: "112",
  entryDesktopSize: "250",
  entryMobileSize: "190",
  bannerScale: "100",
  entryBannerScale: "100",
  bannerFit: "cover",
  entryBannerFit: "cover",
  bannerPosition: "center",
  entryBannerPosition: "center",
  footerText: "Made for what comes next.",
  socialInstagram: "",
  socialTikTok: "",
  socialX: "",
  socialFacebook: "",
  socialYouTube: "",
  categories: JSON.stringify(["Accessories", "Layers", "Tops"]),
};
const saveDefault = db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)");
for (const [key, value] of Object.entries(defaults)) saveDefault.run(key, value);

const adminPasswordHash = bcrypt.hashSync(ADMIN_PASSWORD, 12);
const sendJson = (response, status, value, headers = {}) => {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(value));
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readBody(request, limit = 1024 * 1024) {
  const parts = [];
  let length = 0;
  for await (const part of request) {
    length += part.length;
    if (length > limit) throw new HttpError(413, "Request body is too large.");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

async function readJson(request) {
  const raw = await readBody(request);
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    throw new HttpError(400, "A valid JSON request body is required.");
  }
}

function setting(key) {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
  return row ? row.value : "";
}

function setSetting(key, value) {
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, String(value));
}

function productCategories() {
  const parsed = JSON.parse(setting("categories"));
  if (!Array.isArray(parsed) || parsed.some((category) => typeof category !== "string")) {
    throw new Error("Stored product categories are invalid.");
  }
  return parsed;
}

function brandSettings() {
  return {
    banner: setting("banner") || "/images/banner.jpg",
    entryBanner: setting("entryBanner") || "/images/1000067941.jpg",
    shippingFee: Number(setting("shippingFee") || 12),
    logo: setting("logo") || null,
    logoPosition: setting("logoPosition") === "left" ? "left" : "center",
    headerDesktopSize: Number(setting("headerDesktopSize") || 148),
    headerMobileSize: Number(setting("headerMobileSize") || 112),
    entryDesktopSize: Number(setting("entryDesktopSize") || 250),
    entryMobileSize: Number(setting("entryMobileSize") || 190),
    bannerScale: Number(setting("bannerScale") || 100),
    entryBannerScale: Number(setting("entryBannerScale") || 100),
    bannerFit: setting("bannerFit") || "cover",
    entryBannerFit: setting("entryBannerFit") || "cover",
    bannerPosition: setting("bannerPosition") || "center",
    entryBannerPosition: setting("entryBannerPosition") || "center",
    footerText: setting("footerText") || "Made for what comes next.",
    socialInstagram: setting("socialInstagram") || "",
    socialTikTok: setting("socialTikTok") || "",
    socialX: setting("socialX") || "",
    socialFacebook: setting("socialFacebook") || "",
    socialYouTube: setting("socialYouTube") || "",
  };
}

function mapProduct(row) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    description: row.description,
    price: Number(row.price),
    sizes: JSON.parse(row.sizes),
    stock: Number(row.stock),
    images: JSON.parse(row.images),
    active: Boolean(row.active),
  };
}

function getProducts(includeInactive = false) {
  const rows = db
    .prepare(`SELECT * FROM products ${includeInactive ? "" : "WHERE active = 1"} ORDER BY category, name`)
    .all();
  return rows.map(mapProduct);
}

function getProduct(identifier) {
  const row = db
    .prepare("SELECT * FROM products WHERE (id = ? OR slug = ?) AND active = 1")
    .get(identifier, identifier);
  return row ? mapProduct(row) : null;
}

function cookieMap(request) {
  const entries = [];
  for (const part of (request.headers.cookie || "").split(";")) {
    const split = part.trim().indexOf("=");
    if (split < 1) continue;
    try {
      entries.push([part.slice(0, split).trim(), decodeURIComponent(part.slice(split + 1))]);
    } catch {
      continue;
    }
  }
  return Object.fromEntries(entries);
}

function signToken(token) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(token).digest("base64url");
}

function secureCookie(request) {
  return process.env.NODE_ENV === "production" || request.headers["x-forwarded-proto"] === "https";
}

function setSessionCookie(response, request, token) {
  const attributes = [
    `vysion_session=${encodeURIComponent(`${token}.${signToken(token)}`)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=2592000",
  ];
  if (secureCookie(request)) attributes.push("Secure");
  response.setHeader("Set-Cookie", attributes.join("; "));
}

function clearSessionCookie(response, request) {
  const attributes = ["vysion_session=", "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secureCookie(request)) attributes.push("Secure");
  response.setHeader("Set-Cookie", attributes.join("; "));
}

function currentSession(request) {
  const value = cookieMap(request).vysion_session;
  if (!value) return null;
  const split = value.lastIndexOf(".");
  if (split < 1) return null;
  const token = value.slice(0, split);
  const signature = value.slice(split + 1);
  const expected = signToken(token);
  const actualBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (
    actualBytes.length !== expectedBytes.length ||
    !crypto.timingSafeEqual(actualBytes, expectedBytes)
  ) {
    return null;
  }
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const session = db
    .prepare("SELECT email, role, expires_at FROM sessions WHERE token_hash = ?")
    .get(tokenHash);
  if (!session || session.expires_at <= Date.now()) return null;
  return { email: session.email, role: session.role, tokenHash };
}

function requireSession(request) {
  const session = currentSession(request);
  if (!session) throw new HttpError(401, "Please sign in to continue.");
  return session;
}

function requireAdmin(request) {
  const session = requireSession(request);
  if (session.role !== "admin" || session.email !== ADMIN_EMAIL) {
    throw new HttpError(403, "Administrator access is required.");
  }
  return session;
}

function createSession(response, request, email, role) {
  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000;
  db.prepare("INSERT INTO sessions (token_hash, email, role, expires_at) VALUES (?, ?, ?, ?)").run(
    tokenHash,
    email,
    role,
    expiresAt,
  );
  setSessionCookie(response, request, token);
}

function normalizedEmail(value) {
  if (typeof value !== "string") throw new HttpError(400, "Enter a valid email address.");
  const email = value.trim().toLowerCase();
  if (email === ADMIN_EMAIL) return email;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Enter a valid email address.");
  }
  return email;
}

function rateLimitKey(request, email) {
  return crypto
    .createHash("sha256")
    .update(`${request.socket.remoteAddress || "unknown"}:${email}`)
    .digest("hex");
}

function checkRateLimit(key) {
  const row = db.prepare("SELECT blocked_until FROM login_attempts WHERE key = ?").get(key);
  if (row && row.blocked_until > Date.now()) {
    throw new HttpError(429, "Too many sign-in attempts. Try again in 15 minutes.");
  }
}

function recordFailedLogin(key) {
  const now = Date.now();
  const row = db
    .prepare("SELECT attempts, window_started FROM login_attempts WHERE key = ?")
    .get(key);
  const attempts = row && now - row.window_started < 15 * 60 * 1000 ? row.attempts + 1 : 1;
  db.prepare(`
    INSERT OR REPLACE INTO login_attempts (key, attempts, window_started, blocked_until)
    VALUES (?, ?, ?, ?)
  `).run(key, attempts, now, attempts >= 5 ? now + 15 * 60 * 1000 : 0);
}

function imagePath(value) {
  return (
    typeof value === "string" &&
    /^\/(images|uploads)\/[A-Za-z0-9._/-]+$/.test(value) &&
    !value.includes("..")
  );
}

function productInput(input) {
  if (!input || typeof input !== "object") throw new HttpError(400, "Product details are required.");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const category = typeof input.category === "string" ? input.category.trim() : "";
  const price = Number(input.price);
  const stock = Number(input.stock);
  const sizes = Array.isArray(input.sizes)
    ? [...new Set(input.sizes.map((size) => String(size).trim()).filter(Boolean))]
    : [];
  const images = Array.isArray(input.images) ? input.images : [];
  if (!name || name.length > 120 || !description || description.length > 2500 || !category) {
    throw new HttpError(400, "Enter a name, category and description for the product.");
  }
  if (!productCategories().some((item) => item.toLowerCase() === category.toLowerCase())) {
    throw new HttpError(400, "Choose a category from the store's category list.");
  }
  if (!Number.isFinite(price) || price <= 0 || price > 100000) {
    throw new HttpError(400, "Enter a valid price in USD.");
  }
  if (!Number.isInteger(stock) || stock < 0 || stock > 100000) {
    throw new HttpError(400, "Enter a valid stock quantity.");
  }
  if (sizes.length < 1 || sizes.length > 12 || sizes.some((size) => size.length > 30)) {
    throw new HttpError(400, "Add at least one valid size.");
  }
  if (images.length < 1 || images.length > 20 || images.some((image) => !imagePath(image))) {
    throw new HttpError(400, "Add at least one valid product image.");
  }
  const slug = (typeof input.slug === "string" && input.slug.trim()) || name;
  const cleanSlug = slug
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);
  if (!cleanSlug) throw new HttpError(400, "Product name must contain letters or numbers.");
  return { name, description, category, price, stock, sizes, images, slug: cleanSlug };
}

function paypalConfigured() {
  return Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET);
}

async function paypalRequest(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = body.message || body.error_description || "PayPal request failed.";
    throw new HttpError(502, message);
  }
  return body;
}

async function paypalAccessToken() {
  if (!paypalConfigured()) {
    throw new HttpError(503, "PayPal is not configured. Add sandbox credentials to .env.");
  }
  const credentials = Buffer.from(
    `${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`,
  ).toString("base64");
  const result = await paypalRequest(`${PAYPAL_API}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${credentials}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  return result.access_token;
}

async function uploadFiles(request) {
  const type = request.headers["content-type"] || "";
  if (!type.toLowerCase().startsWith("multipart/form-data;")) {
    throw new HttpError(415, "Upload files using multipart form data.");
  }
  const raw = await readBody(request, 50 * 1024 * 1024);
  const form = await new Request("http://localhost/upload", {
    method: "POST",
    headers: { "content-type": type },
    body: raw,
  }).formData();
  const uploaded = [];
  for (const entry of form.getAll("files")) {
    if (!(entry instanceof File) || !entry.size) continue;
    if (entry.size > 10 * 1024 * 1024) throw new HttpError(413, "Each image must be 10 MB or smaller.");
    const originalName = entry.name || "image";
    const extension = path.extname(originalName).toLowerCase();
    const bytes = Buffer.from(await entry.arrayBuffer());
    const isPng = extension === ".png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isJpeg = extension === ".jpg" || extension === ".jpeg"
      ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      : false;
    const isWebp = extension === ".webp"
      ? bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
      : false;
    let output = bytes;
    let finalExtension = extension;
    const isSvg = extension === ".svg";
    if (!isPng && !isJpeg && !isWebp && !isSvg) {
      throw new HttpError(415, "Use PNG, JPG, WEBP or SVG images.");
    }
    if (isSvg) {
      const source = bytes.toString("utf8");
      if (!/<svg[\s>]/i.test(source)) throw new HttpError(415, "The SVG file is invalid.");
      const { default: DOMPurify } = await import("isomorphic-dompurify");
      const sanitized = DOMPurify.sanitize(source, {
        USE_PROFILES: { svg: true, svgFilters: true },
        FORBID_TAGS: ["foreignObject", "script", "iframe", "object", "embed"],
        FORBID_ATTR: ["onload", "onclick", "onerror", "onmouseover"],
      });
      if (!/<svg[\s>]/i.test(sanitized)) throw new HttpError(415, "The SVG could not be sanitized.");
      output = Buffer.from(sanitized);
      finalExtension = ".svg";
    }
    const filename = `${crypto.randomUUID()}${finalExtension}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), output, { flag: "wx" });
    uploaded.push(`/uploads/${filename}`);
  }
  if (!uploaded.length) throw new HttpError(400, "Select at least one image.");
  return uploaded;
}

function expireOldReservations() {
  const expired = db
    .prepare("SELECT id, items FROM orders WHERE status = 'pending' AND created_at < datetime('now', '-2 days')")
    .all();
  if (!expired.length) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const order of expired) {
      for (const item of JSON.parse(order.items)) {
        db.prepare("UPDATE products SET reserved = MAX(0, reserved - ?) WHERE id = ?").run(
          item.quantity,
          item.productId,
        );
      }
      db.prepare("UPDATE orders SET status = 'expired' WHERE id = ? AND status = 'pending'").run(
        order.id,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

async function createPayPalOrder(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.items) || input.items.length > 30) {
    throw new HttpError(400, "The shopping bag is invalid.");
  }
  const customer = input.customer;
  if (!customer || typeof customer !== "object") throw new HttpError(400, "Delivery details are required.");
  const email = normalizedEmail(customer.email);
  const name = typeof customer.name === "string" ? customer.name.trim() : "";
  const address = typeof customer.address === "string" ? customer.address.trim() : "";
  const city = typeof customer.city === "string" ? customer.city.trim() : "";
  const state = typeof customer.state === "string" ? customer.state.trim() : "";
  const postalCode = typeof customer.postalCode === "string" ? customer.postalCode.trim() : "";
  const country = typeof customer.country === "string" ? customer.country.trim().toUpperCase() : "";
  if (!name || !address || !city || !state || !postalCode || !/^[A-Z]{2}$/.test(country)) {
    throw new HttpError(400, "Complete all delivery details before continuing.");
  }

  const cartItems = [];
  let subtotalCents = 0;
  for (const line of input.items) {
    if (
      !line ||
      typeof line.productId !== "string" ||
      typeof line.size !== "string" ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 20
    ) {
      throw new HttpError(400, "The shopping bag contains an invalid item.");
    }
    const product = getProduct(line.productId);
    if (!product || !product.sizes.includes(line.size)) {
      throw new HttpError(400, "One of the selected products or sizes is no longer available.");
    }
    const row = db.prepare("SELECT stock, reserved FROM products WHERE id = ?").get(product.id);
    if (row.stock - row.reserved < line.quantity) {
      throw new HttpError(409, `${product.name} does not have enough stock for this order.`);
    }
    const priceCents = Math.round(product.price * 100);
    subtotalCents += priceCents * line.quantity;
    cartItems.push({
      productId: product.id,
      name: product.name,
      size: line.size,
      quantity: line.quantity,
      price: priceCents / 100,
      image: product.images[0],
    });
  }
  if (!cartItems.length) throw new HttpError(400, "Your shopping bag is empty.");
  const shippingCents = Math.round(brandSettings().shippingFee * 100);
  const totalCents = subtotalCents + shippingCents;
  const subtotal = subtotalCents / 100;
  const shipping = shippingCents / 100;
  const total = totalCents / 100;
  const id = crypto.randomUUID();
  const accessToken = await paypalAccessToken();
  const paypalOrder = await paypalRequest(`${PAYPAL_API}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      prefer: "return=representation",
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: id,
          custom_id: id,
          amount: {
            currency_code: "USD",
            value: total.toFixed(2),
            breakdown: {
              item_total: { currency_code: "USD", value: subtotal.toFixed(2) },
              shipping: { currency_code: "USD", value: shipping.toFixed(2) },
            },
          },
          items: cartItems.map((item) => ({
            name: item.name.slice(0, 127),
            quantity: String(item.quantity),
            unit_amount: { currency_code: "USD", value: item.price.toFixed(2) },
            category: "PHYSICAL_GOODS",
          })),
          shipping: {
            name: { full_name: name },
            address: {
              address_line_1: address,
              admin_area_2: city,
              admin_area_1: state,
              postal_code: postalCode,
              country_code: country,
            },
          },
        },
      ],
      application_context: {
        brand_name: "VYSION",
        user_action: "PAY_NOW",
        shipping_preference: "SET_PROVIDED_ADDRESS",
        return_url: `${BASE_URL}/checkout?capture=1`,
        cancel_url: `${BASE_URL}/checkout?cancel=1`,
      },
    }),
  });
  const approveUrl = paypalOrder.links?.find((link) => link.rel === "approve")?.href;
  if (!approveUrl || !paypalOrder.id) throw new HttpError(502, "PayPal did not return an approval link.");

  db.exec("BEGIN IMMEDIATE");
  try {
    for (const item of cartItems) {
      const result = db
        .prepare("UPDATE products SET reserved = reserved + ? WHERE id = ? AND stock - reserved >= ?")
        .run(item.quantity, item.productId, item.quantity);
      if (Number(result.changes) !== 1) {
        throw new HttpError(409, `${item.name} was just purchased by another customer.`);
      }
    }
    db.prepare(`
      INSERT INTO orders (id, email, customer, items, subtotal, shipping, total, status, paypal_order_id, visitor_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `).run(
      id,
      email,
      JSON.stringify({ name, address, city, postalCode, country }),
      JSON.stringify(cartItems),
      subtotal,
      shipping,
      total,
      paypalOrder.id,
      typeof input.visitorId === "string" ? input.visitorId.slice(0, 80) : "",
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { approveUrl, orderId: id };
}

async function capturePayPalOrder(paypalOrderId) {
  if (typeof paypalOrderId !== "string" || paypalOrderId.length > 64) {
    throw new HttpError(400, "PayPal order reference is invalid.");
  }
  const order = db
    .prepare("SELECT * FROM orders WHERE paypal_order_id = ?")
    .get(paypalOrderId);
  if (!order) throw new HttpError(404, "This checkout could not be found.");
  if (order.status === "paid" || order.status === "processing" || order.status === "shipped" || order.status === "delivered") {
    return { orderId: order.id };
  }
  if (order.status !== "pending") throw new HttpError(409, "This checkout is no longer payable.");

  const accessToken = await paypalAccessToken();
  const capture = await paypalRequest(
    `${PAYPAL_API}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}/capture`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
        prefer: "return=representation",
      },
      body: "{}",
    },
  );
  const capturedOrder = capture.purchase_units?.[0];
  const amount = capturedOrder?.payments?.captures?.[0]?.amount?.value;
  if (
    capture.status !== "COMPLETED" ||
    capturedOrder?.custom_id !== order.id ||
    Math.round(Number(amount) * 100) !== Math.round(Number(order.total) * 100)
  ) {
    throw new HttpError(502, "PayPal did not confirm the expected order amount.");
  }

  const items = JSON.parse(order.items);
  db.exec("BEGIN IMMEDIATE");
  try {
    const current = db.prepare("SELECT status FROM orders WHERE id = ?").get(order.id);
    if (current.status === "pending") {
      for (const item of items) {
        const result = db
          .prepare("UPDATE products SET stock = stock - ?, reserved = MAX(0, reserved - ?) WHERE id = ? AND stock >= ?")
          .run(item.quantity, item.quantity, item.productId, item.quantity);
        if (Number(result.changes) !== 1) {
          throw new Error(`Stock reservation for order ${order.id} is inconsistent.`);
        }
      }
      db.prepare("UPDATE orders SET status = 'paid' WHERE id = ?").run(order.id);
      if (order.visitor_id) {
        db.prepare("INSERT INTO events (visitor_id, type) VALUES (?, 'order')").run(order.visitor_id);
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { orderId: order.id };
}

function publicOrder(id) {
  const row = db.prepare("SELECT id, items, total, status FROM orders WHERE id = ?").get(id);
  if (!row) throw new HttpError(404, "Order not found.");
  return {
    id: row.id,
    items: JSON.parse(row.items),
    total: Number(row.total),
    status: row.status,
  };
}

function analytics(days) {
  const start = db.prepare("SELECT date('now', ?) AS day").get(`-${days - 1} days`).day;
  const eventRows = db
    .prepare(`
      SELECT date(created_at) AS day, type,
        CASE WHEN type = 'visit' THEN COUNT(DISTINCT visitor_id) ELSE COUNT(*) END AS count
      FROM events
      WHERE date(created_at) >= date(?)
      GROUP BY date(created_at), type
    `)
    .all(start);
  const orderRows = db
    .prepare(`
      SELECT date(created_at) AS day, COUNT(*) AS count, COALESCE(SUM(total), 0) AS revenue
      FROM orders
      WHERE status IN ('paid', 'processing', 'shipped', 'delivered')
        AND date(created_at) >= date(?)
      GROUP BY date(created_at)
    `)
    .all(start);
  const byDay = new Map();
  for (let offset = 0; offset < days; offset += 1) {
    const date = new Date(`${start}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    const day = date.toISOString().slice(0, 10);
    byDay.set(day, { day, visits: 0, views: 0, adds: 0, orders: 0, revenue: 0 });
  }
  for (const row of eventRows) {
    const entry = byDay.get(row.day);
    if (!entry) continue;
    if (row.type === "visit") entry.visits = Number(row.count);
    if (row.type === "product_view") entry.views = Number(row.count);
    if (row.type === "add_to_bag") entry.adds = Number(row.count);
  }
  for (const row of orderRows) {
    const entry = byDay.get(row.day);
    if (!entry) continue;
    entry.orders = Number(row.count);
    entry.revenue = Number(row.revenue);
  }
  const series = [...byDay.values()];
  const totals = series.reduce(
    (sum, entry) => ({
      visits: sum.visits + entry.visits,
      views: sum.views + entry.views,
      adds: sum.adds + entry.adds,
      orders: sum.orders + entry.orders,
      revenue: sum.revenue + entry.revenue,
    }),
    { visits: 0, views: 0, adds: 0, orders: 0, revenue: 0 },
  );
  const topProducts = db
    .prepare(`
      SELECT p.id, p.name, p.images,
        SUM(CASE WHEN e.type = 'product_view' THEN 1 ELSE 0 END) AS views,
        SUM(CASE WHEN e.type = 'add_to_bag' THEN 1 ELSE 0 END) AS adds
      FROM events e JOIN products p ON p.id = e.product_id
      WHERE date(e.created_at) >= date(?) AND e.type IN ('product_view', 'add_to_bag')
      GROUP BY p.id
      ORDER BY adds DESC, views DESC
      LIMIT 5
    `)
    .all(start)
    .map((row) => ({ id: row.id, name: row.name, image: JSON.parse(row.images)[0], views: Number(row.views), adds: Number(row.adds) }));
  return {
    days,
    series,
    totals: {
      ...totals,
      conversion: totals.visits ? Number(((totals.orders / totals.visits) * 100).toFixed(2)) : 0,
    },
    topProducts,
  };
}

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};
const pageRoutes = {
  "/": "index.html",
  "/shop": "shop.html",
  "/product": "product.html",
  "/cart": "cart.html",
  "/account": "account.html",
  "/checkout": "checkout.html",
  "/order": "order.html",
  "/admin": "admin.html",
};

function serveFile(response, filename, contentType) {
  if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) {
    throw new HttpError(404, "Page not found.");
  }
  response.writeHead(200, {
    "content-type": contentType,
    "cache-control": contentType.startsWith("text/html")
      ? "no-store"
      : contentType.startsWith("image/")
        ? "public, max-age=3600"
        : "no-cache",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    ...(process.env.NODE_ENV === "production"
      ? { "strict-transport-security": "max-age=31536000; includeSubDomains" }
      : {}),
    "content-security-policy": contentType === "image/svg+xml"
      ? "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox"
      : "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self' https://www.paypal.com https://www.sandbox.paypal.com",
  });
  fs.createReadStream(filename).pipe(response);
}

async function handleApi(request, response, url) {
  const method = request.method || "GET";
  const route = url.pathname;
  if (method === "GET" && route === "/api/products") {
    return sendJson(response, 200, { products: getProducts() });
  }
  if (method === "GET" && route === "/api/settings") {
    return sendJson(response, 200, brandSettings());
  }
  if (method === "POST" && route === "/api/events") {
    const event = await readJson(request);
    const allowed = new Set(["visit", "product_view", "add_to_bag"]);
    if (
      !event ||
      !allowed.has(event.type) ||
      typeof event.visitorId !== "string" ||
      event.visitorId.length < 8 ||
      event.visitorId.length > 80 ||
      (event.productId != null && typeof event.productId !== "string")
    ) {
      throw new HttpError(400, "Invalid analytics event.");
    }
    if (event.productId && !getProduct(event.productId)) throw new HttpError(404, "Product not found.");
    db.prepare("INSERT INTO events (visitor_id, type, product_id) VALUES (?, ?, ?)").run(
      event.visitorId,
      event.type,
      event.productId || null,
    );
    return sendJson(response, 201, { recorded: true });
  }
  if (method === "POST" && route === "/api/auth/register") {
    const input = await readJson(request);
    if (!input || typeof input !== "object") throw new HttpError(400, "Account details are required.");
    const email = normalizedEmail(input.email);
    if (email === ADMIN_EMAIL) throw new HttpError(409, "That email is reserved for the administrator.");
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const password = typeof input.password === "string" ? input.password : "";
    if (!name || name.length > 100 || password.length < 10 || password.length > 128) {
      throw new HttpError(400, "Enter your name and a password of at least 10 characters.");
    }
    const hash = await bcrypt.hash(password, 12);
    const id = crypto.randomUUID();
    try {
      db.prepare("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)").run(
        id,
        email,
        name,
        hash,
      );
    } catch (error) {
      if (error.code === "ERR_SQLITE_ERROR" && /UNIQUE constraint failed/.test(error.message)) {
        throw new HttpError(409, "An account already uses that email.");
      }
      throw error;
    }
    createSession(response, request, email, "customer");
    return sendJson(response, 201, { user: { id, email, name, role: "customer" } });
  }
  if (method === "POST" && route === "/api/auth/login") {
    const input = await readJson(request);
    if (!input || typeof input !== "object") throw new HttpError(400, "Enter your email and password.");
    const email = normalizedEmail(input.email);
    const key = rateLimitKey(request, email);
    checkRateLimit(key);
    const password = typeof input.password === "string" ? input.password : "";
    let role = "customer";
    let name = "";
    let valid = false;
    if (email === ADMIN_EMAIL) {
      valid = await bcrypt.compare(password, adminPasswordHash);
      role = "admin";
      name = "VYSION Admin";
    } else {
      const user = db.prepare("SELECT id, name, password_hash FROM users WHERE email = ?").get(email);
      valid = user ? await bcrypt.compare(password, user.password_hash) : false;
      name = user?.name || "";
    }
    if (!valid) {
      recordFailedLogin(key);
      throw new HttpError(401, "Email or password is incorrect.");
    }
    db.prepare("DELETE FROM login_attempts WHERE key = ?").run(key);
    createSession(response, request, email, role);
    return sendJson(response, 200, {
      user: { email, name, role },
      redirect: role === "admin" ? "/admin" : "/shop",
    });
  }
  if (method === "GET" && route === "/api/auth/me") {
    const session = currentSession(request);
    if (!session) return sendJson(response, 200, { user: null });
    const user = session.role === "admin"
      ? { email: session.email, name: "VYSION Admin", role: "admin" }
      : db.prepare("SELECT email, name FROM users WHERE email = ?").get(session.email);
    return sendJson(response, 200, { user: user ? { ...user, role: session.role } : null });
  }
  if (method === "POST" && route === "/api/auth/logout") {
    const session = currentSession(request);
    if (session) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(session.tokenHash);
    clearSessionCookie(response, request);
    return sendJson(response, 200, { loggedOut: true });
  }
  if (route.startsWith("/api/admin/")) requireAdmin(request);
  if (method === "GET" && route === "/api/admin/categories") {
    return sendJson(response, 200, { categories: productCategories() });
  }
  if (method === "POST" && route === "/api/admin/categories") {
    const input = await readJson(request);
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 40 || /[\u0000-\u001f]/.test(name)) {
      throw new HttpError(400, "Category names must be 1 to 40 characters.");
    }
    const categories = productCategories();
    if (categories.length >= 30) throw new HttpError(400, "The store can have up to 30 categories.");
    if (categories.some((category) => category.toLowerCase() === name.toLowerCase())) {
      throw new HttpError(409, "That category already exists.");
    }
    categories.push(name);
    setSetting("categories", JSON.stringify(categories));
    return sendJson(response, 201, { categories });
  }
  if (method === "GET" && route === "/api/admin/products") {
    return sendJson(response, 200, { products: getProducts(true) });
  }
  if (method === "POST" && route === "/api/admin/products") {
    const input = productInput(await readJson(request));
    const id = crypto.randomUUID();
    try {
      db.prepare(`
        INSERT INTO products (id, slug, name, category, description, price, sizes, stock, images, active)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        id,
        input.slug,
        input.name,
        input.category,
        input.description,
        input.price,
        JSON.stringify(input.sizes),
        input.stock,
        JSON.stringify(input.images),
      );
    } catch (error) {
      if (error.code === "ERR_SQLITE_ERROR" && /UNIQUE constraint failed/.test(error.message)) {
        throw new HttpError(409, "Another product already uses that name or slug.");
      }
      throw error;
    }
    return sendJson(response, 201, { product: mapProduct(db.prepare("SELECT * FROM products WHERE id = ?").get(id)) });
  }
  const productMatch = route.match(/^\/api\/admin\/products\/([a-f0-9-]+)$/i);
  if (method === "PUT" && productMatch) {
    const id = productMatch[1];
    const existing = db.prepare("SELECT id FROM products WHERE id = ?").get(id);
    if (!existing) throw new HttpError(404, "Product not found.");
    const input = productInput(await readJson(request));
    try {
      db.prepare(`
        UPDATE products SET slug = ?, name = ?, category = ?, description = ?, price = ?, sizes = ?, stock = ?, images = ?
        WHERE id = ?
      `).run(
        input.slug,
        input.name,
        input.category,
        input.description,
        input.price,
        JSON.stringify(input.sizes),
        input.stock,
        JSON.stringify(input.images),
        id,
      );
    } catch (error) {
      if (error.code === "ERR_SQLITE_ERROR" && /UNIQUE constraint failed/.test(error.message)) {
        throw new HttpError(409, "Another product already uses that name or slug.");
      }
      throw error;
    }
    return sendJson(response, 200, { product: mapProduct(db.prepare("SELECT * FROM products WHERE id = ?").get(id)) });
  }
  if (method === "DELETE" && productMatch) {
    const id = productMatch[1];
    const row = db.prepare("SELECT reserved FROM products WHERE id = ?").get(id);
    if (!row) throw new HttpError(404, "Product not found.");
    if (row.reserved) throw new HttpError(409, "This product has an order awaiting payment.");
    db.prepare("UPDATE products SET active = 0 WHERE id = ?").run(id);
    return sendJson(response, 200, { deleted: true });
  }
  if (method === "POST" && route === "/api/admin/upload") {
    const files = await uploadFiles(request);
    return sendJson(response, 201, { files });
  }
  if (method === "POST" && route === "/api/admin/settings") {
    const input = await readJson(request);
    if (!input || typeof input !== "object") throw new HttpError(400, "Brand settings are required.");
    if (input.banner !== undefined && !imagePath(input.banner)) throw new HttpError(400, "Select a valid banner image.");
    if (input.entryBanner !== undefined && !imagePath(input.entryBanner)) throw new HttpError(400, "Select a valid entry screen image.");
    if (input.logo !== undefined && input.logo !== null && input.logo !== "" && !imagePath(input.logo)) {
      throw new HttpError(400, "Select a valid logo image.");
    }
    const numericSettings = [
      ["shippingFee", 0, 500],
      ["headerDesktopSize", 40, 320],
      ["headerMobileSize", 32, 240],
      ["entryDesktopSize", 60, 480],
      ["entryMobileSize", 48, 360],
      ["bannerScale", 100, 200],
      ["entryBannerScale", 100, 200],
    ];
    for (const [key, min, max] of numericSettings) {
      if (input[key] === undefined) continue;
      const value = Number(input[key]);
      if (!Number.isFinite(value) || value < min || value > max) {
        throw new HttpError(400, `${key} must be between ${min} and ${max}.`);
      }
      setSetting(key, key === "shippingFee" ? value.toFixed(2) : Math.round(value));
    }
    if (input.banner !== undefined) setSetting("banner", input.banner);
    if (input.entryBanner !== undefined) setSetting("entryBanner", input.entryBanner);
    if (input.logo !== undefined) setSetting("logo", input.logo || "");
    if (input.logoPosition !== undefined) {
      if (!["left", "center"].includes(input.logoPosition)) throw new HttpError(400, "Logo position is invalid.");
      setSetting("logoPosition", input.logoPosition);
    }
    if (input.bannerFit !== undefined) {
      if (!["cover", "contain", "fill"].includes(input.bannerFit)) throw new HttpError(400, "Shop hero fit is invalid.");
      setSetting("bannerFit", input.bannerFit);
    }
    if (input.entryBannerFit !== undefined) {
      if (!["cover", "contain", "fill"].includes(input.entryBannerFit)) throw new HttpError(400, "Entry screen fit is invalid.");
      setSetting("entryBannerFit", input.entryBannerFit);
    }
    if (input.bannerPosition !== undefined) {
      if (!["center", "top", "bottom", "left", "right"].includes(input.bannerPosition)) throw new HttpError(400, "Shop hero position is invalid.");
      setSetting("bannerPosition", input.bannerPosition);
    }
    if (input.entryBannerPosition !== undefined) {
      if (!["center", "top", "bottom", "left", "right"].includes(input.entryBannerPosition)) throw new HttpError(400, "Entry screen position is invalid.");
      setSetting("entryBannerPosition", input.entryBannerPosition);
    }
    if (input.footerText !== undefined) {
      if (typeof input.footerText !== "string" || input.footerText.length > 120) throw new HttpError(400, "Footer message must be 120 characters or fewer.");
      setSetting("footerText", input.footerText.trim());
    }
    for (const key of ["socialInstagram", "socialTikTok", "socialX", "socialFacebook", "socialYouTube"]) {
      if (input[key] === undefined) continue;
      if (typeof input[key] !== "string") throw new HttpError(400, "Social links must be valid URLs.");
      const value = input[key].trim();
      if (value) {
        try {
          const url = new URL(value);
          if (!["http:", "https:"].includes(url.protocol)) throw new Error();
        } catch {
          throw new HttpError(400, "Social links must use a valid http or https URL.");
        }
      }
      setSetting(key, value);
    }
    return sendJson(response, 200, brandSettings());
  }
  if (method === "GET" && route === "/api/admin/orders") {
    const rows = db.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 300").all();
    return sendJson(response, 200, {
      orders: rows.map((row) => ({
        id: row.id,
        email: row.email,
        customer: JSON.parse(row.customer),
        items: JSON.parse(row.items),
        subtotal: Number(row.subtotal),
        shipping: Number(row.shipping),
        total: Number(row.total),
        status: row.status,
        createdAt: row.created_at,
      })),
    });
  }
  const orderMatch = route.match(/^\/api\/admin\/orders\/([a-f0-9-]+)$/i);
  if (method === "PATCH" && orderMatch) {
    const input = await readJson(request);
    const statuses = new Set(["processing", "shipped", "delivered", "cancelled"]);
    if (!statuses.has(input.status)) throw new HttpError(400, "Order status is invalid.");
    const order = db.prepare("SELECT id, items, status FROM orders WHERE id = ?").get(orderMatch[1]);
    if (!order) throw new HttpError(404, "Order not found.");
    if (input.status === "cancelled" && order.status === "pending") {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const item of JSON.parse(order.items)) {
          db.prepare("UPDATE products SET reserved = MAX(0, reserved - ?) WHERE id = ?").run(
            item.quantity,
            item.productId,
          );
        }
        db.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").run(order.id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } else {
      db.prepare("UPDATE orders SET status = ? WHERE id = ?").run(input.status, order.id);
    }
    return sendJson(response, 200, { updated: true });
  }
  if (method === "GET" && route === "/api/admin/analytics") {
    const days = Number(url.searchParams.get("days") || "30");
    if (![7, 30, 90].includes(days)) throw new HttpError(400, "Choose a 7, 30 or 90 day range.");
    expireOldReservations();
    return sendJson(response, 200, analytics(days));
  }
  if (method === "POST" && route === "/api/paypal/create-order") {
    expireOldReservations();
    const result = await createPayPalOrder(await readJson(request));
    return sendJson(response, 201, result);
  }
  if (method === "POST" && route === "/api/paypal/capture") {
    const input = await readJson(request);
    const result = await capturePayPalOrder(input.paypalOrderId);
    return sendJson(response, 200, result);
  }
  if (method === "POST" && route === "/api/paypal/cancel-order") {
    const input = await readJson(request);
    if (!input || typeof input.paypalOrderId !== "string") {
      throw new HttpError(400, "PayPal order reference is invalid.");
    }
    const order = db
      .prepare("SELECT id, items, status FROM orders WHERE paypal_order_id = ?")
      .get(input.paypalOrderId);
    if (order && order.status === "pending") {
      db.exec("BEGIN IMMEDIATE");
      try {
        for (const item of JSON.parse(order.items)) {
          db.prepare("UPDATE products SET reserved = MAX(0, reserved - ?) WHERE id = ?").run(
            item.quantity,
            item.productId,
          );
        }
        db.prepare("UPDATE orders SET status = 'cancelled' WHERE id = ?").run(order.id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
    return sendJson(response, 200, { cancelled: true });
  }
  const publicOrderMatch = route.match(/^\/api\/orders\/([a-f0-9-]+)$/i);
  if (method === "GET" && publicOrderMatch) {
    return sendJson(response, 200, publicOrder(publicOrderMatch[1]));
  }
  throw new HttpError(404, "API route not found.");
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", BASE_URL);
    if (url.pathname.startsWith("/api/")) {
      return await handleApi(request, response, url);
    }
    if (url.pathname === "/admin" || url.pathname === "/admin/") {
      const session = currentSession(request);
      if (session?.role !== "admin" || session.email !== ADMIN_EMAIL) {
        response.writeHead(303, { location: "/account?next=%2Fadmin", "cache-control": "no-store" });
        return response.end();
      }
    }
    const pageName = pageRoutes[url.pathname.replace(/\/+$/, "") || "/"];
    if (pageName) {
      return serveFile(response, path.join(PAGES_DIR, pageName), "text/html; charset=utf-8");
    }
    const assetPath = decodeURIComponent(url.pathname);
    if (!assetPath.startsWith("/images/") && !assetPath.startsWith("/uploads/") &&
        !assetPath.startsWith("/css/") && !assetPath.startsWith("/js/") &&
        !assetPath.startsWith("/favicon.ico")) {
      throw new HttpError(404, "Page not found.");
    }
    const filename = path.resolve(PUBLIC_DIR, `.${assetPath}`);
    if (!filename.startsWith(`${PUBLIC_DIR}${path.sep}`)) throw new HttpError(404, "Page not found.");
    const extension = path.extname(filename).toLowerCase();
    return serveFile(response, filename, mimeTypes[extension] || "application/octet-stream");
  } catch (error) {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) console.error(error);
    sendJson(response, status, {
      error: error instanceof HttpError ? error.message : "Something went wrong. Please try again.",
    });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`VYSION server listening on port ${PORT} (${PAYPAL_ENV} PayPal).`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    db.close();
    server.close(() => process.exit(0));
  });
}
