import { readdir, readFile } from "node:fs/promises";
import { extname, join, basename } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createClient } from "@supabase/supabase-js";

const databasePath = join(process.cwd(), "data", "vysion.sqlite");
const uploadsDirectory = join(process.cwd(), "public", "uploads");
const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const imageUrls = new Map();

if (!supabaseUrl || !serviceKey) {
  throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before importing the local store.");
}

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const db = new DatabaseSync(databasePath, { readOnly: true });

try {
  const { data: buckets, error: bucketListError } = await supabase.storage.listBuckets();
  if (bucketListError) throw bucketListError;
  if (!buckets.some((bucket) => bucket.name === "store-assets")) {
    const { error } = await supabase.storage.createBucket("store-assets", { public: true });
    if (error) throw error;
  }

  const legacyFiles = await readdir(uploadsDirectory, { withFileTypes: true });
  for (const entry of legacyFiles) {
    if (!entry.isFile() || ![".jpg", ".jpeg", ".png", ".webp"].includes(extname(entry.name).toLowerCase())) continue;
    const filePath = join(uploadsDirectory, entry.name);
    const contentType = mimeType(entry.name);
    const objectPath = `legacy/${basename(entry.name)}`;
    const { error } = await supabase.storage.from("store-assets").upload(objectPath, await readFile(filePath), {
      contentType,
      upsert: true,
    });
    if (error) throw error;
    const { data } = supabase.storage.from("store-assets").getPublicUrl(objectPath);
    imageUrls.set(`/uploads/${entry.name}`, data.publicUrl);
  }

  const legacyProducts = db.prepare("select id, slug, name, category, description, price, sizes, stock, images, active from products").all();
  const products = legacyProducts.map((product) => ({
    id: product.id,
    slug: product.slug,
    name: product.name,
    category: product.category || "",
    description: product.description || "",
    price_cents: Math.round(Number(product.price) * 100),
    price_currency: "USD",
    sizes: parseList(product.sizes),
    stock: Number(product.stock) || 0,
    images: parseList(product.images).map(rewriteImage),
    active: Boolean(product.active),
  }));
  if (products.length) {
    const { error } = await supabase.from("products").upsert(products, { onConflict: "id" });
    if (error) throw error;
  }

  const legacySettings = db.prepare("select key, value from settings").all();
  const settings = legacySettings.map(({ key, value }) => ({
    key,
    value: imageUrls.get(value) || value,
  }));
  if (settings.length) {
    const { error } = await supabase.from("store_settings").upsert(settings, { onConflict: "key" });
    if (error) throw error;
  }

  console.log(`Imported ${products.length} products, ${settings.length} settings, and ${imageUrls.size} uploaded images.`);
} finally {
  db.close();
}

function parseList(value) {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rewriteImage(value) {
  return imageUrls.get(value) || value;
}

function mimeType(fileName) {
  switch (extname(fileName).toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    default:
      throw new Error(`Unsupported image format: ${fileName}`);
  }
}
