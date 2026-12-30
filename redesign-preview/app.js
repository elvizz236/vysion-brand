const API = "/api/products";
const STORE = "https://vysion.shop";
const money = (amount, currency = "NGN") => {
  try { return new Intl.NumberFormat("en-NG",{style:"currency",currency,maximumFractionDigits:0}).format(amount); }
  catch { return currency + " " + amount; }
};
const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let products = [];
let active = 0;
let timer;

function renderRunway(items) {
  const track = document.querySelector("[data-runway-track]");
  const dots = document.querySelector("[data-dots]");
  const featured = items.filter(p => p.images?.[0]).slice(0, 6);
  if (!featured.length) {
    track.innerHTML = '<div class="runway-empty"><span>VYSION / COLLECTION 01</span><h1>Wear your own direction.</h1><p>Explore the VYSION collection.</p></div>';
    return;
  }
  track.innerHTML = featured.map((p,i) => `
    <a class="runway-slide ${i===0?"active":""}" href="${STORE}/product?slug=${encodeURIComponent(p.slug || p.id)}" aria-label="View ${safe(p.name)}">
      <img src="${safe(p.images[0])}" alt="${safe(p.name)}" ${i===0?'fetchpriority="high"':'loading="lazy"'}>
      <span class="slide-label">VYSION / LOOK ${String(i+1).padStart(2,"0")}</span>
    </a>`).join("");
  dots.innerHTML = featured.map((_,i)=>`<button class="dot ${i===0?"active":""}" type="button" aria-label="Show look ${i+1}" data-dot="${i}"></button>`).join("");
  document.querySelector("[data-edition]").textContent = `COLLECTION 01 / ${String(featured.length).padStart(2,"0")}`;
  const update = index => {
    active = (index + featured.length) % featured.length;
    track.querySelectorAll(".runway-slide").forEach((el,i)=>el.classList.toggle("active",i===active));
    dots.querySelectorAll(".dot").forEach((el,i)=>el.classList.toggle("active",i===active));
    document.querySelector("[data-hero-title]").innerHTML = safe(featured[active].name).replace(/\s+/g,"<br>");
    document.querySelector("[data-hero-description]").textContent = featured[active].description || "A considered piece from the VYSION collection.";
    document.querySelector("[data-hero-link]").href = `${STORE}/product?slug=${encodeURIComponent(featured[active].slug || featured[active].id)}`;
  };
  document.querySelector("[data-prev]").addEventListener("click",()=>{update(active-1);restart();});
  document.querySelector("[data-next]").addEventListener("click",()=>{update(active+1);restart();});
  dots.addEventListener("click",e=>{const b=e.target.closest("[data-dot]");if(b){update(Number(b.dataset.dot));restart();}});
  const restart = () => { clearInterval(timer); timer=setInterval(()=>update(active+1),5500); };
  update(0); restart();
}
function renderProducts(items) {
  const grid = document.querySelector("[data-product-grid]");
  document.querySelector("[data-count]").textContent = `${String(items.length).padStart(2,"0")} PIECES`;
  if (!items.length) { grid.innerHTML='<p class="error">The VYSION collection is currently empty.</p>'; return; }
  grid.innerHTML = items.map(p=>`
    <a class="product-card" href="${STORE}/product?slug=${encodeURIComponent(p.slug || p.id)}">
      <div class="product-image"><img src="${safe(p.images?.[0] || "/window.svg")}" alt="${safe(p.name)}" loading="lazy">
        ${Number(p.stock)<1?'<span class="sold-out">SOLD OUT</span>':""}
      </div>
      <div class="product-meta"><span>${safe(p.name)}</span><strong>${money(Number(p.price_cents||0)/100,p.price_currency||"NGN")}</strong></div>
      <p class="product-category">${safe(p.category || "VYSION COLLECTION")}</p>
    </a>`).join("");
}
async function init() {
  const grid = document.querySelector("[data-product-grid]");
  try {
    const response = await fetch(API,{headers:{Accept:"application/json"}});
    if(!response.ok) throw new Error("Products could not be loaded.");
    const data = await response.json();
    if(!Array.isArray(data.products)) throw new Error("The products response was invalid.");
    products = data.products;
    renderRunway(products);
    renderProducts(products);
  } catch (error) {
    grid.innerHTML = '<p class="error">To preview the live VYSION products, open this page from the VYSION website preview so it can connect to the store products API.</p>';
    document.querySelector("[data-runway-track]").innerHTML = '<div class="runway-empty"><span>VYSION / COLLECTION 01</span><h1>Wear your own direction.</h1><p>Runway carousel will display your existing product photography here.</p></div>';
    console.error(error);
  }
}
init();