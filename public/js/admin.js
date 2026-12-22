import { api, escapeHtml, money } from "./shared.js?v=6";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
let products = [];
let orders = [];
let categories = [];
let settings = null;
let logoPath = "";
let bannerPath = "/images/banner.jpg";
let entryBannerPath = "/images/1000067941.jpg";

function message(element, value, success = false) {
  if (!element) return;
  element.textContent = value;
  element.classList.toggle("message-success", success);
}

function metric(label, value) {
  return `<div class="metric-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

function switchView(name) {
  $$("[data-admin-view]").forEach((button) => button.classList.toggle("is-active", button.dataset.adminView === name));
  $$("[data-admin-panel]").forEach((panel) => panel.classList.toggle("is-active", panel.dataset.adminPanel === name));
  if (name === "orders") void loadOrders();
  if (name === "products") void Promise.all([loadProducts(), loadCategories()]);
  if (name === "brand") void loadBrandSettings();
  if (name === "analytics") void loadAnalytics();
}

function renderCategoryList() {
  const list = $("[data-category-list]");
  list.replaceChildren(...categories.map((category) => {
    const item = document.createElement("li");
    item.textContent = category;
    return item;
  }));
}

function renderCategoryOptions(selected = "") {
  const select = $("[data-product-category]");
  select.replaceChildren(new Option("Select a category", ""));
  for (const category of categories) select.add(new Option(category, category));
  select.value = categories.includes(selected) ? selected : "";
}

async function loadCategories() {
  try {
    const result = await api("/api/admin/categories");
    categories = result.categories;
    renderCategoryList();
    renderCategoryOptions($("[data-product-category]").value);
  } catch (error) {
    message($("[data-category-message]"), error.message);
  }
}

function setupCategoryManager() {
  const form = $("[data-category-form]");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    message($("[data-category-message]"), "Adding category...");
    try {
      const result = await api("/api/admin/categories", {
        method: "POST",
        body: JSON.stringify({ name: form.elements.name.value }),
      });
      categories = result.categories;
      renderCategoryList();
      renderCategoryOptions();
      form.reset();
      message($("[data-category-message]"), "Category added.", true);
    } catch (error) {
      message($("[data-category-message]"), error.message);
    } finally {
      submit.disabled = false;
    }
  });
}

async function loadProducts() {
  try {
    const result = await api("/api/admin/products");
    products = result.products;
    renderProductTable();
  } catch (error) {
    $("[data-product-table]").innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`;
  }
}

function renderProductTable() {
  const body = $("[data-product-table]");
  if (!products.length) {
    body.innerHTML = '<tr><td colspan="6">No products have been added.</td></tr>';
    return;
  }
  body.innerHTML = products.map((product) => `
    <tr>
      <td><div class="table-product"><img src="${escapeHtml(product.images[0])}" alt=""><strong>${escapeHtml(product.name)}</strong></div></td>
      <td>${money.format(product.price)}</td><td>${product.stock}</td><td>${escapeHtml(product.sizes.join(", "))}</td>
      <td>${product.active ? "Live" : "Archived"}</td>
      <td><button class="table-action" type="button" data-edit-product="${escapeHtml(product.id)}">Edit</button>
        ${product.active ? `<button class="table-action" type="button" data-delete-product="${escapeHtml(product.id)}">Delete</button>` : ""}</td>
    </tr>
  `).join("");
  $$("[data-edit-product]", body).forEach((button) => {
    button.addEventListener("click", () => openProductEditor(products.find((item) => item.id === button.dataset.editProduct)));
  });
  $$("[data-delete-product]", body).forEach((button) => {
    button.addEventListener("click", async () => {
      const product = products.find((item) => item.id === button.dataset.deleteProduct);
      if (!product || !window.confirm(`Remove "${product.name}" from the storefront?`)) return;
      try {
        await api(`/api/admin/products/${encodeURIComponent(product.id)}`, { method: "DELETE" });
        await loadProducts();
      } catch (error) {
        window.alert(error.message);
      }
    });
  });
}

function openProductEditor(product = null) {
  const editor = $("[data-product-editor]");
  const form = $("[data-product-form]");
  form.reset();
  form.elements.id.value = product?.id || "";
  form.elements.name.value = product?.name || "";
  renderCategoryOptions(product?.category || "");
  form.elements.description.value = product?.description || "";
  form.elements.price.value = product?.price ?? "";
  form.elements.stock.value = product?.stock ?? 0;
  form.elements.sizes.value = product?.sizes.join(", ") || "";
  form.elements.images.value = product?.images.join(", ") || "";
  $("[data-product-editor-title]").textContent = product ? "Edit product" : "New product";
  $("[data-upload-previews]").replaceChildren();
  message($("[data-product-message]"), "");
  editor.classList.remove("is-hidden");
  editor.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function uploadFiles(files) {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  const result = await api("/api/admin/upload", { method: "POST", body: form });
  return result.files;
}

function setupProductEditor() {
  const form = $("[data-product-form]");
  const editor = $("[data-product-editor]");
  $("[data-new-product]").addEventListener("click", () => openProductEditor());
  $$("[data-cancel-product]").forEach((button) => button.addEventListener("click", () => editor.classList.add("is-hidden")));
  form.elements.files.addEventListener("change", () => {
    const previews = $("[data-upload-previews]");
    previews.replaceChildren();
    for (const file of form.elements.files.files) {
      const image = document.createElement("img");
      image.alt = file.name;
      image.src = URL.createObjectURL(file);
      image.onload = () => URL.revokeObjectURL(image.src);
      previews.append(image);
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    message($("[data-product-message]"), "Saving product...");
    try {
      const formData = new FormData(form);
      let images = String(formData.get("images") || "").split(",").map((image) => image.trim()).filter(Boolean);
      const files = [...form.elements.files.files];
      if (files.length) images = [...images, ...await uploadFiles(files)];
      const id = String(formData.get("id") || "");
      const product = {
        name: String(formData.get("name") || ""),
        category: String(formData.get("category") || ""),
        description: String(formData.get("description") || ""),
        price: Number(formData.get("price")),
        stock: Number(formData.get("stock")),
        sizes: String(formData.get("sizes") || "").split(",").map((size) => size.trim()).filter(Boolean),
        images,
      };
      await api(id ? `/api/admin/products/${encodeURIComponent(id)}` : "/api/admin/products", {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(product),
      });
      editor.classList.add("is-hidden");
      await loadProducts();
      await loadOverview();
    } catch (error) {
      message($("[data-product-message]"), error.message);
    } finally {
      submit.disabled = false;
    }
  });
}

async function loadOrders() {
  try {
    const result = await api("/api/admin/orders");
    orders = result.orders;
    renderOrders();
  } catch (error) {
    $("[data-orders-table]").innerHTML = `<tr><td colspan="6">${escapeHtml(error.message)}</td></tr>`;
  }
}

function renderOrders() {
  const body = $("[data-orders-table]");
  if (!orders.length) {
    body.innerHTML = '<tr><td colspan="6">No orders yet. Orders will appear here after a successful PayPal capture.</td></tr>';
    return;
  }
  const statuses = ["processing", "shipped", "delivered", "cancelled"];
  body.innerHTML = orders.map((order) => {
    const currentOption = statuses.includes(order.status)
      ? ""
      : `<option value="${escapeHtml(order.status)}" selected disabled>${escapeHtml(order.status)}</option>`;
    return `
      <tr>
        <td>${escapeHtml(order.id.slice(0, 8).toUpperCase())}</td>
        <td>${escapeHtml(new Date(order.createdAt.replace(" ", "T") + "Z").toLocaleDateString())}</td>
        <td>${escapeHtml(order.customer.name)}<br><span>${escapeHtml(order.email)}<br>${escapeHtml(order.customer.address)}, ${escapeHtml(order.customer.city)}, ${escapeHtml(order.customer.state)} ${escapeHtml(order.customer.postalCode)}<br>${escapeHtml(order.customer.country)}</span></td>
        <td>${order.items.map((item) => `${escapeHtml(item.name)} / ${escapeHtml(item.size)} &times; ${item.quantity}`).join("<br>")}</td>
        <td>${money.format(order.total)}</td>
        <td><select class="status-select" data-order-status="${escapeHtml(order.id)}">
          ${currentOption}
          ${statuses.map((status) => `<option value="${status}" ${status === order.status ? "selected" : ""}>${escapeHtml(status)}</option>`).join("")}
        </select></td>
      </tr>
    `;
  }).join("");
  $$("[data-order-status]", body).forEach((select) => select.addEventListener("change", async () => {
    try {
      await api(`/api/admin/orders/${encodeURIComponent(select.dataset.orderStatus)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: select.value }),
      });
      await loadOrders();
      await loadOverview();
    } catch (error) {
      window.alert(error.message);
      await loadOrders();
    }
  }));
}

function drawLineChart(series) {
  const container = $("[data-line-chart]");
  if (!series.length) {
    container.innerHTML = '<p class="empty-state">No recorded visits or product views in this period.</p>';
    return;
  }
  const width = 620;
  const height = 190;
  const max = Math.max(1, ...series.map((item) => Math.max(item.visits, item.views)));
  const point = (key, index) => {
    const x = 14 + (index / Math.max(1, series.length - 1)) * (width - 28);
    const y = 12 + (1 - series[index][key] / max) * (height - 32);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  };
  const visits = series.map((item, index) => point("visits", index)).join(" ");
  const views = series.map((item, index) => point("views", index)).join(" ");
  const labels = [series[0], series[Math.floor((series.length - 1) / 2)], series[series.length - 1]];
  container.innerHTML = `
    <div class="chart-legend"><span><i></i>Visits</span><span><i class="legend-secondary"></i>Product views</span></div>
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily visits and product views">
      <polyline fill="none" stroke="#611b2b" stroke-width="2" points="${visits}"></polyline>
      <polyline fill="none" stroke="#9c9993" stroke-width="2" points="${views}"></polyline>
      <line x1="0" y1="${height - 18}" x2="${width}" y2="${height - 18}" stroke="#dedbd5"></line>
    </svg>
    <div class="bar-labels">${labels.map((item) => `<span>${escapeHtml(item.day.slice(5))}</span>`).join("")}</div>
  `;
}

function drawBarChart(series) {
  const container = $("[data-bar-chart]");
  if (!series.length || !series.some((item) => item.orders || item.revenue)) {
    container.innerHTML = '<p class="empty-state">No paid orders in this period.</p>';
    return;
  }
  const maxOrders = Math.max(1, ...series.map((item) => item.orders));
  const bars = series.map((item) => {
    const orderHeight = Math.max(item.orders ? 2 : 1, (item.orders / maxOrders) * 100);
    const revenueHeight = Math.max(item.revenue ? 2 : 1, (item.revenue / Math.max(1, ...series.map((entry) => entry.revenue))) * 100);
    return `<div class="bar-group" title="${escapeHtml(item.day)}: ${item.orders} orders, ${money.format(item.revenue)}"><i class="bar" style="height:${orderHeight}%"></i><i class="bar revenue" style="height:${revenueHeight}%"></i></div>`;
  }).join("");
  container.innerHTML = `
    <div class="chart-legend"><span><i></i>Orders</span><span><i class="legend-secondary"></i>Revenue</span></div>
    <div class="bar-chart" role="img" aria-label="Daily orders and revenue">${bars}</div>
    <div class="bar-labels"><span>${escapeHtml(series[0].day.slice(5))}</span><span>${escapeHtml(series[Math.floor(series.length / 2)].day.slice(5))}</span><span>${escapeHtml(series[series.length - 1].day.slice(5))}</span></div>
  `;
}

function renderTopProducts(products, container) {
  if (!products.length) {
    container.innerHTML = '<p class="empty-state">Product activity will appear here as customers browse.</p>';
    return;
  }
  container.innerHTML = products.map((product) => `
    <div class="admin-product-row"><img src="${escapeHtml(product.image)}" alt="">
      <div><strong>${escapeHtml(product.name)}</strong><span>${product.views ?? 0} views / ${product.adds ?? 0} add-to-bags</span></div>
    </div>
  `).join("");
}

async function loadAnalytics() {
  const days = Number($("[data-analytics-days]").value);
  try {
    const report = await api(`/api/admin/analytics?days=${days}`);
    const totals = report.totals;
    $("[data-analytics-metrics]").innerHTML = [
      metric("Visits", totals.visits),
      metric("Product views", totals.views),
      metric("Add-to-bags", totals.adds),
      metric("Orders", totals.orders),
      metric("Revenue", money.format(totals.revenue)),
      metric("Conversion", `${totals.conversion}%`),
    ].join("");
    drawLineChart(report.series);
    drawBarChart(report.series);
    renderTopProducts(report.topProducts, $("[data-analytics-top-products]"));
  } catch (error) {
    $("[data-analytics-metrics]").innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

async function loadOverview() {
  try {
    const [report, orderResult] = await Promise.all([
      api("/api/admin/analytics?days=7"),
      api("/api/admin/orders"),
    ]);
    orders = orderResult.orders;
    $("[data-overview-metrics]").innerHTML = [
      metric("Visits · 7 days", report.totals.visits),
      metric("Orders · 7 days", report.totals.orders),
      metric("Revenue · 7 days", money.format(report.totals.revenue)),
      metric("Conversion", `${report.totals.conversion}%`),
    ].join("");
    renderTopProducts(report.topProducts, $("[data-overview-top-products]"));
    const recent = orders.slice(0, 5);
    $("[data-overview-orders]").innerHTML = recent.length
      ? recent.map((order) => `<div class="admin-order-row"><div><strong>${escapeHtml(order.customer.name)} / ${escapeHtml(order.id.slice(0, 8).toUpperCase())}</strong><span>${escapeHtml(order.status)}</span></div><strong>${money.format(order.total)}</strong></div>`).join("")
      : '<p class="empty-state">No orders yet.</p>';
  } catch (error) {
    $("[data-overview-metrics]").innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

function drawLogoPreview(logo, position, headerDesktop, headerMobile, entryDesktop, entryMobile) {
  const preview = $("[data-logo-preview]");
  const entryPreview = $("[data-entry-logo-preview]");
  for (const element of [preview, entryPreview]) {
    if (!element) continue;
    element.replaceChildren();
    if (logo) {
      const image = document.createElement("img");
      image.src = logo;
      image.alt = "VYSION logo preview";
      element.append(image);
    } else {
      element.textContent = "VYSION";
    }
  }
  const entryLabel = document.createElement("small");
  entryLabel.textContent = "ENTRY SCREEN PREVIEW";
  entryPreview.append(entryLabel);
  preview.classList.toggle("logo-left", position === "left");
  preview.style.setProperty("--preview-logo-width", `${headerDesktop}px`);
  preview.style.setProperty("--preview-logo-width-mobile", `${headerMobile}px`);
  entryPreview.style.setProperty("--preview-logo-width", `${entryDesktop}px`);
  entryPreview.style.setProperty("--preview-logo-width-mobile", `${entryMobile}px`);
}

function updateBannerPreviews() {
  const form = $("[data-brand-form]");
  if (!form) return;
  const banner = $("[data-banner-preview]");
  const entryBanner = $("[data-entry-banner-preview]");
  if (banner) {
    banner.style.setProperty("--preview-fit", form.elements.bannerFit.value);
    banner.style.setProperty("--preview-position", form.elements.bannerPosition.value);
    banner.style.setProperty("--preview-scale", String(Number(form.elements.bannerScale.value) / 100));
  }
  if (entryBanner) {
    entryBanner.style.setProperty("--preview-fit", form.elements.entryBannerFit.value);
    entryBanner.style.setProperty("--preview-position", form.elements.entryBannerPosition.value);
    entryBanner.style.setProperty("--preview-scale", String(Number(form.elements.entryBannerScale.value) / 100));
  }
}

async function loadBrandSettings() {
  const form = $("[data-brand-form]");
  try {
    settings = await api("/api/settings");
    logoPath = settings.logo || "";
    bannerPath = settings.banner;
    entryBannerPath = settings.entryBanner || settings.banner;
    for (const key of [
      "shippingFee",
      "headerDesktopSize",
      "headerMobileSize",
      "entryDesktopSize",
      "entryMobileSize",
      "logoPosition",
      "bannerScale",
      "entryBannerScale",
      "bannerFit",
      "entryBannerFit",
      "bannerPosition",
      "entryBannerPosition",
      "footerText",
      "socialInstagram",
      "socialTikTok",
      "socialX",
      "socialFacebook",
      "socialYouTube",
    ]) {
      form.elements[key].value = settings[key];
    }
    $("[data-banner-preview] img").src = settings.banner;
    $("[data-entry-banner-preview] img").src = entryBannerPath;
    drawLogoPreview(
      logoPath,
      settings.logoPosition,
      settings.headerDesktopSize,
      settings.headerMobileSize,
      settings.entryDesktopSize,
      settings.entryMobileSize,
    );
    $$("[data-size-value]").forEach((output) => {
      const name = output.dataset.sizeValue;
      output.textContent = name.includes("Scale") ? `${form.elements[name].value}%` : `${form.elements[name].value}px`;
    });
    updateBannerPreviews();
    message($("[data-brand-message]"), "");
  } catch (error) {
    message($("[data-brand-message]"), error.message);
  }
}

function setupBrandSettings() {
  const form = $("[data-brand-form]");
  const preview = () => drawLogoPreview(
    logoPath,
    form.elements.logoPosition.value,
    Number(form.elements.headerDesktopSize.value),
    Number(form.elements.headerMobileSize.value),
    Number(form.elements.entryDesktopSize.value),
    Number(form.elements.entryMobileSize.value),
  );
  $$('input[type="range"]', form).forEach((input) => input.addEventListener("input", () => {
    const output = $(`[data-size-value="${input.name}"]`);
    if (output) output.textContent = input.name.includes("Size") ? `${input.value}px` : `${input.value}%`;
    preview();
    updateBannerPreviews();
  }));
  form.elements.logoPosition.addEventListener("change", preview);
  ["bannerFit", "entryBannerFit", "bannerPosition", "entryBannerPosition"].forEach((name) => {
    form.elements[name].addEventListener("change", updateBannerPreviews);
  });
  form.elements.logoFile.addEventListener("change", () => {
    const file = form.elements.logoFile.files[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    logoPath = objectUrl;
    preview();
    const image = $("[data-logo-preview] img");
    if (image) image.addEventListener("load", () => URL.revokeObjectURL(objectUrl), { once: true });
  });
  form.elements.bannerFile.addEventListener("change", () => {
    const file = form.elements.bannerFile.files[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    $("[data-banner-preview] img").src = objectUrl;
    $("[data-banner-preview] img").addEventListener("load", () => URL.revokeObjectURL(objectUrl), { once: true });
  });
  form.elements.entryBannerFile.addEventListener("change", () => {
    const file = form.elements.entryBannerFile.files[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    $("[data-entry-banner-preview] img").src = objectUrl;
    $("[data-entry-banner-preview] img").addEventListener("load", () => URL.revokeObjectURL(objectUrl), { once: true });
  });
  $("[data-remove-logo]").addEventListener("click", () => {
    logoPath = "";
    form.elements.logoFile.value = "";
    preview();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const files = [];
      if (form.elements.logoFile.files[0]) files.push(form.elements.logoFile.files[0]);
      if (form.elements.bannerFile.files[0]) files.push(form.elements.bannerFile.files[0]);
      if (form.elements.entryBannerFile.files[0]) files.push(form.elements.entryBannerFile.files[0]);
      if (files.length) {
        const uploaded = await uploadFiles(files);
        let index = 0;
        if (form.elements.logoFile.files[0]) logoPath = uploaded[index++];
        if (form.elements.bannerFile.files[0]) bannerPath = uploaded[index];
        if (form.elements.entryBannerFile.files[0]) entryBannerPath = uploaded[uploaded.length - 1];
      }
      const saved = await api("/api/admin/settings", {
        method: "POST",
        body: JSON.stringify({
          logo: logoPath,
          banner: bannerPath,
          entryBanner: entryBannerPath,
          logoPosition: form.elements.logoPosition.value,
          shippingFee: Number(form.elements.shippingFee.value),
          headerDesktopSize: Number(form.elements.headerDesktopSize.value),
          headerMobileSize: Number(form.elements.headerMobileSize.value),
          entryDesktopSize: Number(form.elements.entryDesktopSize.value),
          entryMobileSize: Number(form.elements.entryMobileSize.value),
          bannerScale: Number(form.elements.bannerScale.value),
          entryBannerScale: Number(form.elements.entryBannerScale.value),
          bannerFit: form.elements.bannerFit.value,
          entryBannerFit: form.elements.entryBannerFit.value,
          bannerPosition: form.elements.bannerPosition.value,
          entryBannerPosition: form.elements.entryBannerPosition.value,
          footerText: form.elements.footerText.value.trim(),
          socialInstagram: form.elements.socialInstagram.value.trim(),
          socialTikTok: form.elements.socialTikTok.value.trim(),
          socialX: form.elements.socialX.value.trim(),
          socialFacebook: form.elements.socialFacebook.value.trim(),
          socialYouTube: form.elements.socialYouTube.value.trim(),
        }),
      });
      settings = saved;
      logoPath = saved.logo || "";
      bannerPath = saved.banner;
      entryBannerPath = saved.entryBanner;
      $("[data-banner-preview] img").src = bannerPath;
      $("[data-entry-banner-preview] img").src = entryBannerPath;
      drawLogoPreview(logoPath, saved.logoPosition, saved.headerDesktopSize, saved.headerMobileSize, saved.entryDesktopSize, saved.entryMobileSize);
      updateBannerPreviews();
      message($("[data-brand-message]"), "Brand settings saved.", false);
    } catch (error) {
      message($("[data-brand-message]"), error.message);
    } finally {
      submit.disabled = false;
    }
  });
}

async function signOut() {
  try {
    await api("/api/auth/logout", { method: "POST", body: "{}" });
    location.assign("/account");
  } catch (error) {
    window.alert(error.message);
  }
}

async function initializeAdmin() {
  $("[data-admin-date]").textContent = new Date().toLocaleDateString(undefined, {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  });
  const auth = await api("/api/auth/me");
  if (auth.user?.role !== "admin") {
    location.replace("/account?next=%2Fadmin");
    return;
  }
  $$("[data-admin-view]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.adminView)));
  $$("[data-admin-go]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.adminGo)));
  $("[data-logout]").addEventListener("click", signOut);
  $("[data-analytics-days]").addEventListener("change", loadAnalytics);
  setupProductEditor();
  setupCategoryManager();
  setupBrandSettings();
  await Promise.all([loadProducts(), loadCategories(), loadOverview()]);
}

initializeAdmin().catch((error) => {
  console.error(error);
  location.replace("/account?next=%2Fadmin");
});
