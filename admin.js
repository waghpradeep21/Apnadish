import { db, auth, esc, STEPS } from "./firebase.js";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, query, where, getDocs, doc, setDoc, updateDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const app = document.getElementById("app");
let unsub = null, first = true, rid = null, R = null;

onAuthStateChanged(auth, async u => { if (unsub) unsub(); u ? start(u) : login(); });

function login(msg = "") {
  app.innerHTML = `<h1>Owner login</h1><div class="card"><input id="e" type="email" placeholder="Email"><input id="p" type="password" placeholder="Password"><button class="big" id="go">Login</button><div class="err">${esc(msg)}</div></div>`;
  document.getElementById("go").onclick = () => signInWithEmailAndPassword(auth, e.value, p.value).catch(() => login("Wrong email or password"));
}
async function start(u) {
  const s = await getDocs(query(collection(db, "restaurants"), where("ownerUid", "==", u.uid)));
  if (s.empty) return setup(u);
  rid = s.docs[0].id; R = s.docs[0].data(); dash();
}
function setup(u) {
  app.innerHTML = `<h1>Create your restaurant</h1><div class="card"><input id="n" placeholder="Restaurant name"><input id="id" placeholder="Link id (letters, e.g. dawath)"><input id="wa" placeholder="WhatsApp number with 91"><button class="big" id="mk">Create</button><div class="err" id="er"></div></div>`;
  document.getElementById("mk").onclick = async () => {
    const id = document.getElementById("id").value.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
    if (!id || !n.value.trim()) return;
    try { await setDoc(doc(db, "restaurants", id), { name: n.value.trim(), wa: wa.value.trim(), fee: 20, free: 300, menu: [{ n: "Sample item", p: 100, d: "" }], ownerUid: u.uid }); start(u); }
    catch (e) { document.getElementById("er").textContent = "That link id is taken or not allowed. Try another."; }
  };
}
function dash() {
  const link = location.origin + location.pathname.replace("admin.html", "") + "?r=" + rid;
  app.innerHTML = `<div class="row"><h1>${esc(R.name)}</h1><button id="out">Logout</button></div>
  <div class="card mu">Customer link (share on WhatsApp, Instagram, QR):<br><b style="word-break:break-all">${esc(link)}</b></div>
  <h3>Live orders</h3><div id="orders" class="mu">No orders yet.</div>
  <h3>Edit menu</h3><div class="card"><input id="rn" value="${esc(R.name)}"><input id="rwa" placeholder="WhatsApp with 91" value="${esc(R.wa||"")}"><input id="rfee" type="number" placeholder="Delivery fee" value="${R.fee||0}"><input id="rfree" type="number" placeholder="Free delivery above" value="${R.free||0}"></div>
  <div id="menu"></div><button id="add">+ Add item</button> <button class="big" id="save" style="margin-top:12px">Save menu</button><div class="mu" id="sm"></div>`;
  document.getElementById("out").onclick = () => signOut(auth);
  drawMenu();
  document.getElementById("add").onclick = () => { readMenu(); R.menu.push({ n: "New item", p: 100, d: "" }); drawMenu(); };
  document.getElementById("save").onclick = async () => {
    readMenu(); R.name = rn.value; R.wa = rwa.value; R.fee = +rfee.value || 0; R.free = +rfree.value || 0;
    await updateDoc(doc(db, "restaurants", rid), { name: R.name, wa: R.wa, fee: R.fee, free: R.free, menu: R.menu });
    document.getElementById("sm").textContent = "Saved ✓";
  };
  first = true;
  unsub = onSnapshot(query(collection(db, "orders"), where("rid", "==", rid)), s => {
    if (!first && s.docChanges().some(c => c.type === "added")) beep();
    first = false;
    const list = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    document.getElementById("orders").innerHTML = list.length ? list.map(card).join("") : "No orders yet.";
    document.querySelectorAll("[data-adv]").forEach(b => b.onclick = () => updateDoc(doc(db, "orders", b.dataset.adv), { status: +b.dataset.next }));
  });
}
function card(o) {
  const st = STEPS[o.mode === "delivery" ? "delivery" : "dinein"], last = st.length - 1, ph = String(o.phone || "").replace(/\D/g, "");
  return `<div class="card"><div class="row"><b>#${o.id.slice(0,6).toUpperCase()} · ${o.mode === "delivery" ? "🛵 Delivery" : "Table " + esc(o.table)}</b><span class="mu">${st[o.status]}</span></div>
  <div style="margin:6px 0">${o.items.map(x => `${x.q} × ${esc(x.n)}`).join(", ")}</div>
  ${o.mode === "delivery" ? `<div class="mu">📍 ${esc(o.name)} · ${esc(o.phone)} · ${esc(o.addr)}</div>` : ""}
  <div class="row" style="margin-top:8px"><b>₹${o.total} · ${esc(o.pay)}</b><span>${ph ? `<a class="btn" href="tel:+91${ph.slice(-10)}">📞</a> ` : ""}${o.status < last ? `<button data-adv="${o.id}" data-next="${o.status + 1}">→ ${st[o.status + 1]}</button>` : "✓"}</span></div></div>`;
}
function drawMenu() {
  document.getElementById("menu").innerHTML = R.menu.map((m, i) => `<div class="card row"><input class="mn" value="${esc(m.n)}" style="flex:1;margin:0"><input class="mp" type="number" value="${m.p}" style="width:80px;margin:0"><button data-del="${i}">×</button></div>`).join("");
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { readMenu(); R.menu.splice(+b.dataset.del, 1); drawMenu(); });
}
function readMenu() {
  const n = [...document.querySelectorAll(".mn")], p = [...document.querySelectorAll(".mp")];
  R.menu = R.menu.map((m, i) => n[i] ? { ...m, n: n[i].value, p: +p[i].value || 0 } : m);
}
function beep() { try { const a = new AudioContext(), o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); o.stop(a.currentTime + 0.4); } catch (e) {} }
