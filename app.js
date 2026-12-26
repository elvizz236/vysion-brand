import { escapeHtml, initializeShared, formatMoney } from "./public/js/shared.js?v=store5";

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
        <div class="product-card-image${product.transparent_bg ? " has-transparent-product-bg" : ""}">
          ${imageTag(product.images[0] || "/window.svg", product.name)}
          <span class="product-category">${escapeHtml(product.category)}</span>
          ${product.stock < 1 ? '<span class="product-stock-label">Sold out</span>' : ""}
        </div>
        <div class="product-card-copy"><span>${escapeHtml(product.name)}</span><span>${formatMoney(product.price_cents / 100, product.price_currency || "USD")}</span></div>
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
    const needsNgnPrice = product.price_currency !== "NGN";
    container.innerHTML = `
      <div class="product-gallery">
        ${(product.images || []).map((image, index) => `<div class="detail-image${product.transparent_bg ? " has-transparent-product-bg" : ""}">${imageTag(image, `${product.name}${index ? `, view ${index + 1}` : ""}`)}</div>`).join("")}
      </div>
      <section class="product-info">
        <p class="eyebrow">${escapeHtml(product.category)} / VYSION 01</p>
        <h1>${escapeHtml(product.name)}</h1>
        <p class="product-price">${formatMoney(product.price_cents / 100, product.price_currency || "USD")} <small>${product.price_currency || "USD"}</small></p>
        <p class="product-description">${escapeHtml(product.description)}</p>
        <div class="checkout-included-note"><span aria-hidden="true">✓</span><div><strong>Delivery included</strong><small>The displayed price is your final product price. No extra shipping fee at checkout.</small></div></div>
        <div class="size-label"><span>Available sizes</span><span>Collection 01</span></div>
        <div class="size-options" role="group" aria-label="Choose a size">
          ${(product.sizes || []).map((size, index) => `<button class="size-option${index === 0 ? " selected" : ""}" type="button" aria-pressed="${index === 0}" data-size>${escapeHtml(size)}</button>`).join("")}
        </div>
        <section class="checkout-contact-card">
          <div class="checkout-contact-heading"><p class="eyebrow">SECURE CHECKOUT</p><h2>Where should we deliver?</h2><p>Your details are only used to process this order.</p></div>
          <div class="checkout-contact-fields">
          <label>Email for your payment receipt<input data-checkout-email type="email" autocomplete="email" placeholder="you@example.com" required></label>
          <label>Full name<input data-checkout-name type="text" autocomplete="name" maxlength="120" required></label>
          <label>Phone number<input data-checkout-phone type="tel" autocomplete="tel" required></label>
          <label class="checkout-address-field">Delivery address<input data-checkout-address type="text" autocomplete="street-address" maxlength="240" required></label>
          <label>City<input data-checkout-city type="text" autocomplete="address-level2" maxlength="80" required></label>
          <label>State<input data-checkout-state type="text" autocomplete="address-level1" maxlength="80" required></label>
          <p class="checkout-delivery-caption">Delivery available within Nigeria.</p>
          </div>
        </section>
        <button class="add-button" type="button" data-buy${soldOut || needsNgnPrice || !product.sizes?.length ? " disabled" : ""}>
          <span>${soldOut ? "Sold out" : needsNgnPrice ? "Price update required" : "Continue to Paystack"}</span><span>${formatMoney(product.price_cents / 100, product.price_currency || "USD")}</span>
        </button>
        <p class="product-note" data-product-message>${soldOut ? "This piece is currently out of stock." : needsNgnPrice ? "This item still has its old USD price. The store owner must set its new NGN price before checkout." : "Secure payment powered by Paystack. Delivery is already included in the price."}</p>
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
    if (buyButton && !soldOut && !needsNgnPrice) {
      buyButton.addEventListener("click", async () => {
        const message = container.querySelector("[data-product-message]");
        const email = container.querySelector("[data-checkout-email]");
        const fields = [...container.querySelectorAll(".checkout-contact-fields input")];
        if (!fields.every((field) => field.reportValidity())) return;
        buyButton.disabled = true;
        message.textContent = "Preparing secure checkout...";
        try {
          const response = await fetch("/api/checkout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              productId: product.id,
              size: selectedSize,
              quantity: 1,
              email: email.value,
              customerName: container.querySelector("[data-checkout-name]").value,
              phone: container.querySelector("[data-checkout-phone]").value,
              address: container.querySelector("[data-checkout-address]").value,
              city: container.querySelector("[data-checkout-city]").value,
              state: container.querySelector("[data-checkout-state]").value,
            }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result.error || "Checkout could not be started.");
          const checkoutUrl = new URL(result.url);
          if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.paystack.com") {
            throw new Error("The Paystack checkout link was invalid.");
          }
          location.assign(checkoutUrl.href);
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
