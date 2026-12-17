import { db, auth, esc, isFinal, isGoogle } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, getDocs, query, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const app = document.getElementById("app");
let list = [], visits = {}, unsub = null;
getDocs(collection(db, "restaurants")).then(s => {
  list = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.active !== false);
  draw();
}).catch(e => { app.textContent = "Could not load restaurants: " + (e.code || e.message); });
onAuthStateChanged(auth, u => {
  if (unsub) { unsub(); unsub = null; }
  visits = {};
  if (!isGoogle(u)) { draw(); return; }
  unsub = onSnapshot(query(collection(db, "orders"), where("uid", "==", u.uid)), s => {
    visits = {};
    s.docs.forEach(d => { const o = d.data(); if (isFinal(o)) visits[o.rid] = (visits[o.rid] || 0) + 1; });
    draw();
  }, () => {});
});
function draw() {
  app.innerHTML = `<h1>🛵 Home delivery</h1><div class="mu">Pick a restaurant to order.</div>` + (list.length ? list.map(r =>
    `<a class="card" style="display:block;text-decoration:none;color:inherit" href="index.html?r=${encodeURIComponent(r.id)}&m=delivery">
      <div class="row"><b>${esc(r.name)}</b><span class="mu">${visits[r.id] ? "🎁 " + visits[r.id] + " visits" : "Order ›"}</span></div>
      ${r.desc ? `<div class="mu">${esc(r.desc)}</div>` : ""}
      ${(r.offers || []).slice(0, 2).map(x => `<div style="font-size:13px">🎉 ${esc(x)}</div>`).join("")}</a>`).join("") : `<div class="card mu">No restaurants yet.</div>`);
}
