import { db, auth, esc, STEPS } from "./firebase.js";
import { onAuthStateChanged, RecaptchaVerifier, signInWithPhoneNumber, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, addDoc, collection, query, where, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = document.getElementById("app");
const P = new URLSearchParams(location.search), rid = P.get("r"), oid = P.get("o");
const LS = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const SV = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const $ = id => document.getElementById(id);
const on = (id, fn) => { const e = $(id); if (e) e.onclick = fn; };
const kind = o => (o.mode === "delivery" ? "delivery" : "dinein");
let R = null, user = null, mine = [], cart = LS("cart-" + rid) || {}, mode = "delivery", redeem = false;
let F = Object.assign({ pay: "UPI" }, LS("form") || {});
let loginStep = 0, loginMsg = "", rv = null, cr = null, unMine = null, unTrack = null;
let authReady = false;

onAuthStateChanged(auth, u => {
  authReady = true;
  user = u && u.phoneNumber ? u : null;
  if (user) { loginStep = 0; loginMsg = ""; if (!F.phone) F.phone = user.phoneNumber.slice(-10); }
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
    mine = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    if (!oid && R) { keep(); draw(); }
  }, () => {});
}
function loy() {
  if (!R || !R.loyalty || !R.loyalty.every) return null;
  const N = R.loyalty.every; let done = 0, used = 0;
  mine.filter(o => o.rid === rid).forEach(o => {
    if (o.status === STEPS[kind(o)].length - 1) done++;
    if (o.redeem) used++;
  });
  return { N, done, avail: Math.max(0, Math.floor(done / N) - used), stamp: done % N, reward: R.loyalty.reward || "Free item" };
}
function calc() {
  let q = 0, sub = 0;
  (R.menu || []).forEach((m, i) => { const c = cart[i] || 0; q += c; sub += c * m.p; });
  const fee = mode === "delivery" && q ? (R.free && sub >= R.free ? 0 : (R.fee || 0)) : 0;
  return { q, sub, fee, total: sub + fee };
}
function keep() {
  ["name", "phone", "addr", "table", "pay"].forEach(k => { const e = $(k); if (e) F[k] = e.value; });
  const lp = $("lp"); if (lp) F.lp = lp.value;
  const rd = $("rd"); if (rd) redeem = rd.checked;
  SV("form", { name: F.name, phone: F.phone, addr: F.addr, pay: F.pay });
}
function loginHTML() {
  const l = R && R.loyalty && R.loyalty.every ? `<div class="mu">Every ${R.loyalty.every} completed visits: ${esc(R.loyalty.reward || "free item")}</div>` : "";
  return `<div class="card"><b>Login with mobile number</b>${l}` + (loginStep === 0
    ? `<input id="lp" type="tel" placeholder="10-digit mobile number" value="${esc(F.lp || "")}"><button class="big" id="sendotp">Send OTP</button>`
    : `<input id="otp" type="tel" placeholder="Enter OTP"><button class="big" id="verify">Verify</button>`) + `<div class="err">${esc(loginMsg)}</div></div>`;
}
function loyHTML(L) {
  const dots = L.N <= 10 ? `<div class="stamps">${Array.from({ length: L.N }, (_, i) => `<span class="dot ${i < L.stamp ? "on" : ""}">${i < L.stamp ? "✓" : ""}</span>`).join("")}</div>` : "";
  return `<div class="card"><b>🎁 Loyalty</b>${dots}<div class="mu">Completed visits: <b>${L.done}</b>. ${L.avail
    ? `<b>Free offer unlocked: ${esc(L.reward)}</b>`
    : `${L.N - L.stamp} more visit(s) to get: ${esc(L.reward)}`}</div>${L.avail ? `<label style="margin-top:8px"><input type="checkbox" id="rd" ${redeem ? "checked" : ""} style="width:auto"> Use my free reward on this order</label>` : ""}</div>`;
}
function wireLogin() {
  on("sendotp", sendOtp); on("verify", verify); on("lo", () => signOut(auth));
}
async function sendOtp() {
  keep();
  const p = (F.lp || "").replace(/\D/g, "").slice(-10);
  if (p.length !== 10) { loginMsg = "Enter a 10-digit mobile number."; return redraw(); }
  loginMsg = "Sending OTP…"; redraw();
  try {
    if (!rv) rv = new RecaptchaVerifier(auth, "rc", { size: "invisible" });
    cr = await signInWithPhoneNumber(auth, "+91" + p, rv);
    loginStep = 1; loginMsg = "OTP sent to +91" + p;
  } catch (e) {
    loginMsg = "Could not send OTP (" + (e.code || "error") + ").";
    try { rv && rv.clear(); } catch (_) {} rv = null;
  }
  redraw();
}
async function verify() {
  try { await cr.confirm($("otp").value.trim()); }
  catch (e) { loginMsg = "Wrong OTP. Try again."; redraw(); }
}
function redraw() { oid ? track() : draw(); }

function draw() {
  if (!R) return;
  if (!authReady) { app.innerHTML = `<h1>${esc(R.name)}</h1><div class="mu">Loading…</div>`; return; }
  if (!user) { app.innerHTML = `<h1>${esc(R.name)}</h1><div class="mu">Login with your mobile number to see the menu and order.</div>` + loginHTML(); wireLogin(); return; }
  const c = calc(), L = loy(), my = mine.filter(o => o.rid === rid).slice(0, 5);
  app.innerHTML = `<h1>${esc(R.name)}</h1>
  ${R.desc ? `<div class="card">${esc(R.desc).replace(/\n/g, "<br>")}</div>` : ""}
  ${(R.offers || []).length ? `<div class="card" style="border-color:var(--ac)"><b>🎉 Offers</b>${R.offers.map(x => `<div>• ${esc(x)}</div>`).join("")}</div>` : ""}
  ${user ? `<div class="row mu"><span>📱 ${esc(user.phoneNumber)}</span><button id="lo">Logout</button></div>` : loginHTML()}
  ${L && user ? loyHTML(L) : ""}
  <div class="tabs"><button class="${mode === "dinein" ? "on" : ""}" data-m="dinein">Dine-in</button><button class="${mode === "delivery" ? "on" : ""}" data-m="delivery">Home delivery</button></div>
  <div class="card">${mode === "delivery"
    ? `<input id="name" placeholder="Your name" value="${esc(F.name)}"><input id="phone" type="tel" placeholder="Phone number" value="${esc(F.phone)}"><input id="addr" placeholder="Address / landmark" value="${esc(F.addr)}"><div class="mu">Delivery ₹${R.fee || 0}${R.free ? ` (free above ₹${R.free})` : ""}</div>`
    : `<input id="table" placeholder="Table number" value="${esc(F.table)}">`}
    <select id="pay"><option ${F.pay === "UPI" ? "selected" : ""}>UPI</option><option ${F.pay === "Cash" ? "selected" : ""}>Cash</option></select></div>
  ${(R.menu || []).map((m, i) => `<div class="card row"><div><b>${esc(m.n)}</b><div class="mu">${esc(m.d || "")}</div><b>₹${m.p}</b></div>
    <div class="row">${cart[i] ? `<button data-d="-1" data-i="${i}">−</button><b>${cart[i]}</b>` : ""}<button data-d="1" data-i="${i}">${cart[i] ? "+" : "Add"}</button></div></div>`).join("")}
  ${my.length ? `<h3>My orders</h3>${my.map(o => `<a class="card row" style="text-decoration:none;color:inherit" href="?o=${o.id}"><span><b>#${o.id.slice(0, 6).toUpperCase()}</b> · ₹${o.total}<div class="mu">${STEPS[kind(o)][o.status]}${o.boy ? " · 🛵 " + esc(o.boy.n) : ""}</div></span><span class="mu">Track ›</span></a>`).join("")}` : ""}
  <div class="err" id="err"></div>
  <div class="bar"><button class="big" id="place" ${c.q ? "" : "disabled"}>${c.q ? `Place order · ₹${c.total}` : "Add items to order"}</button></div>`;
  app.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { keep(); mode = b.dataset.m; draw(); });
  app.querySelectorAll("[data-i]").forEach(b => b.onclick = () => {
    keep(); const i = +b.dataset.i; cart[i] = Math.max(0, (cart[i] || 0) + +b.dataset.d); SV("cart-" + rid, cart); draw();
  });
  on("place", place); wireLogin();
}
async function place() {
  keep();
  const c = calc(), L = loy(), err = $("err");
  if (!user) { err.textContent = "Please login with your mobile number first."; return; }
  if (mode === "delivery" && (!F.name?.trim() || (F.phone || "").replace(/\D/g, "").length < 10 || !F.addr?.trim())) { err.textContent = "Please fill name, 10-digit phone and address."; return; }
  const items = R.menu.map((m, i) => ({ n: m.n, p: m.p, q: cart[i] || 0 })).filter(x => x.q);
  const useReward = !!(redeem && L && L.avail);
  const btn = $("place"); btn.disabled = true; btn.textContent = "Sending…";
  try {
    const d = await addDoc(collection(db, "orders"), {
      uid: user.uid, rid, rname: R.name, rphone: R.wa || "", mode, items, sub: c.sub, fee: c.fee, total: c.total,
      name: F.name || "", phone: F.phone || user.phoneNumber, addr: F.addr || "", table: F.table || "", pay: F.pay,
      redeem: useReward, reward: useReward ? L.reward : "", visits: L ? L.done : 0, status: 0, createdAt: serverTimestamp() });
    cart = {}; SV("cart-" + rid, {}); redeem = false;
    location.href = "?o=" + d.id;
  } catch (e) { err.textContent = "Could not send order. Try again."; btn.disabled = false; btn.textContent = "Place order"; }
}
function track() {
  if (unTrack) { unTrack(); unTrack = null; }
  if (!user) { app.innerHTML = `<h1>Order tracking</h1>` + loginHTML(); wireLogin(); return; }
  unTrack = onSnapshot(doc(db, "orders", oid), s => {
    if (!s.exists()) { app.textContent = "Order not found."; return; }
    const o = s.data(), steps = STEPS[kind(o)], ph = String(o.rphone || "").replace(/\D/g, ""), bp = o.boy ? String(o.boy.ph || "").replace(/\D/g, "").slice(-10) : "";
    app.innerHTML = `<h1>${esc(o.rname)}</h1><div class="mu">Order #${esc(oid.slice(0, 6).toUpperCase())} · ₹${o.total}</div>
    ${o.redeem ? `<div class="card">🎁 Free reward applied: <b>${esc(o.reward)}</b></div>` : ""}
    <div class="card">${steps.map((t, i) => `<div class="step ${i <= o.status ? "done" : ""}"><span class="dot">${i <= o.status ? "✓" : ""}</span><span style="font-weight:${i === o.status ? 700 : 400}">${t}</span></div>`).join("")}</div>
    ${o.boy ? `<div class="card row"><span>🛵 <b>${esc(o.boy.n)}</b> (delivery)</span>${bp ? `<a class="btn" href="tel:+91${bp}">📞 Call</a>` : ""}</div>` : ""}
    <div class="card mu">${o.items.map(x => `${x.q} × ${esc(x.n)}`).join(", ")}</div>
    ${ph ? `<a class="btn" href="tel:+${ph}">📞 Call restaurant</a>` : ""}
    <p><a href="?r=${esc(o.rid)}">‹ Back to menu</a></p>
    <p class="mu">This page updates live.</p>`;
  }, () => { app.textContent = "Cannot open this order. Login with the same mobile number you used to order."; });
}
