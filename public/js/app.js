import { escapeHtml, initializeShared, money } from "./shared.js?v=store1";

const imageTag = (src, alt, className = "") =>
  `<img class="${className}" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`;

async function getProducts() {
  const response = await fetch("/api/products");
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "The collection is temporarily unavailable.");
  if (!Array.isArray(result.products)) throw new Error("The collection response was invalid.");
  return result.products;
}

async function renderShop() {
  const grid = document.querySelector("[data-product-grid]");
  if (!grid) return;
  try {
    const products = await getProducts();
    const orderedProducts = [...products].sort((left, right) =>
      left.category.localeCompare(right.category) || left.name.localeCompare(right.name),
    );
    if (!orderedProducts.length) {
      grid.innerHTML = '<p class="empty-state">The collection is being prepared. Please check back soon.</p>';
      return;
    }
    grid.innerHTML = orderedProducts.map((product) => `
      <a class="product-card${product.stock < 1 ? " is-sold-out" : ""}" href="/product?slug=${encodeURIComponent(product.slug)}">
        <div class="product-card-image">
          ${imageTag(product.images[0] || "/window.svg", product.name)}
          <span class="product-category">${escapeHtml(product.category)}</span>
          ${product.stock < 1 ? '<span class="product-stock-label">Sold out</span>' : ""}
        </div>
        <div class="product-card-copy"><span>${escapeHtml(product.name)}</span><span>${money.format(product.price_cents / 100)}</span></div>
        <p class="product-size-note">${escapeHtml((product.sizes || []).join(" / "))}</p>
      </a>
    `).join("");
  } catch (error) {
    grid.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

async function renderProduct() {
  const container = document.querySelector("[data-product-detail]");
  if (!container) return;
  const slug = new URL(location.href).searchParams.get("slug");
  try {
    const products = await getProducts();
    const product = products.find((entry) => entry.slug === slug || entry.id === slug);
    if (!product) {
      container.innerHTML = '<p class="empty-state">This piece is not currently available.<br><a class="text-link" href="/shop">Explore the collection &rarr;</a></p>';
      return;
    }

    document.title = `${product.name} — VYSION`;
    document.querySelector("[data-breadcrumb]").textContent = product.name;
    const soldOut = product.stock < 1;
    container.innerHTML = `
      <div class="product-gallery">
        ${(product.images || []).map((image, index) => `<div class="detail-image">${imageTag(image, `${product.name}${index ? `, view ${index + 1}` : ""}`)}</div>`).join("")}
      </div>
      <section class="product-info">
        <p class="eyebrow">${escapeHtml(product.category)} / VYSION 01</p>
        <h1>${escapeHtml(product.name)}</h1>
        <p class="product-price">${money.format(product.price_cents / 100)} <small>USD</small></p>
        <p class="product-description">${escapeHtml(product.description)}</p>
        <div class="size-label"><span>Available sizes</span><span>Collection 01</span></div>
        <div class="size-options" role="group" aria-label="Choose a size">
          ${(product.sizes || []).map((size, index) => `<button class="size-option${index === 0 ? " selected" : ""}" type="button" aria-pressed="${index === 0}" data-size>${escapeHtml(size)}</button>`).join("")}
        </div>
        <button class="add-button" type="button" data-buy${soldOut || !product.sizes?.length ? " disabled" : ""}>
          <span>${soldOut ? "Sold out" : "Continue to PayPal"}</span><span>${money.format(product.price_cents / 100)}</span>
        </button>
        <p class="product-note" data-product-message>${new URL(location.href).searchParams.get("checkout") === "cancelled" ? "Checkout was cancelled. You have not been charged." : soldOut ? "This piece is currently out of stock." : "You’ll complete payment securely with PayPal."}</p>
      </section>
    `;

    let selectedSize = product.sizes?.[0] || "";
    container.querySelectorAll("[data-size]").forEach((button) => {
      button.addEventListener("click", () => {
        selectedSize = button.textContent;
        container.querySelectorAll("[data-size]").forEach((option) => {
          const active = option === button;
          option.classList.toggle("selected", active);
          option.setAttribute("aria-pressed", String(active));
        });
      });
    });

    const buyButton = container.querySelector("[data-buy]");
    if (buyButton && !soldOut) {
      buyButton.addEventListener("click", async () => {
        const message = container.querySelector("[data-product-message]");
        buyButton.disabled = true;
        message.textContent = "Preparing secure checkout...";
        try {
          const response = await fetch("/api/checkout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ productId: product.id, size: selectedSize, quantity: 1 }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || "Checkout could not be started.");
          const approvalUrl = new URL(result.url);
          if (approvalUrl.protocol !== "https:" || !["www.paypal.com", "www.sandbox.paypal.com"].includes(approvalUrl.hostname)) {
            throw new Error("The PayPal checkout link was invalid.");
          }
          location.assign(approvalUrl.href);
        } catch (error) {
          message.textContent = error.message;
          buyButton.disabled = false;
        }
      });
    }
  } catch (error) {
    container.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

await initializeShared();
if (document.body.dataset.page === "shop") await renderShop();
if (document.body.dataset.page === "product") await renderProduct();
