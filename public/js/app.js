import { escapeHtml, initializeShared, money } from "./shared.js?v=static1";

const products = [
  {
    id: "polo-leopard",
    slug: "vysion-leopard-polo",
    name: "Leopard Panel Polo",
    category: "Tops",
    description: "A sharp short-sleeve polo with a deep wine leopard panel, VYSION shoulder tape and embroidered chest mark.",
    price: 88,
    sizes: ["S", "M", "L", "XL"],
    images: ["/images/1000067940.jpg"],
  },
  {
    id: "polo-crest",
    slug: "vysion-crest-polo",
    name: "Crest Panel Polo",
    category: "Tops",
    description: "Clean white performance jersey framed by a rich burgundy cross and the VYSION four-point crest.",
    price: 84,
    sizes: ["S", "M", "L", "XL"],
    images: ["/images/1000067941.jpg", "/images/1000067943.jpg"],
  },
  {
    id: "polo-after-dark",
    slug: "vysion-after-dark-polo",
    name: "After Dark Polo",
    category: "Tops",
    description: "A black-on-wine statement polo with a tonal crest and signature VYSION chest graphic.",
    price: 86,
    sizes: ["S", "M", "L", "XL"],
    images: ["/images/1000067942.jpg"],
  },
  {
    id: "beanie-knit",
    slug: "vysion-knit-beanie",
    name: "Knit Crest Beanie",
    category: "Accessories",
    description: "A soft rib-knit beanie in black and wine, finished with a raised VYSION crest.",
    price: 42,
    sizes: ["One size"],
    images: ["/images/1000067944.jpg"],
  },
  {
    id: "beanie-panel",
    slug: "vysion-panel-beanie",
    name: "Panel Knit Beanie",
    category: "Accessories",
    description: "A close-fitting black knit cap with fine burgundy seam detailing and embroidered branding.",
    price: 42,
    sizes: ["One size"],
    images: ["/images/1000067945.jpg"],
  },
  {
    id: "skull-cap",
    slug: "vysion-pace-cap",
    name: "Pace Skull Cap",
    category: "Accessories",
    description: "A lightweight white and burgundy cap with a clean four-point crest and tailored fit.",
    price: 38,
    sizes: ["One size"],
    images: ["/images/1000067946.jpg"],
  },
  {
    id: "track-hoodie",
    slug: "vysion-track-hoodie",
    name: "Track Zip Hoodie",
    category: "Layers",
    description: "A substantial heather-grey zip hoodie, detailed with a deep wine VYSION sleeve stripe.",
    price: 128,
    sizes: ["S", "M", "L", "XL"],
    images: ["/images/1000067948.jpg"],
  },
  {
    id: "polo-cross",
    slug: "vysion-cross-polo",
    name: "Cross Crest Polo",
    category: "Tops",
    description: "An athletic white polo with burgundy cross-panel construction and embroidered crest details.",
    price: 84,
    sizes: ["S", "M", "L", "XL"],
    images: ["/images/1000067943.jpg"],
  },
];

const imageTag = (src, alt, className = "") =>
  `<img class="${className}" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`;

function renderShop() {
  const grid = document.querySelector("[data-product-grid]");
  if (!grid) return;
  const orderedProducts = [...products].sort((left, right) =>
    left.category.localeCompare(right.category) || left.name.localeCompare(right.name),
  );
  grid.innerHTML = orderedProducts.map((product) => `
    <a class="product-card" href="/product?slug=${encodeURIComponent(product.slug)}">
      <div class="product-card-image">
        ${imageTag(product.images[0], product.name)}
        <span class="product-category">${escapeHtml(product.category)}</span>
      </div>
      <div class="product-card-copy"><span>${escapeHtml(product.name)}</span><span>${money.format(product.price)}</span></div>
      <p class="product-size-note">${escapeHtml(product.sizes.join(" / "))}</p>
    </a>
  `).join("");
}

function renderProduct() {
  const container = document.querySelector("[data-product-detail]");
  if (!container) return;
  const slug = new URL(location.href).searchParams.get("slug");
  const product = products.find((entry) => entry.slug === slug || entry.id === slug);
  if (!product) {
    container.innerHTML = '<p class="empty-state">Choose a piece from the collection to see its details.<br><a class="text-link" href="/shop">Explore the collection &rarr;</a></p>';
    return;
  }

  document.title = `${product.name} — VYSION`;
  document.querySelector("[data-breadcrumb]").textContent = product.name;
  container.innerHTML = `
    <div class="product-gallery">
      ${product.images.map((image, index) => `<div class="detail-image">${imageTag(image, `${product.name}${index ? `, view ${index + 1}` : ""}`)}</div>`).join("")}
    </div>
    <section class="product-info">
      <p class="eyebrow">${escapeHtml(product.category)} / VYSION 01</p>
      <h1>${escapeHtml(product.name)}</h1>
      <p class="product-price">${money.format(product.price)} <small>USD</small></p>
      <p class="product-description">${escapeHtml(product.description)}</p>
      <div class="size-label"><span>Available sizes</span><span>Collection 01</span></div>
      <div class="size-options" role="group" aria-label="Choose a size">
        ${product.sizes.map((size, index) => `<button class="size-option${index === 0 ? " selected" : ""}" type="button" aria-pressed="${index === 0}" data-size>${escapeHtml(size)}</button>`).join("")}
      </div>
      <button class="add-button" type="button" disabled><span>Preview only</span><span>${money.format(product.price)}</span></button>
      <p class="product-note">This collection preview does not accept orders.</p>
    </section>
  `;
  container.querySelectorAll("[data-size]").forEach((button) => {
    button.addEventListener("click", () => {
      container.querySelectorAll("[data-size]").forEach((option) => {
        const active = option === button;
        option.classList.toggle("selected", active);
        option.setAttribute("aria-pressed", String(active));
      });
    });
  });
}

initializeShared();
if (document.body.dataset.page === "shop") renderShop();
if (document.body.dataset.page === "product") renderProduct();
