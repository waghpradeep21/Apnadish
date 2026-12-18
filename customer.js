import { db, auth, esc, FLOW, LABEL, kind, sOf, sidx, isFinal, isOpen, stepName, isGoogle, dayStr } from "./firebase.js";
import { onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, addDoc, updateDoc, collection, query, where, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = document.getElementById("app");
const P = new URLSearchParams(location.search), rid = P.get("r"), oid = P.get("o"), lock = P.get("m") === "delivery";
const LS = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const SV = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const $ = id => document.getElementById(id);
const on = (id, fn) => { const e = $(id); if (e) e.onclick = fn; };
let R = null, user = null, mine = [], cart = LS("cart-" + rid) || {}, mode = P.get("m") === "dinein" ? "dinein" : "delivery", vf = "all", redeem = false;
let F = Object.assign({ pay: "UPI" }, LS("form") || {});
let loginMsg = "", authReady = false, unMine = null, unTrack = null;

onAuthStateChanged(auth, u => {
  authReady = true;
  user = isGoogle(u) ? u : null;
  if (user && !F.name) F.name = user.displayName || "";
  watchMine();
  oid ? track() : draw();
});
if (!oid) init();

async function init() {
  if (!rid) { app.textContent = "Open your restaurant link, e.g. ?r=dawath"; return; }
  try {
    const s = await getDoc(doc(db, "restaurants", rid));
    if (!s.exists()) { app.textContent = "Restaurant not found."; return; }
    R = s.data(); draw();
  } catch (e) { app.textContent = "Could not load restaurant: " + (e.code || e.message); }
}
function watchMine() {
  if (unMine) { unMine(); unMine = null; }
  mine = [];
  if (!user) return;
  unMine = onSnapshot(query(collection(db, "orders"), where("uid", "==", user.uid)), s => {
    mine = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
    if (!oid && R) { keep(); draw(); }
  }, () => {});
}
// Loyalty: every Nth visit is free. Visits = completed orders (dine-in + delivery together). Claiming starts a new track.
function loy() {
  if (!R || !R.loyalty || !R.loyalty.every || R.loyalty.every < 2) return null;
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
  let q = 0, sub = 0;
  (R.menu || []).forEach((m, i) => { const c = cart[i] || 0; q += c; sub += c * m.p; });
  const fee = mode === "delivery" && q ? (R.free && sub >= R.free ? 0 : (R.fee || 0)) : 0;
  return { q, sub, fee, total: sub + fee };
}
function keep() {
  ["name", "phone", "addr", "table", "pay"].forEach(k => { const e = $(k); if (e) F[k] = e.value; });
  const rd = $("rd"); if (rd) redeem = rd.checked;
  SV("form", { name: F.name, phone: F.phone, addr: F.addr, pay: F.pay });
}
function loginHTML() {
  const l = R && R.loyalty && R.loyalty.every >= 2 ? `<div class="mu">Every ${R.loyalty.every}th visit: ${esc(R.loyalty.reward || "free item")}</div>` : "";
  return `<div class="card"><b>Login to order</b>${l}<button class="big" id="g" style="margin-top:8px">Continue with Google</button><div class="err">${esc(loginMsg)}</div></div>`;
}
async function gLogin() {
  loginMsg = "";
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { loginMsg = "Login failed (" + (e.code || "error") + ") on domain: " + location.hostname + ". " + (e.message || ""); oid ? track() : draw(); }
}
function loyHTML(L) {
  const dots = Array.from({ length: L.N }, (_, i) => i < L.N - 1
    ? `<span class="dot ${i < L.cnt ? "on" : ""}">${i < L.cnt ? "✓" : ""}</span>`
    : `<span class="dot ${L.avail || L.claimed ? "on" : ""}">🎁</span>`).join("");
  const msg = L.avail ? `<b>🎁 Your next order is FREE: ${esc(L.reward)}!</b>`
    : L.claimed ? `Free reward claimed on your current order. A new track starts after it is completed.`
    : `${L.N - 1 - L.cnt} more visit(s), then visit #${L.N} gets: ${esc(L.reward)}`;
  return `<div class="card"><b>🎁 My loyalty here</b><div class="stamps">${dots}</div><div class="mu">Total visits: <b>${L.total}</b> (dine-in + delivery)</div><div style="margin-top:4px">${msg}</div>${L.avail ? `<label style="margin-top:8px"><input type="checkbox" id="rd" ${redeem ? "checked" : ""} style="width:auto"> Claim free reward on this order</label>` : ""}</div>`;
}
function wireLogin() { on("g", gLogin); on("lo", () => signOut(auth)); }

function draw() {
  if (!R) return;
  if (!authReady) { app.innerHTML = `<h1>${esc(R.name)}</h1><div class="mu">Loading…</div>`; return; }
  if (R.active === false) { app.innerHTML = `<h1>${esc(R.name)}</h1><div class="card">This restaurant is not taking orders right now.</div>`; return; }
  if (!user) { app.innerHTML = `<h1>${esc(R.name)}</h1><div class="mu">Login to see the menu and order.</div>` + loginHTML(); wireLogin(); return; }
  const c = calc(), L = loy(), my = mine.filter(o => o.rid === rid).slice(0, 5);
  const items = (R.menu || []).map((m, i) => ({ m, i })).filter(x => vf === "all" || (vf === "veg" ? x.m.v !== false : x.m.v === false));
  app.innerHTML = `<h1>${esc(R.name)}</h1>
  ${R.desc ? `<div class="card">${esc(R.desc).replace(/\n/g, "<br>")}</div>` : ""}
  ${(R.offers || []).length ? `<div class="card" style="border-color:var(--ac)"><b>🎉 Offers</b>${R.offers.map(x => `<div>• ${esc(x)}</div>`).join("")}</div>` : ""}
  <div class="row mu"><span>👤 ${esc(user.displayName || user.email || "")}</span><button id="lo">Logout</button></div>
  ${L ? loyHTML(L) : ""}
  ${lock ? "" : `<div class="tabs"><button class="${mode === "dinein" ? "on" : ""}" data-m="dinein">Dine-in</button><button class="${mode === "delivery" ? "on" : ""}" data-m="delivery">Home delivery</button></div>`}
  <div class="card">${mode === "delivery"
    ? `<input id="name" placeholder="Your name" value="${esc(F.name)}"><input id="phone" type="tel" placeholder="Phone number (restaurant may call to confirm)" value="${esc(F.phone)}"><input id="addr" placeholder="Address / landmark" value="${esc(F.addr)}"><div class="mu">Delivery ₹${R.fee || 0}${R.free ? ` (free above ₹${R.free})` : ""}</div>`
    : `<input id="table" placeholder="Table number" value="${esc(F.table)}">`}
    <select id="pay"><option ${F.pay === "UPI" ? "selected" : ""}>UPI</option><option ${F.pay === "Cash" ? "selected" : ""}>Cash</option></select></div>
  <div class="tabs"><button class="${vf === "all" ? "on" : ""}" data-v="all">All</button><button class="${vf === "veg" ? "on" : ""}" data-v="veg">🟢 Veg</button><button class="${vf === "non" ? "on" : ""}" data-v="non">🔴 Non-veg</button></div>
  ${items.map(({ m, i }) => `<div class="card row"><div><b><span class="vd" style="color:${m.v === false ? "#e03131" : "#2b8a3e"}"></span>${esc(m.n)}</b><div class="mu">${esc(m.d || "")}</div><b>₹${m.p}</b></div>
    <div class="row">${cart[i] ? `<button data-d="-1" data-i="${i}">−</button><b>${cart[i]}</b>` : ""}<button data-d="1" data-i="${i}">${cart[i] ? "+" : "Add"}</button></div></div>`).join("") || `<div class="mu">No items in this filter.</div>`}
  ${my.length ? `<h3>My orders</h3>${my.map(o => `<a class="card row" style="text-decoration:none;color:inherit" href="?o=${o.id}"><span><b>#${o.id.slice(0, 6).toUpperCase()}</b> · ₹${o.total}<div class="mu">${stepName(o)}${o.boy ? " · 🛵 " + esc(o.boy.n) : ""}</div></span><span class="mu">Track ›</span></a>`).join("")}` : ""}
  <div class="err" id="err"></div>
  <div class="bar"><button class="big" id="place" ${c.q ? "" : "disabled"}>${c.q ? `Place order · ₹${c.total}` : "Add items to order"}</button></div>`;
  app.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { keep(); mode = b.dataset.m; draw(); });
  app.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { keep(); vf = b.dataset.v; draw(); });
  app.querySelectorAll("[data-i]").forEach(b => b.onclick = () => {
    keep(); const i = +b.dataset.i; cart[i] = Math.max(0, (cart[i] || 0) + +b.dataset.d); SV("cart-" + rid, cart); draw();
  });
  on("place", place); wireLogin();
}
async function place() {
  keep();
  const c = calc(), L = loy(), err = $("err");
  if (!user) { err.textContent = "Please login first."; return; }
  if (mine.filter(o => o.rid === rid && isOpen(o)).length >= 2) { err.textContent = "You already have 2 open orders here. Wait until they are completed."; return; }
  if (mode === "delivery" && (!F.name?.trim() || (F.phone || "").replace(/\D/g, "").length < 10 || !F.addr?.trim())) { err.textContent = "Please fill name, 10-digit phone and address."; return; }
  const items = R.menu.map((m, i) => ({ n: m.n, p: m.p, q: cart[i] || 0 })).filter(x => x.q);
  const useReward = !!(redeem && L && L.avail);
  const btn = $("place"); btn.disabled = true; btn.textContent = "Sending…";
  try {
    const d = await addDoc(collection(db, "orders"), {
      uid: user.uid, cname: user.displayName || "", rid, rname: R.name, rphone: R.wa || "", mode, items, sub: c.sub, fee: c.fee, total: c.total,
      name: F.name || "", phone: F.phone || "", addr: F.addr || "", table: F.table || "", pay: F.pay,
      redeem: useReward, reward: useReward ? L.reward : "", visits: L ? L.cnt : 0, status: "pending", day: dayStr(), month: dayStr().slice(0, 7), createdAt: serverTimestamp() });
    cart = {}; SV("cart-" + rid, {}); redeem = false;
    location.href = "?o=" + d.id;
  } catch (e) { err.textContent = "Could not send order. Try again."; btn.disabled = false; btn.textContent = "Place order"; }
}
function track() {
  if (unTrack) { unTrack(); unTrack = null; }
  if (!authReady) return;
  if (!user) { app.innerHTML = `<h1>Order tracking</h1>` + loginHTML(); wireLogin(); return; }
  unTrack = onSnapshot(doc(db, "orders", oid), s => {
    if (!s.exists()) { app.textContent = "Order not found."; return; }
    const o = s.data(), steps = FLOW[kind(o)].map(k => LABEL[k]), si = sidx(o), ph = String(o.rphone || "").replace(/\D/g, ""), bp = o.boy ? String(o.boy.ph || "").replace(/\D/g, "").slice(-10) : "";
    app.innerHTML = `<h1>${esc(o.rname)}</h1><div class="mu">Order #${esc(oid.slice(0, 6).toUpperCase())} · ₹${o.total}</div>
    ${o.redeem ? `<div class="card">🎁 Free reward applied: <b>${esc(o.reward)}</b></div>` : ""}
    ${sOf(o) === "cancelled" ? `<div class="card err">❌ This order was cancelled.</div>` : `<div class="card">${steps.map((t, i) => `<div class="step ${i <= si ? "done" : ""}"><span class="dot">${i <= si ? "✓" : ""}</span><span style="font-weight:${i === si ? 700 : 400}">${t}</span></div>`).join("")}</div>`}
    ${o.boy ? `<div class="card row"><span>🛵 <b>${esc(o.boy.n)}</b> (delivery)</span>${bp ? `<a class="btn" href="tel:+91${bp}">📞 Call</a>` : ""}</div>` : ""}
    <div class="card mu">${o.items.map(x => `${x.q} × ${esc(x.n)}`).join(", ")}</div>
    ${ph ? `<a class="btn" href="tel:+${ph}">📞 Call restaurant</a>` : ""}
    ${["pending", "confirmed"].includes(sOf(o)) ? `<button id="cx">Cancel order</button>` : `<div class="mu">Cancel is available only before the kitchen starts preparing.</div>`}
    <p><a href="?r=${esc(o.rid)}">‹ Back to menu</a></p><p class="mu">This page updates live.</p>`;
    on("cx", () => { if (confirm("Cancel this order?")) updateDoc(doc(db, "orders", oid), { status: "cancelled" }); });
  }, () => { app.textContent = "Cannot open this order. Login with the same Google account you used to order."; });
}
