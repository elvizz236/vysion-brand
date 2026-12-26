import { money } from "./shared.js?v=store3";

const sessionKey = "vysion-admin-session";
const loginPanel = document.querySelector("[data-login-panel]");
const passwordPanel = document.querySelector("[data-password-panel]");
const adminPanel = document.querySelector("[data-admin-panel]");
const loginMessage = document.querySelector("[data-login-message]");
const passwordMessage = document.querySelector("[data-password-message]");
const signOutButton = document.querySelector("[data-sign-out]");
let config;
let session;
let products = [];
let settings = {};

function showMessage(element, message, success = false) {
  element.textContent = message;
  element.classList.toggle("message-success", success);
}

async function loadConfig() {
  const response = await fetch("/api/config");
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Admin sign-in is unavailable.");
  config = result;
}

async function signIn(email, password) {
  const response = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: config.supabaseAnonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.msg || result.message || result.error_description || "Email or password is incorrect.");
  session = { ...result, expires_at: Math.floor(Date.now() / 1000) + result.expires_in };
  sessionStorage.setItem(sessionKey, JSON.stringify(session));
}

async function refreshSession() {
  if (!session?.refresh_token) throw new Error("Please sign in again.");
  const response = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: config.supabaseAnonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error("Your sign-in has expired. Please sign in again.");
  session = { ...result, expires_at: Math.floor(Date.now() / 1000) + result.expires_in };
  sessionStorage.setItem(sessionKey, JSON.stringify(session));
}

async function refreshOrSignOut() {
  try {
    await refreshSession();
  } catch (error) {
    leaveAdmin();
    throw error;
  }
}

async function adminFetch(path, options = {}, retried = false) {
  if (!session?.access_token) throw new Error("Please sign in again.");
  if (session.expires_at < Math.floor(Date.now() / 1000) + 30) await refreshOrSignOut();
  const headers = new Headers(options.headers || {});
  headers.set("Authorization", `Bearer ${session.access_token}`);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...options, headers });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401 && !retried) {
    await refreshOrSignOut();
    return adminFetch(path, options, true);
  }
  if (!response.ok) throw new Error(result.error || "The request could not be completed.");
  return result;
}

function enterAdmin() {
  loginPanel.classList.add("is-hidden");
  passwordPanel.classList.add("is-hidden");
  adminPanel.classList.remove("is-hidden");
  signOutButton.classList.remove("is-hidden");
}

function leaveAdmin() {
  session = null;
  sessionStorage.removeItem(sessionKey);
  adminPanel.classList.add("is-hidden");
  passwordPanel.classList.add("is-hidden");
  loginPanel.classList.remove("is-hidden");
  signOutButton.classList.add("is-hidden");
}

async function startAdmin() {
  const result = await adminFetch("/api/admin/products");
  products = result.products;
  renderProducts();
  showMessage(document.querySelector("[data-catalog-message]"), "");
  enterAdmin();
  await Promise.all([loadSettings(), loadOrders()]);
}

async function loadProducts() {
  const message = document.querySelector("[data-catalog-message]");
  try {
    const result = await adminFetch("/api/admin/products");
    products = result.products;
    renderProducts();
    showMessage(message, "");
  } catch (error) {
    showMessage(message, error.message);
  }
}

function renderProducts() {
  const rows = document.querySelector("[data-product-rows]");
  rows.replaceChildren();
  if (!products.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.textContent = "No products yet. Add your first product above.";
    row.append(cell);
    rows.append(row);
    return;
  }
  for (const product of products) {
    const row = document.createElement("tr");
    const productCell = document.createElement("td");
    const productInfo = document.createElement("div");
    productInfo.className = "table-product";
    if (product.images?.[0]) {
      const image = document.createElement("img");
      image.src = product.images[0];
      image.alt = "";
      productInfo.append(image);
    }
    const name = document.createElement("strong");
    name.textContent = product.name;
    productInfo.append(name);
    productCell.append(productInfo);
    row.append(productCell);

    for (const value of [
      money.format(product.price_cents / 100),
      String(product.stock),
      product.active ? "Live" : "Archived",
    ]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    const actions = document.createElement("td");
    const edit = document.createElement("button");
    edit.className = "table-action";
    edit.type = "button";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => editProduct(product));
    actions.append(edit);
    if (product.active) {
      const archive = document.createElement("button");
      archive.className = "table-action";
      archive.type = "button";
      archive.textContent = "Archive";
      archive.addEventListener("click", () => archiveProduct(product));
      actions.append(archive);
    }
    row.append(actions);
    rows.append(row);
  }
}

function editProduct(product) {
  const form = document.querySelector("[data-product-form]");
  for (const key of ["id", "name", "slug", "category", "description", "stock"]) {
    form.elements.namedItem(key).value = product[key] ?? "";
  }
  form.elements.namedItem("slug").dataset.touched = "true";
  form.elements.namedItem("price").value = (product.price_cents / 100).toFixed(2);
  form.elements.namedItem("sizes").value = (product.sizes || []).join(", ");
  form.elements.namedItem("images").value = (product.images || []).join(", ");
  form.elements.namedItem("transparent_bg").checked = product.transparent_bg === true;
  form.elements.namedItem("active").checked = product.active;
  updateProductPreview();
  document.querySelector("[data-product-form-title]").textContent = `Edit ${product.name}`;
  document.querySelector("[data-cancel-edit]").classList.remove("is-hidden");
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function archiveProduct(product) {
  if (!window.confirm(`Archive “${product.name}”? It will no longer appear in the shop.`)) return;
  const message = document.querySelector("[data-catalog-message]");
  try {
    await adminFetch(`/api/admin/products?id=${encodeURIComponent(product.id)}`, { method: "DELETE" });
    await loadProducts();
    showMessage(message, "Product archived.", true);
  } catch (error) {
    showMessage(message, error.message);
  }
}

function clearProductForm() {
  const form = document.querySelector("[data-product-form]");
  form.reset();
  form.elements.namedItem("id").value = "";
  form.elements.namedItem("active").checked = true;
  form.elements.namedItem("transparent_bg").checked = false;
  form.elements.namedItem("slug").dataset.touched = "false";
  document.querySelector("[data-product-form-title]").textContent = "New product";
  document.querySelector("[data-cancel-edit]").classList.add("is-hidden");
  showMessage(document.querySelector("[data-product-message]"), "");
  updateProductPreview();
}

function productImageUrls() {
  return String(document.querySelector("[name='images']").value)
    .split(",")
    .map((url) => url.trim())
    .filter(Boolean);
}

function updateProductPreview() {
  const form = document.querySelector("[data-product-form]");
  const urls = productImageUrls();
  const imagePanel = document.querySelector("[data-product-preview-image]");
  const gallery = document.querySelector("[data-product-preview-gallery]");
  const transparent = form.elements.namedItem("transparent_bg").checked;
  imagePanel.classList.toggle("has-transparent-product-bg", transparent);
  imagePanel.replaceChildren();
  if (urls[0]) {
    const image = document.createElement("img");
    image.src = urls[0];
    image.alt = "Product storefront preview";
    imagePanel.append(image);
  } else {
    const empty = document.createElement("p");
    empty.textContent = "Upload or add an image URL to preview.";
    imagePanel.append(empty);
  }
  gallery.replaceChildren();
  for (const [index, url] of urls.entries()) {
    const image = document.createElement("img");
    image.src = url;
    image.alt = `Product image ${index + 1} preview`;
    gallery.append(image);
  }
  document.querySelector("[data-product-preview-name]").textContent =
    form.elements.namedItem("name").value.trim() || "Product name";
  const price = Number(form.elements.namedItem("price").value);
  document.querySelector("[data-product-preview-price]").textContent =
    Number.isFinite(price) && price >= 0 ? money.format(price) : "";
}

function formatOrderTotal(order) {
  const currency = order.currency?.toUpperCase() || "NGN";
  return new Intl.NumberFormat(currency === "USD" ? "en-US" : "en-NG", {
    style: "currency",
    currency,
  }).format(order.total_cents / 100);
}

async function loadSettings() {
  const message = document.querySelector("[data-settings-message]");
  try {
    const result = await adminFetch("/api/admin/settings");
    settings = result.settings;
    const form = document.querySelector("[data-settings-form]");
    for (const key of ["banner", "entryBanner", "bannerFit", "bannerHeight", "entryBannerFit", "footerText", "logo", "logoPosition", "shippingFee",
      "socialFacebook", "socialInstagram", "socialTikTok", "socialX", "socialYouTube"]) {
      if (form.elements.namedItem(key)) form.elements.namedItem(key).value = settings[key] || "";
    }
    form.elements.namedItem("bannerHeight").value = settings.bannerHeight || "standard";
    setRange("bannerScale", settings.bannerScale, 100);
    setRange("entryBannerScale", settings.entryBannerScale, 100);
    setPosition("banner", settings.bannerPosition);
    setPosition("entryBanner", settings.entryBannerPosition);
    updatePreview("banner");
    updatePreview("entryBanner");
    showMessage(message, "");
  } catch (error) {
    showMessage(message, error.message);
  }
}

function setRange(name, value, fallback) {
  const control = document.querySelector(`[name="${name}"]`);
  control.value = String(Math.max(100, Math.min(300, Number(value) || fallback)));
}

function setPosition(name, value) {
  const parts = (value || "50% 50%").split(/\s+/);
  const x = name === "banner" ? "bannerX" : "entryX";
  const y = name === "banner" ? "bannerY" : "entryY";
  document.querySelector(`[name="${x}"]`).value = String(clampPosition(parts[0]));
  document.querySelector(`[name="${y}"]`).value = String(clampPosition(parts[1]));
}

function clampPosition(value) {
  const number = Number(value?.replace("%", ""));
  return Number.isFinite(number) ? Math.max(0, Math.min(100, number)) : 50;
}

function updatePreview(name) {
  const form = document.querySelector("[data-settings-form]");
  const imageField = form.elements.namedItem(name);
  const scaleName = name === "banner" ? "bannerScale" : "entryBannerScale";
  const fitName = name === "banner" ? "bannerFit" : "entryBannerFit";
  const xName = name === "banner" ? "bannerX" : "entryX";
  const yName = name === "banner" ? "bannerY" : "entryY";
  const scale = Number(form.elements.namedItem(scaleName).value);
  const x = Number(form.elements.namedItem(xName).value);
  const y = Number(form.elements.namedItem(yName).value);
  const fit = form.elements.namedItem(fitName).value;
  const preview = document.querySelector(`[data-preview="${name}"] img`);
  const fallback = name === "banner" ? "/images/campaign-shop.png" : "/images/campaign-entry.png";
  preview.src = imageField.value || fallback;
  preview.style.objectFit = fit;
  preview.style.objectPosition = `${x}% ${y}%`;
  preview.style.transform = `scale(${scale / 100})`;
  if (name === "banner") {
    document.querySelector(`[data-preview="${name}"]`).style.aspectRatio =
      form.elements.namedItem("bannerHeight").value === "screen" ? "16 / 9" : "16 / 10";
  }
  document.querySelector(`[data-scale-label="${name}"]`).textContent = `${scale}%`;
  document.querySelector(`[data-position-label="${name}-x"]`).textContent = `${x}%`;
  document.querySelector(`[data-position-label="${name}-y"]`).textContent = `${y}%`;
}

async function loadOrders() {
  const rows = document.querySelector("[data-order-rows]");
  const message = document.querySelector("[data-orders-message]");
  try {
    const result = await adminFetch("/api/admin/orders");
    rows.replaceChildren();
    if (!result.orders.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 6;
      cell.textContent = "No orders yet.";
      row.append(cell);
      rows.append(row);
      showMessage(message, "");
      return;
    }
    for (const order of result.orders) {
      const row = document.createElement("tr");
      const itemSummary = (order.items || []).map((item) => `${item.quantity} × ${item.name} (${item.size})`).join(", ");
      const values = [
        order.id.slice(0, 8),
        itemSummary,
        formatOrderTotal(order),
        order.status,
        new Date(order.created_at).toLocaleDateString(),
      ];
      for (const value of values.slice(0, 1)) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      }
      const customer = document.createElement("td");
      customer.textContent = order.customer || order.email || "—";
      const address = order.shipping_details?.address;
      if (address) {
        const addressLine = [
          address.line1,
          address.line2,
          [address.city, address.state, address.postal_code].filter(Boolean).join(" "),
          address.country,
        ].filter(Boolean).join(", ");
        const details = document.createElement("small");
        details.textContent = addressLine;
        customer.append(document.createElement("br"), details);
      }
      row.insertBefore(customer, row.children[1] || null);
      for (const value of values.slice(1)) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      }
      rows.append(row);
    }
    showMessage(message, "");
  } catch (error) {
    showMessage(message, error.message);
  }
}

document.querySelector("[data-login-form]").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  showMessage(loginMessage, "Signing in...");
  try {
    await signIn(data.get("email"), data.get("password"));
    await startAdmin();
    showMessage(loginMessage, "");
  } catch (error) {
    leaveAdmin();
    showMessage(loginMessage, error.message);
  }
});

document.querySelector("[data-password-recovery]").addEventListener("click", async () => {
  const emailInput = document.querySelector("[data-login-form] [name='email']");
  const email = emailInput.value.trim();
  if (!email || !emailInput.checkValidity()) {
    showMessage(loginMessage, "Enter a valid admin email first.");
    emailInput.focus();
    return;
  }

  showMessage(loginMessage, "Requesting a password reset...");
  try {
    if (!config) await loadConfig();
    const recoveryUrl = new URL("/auth/v1/recover", config.supabaseUrl);
    recoveryUrl.searchParams.set("redirect_to", `${window.location.origin}/admin`);
    const response = await fetch(recoveryUrl, {
      method: "POST",
      headers: { apikey: config.supabaseAnonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result.msg || result.message || result.error_description || "Could not send a password reset email.");
    }

    showMessage(loginMessage, "If an account exists for that email, a password reset link will be sent.", true);
  } catch (error) {
    showMessage(loginMessage, error.message);
  }
});

document.querySelector("[data-password-form]").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const password = data.get("password");
  showMessage(passwordMessage, "Setting your password...");
  try {
    if (password !== data.get("passwordConfirmation")) {
      throw new Error("The passwords do not match.");
    }

    const response = await fetch(`${config.supabaseUrl}/auth/v1/user`, {
      method: "PUT",
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ password }),
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.msg || result.message || result.error_description || "Could not set your password.");
    }

    sessionStorage.setItem(sessionKey, JSON.stringify(session));
    await startAdmin();
    form.reset();
  } catch (error) {
    showMessage(passwordMessage, error.message);
  }
});

document.querySelector("[data-sign-out]").addEventListener("click", leaveAdmin);
document.querySelector("[data-new-product]").addEventListener("click", () => {
  clearProductForm();
  document.querySelector("[data-product-form]").scrollIntoView({ behavior: "smooth", block: "start" });
});
document.querySelector("[data-cancel-edit]").addEventListener("click", clearProductForm);

document.querySelectorAll("[data-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-tab]").forEach((tab) => tab.classList.toggle("is-active", tab === button));
    document.querySelectorAll("[data-view]").forEach((view) => view.classList.toggle("is-active", view.dataset.view === button.dataset.tab));
  });
});

document.querySelector("[data-product-form]").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const id = String(data.get("id") || "");
  const payload = {
    name: data.get("name"),
    slug: data.get("slug"),
    category: data.get("category"),
    description: data.get("description"),
    price_cents: Math.round(Number(data.get("price")) * 100),
    stock: Number(data.get("stock")),
    sizes: String(data.get("sizes") || "").split(",").map((value) => value.trim()).filter(Boolean),
    images: String(data.get("images") || "").split(",").map((value) => value.trim()).filter(Boolean),
    transparent_bg: form.elements.namedItem("transparent_bg").checked,
    active: form.elements.namedItem("active").checked,
  };
  const message = document.querySelector("[data-product-message]");
  try {
    await adminFetch(id ? `/api/admin/products?id=${encodeURIComponent(id)}` : "/api/admin/products", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(payload),
    });
    clearProductForm();
    await loadProducts();
    showMessage(message, "Product saved.", true);
  } catch (error) {
    showMessage(message, error.message);
  }
});

document.querySelector("[data-product-upload]").addEventListener("change", async (event) => {
  const input = event.currentTarget;
  const files = [...(input.files || [])];
  if (!files.length) return;
  const message = document.querySelector("[data-product-message]");
  try {
    const images = document.querySelector("[name='images']");
    const currentImages = productImageUrls();
    if (currentImages.length + files.length > 8) {
      throw new Error("A product can have up to 8 images. Remove an image URL before adding more.");
    }
    for (const file of files) {
      const result = await adminFetch("/api/admin/upload-url", {
        method: "POST",
        body: JSON.stringify({ contentType: file.type, size: file.size }),
      });
      const upload = await fetch(result.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!upload.ok) throw new Error("An image upload failed. Try a smaller JPG, PNG, or WebP.");
      currentImages.push(result.publicUrl);
      images.value = currentImages.join(", ");
      updateProductPreview();
    }
    showMessage(message, "Images uploaded. Save the product to keep them.", true);
  } catch (error) {
    showMessage(message, error.message);
  } finally {
    input.value = "";
  }
});

for (const name of ["banner", "entryBanner"]) {
  const prefix = name === "banner" ? "banner" : "entryBanner";
  const form = document.querySelector("[data-settings-form]");
  for (const field of [name, `${prefix}Scale`, `${prefix}Fit`, name === "banner" ? "bannerX" : "entryX", name === "banner" ? "bannerY" : "entryY"]) {
    form.elements.namedItem(field).addEventListener("input", () => updatePreview(name));
    form.elements.namedItem(field).addEventListener("change", () => updatePreview(name));
  }
  if (name === "banner") {
    form.elements.namedItem("bannerHeight").addEventListener("change", () => updatePreview(name));
  }
  const preview = document.querySelector(`[data-preview="${name}"]`);
  const image = preview.querySelector("img");
  image.draggable = false;
  let dragStart;
  preview.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    preview.setPointerCapture(event.pointerId);
    dragStart = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      x: Number(form.elements.namedItem(name === "banner" ? "bannerX" : "entryX").value),
      y: Number(form.elements.namedItem(name === "banner" ? "bannerY" : "entryY").value),
      width: preview.clientWidth,
      height: preview.clientHeight,
      scale: Number(form.elements.namedItem(name === "banner" ? "bannerScale" : "entryBannerScale").value),
    };
  });
  preview.addEventListener("pointermove", (event) => {
    if (!dragStart) return;
    const zoomRange = Math.max(.1, dragStart.scale / 100 - 1);
    const x = Math.max(0, Math.min(100, Math.round(dragStart.x - ((event.clientX - dragStart.pointerX) / (dragStart.width * zoomRange)) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(dragStart.y - ((event.clientY - dragStart.pointerY) / (dragStart.height * zoomRange)) * 100)));
    form.elements.namedItem(name === "banner" ? "bannerX" : "entryX").value = String(x);
    form.elements.namedItem(name === "banner" ? "bannerY" : "entryY").value = String(y);
    updatePreview(name);
  });
  const stopDragging = () => { dragStart = null; };
  preview.addEventListener("pointerup", stopDragging);
  preview.addEventListener("pointercancel", stopDragging);
}

document.querySelectorAll("[data-image-upload]").forEach((input) => {
  input.addEventListener("change", async (event) => {
    const uploadInput = event.currentTarget;
    const file = uploadInput.files?.[0];
    if (!file) return;
    const target = uploadInput.dataset.imageUpload;
    const message = document.querySelector("[data-settings-message]");
    try {
      const result = await adminFetch("/api/admin/upload-url", {
        method: "POST",
        body: JSON.stringify({ contentType: file.type, size: file.size }),
      });
      const upload = await fetch(result.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!upload.ok) throw new Error("Image upload failed. Try a smaller JPG, PNG, or WebP.");
      document.querySelector(`[name="${target}"]`).value = result.publicUrl;
      updatePreview(target);
      showMessage(message, "Image uploaded. Save settings to publish it.", true);
    } catch (error) {
      showMessage(message, error.message);
    } finally {
      uploadInput.value = "";
    }
  });
});

document.querySelector("[data-settings-form]").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const payload = {};
  for (const key of ["banner", "bannerFit", "bannerHeight", "entryBanner", "entryBannerFit", "footerText", "logo", "logoPosition", "shippingFee",
    "socialFacebook", "socialInstagram", "socialTikTok", "socialX", "socialYouTube"]) {
    payload[key] = String(data.get(key) || "").trim();
  }
  payload.bannerScale = String(data.get("bannerScale"));
  payload.entryBannerScale = String(data.get("entryBannerScale"));
  payload.bannerPosition = `${data.get("bannerX")}% ${data.get("bannerY")}%`;
  payload.entryBannerPosition = `${data.get("entryX")}% ${data.get("entryY")}%`;
  const message = document.querySelector("[data-settings-message]");
  try {
    await adminFetch("/api/admin/settings", { method: "PUT", body: JSON.stringify(payload) });
    settings = { ...settings, ...payload };
    showMessage(message, "Storefront settings saved.", true);
  } catch (error) {
    showMessage(message, error.message);
  }
});

document.querySelector("[name='name']").addEventListener("input", (event) => {
  const slugInput = document.querySelector("[name='slug']");
  if (slugInput.dataset.touched === "true") return;
  slugInput.value = event.currentTarget.value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  updateProductPreview();
});
for (const selector of ["[name='name']", "[name='images']", "[name='price']", "[name='transparent_bg']"]) {
  document.querySelector(selector).addEventListener("input", updateProductPreview);
  document.querySelector(selector).addEventListener("change", updateProductPreview);
}
updateProductPreview();
document.querySelector("[name='slug']").addEventListener("input", (event) => {
  event.currentTarget.dataset.touched = "true";
});

async function initialize() {
  try {
    await loadConfig();
    const callback = new URLSearchParams(window.location.hash.slice(1));
    const callbackError = callback.get("error_code");
    if (callbackError) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      showMessage(
        loginMessage,
        callbackError === "otp_expired"
          ? "This invitation link has expired. Ask the store owner to send a new one."
          : callback.get("error_description") || "The invitation could not be verified.",
      );
      return;
    }

    const accessToken = callback.get("access_token");
    const callbackType = callback.get("type");
    if (accessToken && ["invite", "recovery", "signup", "magiclink", "email"].includes(callbackType)) {
      session = {
        access_token: accessToken,
        refresh_token: callback.get("refresh_token"),
        expires_at: Number(callback.get("expires_at")) || Math.floor(Date.now() / 1000) + Number(callback.get("expires_in") || 3600),
      };
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      loginPanel.classList.add("is-hidden");
      passwordPanel.classList.remove("is-hidden");
      showMessage(passwordMessage, "");
      return;
    }

    const saved = sessionStorage.getItem(sessionKey);
    if (saved) {
      session = JSON.parse(saved);
      await startAdmin();
    }
  } catch (error) {
    showMessage(loginMessage, error.message);
    leaveAdmin();
  }
}

initialize();
