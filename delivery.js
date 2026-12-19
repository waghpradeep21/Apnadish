import { db, auth, esc, isFinal, isGoogle } from "./firebase.js";
import { splash } from "./ui.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, getDocs, query, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const app = document.getElementById("app");
let list = [], visits = {}, unsub = null, q = "";
splash("Welcome to", "Apnadish", "home");
getDocs(collection(db, "restaurants")).then(s => {
  list = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.active !== false);
  draw();
}).catch(e => { app.textContent = "Could not load restaurants: " + (e.code || e.message); });
onAuthStateChanged(auth, u => {
  if (unsub) { unsub(); unsub = null; }
  visits = {};
  if (!isGoogle(u)) { if (list.length) draw(); return; }
  unsub = onSnapshot(query(collection(db, "orders"), where("uid", "==", u.uid)), s => {
    visits = {};
    s.docs.forEach(d => { const o = d.data(); if (isFinal(o)) visits[o.rid] = (visits[o.rid] || 0) + 1; });
    if (list.length) cards();
  }, () => {});
});
const hue = s => [...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
function cards() {
  const t = q.trim().toLowerCase(), rs = list.filter(r => !t || r.name.toLowerCase().includes(t));
  document.getElementById("rl").innerHTML = rs.map(r => `<a class="card rcard" href="index.html?r=${encodeURIComponent(r.id)}&m=delivery">
    <div class="rimg" style="background:linear-gradient(135deg,hsl(${hue(r.name)} 85% 55%),hsl(${(hue(r.name) + 40) % 360} 85% 48%))">${esc(r.name.slice(0, 1).toUpperCase())}</div>
    <div class="rb"><div class="row"><b>${esc(r.name)}</b><span class="mu">${visits[r.id] ? "🎁 " + visits[r.id] + " visits" : ""}</span></div>
      ${r.desc ? `<div class="mu">${esc(r.desc.slice(0, 80))}</div>` : ""}
      ${(r.offers || []).slice(0, 2).map(x => `<div class="of">🎉 ${esc(x)}</div>`).join("")}
      ${r.fee === 0 ? `<div class="mu">Free delivery</div>` : r.free ? `<div class="mu">Free delivery above ₹${r.free}</div>` : ""}</div></a>`).join("") || `<div class="card mu">No restaurants found.</div>`;
}
function draw() {
  app.innerHTML = `<div class="hero"><div class="hs">📍 Bodhan</div><h1>Apnadish</h1><div class="hd">Order from your favourite local restaurants</div></div>
  <input id="q" placeholder="🔍 Search restaurants" value="${esc(q)}"><div id="rl"></div>`;
  document.getElementById("q").oninput = e => { q = e.target.value; cards(); };
  cards();
}
