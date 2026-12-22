export const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export async function initializeShared() {
  const settings = await loadStoreSettings();
  applyStoreSettings(settings);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const reveals = [...document.querySelectorAll("[data-reveal]")];
  if (!reducedMotion && "IntersectionObserver" in window) {
    try {
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("revealed");
            observer.unobserve(entry.target);
          }
        }

        async function loadStoreSettings() {
          try {
            const response = await fetch("/api/settings");
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Store settings could not be loaded.");
            return result.settings || {};
          } catch (error) {
            console.error("Store settings could not be loaded.", error);
            return {};
          }
        }

        function applyStoreSettings(settings) {
          const entryImage = document.querySelector(".entry-banner");
          const shopImage = document.querySelector(".shop-hero-image");
          applyBanner(entryImage, settings, "entryBanner");
          applyBanner(shopImage, settings, "banner");
          const shopHero = document.querySelector(".shop-hero");
          if (shopHero && settings.bannerHeight === "screen") shopHero.style.minHeight = "100svh";

          const footerCopy = document.querySelector("[data-footer-copy]");
          if (footerCopy && settings.footerText) footerCopy.textContent = settings.footerText;
          for (const footer of document.querySelectorAll("[data-footer-social]")) {
            const links = [
              ["Instagram", settings.socialInstagram],
              ["TikTok", settings.socialTikTok],
              ["Facebook", settings.socialFacebook],
              ["X", settings.socialX],
              ["YouTube", settings.socialYouTube],
            ].filter(([, url]) => isHttpsUrl(url));
            footer.replaceChildren(...links.map(([label, url]) => {
              const link = document.createElement("a");
              link.href = url;
              link.target = "_blank";
              link.rel = "noopener noreferrer";
              link.textContent = label;
              return link;
            }));
            footer.classList.toggle("is-hidden", !links.length);
          }

          if (settings.logo && isImageUrl(settings.logo)) {
            for (const brand of document.querySelectorAll(".header-brand, .entry-brand")) {
              const logo = document.createElement("img");
              logo.src = settings.logo;
              logo.alt = "VYSION";
              brand.replaceChildren(logo);
            }
          }
          if (settings.logoPosition === "center") {
            document.querySelectorAll(".site-header, .entry-header").forEach((header) => header.classList.add("logo-center"));
          }
        }

        function applyBanner(image, settings, prefix) {
          if (!image) return;
          const url = settings[prefix];
          if (url && isImageUrl(url)) image.src = url;
          const fit = settings[`${prefix}Fit`];
          if (fit === "cover" || fit === "contain") image.style.objectFit = fit;
          const scale = Number(settings[`${prefix}Scale`]);
          image.dataset.bannerScale = Number.isFinite(scale) && scale >= 100 && scale <= 300 ? String(scale) : "100";
          const position = settings[`${prefix}Position`];
          if (position && /^\d{1,3}%\s+\d{1,3}%$/.test(position)) image.style.objectPosition = position;
        }

        function isHttpsUrl(value) {
          try {
            return new URL(value).protocol === "https:";
          } catch {
            return false;
          }
        }

        function isImageUrl(value) {
          return typeof value === "string" && (value.startsWith("/images/") || value.startsWith("/uploads/") || isHttpsUrl(value));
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
  for (const image of images) {
    const scale = Number(image.dataset.bannerScale || "100") / 100;
    image.style.transform = `scale(${scale})`;
  }
  if (images.length && !reducedMotion) {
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
    window.addEventListener("resize", update);
    update();
  }
}
