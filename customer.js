import { db, esc, STEPS } from "./firebase.js";
import { doc, getDoc, addDoc, collection, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const app = document.getElementById("app");
const P = new URLSearchParams(location.search), rid = P.get("r"), oid = P.get("o");
let R, cart = {}, mode = "delivery", F = { pay: "UPI" };

if (oid) track(); else init();

async function init() {
  if (!rid) { app.textContent = "Open your restaurant link, e.g. ?r=dawath"; return; }
  const s = await getDoc(doc(db, "restaurants", rid));
  if (!s.exists()) { app.textContent = "Restaurant not found."; return; }
  R = s.data(); draw();
}
function calc() {
  let q = 0, sub = 0;
  (R.menu || []).forEach((m, i) => { const c = cart[i] || 0; q += c; sub += c * m.p; });
  const fee = mode === "delivery" && q ? (R.free && sub >= R.free ? 0 : (R.fee || 0)) : 0;
  return { q, sub, fee, total: sub + fee };
}
function draw() {
  const c = calc();
  app.innerHTML = `<h1>${esc(R.name)}</h1>
  <div class="tabs"><button class="${mode==="dinein"?"on":""}" data-m="dinein">Dine-in</button><button class="${mode==="delivery"?"on":""}" data-m="delivery">Home delivery</button></div>
  <div class="card">${mode==="delivery"
    ? `<input id="name" placeholder="Your name" value="${esc(F.name)}"><input id="phone" type="tel" placeholder="Phone number" value="${esc(F.phone)}"><input id="addr" placeholder="Address / landmark" value="${esc(F.addr)}"><div class="mu">Delivery ₹${R.fee||0}${R.free?` (free above ₹${R.free})`:""}</div>`
    : `<input id="table" placeholder="Table number" value="${esc(F.table)}">`}
    <select id="pay"><option ${F.pay==="UPI"?"selected":""}>UPI</option><option ${F.pay==="Cash"?"selected":""}>Cash</option></select></div>
  ${(R.menu||[]).map((m,i)=>`<div class="card row"><div><b>${esc(m.n)}</b><div class="mu">${esc(m.d||"")}</div><b>₹${m.p}</b></div>
    <div class="row">${cart[i]?`<button data-d="-1" data-i="${i}">−</button><b>${cart[i]}</b>`:""}<button data-d="1" data-i="${i}">${cart[i]?"+":"Add"}</button></div></div>`).join("")}
  <div class="err" id="err"></div>
  <div class="bar"><button class="big" id="place" ${c.q?"":"disabled"}>${c.q?`Place order · ₹${c.total}`:"Add items to order"}</button></div>`;
  app.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { keep(); mode = b.dataset.m; draw(); });
  app.querySelectorAll("[data-i]").forEach(b => b.onclick = () => { keep(); const i = +b.dataset.i; cart[i] = Math.max(0, (cart[i]||0) + +b.dataset.d); draw(); });
  document.getElementById("place").onclick = place;
}
function keep() { ["name","phone","addr","table","pay"].forEach(k => { const e = document.getElementById(k); if (e) F[k] = e.value; }); }
async function place() {
  keep(); const c = calc(), err = document.getElementById("err");
  if (mode === "delivery" && (!F.name?.trim() || (F.phone||"").replace(/\D/g,"").length < 10 || !F.addr?.trim())) { err.textContent = "Please fill name, 10-digit phone and address."; return; }
  const items = R.menu.map((m,i) => ({ n: m.n, p: m.p, q: cart[i]||0 })).filter(x => x.q);
  const btn = document.getElementById("place"); btn.disabled = true; btn.textContent = "Sending…";
  try {
    const d = await addDoc(collection(db, "orders"), { rid, rname: R.name, rphone: R.wa||"", mode, items, sub: c.sub, fee: c.fee, total: c.total,
      name: F.name||"", phone: F.phone||"", addr: F.addr||"", table: F.table||"", pay: F.pay, status: 0, createdAt: serverTimestamp() });
    location.href = "?o=" + d.id;
  } catch (e) { err.textContent = "Could not send order. Try again."; btn.disabled = false; btn.textContent = "Place order"; }
}
function track() {
  onSnapshot(doc(db, "orders", oid), s => {
    if (!s.exists()) { app.textContent = "Order not found."; return; }
    const o = s.data(), steps = STEPS[o.mode === "delivery" ? "delivery" : "dinein"], ph = String(o.rphone||"").replace(/\D/g,"");
    app.innerHTML = `<h1>${esc(o.rname)}</h1><div class="mu">Order #${esc(oid.slice(0,6).toUpperCase())} · ₹${o.total}</div>
    <div class="card">${steps.map((t,i)=>`<div class="step ${i<=o.status?"done":""}"><span class="dot">${i<=o.status?"✓":""}</span><span style="font-weight:${i===o.status?700:400}">${t}</span></div>`).join("")}</div>
    <div class="card mu">${o.items.map(x=>`${x.q} × ${esc(x.n)}`).join(", ")}</div>
    ${ph?`<a class="btn" href="tel:+${ph}">📞 Call restaurant</a>`:""}
    <p class="mu">Keep this page open. It updates live. Save the link to check later.</p>`;
  });
}
