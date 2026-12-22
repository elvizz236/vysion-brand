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

export function initializeShared() {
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
