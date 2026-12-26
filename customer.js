import { db, auth, esc, FLOW, LABEL, kind, sOf, sidx, isFinal, isOpen, stepName, isCustomer, dayStr } from "./firebase.js";
import { sendOtp, verifyOtp, errText, loginHTML as phoneLogin } from "./phoneauth.js";
import { splash } from "./ui.js";
import { chooseLocation, locationHelp } from "./mappick.js";
import { slabFee } from "./route.js";
import { onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, addDoc, updateDoc, writeBatch, collection, query, where, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = document.getElementById("app");
const P = new URLSearchParams(location.search), rid = P.get("r"), oid = P.get("o");
const T = (P.get("t") || "").replace(/[^0-9a-zA-Z-]/g, "").slice(0, 6);   // table number from the table QR
const LS = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const SV = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const $ = id => document.getElementById(id);
let R = null, user = null, mine = [], cart = LS("cart-" + rid) || {}, mode = (P.get("m") === "dinein" || T) ? "dinein" : "delivery";
let vf = P.get("v") === "veg" ? "veg" : "", q = "", view = "menu", cartOpen = false, redeem = false;
let map = null, bm = null, dm = null, unGps = null;
let PS = { pfBelow: 150, pfPct: 5 };   // platform fee rule (set by admin): home delivery orders below pfBelow pay pfPct% of order value
const keyOf = i => { const n = R.menu[i].n, d = R.menu.slice(0, i).filter(x => x.n === n).length; return d ? n + "#" + d : n; };
const qtyOf = i => cart[keyOf(i)] || 0;
const priceOf = m => (mode === "delivery" && m.dp > 0) ? m.dp : m.p;   // home delivery uses the admin delivery price, dine-in uses the restaurant price
let F = Object.assign({ pay: "UPI" }, LS("form") || {});
if (T) F.table = T;
let freeUsed = null, unFree = null;   // free deliveries already used by this customer (null = not known, so no offer)
let ordersErr = "", loginMsg = "", loginStep = 0, loginPhone = "", authReady = false, unMine = null, unTrack = null, etaTimer = null;
const when = o => o.createdAt ? new Date(o.createdAt.seconds * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

onAuthStateChanged(auth, u => {
  authReady = true;
  user = isCustomer(u) ? u : null;
  if (user && !F.name) F.name = user.displayName || "";
  if (user && user.phoneNumber && !F.phone) F.phone = user.phoneNumber.replace(/\D/g, "").slice(-10);
  if (user) { loginStep = 0; loginMsg = ""; }
  watchMine();
  watchFree();
  oid ? track() : draw();
});
if (!oid) init();

async function init() {
  if (!rid) { app.textContent = "Open your restaurant link, e.g. ?r=dawath"; return; }
  try {
    const s = await getDoc(doc(db, "restaurants", rid));
    if (!s.exists()) { app.textContent = "Restaurant not found."; return; }
    R = s.data();
    try { const ps = await getDoc(doc(db, "settings", "platform")); if (ps.exists()) PS = { ...PS, ...ps.data() }; } catch (e) {}
    draw();
  } catch (e) { app.textContent = "Could not load restaurant: " + (e.code || e.message); }
}
function watchFree() {
  if (unFree) { unFree(); unFree = null; }
  freeUsed = null;
  if (!user) return;
  unFree = onSnapshot(doc(db, "users", user.uid), s => {
    freeUsed = s.exists() ? (s.data().freeUsed || 0) : 0;
    if (!oid && R) { keep(); draw(); }
  }, () => { freeUsed = null; });
}
function watchMine() {
  if (unMine) { unMine(); unMine = null; }
  mine = [];
  if (!user) return;
  unMine = onSnapshot(query(collection(db, "orders"), where("uid", "==", user.uid)), s => {
    mine = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
    ordersErr = "";
    if (!oid && R) { keep(); draw(); }
  }, e => { ordersErr = e.code || e.message; if (!oid && R) { keep(); draw(); } });
}
// Loyalty: every Nth visit is free. Visits = completed orders (dine-in + delivery together). Claiming starts a new track.
function loy() {
  if (!user || !R || !R.loyalty || !R.loyalty.every || R.loyalty.every < 2) return null;
  const N = R.loyalty.every;
  const os = mine.filter(o => o.rid === rid && sOf(o) !== "cancelled").sort((a, b) => (a.createdAt?.seconds || 9e12) - (b.createdAt?.seconds || 9e12));
  let cnt = 0, total = 0, claimed = false;
  os.forEach(o => {
    const fin = isFinal(o); if (fin) total++;
    if (o.redeem) { if (fin) { cnt = 0; claimed = false; } else claimed = true; }
    else if (fin) cnt++;
  });
  return { N, cnt: Math.min(cnt, N - 1), total, claimed, avail: !claimed && cnt >= N - 1, reward: R.loyalty.reward || "Free item" };
}
function calc() {
  let q2 = 0, sub = 0;
  (R.menu || []).forEach((m, i) => { const c = qtyOf(i); q2 += c; sub += c * priceOf(m); });
  const fee = mode === "delivery" && q2 ? (R.free && sub >= R.free ? 0 : slabFee(PS, R, F.lat ? { lat: F.lat, lng: F.lng } : null)) : 0;
  const pf = mode === "delivery" && q2 && PS.pfPct > 0 && sub < PS.pfBelow ? Math.max(1, Math.round(sub * PS.pfPct / 100)) : 0;
  // launch offer: first N deliveries free, paid for by ApnaDish
  const left = user && freeUsed !== null ? Math.max(0, (PS.freeOrders || 0) - freeUsed) : 0;
  const freeDel = fee > 0 && left > 0 && sub >= (PS.freeMin || 0);
  const delOff = freeDel ? fee : 0;
  return { q: q2, sub, fee: fee - delOff, pf, total: sub + fee - delOff + pf, freeDel, delOff, left };
}
function keep() {
  ["name", "phone", "addr", "table", "pay"].forEach(k => { const e = $(k); if (e) F[k] = e.value; });
  const rd = $("rd"); if (rd) redeem = rd.checked;
  SV("form", { name: F.name, phone: F.phone, addr: F.addr, pay: F.pay });
}
async function gLogin() {
  loginMsg = "";
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { loginMsg = "Login failed (" + (e.code || "error") + ")."; oid ? track() : draw(); }
}
function loginHTML() {
  const l = R && R.loyalty && R.loyalty.every >= 2 ? `<div class="mu" style="margin-top:4px">Every ${R.loyalty.every}th visit: ${esc(R.loyalty.reward || "free item")}</div>` : "";
  return phoneLogin({ step: loginStep, phone: loginPhone, msg: loginMsg }, l);
}
function redraw() { oid ? track() : draw(); }
async function doSend() {
  const p = ($("lp") ? $("lp").value : loginPhone).replace(/\D/g, "").slice(-10);
  loginPhone = p;
  if (p.length !== 10) { loginMsg = "Enter a valid 10-digit mobile number."; return redraw(); }
  loginMsg = "Sending OTP…"; redraw();
  const err = await sendOtp(p);
  if (err) { loginMsg = errText(err); loginStep = 0; } else { loginStep = 1; loginMsg = "OTP sent to +91 " + p; }
  redraw();
}
async function doVerify() {
  const code = ($("otp") ? $("otp").value : "").trim();
  if (code.length < 4) { loginMsg = "Enter the OTP."; return redraw(); }
  if (!(await verifyOtp(code))) { loginMsg = "Wrong OTP. Try again."; redraw(); }
}
function loyHTML(L) {
  const dots = Array.from({ length: L.N }, (_, i) => i < L.N - 1
    ? `<span class="dot ${i < L.cnt ? "on" : ""}">${i < L.cnt ? "✓" : ""}</span>`
    : `<span class="dot ${L.avail || L.claimed ? "on" : ""}">🎁</span>`).join("");
  const msg = L.avail ? `<b>🎁 Your next order is FREE: ${esc(L.reward)}!</b>`
    : L.claimed ? `Free reward claimed on your current order. A new track starts after it is completed.`
    : `${L.N - 1 - L.cnt} more visit(s), then visit #${L.N} gets: ${esc(L.reward)}`;
  return `<div class="card"><b>🎁 My loyalty here</b><div class="stamps">${dots}</div><div class="mu">Total visits: <b>${L.total}</b> (dine-in + delivery)</div><div style="margin-top:4px">${msg}</div></div>`;
}
const dishesHTML = () => {
  const t = q.trim().toLowerCase();
  const items = (R.menu || []).map((m, i) => ({ m, i })).filter(x => (!t || x.m.n.toLowerCase().includes(t)) && (vf === "" || (vf === "veg" ? x.m.v !== false : x.m.v === false)));
  return items.map(({ m, i }) => { const n = qtyOf(i); return `<div class="dish"><div><span class="vd" style="color:${m.v === false ? "#e03131" : "#1ba672"}"></span><b>${esc(m.n)}</b><div class="pr">₹${priceOf(m)}</div>${m.d ? `<div class="mu">${esc(m.d)}</div>` : ""}</div>
    <div>${n ? `<div class="stp"><button data-d="-1" data-i="${i}">−</button><span>${n}</span><button data-d="1" data-i="${i}">+</button></div>` : m.a === false ? `<span class="mu" style="font-weight:700">Sold out</span>` : R.open === false ? `<span class="mu">Closed</span>` : `<button class="addb" data-d="1" data-i="${i}">ADD</button>`}</div></div>`; }).join("") || `<div class="mu" style="padding:16px 0">No dishes found.</div>`;
};
function menuHTML(L) {
  const lm = L ? (L.avail ? `🎁 Your next order is FREE: ${esc(L.reward)}!` : L.claimed ? `🎁 Free reward claimed on your current order` : `🎁 ${L.N - 1 - L.cnt} more visit(s) to get: ${esc(L.reward)}`) : "";
  return `${R.open === false ? `<div class="banner" style="background:rgba(224,49,49,.15);color:#e03131">🔴 Currently closed. Orders are not being accepted right now.</div>` : ""}${(R.offers || []).length ? `<div class="chips">${R.offers.map(x => `<div class="offer">🎉 ${esc(x)}</div>`).join("")}</div>` : ""}
  ${lm ? `<div class="banner">${lm}</div>` : ""}
  <input id="q" placeholder="🔍 Search dishes" value="${esc(q)}">
  <div class="chips" style="padding-top:0"><button class="chip ${vf === "veg" ? "on" : ""}" data-a="veg" data-v="veg">🟢 Veg</button><button class="chip ${vf === "non" ? "on" : ""}" data-a="veg" data-v="non">🔴 Non-veg</button></div>
  <div class="card" style="padding:0 14px" id="dishes">${dishesHTML()}</div>`;
}
function ordersHTML(L, my) {
  return `${L ? loyHTML(L) : ""}` + (my.length ? my.map(o => `<a class="card oc s-${sOf(o)}" href="?o=${o.id}" style="display:block;text-decoration:none;color:inherit">
    <div class="row"><b>#${o.id.slice(0, 6).toUpperCase()}</b><span class="pill p-${sOf(o)}">${stepName(o)}</span></div>
    <div class="mu" style="margin:4px 0">${o.items.map(x => `${x.q}× ${esc(x.n)}`).join(", ")}</div>
    <div class="row"><span class="mu">${when(o)}${o.boy ? " · 🛵 " + esc(o.boy.n) : ""}</span><b>₹${o.total}</b></div></a>`).join("") : `<div class="card mu">No orders yet.</div>`);
}
function sheetHTML(c, L) {
  const lines = (R.menu || []).map((m, i) => ({ m, i })).filter(x => qtyOf(x.i));
  const hint = c.freeDel ? `🎉 ApnaDish offer: free delivery! You save ₹${c.delOff}. (${c.left} free deliver${c.left > 1 ? "ies" : "y"} left including this one)`
    : mode === "delivery" && c.left > 0 && c.fee > 0 && c.sub < (PS.freeMin || 0) ? `Add ₹${PS.freeMin - c.sub} more to get free delivery (ApnaDish offer)`
    : mode === "delivery" && R.free ? (c.sub >= R.free ? "🎉 Free delivery applied" : `Add ₹${R.free - c.sub} more for free delivery`) : "";
  return `<div class="sheet-bg" data-a="closecart"></div><div class="sheet">
  <div class="row"><h3 style="margin:0">Your cart</h3><button data-a="closecart">✕</button></div>
  <div class="card" style="margin-top:10px;padding:2px 14px">${lines.map(({ m, i }) => `<div class="cl"><div><div class="nm"><span class="vd" style="color:${m.v === false ? "#e03131" : "#1ba672"}"></span>${esc(m.n)}</div><div class="mu">₹${priceOf(m)} each${m.a === false ? ' · <b style="color:#e03131">Sold out, please remove</b>' : ""}</div></div>
    <span class="stp"><button data-d="-1" data-i="${i}">−</button><span>${qtyOf(i)}</span><button data-d="1" data-i="${i}">+</button></span><b>₹${priceOf(m) * qtyOf(i)}</b></div>`).join("")}</div>
  ${T ? "" : `<div class="tabs"><button class="${mode === "dinein" ? "on" : ""}" data-a="mode" data-m="dinein">🍽️ Dine-in</button><button class="${mode === "delivery" ? "on" : ""}" data-a="mode" data-m="delivery">🛵 Home delivery</button></div>`}
  <div class="card">${mode === "delivery"
    ? `<input id="name" placeholder="Your name" value="${esc(F.name)}"><input id="phone" type="tel" placeholder="Phone number (restaurant may call)" value="${esc(F.phone)}"><input id="addr" placeholder="Address / landmark" value="${esc(F.addr)}"><button data-a="loc" style="width:100%;margin-bottom:6px">📍 Use my current location</button><button data-a="map" style="width:100%;margin-bottom:6px">🗺️ Choose another place on map</button><div class="mu" style="margin-bottom:8px">${geoMsg()}</div>`
    : `${T ? `<div class="row" style="margin-bottom:8px"><b>🍽️ Table ${esc(T)}</b><span class="mu">set from the QR code</span></div>` : `<input id="table" placeholder="Table number" value="${esc(F.table)}">`}<input id="phone" type="tel" placeholder="Your mobile number" value="${esc(F.phone)}">`}
    <label>Payment</label><select id="pay"><option ${F.pay === "UPI" ? "selected" : ""}>UPI</option><option ${F.pay === "Cash" ? "selected" : ""}>Cash</option></select></div>
  ${L && L.avail ? `<div class="card"><label style="font-size:14px;color:var(--tx)"><input type="checkbox" id="rd" ${redeem ? "checked" : ""} style="width:auto;margin:0 8px 0 0"> 🎁 Claim free reward: ${esc(L.reward)}</label></div>` : ""}
  <div class="card bill"><div><span>Item total</span><span>₹${c.sub}</span></div>${mode === "delivery" ? `<div><span>Delivery fee</span><span>${c.fee ? "₹" + c.fee : "Free"}</span></div>` : ""}${c.pf ? `<div><span>Platform fee</span><span>₹${c.pf}</span></div>` : ""}<div class="t"><span>To pay</span><span>₹${c.total}</span></div>${hint ? `<div class="mu" style="display:block">${hint}</div>` : ""}</div>
  ${mode === "delivery" && PS.slabFarFee > 0 && R.lat != null ? `<div class="mu" style="margin-bottom:8px">Delivery fee: ₹${PS.slabNearFee} up to ${PS.slabNearKm} km, ₹${PS.slabFarFee} beyond.</div>` : ""}
  <div class="err" id="err"></div>
  ${user ? `<button class="big" data-a="place">Place order · ₹${c.total}</button>` : loginHTML()}</div>`;
}
function draw() {
  if (!R) return;
  if (R.active === false) { app.innerHTML = `<div class="hero"><h1>${esc(R.name)}</h1></div><div class="card">This restaurant is not taking orders right now.</div>`; return; }
  const c = calc(), L = loy(), my = mine.filter(o => o.rid === rid), openN = my.filter(isOpen).length;
  if (cartOpen && !c.q) cartOpen = false;
  document.body.style.overflow = cartOpen ? "hidden" : "";
  const first = user ? (user.displayName || "").split(" ")[0] || (user.phoneNumber ? "+91 " + user.phoneNumber.slice(-10) : "Account") : "";
  const scrolled = document.querySelector(".sheet")?.scrollTop || 0;
  app.innerHTML = `<div class="hero"><div class="row">${P.get("m") === "delivery" ? `<a class="ghost" style="text-decoration:none;display:inline-grid;place-items:center;padding:0 12px;border-radius:10px" href="delivery.html">‹ Restaurants</a>` : `<span class="hs">Welcome to</span>`}${user ? `<button class="ghost" data-a="lo">${esc(first)} · Logout</button>` : `<button class="ghost" data-a="g">Login</button>`}</div><h1>${esc(R.name)}</h1>${T ? `<div class="hd">🍽️ Table ${esc(T)}</div>` : ""}<div class="hd">⏱ ${(R.prep || 20) + (R.dtime || 15)}-${(R.prep || 20) + (R.dtime || 15) + 10} mins${R.fee === 0 && !(PS.slabFarFee > 0) ? " · Free delivery" : R.free ? " · Free delivery above ₹" + R.free : ""}</div>${R.desc ? `<div class="hd">${esc(R.desc)}</div>` : ""}</div>
  <div class="tabs"><button class="${view === "menu" ? "on" : ""}" data-a="view" data-v="menu">Menu</button><button class="${view === "orders" ? "on" : ""}" data-a="view" data-v="orders">My orders${openN ? ` (${openN})` : ""}</button></div>
  ${view === "menu" ? (!user && loginMsg ? `<div class="err">${esc(loginMsg)}</div>` : "") + menuHTML(L) : !user ? loginHTML() : (ordersErr ? `<div class="card err">Could not load your orders (${esc(ordersErr)}).</div>` : ordersHTML(L, my))}
  ${c.q && view === "menu" ? `<div class="cartbar" data-a="opencart"><span><b>${c.q} item${c.q > 1 ? "s" : ""}</b> · ₹${c.sub}</span><b>View cart ›</b></div>` : ""}
  ${cartOpen ? sheetHTML(c, L) : ""}`;
  const sheet = document.querySelector(".sheet");
  if (sheet && scrolled) { sheet.style.animation = "none"; sheet.scrollTop = scrolled; }
}
app.addEventListener("click", e => {
  const t = e.target.closest("[data-a],[data-i]"); if (!t) return;
  if (t.dataset.i !== undefined) {
    keep(); const i = +t.dataset.i; cart[keyOf(i)] = Math.max(0, qtyOf(i) + +t.dataset.d); SV("cart-" + rid, cart);
    oid ? 0 : draw(); return;
  }
  const a = t.dataset.a;
  if (a === "g") gLogin();
  else if (a === "sendotp") doSend();
  else if (a === "verify") doVerify();
  else if (a === "chg") { loginStep = 0; loginMsg = ""; redraw(); }
  else if (a === "lo") signOut(auth);
  else if (a === "view") { view = t.dataset.v; draw(); }
  else if (a === "veg") { vf = vf === t.dataset.v ? "" : t.dataset.v; draw(); }
  else if (a === "opencart") { cartOpen = true; draw(); }
  else if (a === "closecart") { keep(); cartOpen = false; draw(); }
  else if (a === "mode") { keep(); mode = t.dataset.m; draw(); }
  else if (a === "loc") setLocation(true);
  else if (a === "map") setLocation(false);
  else if (a === "place") place();
  else if (a === "cx") {
    const why = prompt("Why are you cancelling? (optional)");
    if (why !== null) updateDoc(doc(db, "orders", oid), { status: "cancelled", cancelReason: why.trim().slice(0, 150), cancelBy: "customer" }).catch(e => alert("Could not cancel (" + (e.code || e.message) + ")."));
  }
});
app.addEventListener("input", e => { if (e.target.id === "q") { q = e.target.value; const d = $("dishes"); if (d) d.innerHTML = dishesHTML(); } });

async function setLocation(useGps) {
  keep();
  const centre = R.lat != null ? { lat: R.lat, lng: R.lng } : null;
  const p = await chooseLocation({ useGps, start: F.lat ? { lat: F.lat, lng: F.lng } : null, centre, limitKm: centre ? (R.radius || 0) : 0 });
  if (p) { keep(); F.lat = p.lat; F.lng = p.lng; F.latT = 0; draw(); }
}
async function place() {
  keep();
  const c = calc(), L = loy(), err = $("err");
  if (!user) { err.textContent = "Please login first."; return; }
  if (R.open === false) { err.textContent = "Sorry, the restaurant is closed right now."; return; }
  const soldOut = (R.menu || []).find((m, i) => qtyOf(i) && m.a === false);
  if (soldOut) { err.textContent = soldOut.n + " is sold out. Please remove it from your cart."; return; }
  if (mine.filter(o => o.rid === rid && isOpen(o)).length >= 2) { err.textContent = "You already have 2 open orders here. Wait until they are completed."; return; }
  if (mode === "dinein" && !(F.table || "").trim()) { err.textContent = "Please enter your table number."; return; }
  if (mode === "dinein" && (F.phone || "").replace(/\D/g, "").length < 10) { err.textContent = "Please enter your 10-digit mobile number."; return; }
  if (mode === "delivery" && (!F.name?.trim() || (F.phone || "").replace(/\D/g, "").length < 10 || !F.addr?.trim())) { err.textContent = "Please fill name, 10-digit phone and address."; return; }
  if (mode === "delivery" && !F.lat) { err.textContent = "Please set and confirm the delivery location first."; await setLocation(true); return; }
  let orderLoc = mode === "delivery" ? { lat: F.lat, lng: F.lng } : null;
  const need = R.lat != null ? (mode === "delivery" ? (R.radius || 0) : (R.dineKm || 0)) : 0;
  if (need > 0 && mode === "dinein") {
    err.textContent = "Checking your location…";
    try { orderLoc = await getLoc(); } catch (e) { err.textContent = "Please turn on Location. We check that you are inside our service area."; if (await locationHelp() === "retry") place(); return; }
    const d = km(R.lat, R.lng, orderLoc.lat, orderLoc.lng);
    if (d > need) { err.textContent = mode === "delivery" ? `Sorry, you are ${d.toFixed(1)} km away. We deliver only within ${need} km.` : `Dine-in orders can be placed only from inside the restaurant (you are ${d.toFixed(1)} km away).`; return; }
    err.textContent = "";
  }
  if (need > 0 && mode === "delivery") {
    const d = km(R.lat, R.lng, F.lat, F.lng);
    if (d > need) { err.textContent = `This delivery point is ${d.toFixed(1)} km away. We deliver only within ${need} km.`; return; }
  }
  const items = R.menu.map((m, i) => ({ n: m.n, p: priceOf(m), rp: m.p, q: qtyOf(i) })).filter(x => x.q);
  const useReward = !!(redeem && L && L.avail);
  const btn = document.querySelector('[data-a="place"]'); btn.disabled = true; btn.textContent = "Sending…";
  try {
    const ref = doc(collection(db, "orders")), code = String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));
    const bt = writeBatch(db);
    bt.set(ref, {
      uid: user.uid, cname: user.displayName || F.name || user.phoneNumber || "", rid, rname: R.name, rphone: R.wa || "", mode, items, sub: c.sub, fee: c.fee, pf: c.pf, total: c.total,
      name: F.name || "", phone: F.phone || "", addr: F.addr || "", table: F.table || "", pay: F.pay,
      upi: R.upi || "", paid: false, estMin: (R.prep || 20) + (mode === "delivery" ? (R.dtime || 15) : 0), loc: orderLoc, redeem: useReward, reward: useReward ? L.reward : "", visits: L ? L.cnt : 0, status: "pending", day: dayStr(), month: dayStr().slice(0, 7), createdAt: serverTimestamp(), ...(c.freeDel ? { freeDel: true, delOff: c.delOff } : {}) });
    if (c.freeDel) bt.set(doc(db, "users", user.uid), { freeUsed: freeUsed + 1, lastFreeOrder: ref.id });
    if (mode === "delivery") bt.set(doc(db, "orderCodes", ref.id), { uid: user.uid, code });   // delivery OTP, readable only by this customer
    await bt.commit(); const d = ref;
    cart = {}; SV("cart-" + rid, {}); redeem = false; F.lat = F.lng = undefined; document.body.style.overflow = "";
    location.href = "?o=" + d.id;
  } catch (e) { console.error(e); err.textContent = `Could not send order (${e.code || e.message}).`; btn.disabled = false; btn.textContent = "Place order"; }
}
function track() {
  if (unTrack) { unTrack(); unTrack = null; }
  if (etaTimer) { clearInterval(etaTimer); etaTimer = null; }
  stopMap();
  if (!authReady) return;
  if (!user) { app.innerHTML = `<div class="hero"><h1>Order tracking</h1></div>` + loginHTML(); return; }
  unTrack = onSnapshot(doc(db, "orders", oid), async s => {
    if (!s.exists()) { app.textContent = "Order not found."; return; }
    const o = s.data();
    let otp = "";
    if (o.mode === "delivery" && isOpen(o)) { try { const cs = await getDoc(doc(db, "orderCodes", oid)); if (cs.exists()) otp = cs.data().code; } catch (e) {} }
    const steps = FLOW[kind(o)].map(k => LABEL[k]), si = sidx(o), ph = String(o.rphone || "").replace(/\D/g, ""), bp = o.boy ? String(o.boy.ph || "").replace(/\D/g, "").slice(-10) : "";
    app.innerHTML = `<div class="hero"><div class="hs">Order #${esc(oid.slice(0, 6).toUpperCase())}</div><h1>${esc(o.rname)}</h1><div class="hd">${esc(stepName(o))} · ₹${o.total}</div></div>
    <div id="eta">${etaHTML(o)}</div>
    ${payHTML(o)}
    ${o.redeem ? `<div class="banner">🎁 Free reward applied: ${esc(o.reward)}</div>` : ""}
    ${otp ? `<div class="card" style="text-align:center"><div class="mu">Delivery OTP</div><div style="font-size:36px;font-weight:900;letter-spacing:10px;margin:4px 0">${esc(otp)}</div><div class="mu">Tell this OTP to the delivery partner only when you receive your order.</div></div>` : ""}
    ${sOf(o) === "cancelled" ? `<div class="card err">❌ This order was cancelled.${o.cancelReason ? " Reason: " + esc(o.cancelReason) : ""}${o.paid ? ` Contact the restaurant for your ₹${o.total} refund.` : ""}</div>` : `<div class="card">${steps.map((t, i) => `<div class="step ${i <= si ? "done" : ""}"><span class="dot">${i <= si ? "✓" : ""}</span><span style="font-weight:${i === si ? 700 : 400}">${t}</span></div>`).join("")}</div>`}
    ${sOf(o) === "out_for_delivery" && o.mode === "delivery" ? `<div class="card"><b><span class="pulse"></span>Live tracking</b><div id="map" style="height:260px;border-radius:12px;margin-top:8px"></div><div class="mu" id="gt">Waiting for the delivery partner location…</div></div>` : ""}
    ${o.boy ? `<div class="card row"><span>🛵 <b>${esc(o.boy.n)}</b> (delivery partner)</span>${bp ? `<a class="btn" href="tel:+91${bp}">📞 Call</a>` : ""}</div>` : ""}
    <div class="card mu">${o.items.map(x => `${x.q} × ${esc(x.n)}`).join(", ")}</div>
    ${ph ? `<a class="btn" href="tel:+${ph}">📞 Call restaurant</a> ` : ""}
    ${sOf(o) === "pending" ? `<button data-a="cx">Cancel order</button><div class="mu" style="margin-top:6px">You can cancel free until the restaurant accepts.${o.paid ? " Your UPI payment will be refunded in full." : ""}</div>` : sOf(o) === "out_for_delivery" ? `<div class="mu" style="margin-top:8px">Your food is on the way. It cannot be cancelled or refunded now.</div>` : `<div class="mu" style="margin-top:8px">The restaurant has accepted your order. To cancel, please call the restaurant; a refund is at their discretion.</div>${ph ? `<a class="btn" style="display:inline-block;margin-top:6px" href="tel:+${ph}">📞 Call restaurant</a>` : ""}`}
    <p><a href="?r=${esc(o.rid)}">‹ Back to menu</a></p><p class="mu">This page updates live.</p>`;
    if (sOf(o) === "out_for_delivery" && o.mode === "delivery") showMap(o); else stopMap();
    etaTimer = setInterval(() => { const e = $("eta"); if (e) e.innerHTML = etaHTML(o); }, 30000);
    if (isFinal(o)) splash(o.mode === "delivery" ? "Thank you for ordering from" : "Thank you for visiting our restaurant", o.rname, "ty-" + oid);
  }, () => { app.textContent = "Cannot open this order. Login with the same Google account you used to order."; });
}

function loadLeaflet() {
  if (window.L) return Promise.resolve();
  return new Promise((res, rej) => {
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css"; document.head.appendChild(l);
    const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s);
  });
}
function stopMap() {
  if (unGps) { unGps(); unGps = null; }
  try { if (map) map.remove(); } catch (e) {}
  map = bm = dm = null;
}
async function showMap(o) {
  const box = $("map"); if (!box) return;
  try { await loadLeaflet(); } catch (e) { box.textContent = "Map could not load."; return; }
  stopMap();
  map = L.map(box).setView(o.loc ? [o.loc.lat, o.loc.lng] : [18.664, 77.888], 14);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
  if (o.loc) dm = L.marker([o.loc.lat, o.loc.lng], { icon: L.divIcon({ html: "📍", className: "mk", iconSize: [30, 30] }) }).addTo(map);
  unGps = onSnapshot(doc(db, "tracking", oid), s => {
    if (!s.exists() || !map) return;
    const d = s.data(), ll = [d.lat, d.lng];
    if (!bm) bm = L.marker(ll, { icon: L.divIcon({ html: "🛵", className: "mk", iconSize: [34, 34] }) }).addTo(map); else bm.setLatLng(ll);
    const pts = [ll]; if (dm) pts.push(dm.getLatLng());
    map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 });
    const t = $("gt"); if (t && d.ts) t.textContent = "Last updated " + new Date(d.ts.seconds * 1000).toLocaleTimeString("en-IN");
  }, () => {});
}

function etaHTML(o) {
  const s = sOf(o);
  if (s === "cancelled") return "";
  if (isFinal(o)) return `<div class="card" style="text-align:center"><div style="font-size:36px">🙏</div><b>${o.mode === "delivery" ? "Thank you for ordering from" : "Thank you for visiting our restaurant,"} ${esc(o.rname)}!</b><div class="mu" style="margin-top:4px">We hope to see you again soon.</div></div>`;
  if (s === "pending") return `<div class="banner">⏳ Waiting for the restaurant to accept.${o.estMin ? ` Usually ready in about ${o.estMin} min.` : ""}</div>`;
  if (o.etaAt) {
    const left = Math.round((o.etaAt - Date.now()) / 60000), t = new Date(o.etaAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
    return `<div class="banner">⏱ ${left > 0 ? `Estimated ${o.mode === "delivery" ? "delivery" : "ready"} by ${t} · about ${left} min` : "Taking a little longer than expected. Thank you for your patience."}</div>`;
  }
  return "";
}

const km = (a, b, c2, d) => { const p = Math.PI / 180, x = Math.sin((c2 - a) * p / 2) ** 2 + Math.cos(a * p) * Math.cos(c2 * p) * Math.sin((d - b) * p / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
function getLoc() {
  if (F.lat && F.latT && Date.now() - F.latT < 300000) return Promise.resolve({ lat: F.lat, lng: F.lng });
  return new Promise((res, rej) => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition(p => { F.lat = p.coords.latitude; F.lng = p.coords.longitude; F.latT = Date.now(); res({ lat: F.lat, lng: F.lng }); }, rej, { enableHighAccuracy: true, timeout: 15000 })
    : rej(new Error("no geolocation")));
}
function geoMsg() {
  const lim = R.lat != null && R.radius > 0 ? R.radius : 0;
  if (!F.lat) return lim ? `Select the delivery point (required). We deliver within ${lim} km.` : "Select the delivery point (required).";
  if (!lim) return "✅ Location confirmed.";
  const d = km(R.lat, R.lng, F.lat, F.lng);
  return d <= lim ? `✅ Location confirmed: ${d.toFixed(1)} km away. Delivery is available.` : `❌ Delivery point is ${d.toFixed(1)} km away. We deliver only within ${lim} km.`;
}

function payHTML(o) {
  if (o.pay !== "UPI" || sOf(o) === "cancelled") return "";
  if (o.paid) return `<div class="banner">✅ Payment received. Thank you!</div>`;
  if (!o.upi) return `<div class="card mu">💳 Pay by UPI at the restaurant. The restaurant will confirm your payment.</div>`;
  const url = `upi://pay?pa=${encodeURIComponent(o.upi)}&pn=${encodeURIComponent(o.rname)}&am=${Number(o.total).toFixed(2)}&cu=INR&tn=${encodeURIComponent("Order " + oid.slice(0, 6).toUpperCase())}`;
  return `<div class="card"><b>💳 Pay ₹${o.total} by UPI</b><div class="mu" style="margin:4px 0 8px">Paid directly to ${esc(o.rname)}. UPI ID: <b>${esc(o.upi)}</b></div><a class="btn big" href="${esc(url)}">Pay ₹${o.total} with UPI app</a><div class="mu" style="margin-top:6px">After you pay, the restaurant confirms it here. If the button does not open an app, pay to the UPI ID above.</div></div>`;
}
