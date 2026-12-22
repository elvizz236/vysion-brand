export const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export async function api(url, options = {}) {
  let response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : { "content-type": "application/json" }),
        ...options.headers,
      },
    });
  } catch (error) {
    throw new Error("Could not reach the store. Check your connection and try again.");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Something went wrong. Please try again.");
  return body;
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function readCart() {
  try {
    const stored = JSON.parse(localStorage.getItem("vysion-cart") || "[]");
    if (!Array.isArray(stored)) return [];
    return stored.filter((line) =>
      line &&
      typeof line.productId === "string" &&
      typeof line.size === "string" &&
      Number.isInteger(line.quantity) &&
      line.quantity > 0,
    );
  } catch (error) {
    console.error("Could not restore the shopping bag.", error);
    return [];
  }
}

export function writeCart(cart) {
  try {
    localStorage.setItem("vysion-cart", JSON.stringify(cart));
  } catch (error) {
    console.error("Could not save the shopping bag.", error);
    throw new Error("Your shopping bag could not be saved on this device.");
  }
  updateCartCounts();
  window.dispatchEvent(new CustomEvent("vysion:cart-updated"));
}

export function cartCount() {
  return readCart().reduce((total, line) => total + line.quantity, 0);
}

export function updateCartCounts() {
  const count = String(cartCount()).padStart(2, "0");
  document.querySelectorAll("[data-cart-count]").forEach((element) => {
    element.textContent = count;
  });
}

export function visitorId() {
  let id = sessionStorage.getItem("vysion-visitor");
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem("vysion-visitor", id);
    track("visit", null, id);
  }
  return id;
}

export function track(type, productId, id = visitorId()) {
  void api("/api/events", {
    method: "POST",
    body: JSON.stringify({ type, productId, visitorId: id }),
  }).catch((error) => console.error("Analytics event was not recorded.", error));
}

export function addToCart(product, size) {
  const cart = readCart();
  const existing = cart.find((line) => line.productId === product.id && line.size === size);
  if (existing) {
    existing.quantity = Math.min(product.stock, existing.quantity + 1);
  } else {
    cart.push({ productId: product.id, size, quantity: 1 });
  }
  writeCart(cart);
  track("add_to_bag", product.id);
}

export async function loadProducts() {
  const response = await api("/api/products");
  return response.products;
}

export async function loadSettings() {
  return api("/api/settings");
}

function applyLogo(element, logo, alt = "VYSION") {
  if (logo) {
    const image = document.createElement("img");
    image.src = logo;
    image.alt = alt;
    element.replaceChildren(image);
  } else {
    element.textContent = "VYSION";
  }
}

export async function initializeShared() {
  updateCartCounts();
  window.addEventListener("vysion:cart-updated", updateCartCounts);
  visitorId();

  const reveals = [...document.querySelectorAll("[data-reveal]")];
  if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches && "IntersectionObserver" in window) {
    try {
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("revealed");
            observer.unobserve(entry.target);
          }
        }
      }, { threshold: 0.12 });
      document.body.classList.add("reveal-ready");
      reveals.forEach((element) => observer.observe(element));
    } catch (error) {
      document.body.classList.remove("reveal-ready");
      console.error("Scroll reveals could not be initialized.", error);
    }
  }

  const images = [...document.querySelectorAll(".parallax-image")];
  if (images.length && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    let frame = 0;
    const update = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        for (const image of images) {
          const section = image.parentElement;
          if (!section) continue;
          const bounds = section.getBoundingClientRect();
          const amount = Math.max(-8, Math.min(8, -bounds.top * 0.018));
          const scale = Number(image.dataset.bannerScale || "100") / 100;
          image.style.transform = `translate3d(0, ${amount}px, 0) scale(${scale})`;
        }
        frame = 0;
      });
    };
    window.addEventListener("scroll", update, { passive: true });
    update();
  }

  const header = document.querySelector("[data-site-header]");
  const logoElements = document.querySelectorAll("[data-brand-logo]");
  try {
    const settings = await loadSettings();
    for (const logo of logoElements) applyLogo(logo, settings.logo);
    if (header) {
      header.classList.toggle("logo-left", settings.logoPosition === "left");
      header.classList.toggle("logo-center", settings.logoPosition !== "left");
      header.style.setProperty("--header-logo-desktop", `${settings.headerDesktopSize}px`);
      header.style.setProperty("--header-logo-mobile", `${settings.headerMobileSize}px`);
    }
    for (const image of document.querySelectorAll(".entry-banner")) {
      image.src = settings.entryBanner || settings.banner;
      image.style.objectFit = settings.entryBannerFit || "cover";
      image.style.objectPosition = settings.entryBannerPosition || "center";
      image.dataset.bannerScale = String(settings.entryBannerScale || 100);
      image.style.transform = `scale(${Number(settings.entryBannerScale || 100) / 100})`;
    }
    for (const image of document.querySelectorAll(".shop-hero-image")) {
      image.src = settings.banner;
      image.style.objectFit = settings.bannerFit || "cover";
      image.style.objectPosition = settings.bannerPosition || "center";
      image.dataset.bannerScale = String(settings.bannerScale || 100);
      image.style.transform = `scale(${Number(settings.bannerScale || 100) / 100})`;
    }
    const entryBrand = document.querySelector("[data-entry-brand]");
    if (entryBrand) {
      applyLogo(entryBrand, settings.logo);
      entryBrand.style.setProperty("--entry-logo-desktop", `${settings.entryDesktopSize}px`);
      entryBrand.style.setProperty("--entry-logo-mobile", `${settings.entryMobileSize}px`);
    }
    const socialLinks = [
      ["Instagram", settings.socialInstagram],
      ["TikTok", settings.socialTikTok],
      ["X", settings.socialX],
      ["Facebook", settings.socialFacebook],
      ["YouTube", settings.socialYouTube],
    ].filter(([, url]) => typeof url === "string" && url.trim());
    document.querySelectorAll(".footer").forEach((footer) => {
      const footerSpans = [...footer.querySelectorAll(":scope > span")];
      if (footerSpans[1]) footerSpans[1].textContent = settings.footerText || "Made for what comes next.";
      let nav = footer.querySelector("[data-social-links]");
      if (!nav) {
        nav = document.createElement("nav");
        nav.className = "footer-social";
        nav.dataset.socialLinks = "";
        footer.append(nav);
      }
      nav.replaceChildren();
      if (socialLinks.length) {
        for (const [label, url] of socialLinks) {
          const link = document.createElement("a");
          link.href = url;
          link.textContent = label;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          nav.append(link);
        }
      }
    });
  } catch (error) {
    console.error("Brand settings could not be loaded.", error);
  }
}
