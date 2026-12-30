import { escapeHtml, initializeShared, formatMoney } from "./shared.js?v=store5";
const $=s=>document.querySelector(s);
const img=(src,alt)=>`<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}">`;
async function init(){
 await initializeShared();
 try{
  const [pr,sr]=await Promise.all([fetch("/api/products"),fetch("/api/settings")]);
  const pd=await pr.json().catch(()=>({})),sd=await sr.json().catch(()=>({}));
  if(!pr.ok)throw Error(pd.error||"The collection is temporarily unavailable.");
  if(!Array.isArray(pd.products))throw Error("The collection response was invalid.");
  const products=pd.products;
  const custom=String(sd.settings?.shopCarouselImages||"").split(/\r?\n/).map(x=>x.trim()).filter(Boolean).slice(0,12);
  const looks=custom.length?custom.map((image,i)=>({image,product:products[i]||null})):products.filter(p=>p.images?.[0]).map(p=>({image:p.images[0],product:p}));
  const lineup=$("[data-runway-lineup]");
  if(!looks.length)lineup.innerHTML='<p class="runway-error">Add model images in Store admin → Brand &amp; footer → Runway carousel.</p>';
  else{
   let index=0,timer;
   lineup.innerHTML=looks.map((l,i)=>`<a class="runway-model" data-runway-model="${i}" href="${l.product?"/product?slug="+encodeURIComponent(l.product.slug):"#collection}" aria-label="View ${escapeHtml(l.product?.name||"VYSION look")}">${img(l.image,l.product?.name||"VYSION look")}</a>`).join("");
   const show=n=>{index=(n+looks.length)%looks.length;lineup.querySelectorAll("[data-runway-model]").forEach((el,i)=>{const d=Math.min((i-index+looks.length)%looks.length,(index-i+looks.length)%looks.length);el.classList.toggle("is-main",i===index);el.classList.toggle("is-near",d===1);el.classList.toggle("is-far",d>1)});const p=looks[index].product;$("[data-runway-name]").textContent=p?.name||"THE VYSION EDIT";$("[data-runway-category]").textContent=p?.category||"COLLECTION 01";$("[data-runway-link]").href=p?"/product?slug="+encodeURIComponent(p.slug):"#collection";$("[data-runway-number]").textContent=String(index+1).padStart(2,"0")+" / "+String(looks.length).padStart(2,"0");$("[data-runway-progress]").style.width=((index+1)/looks.length*100)+"%"};
   const restart=()=>{clearInterval(timer);if(looks.length>1)timer=setInterval(()=>show(index+1),5200)};
   $("[data-runway-prev]").addEventListener("click",()=>{show(index-1);restart()});$("[data-runway-next]").addEventListener("click",()=>{show(index+1);restart()});
   lineup.addEventListener("click",e=>{const el=e.target.closest("[data-runway-model]");if(!el)return;const n=Number(el.dataset.runwayModel);if(n!==index){e.preventDefault();show(n);restart()}});
   show(0);restart();
  }
  const ordered=[...products].sort((a,b)=>String(a.category||"").localeCompare(String(b.category||""))||String(a.name||"").localeCompare(String(b.name||"")));
  $("[data-runway-count]").textContent=String(ordered.length).padStart(2,"0")+" PIECES / VYSION";
  $("[data-runway-grid]").innerHTML=ordered.map(p=>`<a class="runway-product-card" href="/product?slug=${encodeURIComponent(p.slug)}"><div class="runway-product-photo">${img(p.images?.[0]||"/window.svg",p.name)}</div><div class="runway-product-meta"><span>${escapeHtml(p.name)}</span><strong>${formatMoney(p.price_cents/100,p.price_currency||"NGN")}</strong></div><p>${escapeHtml(p.category||"VYSION COLLECTION")}</p></a>`).join("")||'<p class="runway-error">No products to display yet.</p>';
 }catch(e){$("[data-runway-lineup]").innerHTML=`<p class="runway-error">${escapeHtml(e.message)}</p>`;$("[data-runway-grid]").innerHTML=`<p class="runway-error">${escapeHtml(e.message)}</p>`;}
}
init();