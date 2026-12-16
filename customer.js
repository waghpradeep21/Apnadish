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
  const s = await getDoc(doc(db, "restaurants", rid));
  if (!s.exists()) { app.textContent = "Restaurant not found."; return; }
  R = s.data(); draw();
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
    <div class="row">${cart[i] ? `<button data-d="-1" data-i="${i}">−</button><b>${cart[i]}</b>` : ""}<button data-d="1" data-i="${i}">${cart[i] ? "+" : "Add"}</button></div></div>`).
