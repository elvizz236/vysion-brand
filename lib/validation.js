const allowedSettings = new Set([
  "banner",
  "bannerFit",
  "bannerHeight",
  "bannerPosition",
  "bannerScale",
  "entryBanner",
  "entryBannerFit",
  "entryBannerPosition",
  "entryBannerScale",
  "entryDesktopSize",
  "entryMobileSize",
  "footerText",
  "headerDesktopSize",
  "headerMobileSize",
  "logo",
  "logoPosition",
  "socialFacebook",
  "socialInstagram",
  "socialTikTok",
  "socialX",
  "socialYouTube",
  "shippingFee",
  "shopCarouselImages",
]);

export function validateProduct(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "Enter product details." };
  }
  const name = boundedText(input.name, 120);
  const slug = boundedText(input.slug, 140)?.toLowerCase();
  const category = boundedText(input.category, 80);
  const description = boundedText(input.description, 2000);
  const price = input.price_cents;
  const stock = input.stock;
  const sizes = stringList(input.sizes, 30, 40);
  const images = stringList(input.images, 8, 500);

  if ([name, slug, category, description].some((value) => value === null)) {
    return { error: "A product text field is too long or invalid." };
  }
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug || "")) {
    return { error: "Enter a product name and a URL-friendly slug." };
  }
  if (typeof price !== "number" || !Number.isSafeInteger(price) || price < 0 || price > 100000000) {
    return { error: "Enter a valid price in cents." };
  }
  if (typeof stock !== "number" || !Number.isSafeInteger(stock) || stock < 0 || stock > 1000000) {
    return { error: "Enter a valid stock quantity." };
  }
  if (typeof input.active !== "boolean") {
    return { error: "Choose whether the product is visible in the shop." };
  }
  if (input.transparent_bg !== undefined && typeof input.transparent_bg !== "boolean") {
    return { error: "Choose whether the product image box should be shown." };
  }
  if (!Array.isArray(sizes)) {
    return { error: "Enter up to 30 valid sizes." };
  }
  if (!Array.isArray(images)) return { error: "Enter up to 8 valid image URLs." };
  if (images.some((image) => !validImage(image))) {
    return { error: "Images must be local /images or /uploads paths, or HTTPS URLs." };
  }

  return {
    value: {
      name,
      slug,
      category,
      description,
      price_cents: price,
      price_currency: "NGN",
      stock,
      sizes,
      images,
      active: input.active === true,
      transparent_bg: input.transparent_bg !== false,
      updated_at: new Date().toISOString(),
    },
  };
}

export function validateSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "Enter store settings." };
  }
  const settings = [];
  for (const [key, rawValue] of Object.entries(input)) {
    if (!allowedSettings.has(key)) return { error: `Setting "${key}" cannot be changed here.` };
    if (typeof rawValue !== "string" && typeof rawValue !== "number") {
      return { error: `Setting "${key}" has an invalid value.` };
    }
    const value = String(rawValue).trim();
    if (value.length > 2000) return { error: "A setting is too long." };
    if (key.startsWith("social") && value && !validHttpsUrl(value)) {
      return { error: "Social links must use HTTPS." };
    }
    if (["bannerScale", "entryBannerScale"].includes(key)) {
      const scale = Number(value);
      if (!Number.isFinite(scale) || scale < 100 || scale > 300) {
        return { error: "Image scale must be between 100 and 300 percent." };
      }
    }
    if (key === "shopCarouselImages") {
      const images = value.split(/\r?\n/).map((image) => image.trim()).filter(Boolean);
      if (images.length > 12 || images.some((image) => !validImage(image))) {
        return { error: "Runway carousel images must be up to 12 valid local image paths or HTTPS URLs." };
      }
    }
    if (key === "shippingFee") {
      const fee = Number(value);
      if (!/^\d+(?:\.\d{1,2})?$/.test(value) || !Number.isFinite(fee) || fee < 0 || fee > 100000) {
        return { error: "Shipping fee must be between 0 and 100000 NGN." };
      }
    }
    if (["bannerPosition", "entryBannerPosition"].includes(key) && !validPosition(value)) {
      return { error: "Image position must be two percentages from 0 to 100." };
    }
    if (["bannerFit", "entryBannerFit"].includes(key) && !["cover", "contain"].includes(value)) {
      return { error: "Image fit must be cover or contain." };
    }
    if (key === "bannerHeight" && !["standard", "screen"].includes(value)) {
      return { error: "Choose a standard or full-screen shop banner." };
    }
    if (["banner", "entryBanner", "logo"].includes(key) && value && !validImage(value)) {
      return { error: "Store images must be local image paths or HTTPS URLs." };
    }
    if (["logoPosition"].includes(key) && !["left", "center"].includes(value)) {
      return { error: "Logo position must be left or center." };
    }
    settings.push({ key, value });
  }
  return { value: settings };
}

function boundedText(value, maxLength) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length <= maxLength ? normalized : null;
}

function stringList(value, maxItems, maxLength) {
  if (Array.isArray(value)) {
    if (value.length > maxItems || value.some((item) => typeof item !== "string" || item.trim().length > maxLength)) return null;
    return value.map((item) => item.trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    const items = value.split(",").map((item) => item.trim()).filter(Boolean);
    if (items.length > maxItems || items.some((item) => item.length > maxLength)) return null;
    return items;
  }
  return null;
}

function validImage(value) {
  return (/^\/(?:images|uploads)\/[^/].*$/.test(value) && !value.includes("..")) || validHttpsUrl(value);
}

function validHttpsUrl(value) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function validPosition(value) {
  const parts = value.split(/\s+/);
  return parts.length === 2 && parts.every((part) => {
    const number = Number(part.replace("%", ""));
    return part.endsWith("%") && Number.isFinite(number) && number >= 0 && number <= 100;
  });
}
