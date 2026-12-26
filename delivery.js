import { db, auth, esc, sOf, stepName, isOpen, isCustomer } from "./firebase.js";
import { sendOtp, verifyOtp, errText, loginHTML as phoneLogin } from "./phoneauth.js";
let PS = {};
import { onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, getDocs, query, where, onSnapshot, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = document.getElementById("app");
const LS = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const SV = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
let list = [], banners = [], mine = [], user = null, unsub = null, bannerUnsub = null, tab = "food", q = "", kw = "", loginMsg = "", loginStep = 0, loginPhone = "", ready = false, ordersErr = "", bannerIndex = 0, bannerTimer = null;
document.body.classList.add("home");

const CATS = [["Milk", "category-images/milk.webp", []], ["Biryani", "category-images/biryani.webp", ["biryani"]], ["Noodles", "category-images/noodles.webp", ["noodle", "manchurian"]], ["Fried rice", "category-images/fried-rice.webp", ["fried rice", "rice"]], ["Pizza", "category-images/pizza.webp", ["pizza"]], ["Burger", "category-images/burger.webp", ["burger"]],
  ["Shawarma", "category-images/shawarma.webp", ["shawarma", "alfaham"]], ["Dosa", "category-images/dosa.webp", ["dosa", "idli"]], ["Sweets", "category-images/sweets.webp", ["sweet", "jamun", "brownie", "cake", "meetha"]], ["Drinks", "category-images/drinks.webp", ["coffee", "tea", "mojito", "lemonade", "juice", "shake"]]];
const EM = [[/biryani/i, "🍛"], [/pizza/i, "🍕"], [/burger/i, "🍔"], [/shawarma|roll|wrap|alfaham/i, "🌯"], [/noodle|manchurian/i, "🍜"], [/pasta/i, "🍝"], [/rice|meals/i, "🍚"], [/dosa|idli|uttapam/i, "🥞"],
  [/cake|brownie|jamun|sweet|meetha/i, "🍰"], [/coffee|tea|chai/i, "☕"], [/mojito|lemonade|juice|shake|soda/i, "🥤"], [/fries|puff|samosa|bajji|corn|momo/i, "🍟"], [/chicken|tandoori|tikka|65|strips/i, "🍗"], [/fish/i, "🐟"], [/sandwich/i, "🥪"], [/paneer/i, "🧀"]];
const emo = s => { for (const [re, e] of EM) if (re.test(s)) return e; return "🍽️"; };
const remo = r => { for (const m of r.menu || []) { const e = emo(m.n); if (e !== "🍽️") return e; } return "🍽️"; };
const hue = s => [...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
const PAL = [["#F45B25", "#FF8A4C"], ["#183B2B", "#2E7D5B"], ["#F45B25", "#C4410F"], ["#1F5A40", "#3DBB7E"], ["#FF8A4C", "#F45B25"]];
const grad = s => { const p = PAL[hue(s) % PAL.length]; return `linear-gradient(135deg,${p[0]},${p[1]})`; };
const mins = r => (r.prep || 20) + (r.dtime || 15);
const link = r => `index.html?r=${encodeURIComponent(r.id)}&m=delivery`;
const when = o => o.createdAt ? new Date(o.createdAt.seconds * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
function cartOf(r) {
  const c = LS("cart-" + r.id) || {}; let n = 0, sum = 0;
  Object.entries(c).forEach(([i, k]) => { const m = (r.menu || [])[i]; if (m && k > 0) { n += k; sum += k * (m.dp > 0 ? m.dp : m.p); } });
  return { n, sum };
}
function filtered() {
  const t = q.trim().toLowerCase(), ck = kw ? (CATS.find(c => c[0] === kw) || [0, 0, []])[2] : [];
  return list.filter(r => {
    const names = (r.menu || []).map(m => String(m.n || "").toLowerCase());
    if (t && !(String(r.name || "").toLowerCase().includes(t) || names.some(n => n.includes(t)))) return false;
    if (ck.length && !names.some(n => ck.some(k => k === "tea" ? /\btea\b/.test(n) : n.includes(k)))) return false;
    return true;
  });
}
function head() {
  const a = (LS("form") || {}).addr;
  return `<div class="shead"><div class="brand"><div class="hmark"><img src="logo-mark.png" alt="ApnaDish"></div><div style="min-width:0"><b>ApnaDish</b><div class="loc">📍 Deliver to ${esc(a || "Bodhan, Telangana")}</div></div><button class="theme-mini" data-a="theme">☀️ / 🌙</button></div>
  <div class="srow"><div class="sbox"><span>⌕</span><input id="q" placeholder="Search biryani, shawarma, pizza..." value="${esc(q)}"></div></div></div>`;
}
function bannerHTML() {
  const active = banners.filter(b => b.active !== false).sort((a,b) => (a.order || 0) - (b.order || 0));
  if (!active.length) return `<div class="ad-banner ad-empty"><div><small>APNADISH SPECIAL</small><h2>Good food, great moments.</h2><p>Explore delicious food near you.</p></div><span>🍛</span></div>`;
  bannerIndex = bannerIndex % active.length;
  const x = active[bannerIndex];
  const dots = active.length > 1 ? `<div class="ad-dots">${active.map((b,i)=>`<button class="ad-dot ${i===bannerIndex?'on':''}" data-a="banner-go" data-i="${i}" aria-label="Banner ${i+1}"></button>`).join('')}</div>` : "";
  const art = x.imageUrl ? `<img class="ad-img" src="${esc(x.imageUrl)}" alt="${esc(x.title || 'Offer')}">` : "";
  return `<div class="banner-wrap"><div class="ad-card" id="adBanner" data-a="banner" data-bid="${esc(x.id)}" role="button" tabindex="0">${art}<div class="ad-strip"${art ? "" : ` style="background:${grad(x.title || 'ApnaDish')};color:#fff;padding:22px 16px"`}><div><b>${esc(x.title || 'Special offer')}</b><small>${esc(x.subtitle || '')}</small></div><span class="ad-go">${esc(x.buttonText || 'ORDER NOW')}</span></div></div>${dots}</div>`;
}
const restaurantMark = r => r.logoUrl ? `<img class="restaurant-logo" src="${esc(r.logoUrl)}" alt="${esc(r.name)} logo" loading="lazy" onerror="this.style.display='none'">` : `<span class="restaurant-logo logo-fallback">${esc((r.name || "R").trim().slice(0,1).toUpperCase())}</span>`;
// moving food photos on restaurant cards, picked from what the menu sells
// if the category-images folder was not uploaded, try the same file name in the main folder
const FB = `onerror="if(!this.dataset.f&&this.getAttribute('src').startsWith('category-images/')){this.dataset.f=1;this.src=this.getAttribute('src').split('/').pop()}else{this.remove()}"`;
function slides(r) {
  let imgs = [r.coverImage, ...(r.photos || [])].filter(Boolean).slice(0, 4);   // the restaurant's own photos
  if (!imgs.length) {
    const names = (r.menu || []).map(m => String(m.n || "").toLowerCase());
    imgs = CATS.filter(c => c[2].length && names.some(n => c[2].some(k => k === "tea" ? /\btea\b/.test(n) : n.includes(k)))).map(c => c[1]).slice(0, 4);
  }
  if (!imgs.length) imgs = ["category-images/biryani.webp", "category-images/fried-rice.webp", "category-images/noodles.webp"];
  const n = imgs.length, pic = (u, extra) => `<img src="${esc(u)}" alt="" ${extra} ${FB}>`;
  return `<div class="fslide">${pic(imgs[0], n > 1 ? 'class="base"' : 'class="one"')}${n > 1 ? imgs.map((u, i) => pic(u, `style="animation:fs${n} ${n * 3}s ${i * 3}s infinite"`)).join("") + `<span class="fdots">${imgs.map((u, i) => `<u style="animation:fd${n} ${n * 3}s ${i * 3}s infinite"></u>`).join("")}</span>` : ""}</div>`;
}
// offers shown on top of the photos
function badges(r) {
  const list = (r.offers || []).slice(0, 2);
  if (PS.freeOrders > 0) list.push(`First ${PS.freeOrders} orders free delivery above ₹${PS.freeMin || 0}`);
  return list.length ? `<div class="obadges">${list.map(t => `<span>🎉 ${esc(t)}</span>`).join("")}</div>` : "";
}
const pcard = r => `<a class="pcard" href="${link(r)}"><div class="pimg" style="background:${grad(r.name)}">${slides(r)}${badges(r)}</div>
  <b>${esc(r.name)}</b>${r.open === false ? ' <span class="pill p-cancelled">Closed</span>' : ""}<div class="mu">⏱ ${mins(r)}-${mins(r) + 10} mins</div><div class="mu dl">${esc((r.menu || []).slice(0, 2).map(m => m.n).join(", "))}</div></a>`;
const rcard = r => `<a class="card rcard" href="${link(r)}"><div class="rimg" style="background:${grad(r.name)}">${slides(r)}${badges(r)}</div>
  <div class="rb"><b>${esc(r.name)}</b>${r.open === false ? ' <span class="pill p-cancelled">Closed</span>' : ""}<div class="mu">⏱ ${mins(r)}-${mins(r) + 10} mins · ${PS.slabFarFee > 0 && r.lat != null ? `₹${PS.slabNearFee}–${PS.slabFarFee} delivery` : r.fee === 0 ? "Free delivery" : "₹" + (r.fee || 0) + " delivery"}${r.free ? " · free above ₹" + r.free : ""}</div>
  <div class="mu dl">${esc((r.menu || []).slice(0, 3).map(m => m.n).join(", "))}</div></div></a>`;
function feedFood() {
  const rs = filtered().slice().sort((a, b) => (a.open === false) - (b.open === false));
  return `${bannerHTML()}
  <h3>Explore Categories <span class="see-all" data-a="clear-cat">See all</span></h3><div class="hscroll category-scroll">${CATS.map(c => `<button class="cat ${kw === c[0] ? "on" : ""}" data-a="${c[0] === "Milk" ? "milk" : "kw"}" data-k="${c[0]}"><div class="cimg"><img src="${c[1]}" alt="${c[0]}" onerror="if(!this.dataset.f){this.dataset.f=1;this.src=this.getAttribute('src').split('/').pop()}"></div>${c[0]}</button>`).join("")}</div>
  ${reorderRow()}
  <h3>Popular Near You <span class="see-all" data-a="browse">See all</span></h3><div class="hscroll">${rs.slice(0, 10).map(pcard).join("")}</div>
  <h3 id="all">${rs.length} restaurant${rs.length === 1 ? "" : "s"} to explore</h3>${rs.map(rcard).join("") || `<div class="card mu">No restaurants found. Try another search.</div>`}`;
}
function loginCard(t) { return phoneLogin({ step: loginStep, phone: loginPhone, msg: loginMsg }, `<div class="mu" style="margin-top:4px">${t}</div>`); }
function feedOrders() {
  if (!user) return loginCard("Login to see your orders");
  if (ordersErr) return `<div class="card err">Could not load your orders (${esc(ordersErr)}).</div>`;
  return mine.length ? mine.slice(0, 20).map(o => `<a class="card oc s-${sOf(o)}" href="index.html?o=${o.id}" style="display:block;text-decoration:none;color:inherit">
    <div class="row"><b>${esc(o.rname)}</b><span class="pill p-${sOf(o)}">${stepName(o)}</span></div>
    <div class="mu" style="margin:4px 0">${o.items.map(x => `${x.q}× ${esc(x.n)}`).join(", ")}</div>
    <div class="row"><span class="mu">#${o.id.slice(0, 6).toUpperCase()} · ${when(o)}</span><b>₹${o.total}</b></div></a>`).join("") : `<div class="card mu">No orders yet.</div>`;
}
function feedAcct() {
  return (user ? `<div class="card"><b>${esc(user.displayName || user.phoneNumber || "Customer")}</b><div class="mu">${esc(user.email || user.phoneNumber || "")}</div><button data-a="lo" style="margin-top:10px">Logout</button></div>` : loginCard("Login to order and track")) +
    `<div class="card"><b>Appearance</b>${window.ApnaTheme ? ApnaTheme.html() : ""}</div><div class="card mu">Restaurant or delivery partner? <a href="admin.html">Partner login</a></div>`;
}
function miniCart() {
  for (const r of list) {
    const c = cartOf(r);
    if (c.n) return `<div class="minicart"><div class="rimg" style="width:44px;height:44px;border-radius:12px;background:${grad(r.name)}"><span style="font-size:22px">${remo(r)}</span></div>
      <div class="mcn"><b>${esc(r.name)}</b><a href="${link(r)}">View full menu</a></div><a class="mcb" href="${link(r)}">View Cart<small>${c.n} item${c.n > 1 ? "s" : ""} • ₹${c.sum}</small></a><button data-a="clr" data-r="${esc(r.id)}" aria-label="Clear cart">🗑</button></div>`;
  }
  return "";
}
function draw() {
  if (!ready) { app.innerHTML = `<div class="shead"><div class="brand"><b>ApnaDish</b></div></div><div class="mu">Loading…</div>`; return; }
  const openN = mine.filter(isOpen).length;
  app.innerHTML = (tab === "food" ? head() : `<div class="hero"><h1>${tab === "orders" ? "Your orders" : "Account"}</h1></div>`) + `<div id="feed"></div>` + (tab === "food" ? miniCart() : "") +
    `<div class="bnav"><button class="bn ${tab === "food" ? "on" : ""}" data-a="tab" data-t="food"><b>🍽️</b>Food</button><button class="bn ${tab === "orders" ? "on" : ""}" data-a="tab" data-t="orders"><b>🧾</b>Orders${openN ? ` (${openN})` : ""}</button><button class="bn ${tab === "acct" ? "on" : ""}" data-a="tab" data-t="acct"><b>👤</b>${user ? "Account" : "Login"}</button></div>`;
  feed();
}
let catX = 0;
function feed() {
  const f = document.getElementById("feed"); if (!f) return;
  f.innerHTML = tab === "food" ? feedFood() : tab === "orders" ? feedOrders() : feedAcct();
  const c = f.querySelector(".category-scroll"); if (c) c.scrollLeft = catX;
}
// banner change: redraw only the banner, not the categories below it
function showBanner() { const w = app.querySelector(".banner-wrap"); if (w) w.outerHTML = bannerHTML(); else feed(); }
app.addEventListener("scroll", e => { if (e.target.classList?.contains("category-scroll")) catX = e.target.scrollLeft; }, true);
app.addEventListener("click", e => {
  const t = e.target.closest("[data-a]"); if (!t) return;
  const a = t.dataset.a;
  if (a === "tab") { tab = t.dataset.t; draw(); }
  else if (a === "milk") { location.href = "milk.html"; }
  else if (a === "kw") { kw = kw === t.dataset.k ? "" : t.dataset.k; draw(); }
  else if (a === "browse") { const x = document.getElementById("all"); if (x) x.scrollIntoView({ behavior: "smooth" }); }
  else if (a === "clear-cat") { kw = ""; draw(); }
  else if (a === "theme") { const dark = document.documentElement.getAttribute("data-theme") === "dark"; window.ApnaTheme?.set(dark ? "light" : "dark"); }
  else if (a === "banner-prev" || a === "banner-next" || a === "banner-go") { const n = banners.filter(b => b.active !== false).length; if (n) { bannerIndex = a === "banner-prev" ? (bannerIndex - 1 + n) % n : a === "banner-next" ? (bannerIndex + 1) % n : (+t.dataset.i || 0); showBanner(); resetBannerTimer(); } }
  else if (a === "banner") { const b = banners.find(x => x.id === t.dataset.bid); if (b) { if (b.restaurantId) location.href = `index.html?r=${encodeURIComponent(b.restaurantId)}&m=delivery`; else if (b.category) { kw = b.category; draw(); } else if (b.targetUrl) location.href = b.targetUrl; } }
  else if (a === "clr") { try { localStorage.removeItem("cart-" + t.dataset.r); } catch (er) {} draw(); }
  else if (a === "g") signInWithPopup(auth, new GoogleAuthProvider()).catch(er => { loginMsg = "Login failed (" + (er.code || "error") + ")."; draw(); });
  else if (a === "lo") signOut(auth);
  else if (a === "reorder") {
    const o = mine.find(x => x.id === t.dataset.o), r = o && list.find(x => x.id === o.rid); if (!r) return;
    const cart = {}; o.items.forEach(x => { const i = (r.menu || []).findIndex(m => m.n === x.n); if (i >= 0) cart[i] = x.q; });
    SV("cart-" + r.id, cart); location.href = link(r);
  }
  else if (a === "sendotp") doSend();
  else if (a === "verify") doVerify();
  else if (a === "chg") { loginStep = 0; loginMsg = ""; draw(); }
});
let bannerTouchX = 0;
app.addEventListener("touchstart", e => { if (e.target.closest("#adBanner")) bannerTouchX = e.changedTouches[0].clientX; }, { passive: true });
app.addEventListener("touchend", e => {
  if (!e.target.closest("#adBanner")) return;
  const dx = e.changedTouches[0].clientX - bannerTouchX, n = banners.filter(b => b.active !== false).length;
  if (n > 1 && Math.abs(dx) > 35) { bannerIndex = dx < 0 ? (bannerIndex + 1) % n : (bannerIndex - 1 + n) % n; showBanner(); resetBannerTimer(); }
}, { passive: true });
app.addEventListener("input", e => { if (e.target.id === "q") { q = e.target.value; feed(); } });
const searchHints = ["Search biryani...", "Search shawarma...", "Search pizza...", "Search dosa...", "Search burgers...", "Search restaurants..."];
let searchHintIndex = 0, searchHintTimer = null;
function resetSearchHintTimer() {
  if (searchHintTimer) clearInterval(searchHintTimer);
  searchHintTimer = setInterval(() => { const input = document.getElementById("q"); if (input && !input.value) { searchHintIndex = (searchHintIndex + 1) % searchHints.length; input.placeholder = searchHints[searchHintIndex]; } }, 4500);
}
function resetBannerTimer() {
  if (bannerTimer) clearInterval(bannerTimer);
  bannerTimer = setInterval(() => { if (tab === "food" && banners.filter(b => b.active !== false).length > 1) { bannerIndex = (bannerIndex + 1) % banners.filter(b => b.active !== false).length; showBanner(); } }, 4500);
}
// Live restaurant and banner subscriptions: admin changes appear without a customer refresh.
onSnapshot(collection(db, "restaurants"), s => {
  list = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.active !== false);
  SV("cache-rest", list); ready = true; draw();
}, e => { app.textContent = "Could not load restaurants: " + (e.code || e.message); });
bannerUnsub = onSnapshot(collection(db, "banners"), s => {
  banners = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(b => b.active !== false).sort((a,b) => (a.order || 0) - (b.order || 0));
  SV("cache-banners", banners.map(({ createdAt, updatedAt, ...b }) => b)); bannerIndex = 0; if (ready) { feed(); resetBannerTimer(); }
}, e => console.warn("Banner updates unavailable", e));
resetBannerTimer(); resetSearchHintTimer();
onAuthStateChanged(auth, u => {
  if (unsub) { unsub(); unsub = null; }
  user = isCustomer(u) ? u : null; mine = []; if (user) { loginStep = 0; loginMsg = ""; }
  if (user) unsub = onSnapshot(query(collection(db, "orders"), where("uid", "==", user.uid)), s => {
    mine = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
    ordersErr = "";
    if (ready) draw();
  }, e => { ordersErr = e.code || e.message; if (ready) draw(); });
  if (ready) draw();
});
getDoc(doc(db, "settings", "platform")).then(x => { if (x.exists()) { PS = x.data(); if (ready) feed(); } }).catch(() => {});
list = LS("cache-rest") || []; banners = LS("cache-banners") || [];
if (list.length) { ready = true; draw(); }

async function doSend() {
  const p = (document.getElementById("lp") ? document.getElementById("lp").value : loginPhone).replace(/\D/g, "").slice(-10);
  loginPhone = p;
  if (p.length !== 10) { loginMsg = "Enter a valid 10-digit mobile number."; return draw(); }
  loginMsg = "Sending OTP…"; draw();
  const err = await sendOtp(p);
  if (err) { loginMsg = errText(err); loginStep = 0; } else { loginStep = 1; loginMsg = "OTP sent to +91 " + p; }
  draw();
}
async function doVerify() {
  const code = (document.getElementById("otp") ? document.getElementById("otp").value : "").trim();
  if (code.length < 4) { loginMsg = "Enter the OTP."; return draw(); }
  if (!(await verifyOtp(code))) { loginMsg = "Wrong OTP. Try again."; draw(); }
}

function dealsHTML(rs) {
  const out = [];
  rs.forEach(r => (r.offers || []).forEach(t => out.push([r, "🎉", t])));
  rs.forEach(r => { if (r.loyalty && r.loyalty.every >= 2) out.push([r, "🎁", `Every ${r.loyalty.every}th visit FREE: ${r.loyalty.reward || "free item"}`]); });
  rs.forEach(r => { if (r.free > 0) out.push([r, "🛵", `Free delivery above ₹${r.free}`]); });
  if (!out.length) return "";
  return `<h3>🎉 Offers for you</h3><div class="hscroll">${out.slice(0, 12).map(([r, ic, t]) => `<a class="deal" href="${link(r)}" style="background:${grad(r.name)}"><div class="dt">${ic} ${esc(t.slice(0, 70))}</div><div class="dn">${esc(r.name)} · Order now ›</div></a>`).join("")}</div>`;
}
function reorderRow() {
  if (!user) return "";
  const seen = new Set(), items = [];
  for (const o of mine) {
    if (seen.has(o.rid) || sOf(o) === "cancelled") continue;
    const r = list.find(x => x.id === o.rid); if (!r) continue;
    seen.add(o.rid); items.push([r, o]); if (items.length >= 5) break;
  }
  if (!items.length) return "";
  return `<h3>🔁 Order again</h3><div class="hscroll">${items.map(([r, o]) => `<button class="rcrd" data-a="reorder" data-o="${o.id}"><div class="rtop"><span class="rm" style="background:${grad(r.name)}">${remo(r)}</span><b>${esc(r.name)}</b></div>
    <div class="mu dl2">${esc(o.items.map(x => x.q + "× " + x.n).join(", "))}</div><div class="rb2">Reorder · ₹${o.total}</div></button>`).join("")}</div>`;
}
