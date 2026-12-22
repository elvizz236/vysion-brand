import {
  addToCart,
  api,
  escapeHtml,
  initializeShared,
  loadProducts,
  loadSettings,
  money,
  readCart,
  track,
  visitorId,
  writeCart,
} from "./shared.js?v=6";

const page = document.body.dataset.page;

function notice(element, message, isError = true) {
  if (!element) return;
  element.textContent = message;
  element.classList.toggle("message-success", !isError);
}

function imageTag(src, alt, className = "") {
  return `<img class="${className}" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`;
}

async function renderShop() {
  const grid = document.querySelector("[data-product-grid]");
  try {
    const products = await loadProducts();
    if (!products.length) {
      grid.innerHTML = '<p class="empty-state">The collection is being prepared. Please check back soon.</p>';
      return;
    }
    grid.innerHTML = products.map((product, index) => `
      <a class="product-card" data-reveal style="--reveal-delay:${(index % 4) * 0.06}s" href="/product?slug=${encodeURIComponent(product.slug)}">
        <div class="product-card-image">
          ${imageTag(product.images[0], product.name)}
          <span class="product-category">${escapeHtml(product.category)}</span>
        </div>
        <div class="product-card-copy"><span>${escapeHtml(product.name)}</span><span>${money.format(product.price)}</span></div>
        <p class="product-size-note">${escapeHtml(product.sizes.join(" / "))}</p>
      </a>
    `).join("");
    if (document.body.classList.contains("reveal-ready")) {
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("revealed");
            observer.unobserve(entry.target);
          }
        }
      }, { threshold: 0.12 });
      grid.querySelectorAll("[data-reveal]").forEach((element) => observer.observe(element));
    }
  } catch (error) {
    grid.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

async function renderProduct() {
  const container = document.querySelector("[data-product-detail]");
  const slug = new URL(location.href).searchParams.get("slug");
  try {
    if (!slug) throw new Error("Choose a piece from the collection to see its details.");
    const products = await loadProducts();
    const product = products.find((entry) => entry.slug === slug || entry.id === slug);
    if (!product) throw new Error("This piece is no longer available.");
    document.title = `${product.name} — VYSION`;
    document.querySelector("[data-breadcrumb]").textContent = product.name;
    track("product_view", product.id);
    let selectedSize = product.sizes[0];
    container.innerHTML = `
      <div class="product-gallery" data-reveal>
        ${product.images.map((image, index) => `<div class="detail-image">${imageTag(image, `${product.name}${index ? `, view ${index + 1}` : ""}`)}</div>`).join("")}
      </div>
      <section class="product-info" data-reveal>
        <p class="eyebrow">${escapeHtml(product.category)} / VYSION 01</p>
        <h1>${escapeHtml(product.name)}</h1>
        <p class="product-price">${money.format(product.price)} <small>USD</small></p>
        <p class="product-description">${escapeHtml(product.description)}</p>
        <div class="size-label"><span>Select size</span><span>${product.stock} in stock</span></div>
        <div class="size-options" role="group" aria-label="Choose a size">
          ${product.sizes.map((size, index) => `<button class="size-option${index === 0 ? " selected" : ""}" type="button" aria-pressed="${index === 0}" data-size="${escapeHtml(size)}">${escapeHtml(size)}</button>`).join("")}
        </div>
        <button class="add-button" type="button" ${product.stock <= 0 ? "disabled" : ""}>
          <span>${product.stock <= 0 ? "Sold out" : "Add to bag"}</span><span>${money.format(product.price)}</span>
        </button>
        <p class="product-note">Delivery fee calculated securely at checkout.</p>
        <p class="form-message" data-product-message></p>
      </section>
    `;
    container.querySelectorAll("[data-size]").forEach((button) => {
      button.addEventListener("click", () => {
        selectedSize = button.dataset.size;
        container.querySelectorAll("[data-size]").forEach((option) => {
          const active = option === button;
          option.classList.toggle("selected", active);
          option.setAttribute("aria-pressed", String(active));
        });
      });
    });
    container.querySelector(".add-button").addEventListener("click", () => {
      try {
        addToCart(product, selectedSize);
        notice(container.querySelector("[data-product-message]"), "Added to your bag.", false);
      } catch (error) {
        notice(container.querySelector("[data-product-message]"), error.message);
      }
    });
    if (document.body.classList.contains("reveal-ready")) {
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("revealed");
            observer.unobserve(entry.target);
          }
        }
      }, { threshold: 0.12 });
      container.querySelectorAll("[data-reveal]").forEach((element) => observer.observe(element));
    }
  } catch (error) {
    container.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

async function renderCart() {
  const itemsContainer = document.querySelector("[data-cart-items]");
  const summary = document.querySelector("[data-cart-summary]");
  try {
    const [products, settings] = await Promise.all([loadProducts(), loadSettings()]);
    const cart = readCart();
    const items = cart.map((line) => ({
      ...line,
      product: products.find((product) => product.id === line.productId),
    })).filter((line) => line.product);
    if (!items.length) {
      itemsContainer.innerHTML = '<div class="empty-state">Your bag is waiting for its first piece.<br><a class="text-link" href="/shop">Explore the collection &rarr;</a></div>';
      summary.innerHTML = "";
      return;
    }
    const subtotal = items.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
    itemsContainer.innerHTML = items.map((line) => `
      <article class="cart-row" data-cart-line="${escapeHtml(line.productId)}" data-cart-size="${escapeHtml(line.size)}">
        ${imageTag(line.product.images[0], line.product.name)}
        <div><p class="cart-item-title">${escapeHtml(line.product.name)}</p><p class="cart-item-meta">Size: ${escapeHtml(line.size)}</p>
          <div class="quantity-control"><button type="button" aria-label="Decrease quantity" data-quantity="-1">−</button><span>${line.quantity}</span><button type="button" aria-label="Increase quantity" data-quantity="1">+</button></div>
          <button type="button" class="remove-link" data-remove>Remove</button>
        </div>
        <span class="cart-line-price">${money.format(line.product.price * line.quantity)}</span>
      </article>
    `).join("");
    itemsContainer.querySelectorAll("[data-cart-line]").forEach((row) => {
      const product = products.find((item) => item.id === row.dataset.cartLine);
      const lineSize = row.dataset.cartSize;
      row.querySelectorAll("[data-quantity]").forEach((button) => {
        button.addEventListener("click", () => {
          const current = readCart();
          const line = current.find((item) => item.productId === product.id && item.size === lineSize);
          if (!line) return;
          const next = Math.max(0, Math.min(product.stock, line.quantity + Number(button.dataset.quantity)));
          if (next === 0) writeCart(current.filter((item) => item !== line));
          else {
            line.quantity = next;
            writeCart(current);
          }
          void renderCart();
        });
      });
      row.querySelector("[data-remove]").addEventListener("click", () => {
        writeCart(readCart().filter((line) => line.productId !== product.id || line.size !== lineSize));
        void renderCart();
      });
    });
    const shipping = settings.shippingFee;
    summary.innerHTML = `
      <h2>Order summary</h2>
      <div class="summary-line"><span>Subtotal</span><span>${money.format(subtotal)}</span></div>
      <div class="summary-line"><span>Shipping</span><span>${money.format(shipping)}</span></div>
      <div class="summary-total"><span>Total</span><span>${money.format(subtotal + shipping)}</span></div>
      <a class="button button-dark summary-cta" href="/checkout">Continue to checkout <span aria-hidden="true">&rarr;</span></a>
      <p class="product-note">Final total is verified securely at checkout.</p>
    `;
  } catch (error) {
    itemsContainer.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

function setupAccount() {
  const tabs = document.querySelectorAll("[data-account-tab]");
  const forms = document.querySelectorAll("[data-account-form]");
  tabs.forEach((tab) => tab.addEventListener("click", () => {
    tabs.forEach((item) => {
      const active = item === tab;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-selected", String(active));
    });
    forms.forEach((form) => form.classList.toggle("is-hidden", form.dataset.accountForm !== tab.dataset.accountTab));
  }));
  forms.forEach((form) => form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = form.querySelector("[data-form-message]");
    const button = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form).entries());
    const register = form.dataset.accountForm === "signup";
    button.disabled = true;
    notice(message, "One moment...", false);
    try {
      const result = await api(register ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        body: JSON.stringify(data),
      });
      const requested = new URL(location.href).searchParams.get("next");
      const destination = requested && requested.startsWith("/") && !requested.startsWith("//")
        ? requested
        : result.redirect || "/shop";
      location.assign(destination);
    } catch (error) {
      notice(message, error.message);
      button.disabled = false;
    }
  }));
}

async function renderCheckout() {
  const form = document.querySelector("[data-checkout-form]");
  const itemsContainer = document.querySelector("[data-checkout-items]");
  const totalsContainer = document.querySelector("[data-checkout-totals]");
  const message = document.querySelector("[data-checkout-message]");
  const params = new URL(location.href).searchParams;

  if (params.get("capture") === "1" && params.get("token")) {
    form.innerHTML = '<p class="loading-note">Confirming your secure PayPal payment...</p>';
    try {
      const result = await api("/api/paypal/capture", {
        method: "POST",
        body: JSON.stringify({ paypalOrderId: params.get("token") }),
      });
      writeCart([]);
      location.replace(`/order?id=${encodeURIComponent(result.orderId)}`);
      return;
    } catch (error) {
      form.innerHTML = `<p class="form-message">${escapeHtml(error.message)}</p><a class="text-link" href="/cart">Return to your bag &rarr;</a>`;
      return;
    }
  }
  if (params.get("cancel") === "1") {
    const paypalOrderId = params.get("token");
    if (paypalOrderId) {
      api("/api/paypal/cancel-order", {
        method: "POST",
        body: JSON.stringify({ paypalOrderId }),
      }).catch((error) => console.error("Could not release the cancelled checkout.", error));
    }
    notice(message, "Payment was cancelled. Your bag is still here.");
  }

  const cart = readCart();
  if (!cart.length) {
    itemsContainer.innerHTML = '<p class="empty-state">Your bag is empty. <a class="text-link" href="/shop">Explore the collection &rarr;</a></p>';
    form.querySelector('button[type="submit"]').disabled = true;
    return;
  }
  try {
    const [products, settings, account] = await Promise.all([
      loadProducts(),
      loadSettings(),
      api("/api/auth/me"),
    ]);
    const items = cart.map((line) => ({
      ...line,
      product: products.find((product) => product.id === line.productId),
    })).filter((line) => line.product);
    if (!items.length) throw new Error("Your bag no longer contains available products.");
    const subtotal = items.reduce((sum, line) => sum + line.product.price * line.quantity, 0);
    const shipping = settings.shippingFee;
    itemsContainer.innerHTML = items.map((line) => `
      <div class="checkout-item">
        ${imageTag(line.product.images[0], line.product.name)}
        <div><strong>${escapeHtml(line.product.name)}</strong><span>Size ${escapeHtml(line.size)} &middot; Qty ${line.quantity}</span></div>
        <span class="checkout-item-price">${money.format(line.product.price * line.quantity)}</span>
      </div>
    `).join("");
    totalsContainer.innerHTML = `
      <div class="summary-line"><span>Subtotal</span><span>${money.format(subtotal)}</span></div>
      <div class="summary-line"><span>Shipping</span><span>${money.format(shipping)}</span></div>
      <div class="summary-total"><span>Total</span><span>${money.format(subtotal + shipping)} USD</span></div>
    `;
    if (account.user) {
      form.elements.email.value = account.user.email;
      if (account.user.name !== "VYSION Admin") form.elements.name.value = account.user.name;
    }
  } catch (error) {
    itemsContainer.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    notice(message, "Connecting securely to PayPal...", false);
    const customer = Object.fromEntries(new FormData(form).entries());
    try {
      const result = await api("/api/paypal/create-order", {
        method: "POST",
        body: JSON.stringify({ customer, items: readCart(), visitorId: visitorId() }),
      });
      location.assign(result.approveUrl);
    } catch (error) {
      notice(message, error.message);
      button.disabled = false;
    }
  });
}

async function renderOrder() {
  const container = document.querySelector("[data-order-details]");
  const id = new URL(location.href).searchParams.get("id");
  if (!id) {
    container.innerHTML = '<p class="empty-state">Your confirmation number will appear here after a completed payment.</p>';
    return;
  }
  try {
    const order = await api(`/api/orders/${encodeURIComponent(id)}`);
    const rows = order.items.map((item) => `
      <div class="order-detail-line"><span>${escapeHtml(item.name)} / ${escapeHtml(item.size)} &times; ${item.quantity}</span><span>${money.format(item.price * item.quantity)}</span></div>
    `).join("");
    container.innerHTML = `${rows}<div class="order-detail-line"><strong>Order ${escapeHtml(order.id.slice(0, 8).toUpperCase())}</strong><span>${escapeHtml(order.status)}</span></div><div class="order-detail-line"><strong>Total paid</strong><strong>${money.format(order.total)} USD</strong></div>`;
  } catch (error) {
    container.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

await initializeShared();
if (page === "shop") await renderShop();
if (page === "product") await renderProduct();
if (page === "cart") await renderCart();
if (page === "account") setupAccount();
if (page === "checkout") await renderCheckout();
if (page === "order") await renderOrder();
