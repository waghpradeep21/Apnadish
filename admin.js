import { db, auth, esc, STEPS } from "./firebase.js";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, query, where, getDocs, doc, setDoc, updateDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const app = document.getElementById("app");
const $ = id => document.getElementById(id);
let unsub = null, first = true, rid = null, R = null;

onAuthStateChanged(auth, u => { if (unsub) { unsub(); unsub = null; } u && u.email ? start(u) : login(u ? "Please login with the owner email and password." : ""); });

function login(msg = "") {
  app.innerHTML = `<h1>Owner login</h1><div class="card"><input id="e" type="email" placeholder="Email"><input id="p" type="password" placeholder="Password"><button class="big" id="go">Login</button><div class="err">${esc(msg)}</div></div>`;
  $("go").onclick = () => signInWithEmailAndPassword(auth, $("e").value, $("p").value).catch(() => login("Wrong email or password"));
}
async function start(u) {
  const s = await getDocs(query(collection(db, "restaurants"), where("ownerUid", "==", u.uid)));
  if (s.empty) return setup(u);
  rid = s.docs[0].id; R = s.docs[0].data();
  R.boys = R.boys || []; R.offers = R.offers || []; R.loyalty = R.loyalty || { every: 0, reward: "" }; R.menu = R.menu || [];
  dash();
}
function setup(u) {
  app.innerHTML = `<h1>Create your restaurant</h1><div class="card"><input id="n" placeholder="Restaurant name"><input id="id" placeholder="Link id (letters, e.g. dawath)"><input id="wa" placeholder="Restaurant phone with 91"><button class="big" id="mk">Create</button><div class="err" id="er"></div></div>`;
  $("mk").onclick = async () => {
    const id = $("id").value.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!id || !$("n").value.trim()) return;
    try {
      await setDoc(doc(db, "restaurants", id), { name: $("n").value.trim(), wa: $("wa").value.trim(), desc: "", offers: [], fee: 20, free: 300,
        loyalty: { every: 5, reward: "Free item" }, boys: [], menu: [{ n: "Sample item", p: 100, d: "" }], ownerUid: u.uid });
      start(u);
    } catch (e) { $("er").textContent = "That link id is taken or not allowed. Try another."; }
  };
}
function dash() {
  const link = location.origin + location.pathname.replace("admin.html", "") + "?r=" + rid;
  app.innerHTML = `<div class="row"><h1>${esc(R.name)}</h1><button id="out">Logout</button></div>
  <div class="card mu">Customer link:<br><b style="word-break:break-all">${esc(link)}</b></div>
  <h3>Live orders</h3><div id="orders" class="mu">No orders yet.</div>
  <h3>Restaurant info</h3><div class="card">
    <label>Name</label><input id="rn" value="${esc(R.name)}">
    <label>Description (customers see this)</label><textarea id="rdesc">${esc(R.desc || "")}</textarea>
    <label>Offers (one per line)</label><textarea id="roff">${esc(R.offers.join("\n"))}</textarea>
    <label>Restaurant phone / WhatsApp (with 91)</label><input id="rwa" value="${esc(R.wa || "")}">
    <label>Delivery fee ₹</label><input id="rfee" type="number" value="${R.fee || 0}">
    <label>Free delivery above ₹ (0 = never)</label><input id="rfree" type="number" value="${R.free || 0}"></div>
  <h3>Loyalty offer</h3><div class="card">
    <label>Free reward after how many completed visits (0 = off)</label><input id="rev" type="number" value="${R.loyalty.every || 0}">
    <label>Reward (e.g. Free Gulab Jamun)</label><input id="rrw" value="${esc(R.loyalty.reward || "")}"></div>
  <h3>Delivery boys</h3><div id="boys"></div><button id="addb">+ Add delivery boy</button>
  <h3>Menu</h3><div id="menu"></div><button id="add">+ Add item</button>
  <button class="big" id="save" style="margin-top:12px">Save all</button><div class="mu" id="sm"></div>`;
  $("out").onclick = () => signOut(auth);
  drawBoys(); drawMenu();
  $("addb").onclick = () => { readBoys(); R.boys.push({ n: "", ph: "" }); drawBoys(); };
  $("add").onclick = () => { readMenu(); R.menu.push({ n: "New item", p: 100, d: "" }); drawMenu(); };
  $("save").onclick = async () => {
    readMenu(); readBoys();
    R.name = $("rn").value; R.desc = $("rdesc").value; R.offers = $("roff").value.split("\n").map(s => s.trim()).filter(Boolean);
    R.wa = $("rwa").value; R.fee = +$("rfee").value || 0; R.free = +$("rfree").value || 0;
    R.loyalty = { every: Math.max(0, Math.floor(+$("rev").value || 0)), reward: $("rrw").value.trim() };
    R.boys = R.boys.filter(b => b.n.trim() && b.ph.trim());
    try {
      await updateDoc(doc(db, "restaurants", rid), { name: R.name, desc: R.desc, offers: R.offers, wa: R.wa, fee: R.fee, free: R.free, loyalty: R.loyalty, boys: R.boys, menu: R.menu });
      $("sm").textContent = "Saved ✓"; drawBoys();
    } catch (e) { $("sm").textContent = "Could not save. Check rules and login."; }
  };
  first = true;
  unsub = onSnapshot(query(collection(db, "orders"), where("rid", "==", rid)), s => {
    if (!first && s.docChanges().some(c => c.type === "added")) beep();
    first = false;
    const list = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    $("orders").innerHTML = list.length ? list.map(card).join("") : "No orders yet.";
    document.querySelectorAll("[data-adv]").forEach(b => b.onclick = () => updateDoc(doc(db, "orders", b.dataset.adv), { status: +b.dataset.next }));
    document.querySelectorAll("[data-boy]").forEach(sel => sel.onchange = () => {
      const b = R.boys[+sel.value];
      updateDoc(doc(db, "orders", sel.dataset.boy), { boy: b ? { n: b.n, ph: b.ph } : null });
    });
  });
}
function card(o) {
  const st = STEPS[o.mode === "delivery" ? "delivery" : "dinein"], last = st.length - 1, ph = String(o.phone || "").replace(/\D/g, "").slice(-10);
  const sel = o.mode === "delivery" && o.status < last && R.boys.length
    ? `<select data-boy="${o.id}"><option value="">Assign delivery boy</option>${R.boys.map((b, i) => `<option value="${i}" ${o.boy && o.boy.ph === b.ph ? "selected" : ""}>${esc(b.n)}</option>`).join("")}</select>` : (o.boy ? `<div class="mu">🛵 ${esc(o.boy.n)}</div>` : "");
  return `<div class="card"><div class="row"><b>#${o.id.slice(0, 6).toUpperCase()} · ${o.mode === "delivery" ? "🛵 Delivery" : "Table " + esc(o.table)}</b><span class="mu">${st[o.status]}</span></div>
  <div style="margin:6px 0">${o.items.map(x => `${x.q} × ${esc(x.n)}`).join(", ")}</div>
  ${o.redeem ? `<div><b>🎁 FREE REWARD: ${esc(o.reward)}</b> <span class="mu">(customer completed visits: ${o.visits})</span></div>` : ""}
  ${o.mode === "delivery" ? `<div class="mu">📍 ${esc(o.name)} · ${esc(o.phone)} · ${esc(o.addr)}</div>` : `<div class="mu">${esc(o.phone)}</div>`}
  ${sel}
  <div class="row" style="margin-top:8px"><b>₹${o.total} · ${esc(o.pay)}</b><span>${ph ? `<a class="btn" href="tel:+91${ph}">📞</a> ` : ""}${o.status < last ? `<button data-adv="${o.id}" data-next="${o.status + 1}">→ ${st[o.status + 1]}</button>` : "✓"}</span></div></div>`;
}
function drawMenu() {
  $("menu").innerHTML = R.menu.map((m, i) => `<div class="card row"><input class="mn" value="${esc(m.n)}" style="flex:1;margin:0"><input class="mp" type="number" value="${m.p}" style="width:80px;margin:0"><button data-del="${i}">×</button></div>`).join("");
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { readMenu(); R.menu.splice(+b.dataset.del, 1); drawMenu(); });
}
function readMenu() {
  const n = [...document.querySelectorAll(".mn")], p = [...document.querySelectorAll(".mp")];
  R.menu = R.menu.map((m, i) => n[i] ? { ...m, n: n[i].value, p: +p[i].value || 0 } : m);
}
function drawBoys() {
  $("boys").innerHTML = R.boys.map((b, i) => `<div class="card row"><input class="bn" placeholder="Name" value="${esc(b.n)}" style="flex:1;margin:0"><input class="bp" type="tel" placeholder="Phone" value="${esc(b.ph)}" style="width:130px;margin:0"><button data-delb="${i}">×</button></div>`).join("");
  document.querySelectorAll("[data-delb]").forEach(b => b.onclick = () => { readBoys(); R.boys.splice(+b.dataset.delb, 1); drawBoys(); });
}
function readBoys() {
  const n = [...document.querySelectorAll(".bn")], p = [...document.querySelectorAll(".bp")];
  R.boys = R.boys.map((b, i) => n[i] ? { n: n[i].value, ph: p[i].value } : b);
}
function beep() { try { const a = new AudioContext(), o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); o.stop(a.currentTime + 0.4); } catch (e) {} }
