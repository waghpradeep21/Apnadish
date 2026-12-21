import { db, auth, esc, sOf, stepName, isOpen, isCustomer } from "./firebase.js";
import { sendOtp, verifyOtp, errText, loginHTML as phoneLogin } from "./phoneauth.js";
import { splash } from "./ui.js";
import { onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, getDocs, query, where, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = document.getElementById("app");
const LS = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
const SV = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
let list = [], mine = [], user = null, unsub = null, tab = "food", q = "", cat = "all", kw = "", vegOnly = !!LS("vegOnly"), loginMsg = "", loginStep = 0, loginPhone = "", ready = false;
document.body.classList.add("home");
splash("Welcome to ApnaDish", "", "home");

const CATS = [["Biryani", "🍛", ["biryani"]], ["Noodles", "🍜", ["noodle", "manchurian"]], ["Fried rice", "🍚", ["fried rice", "rice"]], ["Pizza", "🍕", ["pizza"]], ["Burger", "🍔", ["burger"]],
  ["Shawarma", "🌯", ["shawarma", "alfaham"]], ["Dosa", "🥞", ["dosa", "idli"]], ["Sweets", "🍰", ["sweet", "jamun", "brownie", "cake", "meetha"]], ["Drinks", "🥤", ["coffee", "tea", "mojito", "lemonade", "juice", "shake"]]];
const EM = [[/biryani/i, "🍛"], [/pizza/i, "🍕"], [/burger/i, "🍔"], [/shawarma|roll|wrap|alfaham/i, "🌯"], [/noodle|manchurian/i, "🍜"], [/pasta/i, "🍝"], [/rice|meals/i, "🍚"], [/dosa|idli|uttapam/i, "🥞"],
  [/cake|brownie|jamun|sweet|meetha/i, "🍰"], [/coffee|tea|chai/i, "☕"], [/mojito|lemonade|juice|shake|soda/i, "🥤"], [/fries|puff|samosa|bajji|corn|momo/i, "🍟"], [/chicken|tandoori|tikka|65|strips/i, "🍗"], [/fish/i, "🐟"], [/sandwich/i, "🥪"], [/paneer/i, "🧀"]];
const emo = s => { for (const [re, e] of EM) if (re.test(s)) return e; return "🍽️"; };
const remo = r => { for (const m of r.menu || []) { const e = emo(m.n); if (e !== "🍽️") return e; } return "🍽️"; };
const hue = s => [...s].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
const grad = s => `linear-gradient(135deg,hsl(${hue(s)} 85% 55%),hsl(${(hue(s) + 40) % 360} 85% 45%))`;
const mins = r => (r.prep || 20) + (r.dtime || 15);
const link = r => `index.html?r=${encodeURIComponent(r.id)}&m=delivery${vegOnly ? "&v=veg" : ""}`;
const when = o => o.createdAt ? new Date(o.createdAt.seconds * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
function cartOf(r) {
  const c = LS("cart-" + r.id) || {}; let n = 0, sum = 0;
  Object.entries(c).forEach(([i, k]) => { const m = (r.menu || [])[i]; if (m && k > 0) { n += k; sum += k * m.p; } });
  return { n, sum };
}
function filtered() {
  const t = q.trim().toLowerCase(), ck = kw ? (CATS.find(c => c[0] === kw) || [0, 0, []])[2] : [];
  return list.filter(r => {
    const menu = r.menu || [], names = menu.map(m => m.n.toLowerCase());
    if (vegOnly && !menu.some(m => m.v !== false)) return false;
    if (cat === "offers" && !(r.offers || []).length) return false;
    if (cat === "fast" && mins(r) > 30) return false;
    if (cat === "free" && !(r.fee === 0 || r.free > 0)) return false;
    if (t && !(r.name.toLowerCase().includes(t) || names.some(n => n.includes(t)))) return false;
    if (ck.length && !names.some(n => ck.some(k => n.includes(k)))) return false;
    return true;
  });
}
function head() {
  const a = (LS("form") || {}).addr;
  return `<div class="shead"><div class="brand"><div class="hmark"><img src="logo-mark.png" alt="ApnaDish"></div><div style="min-width:0"><b>ApnaDish</b><div class="loc">📍 Deliver to ${esc(a || "Bodhan, Nizamabad")}</div></div></div>
  <div class="srow"><div class="sbox">🔍<input id="q" placeholder="Search 'Biryani'" value="${esc(q)}"></div><div class="vtog">VEG<label class="sw"><input type="checkbox" id="vg" ${vegOnly ? "checked" : ""}><i></i></label></div></div>
  <div class="ctabs">${[["all", "All"], ["offers", "🎉 Offers"], ["fast", "⚡ Fast"], ["free", "🛵 Free delivery"]].map(([k, l]) => `<button class="ct ${cat === k ? "on" : ""}" data-a="cat" data-c="${k}">${l}</button>`).join("")}</div></div>`;
}
const pcard = r => `<a class="pcard" href="${link(r)}"><div class="pimg" style="background:${grad(r.name)}"><span class="em">${remo(r)}</span><div class="pof">${r.offers && r.offers[0] ? esc(r.offers[0].slice(0, 36)) : "Order now"}</div></div>
  <b>${esc(r.name)}</b>${r.open === false ? ' <span class="pill p-cancelled">Closed</span>' : ""}<div class="mu">⏱ ${mins(r)}-${mins(r) + 10} mins</div><div class="mu dl">${esc((r.menu || []).slice(0, 2).map(m => m.n).join(", "))}</div></a>`;
const rcard = r => `<a class="card rcard" href="${link(r)}"><div class="rimg" style="background:${grad(r.name)}"><span style="font-size:36px">${remo(r)}</span></div>
  <div class="rb"><b>${esc(r.name)}</b>${r.open === false ? ' <span class="pill p-cancelled">Closed</span>' : ""}<div class="mu">⏱ ${mins(r)}-${mins(r) + 10} mins · ${r.fee === 0 ? "Free delivery" : "₹" + (r.fee || 0) + " delivery"}${r.free ? " · free above ₹" + r.free : ""}</div>
  <div class="mu dl">${esc((r.menu || []).slice(0, 3).map(m => m.n).join(", "))}</div>${(r.offers || []).slice(0, 2).map(x => `<div class="of">🎉 ${esc(x)}</div>`).join("")}</div></a>`;
function feedFood() {
  const rs = filtered().slice().sort((a, b) => (a.open === false) - (b.open === false));
  return `${dealsHTML(rs)}${reorderRow()}
  ${rs.length ? `<h3>Top picks near you</h3><div class="hscroll">${rs.slice(0, 8).map(pcard).join("")}</div>` : ""}
  <h3>What's on your mind?</h3><div class="hscroll">${CATS.map(c => `<button class="cat ${kw === c[0] ? "on" : ""}" data-a="kw" data-k="${c[0]}"><div class="cimg">${c[1]}</div>${c[0]}</button>`).join("")}</div>
  <h3 id="all">${rs.length} restaurant${rs.length === 1 ? "" : "s"} to explore</h3>${rs.map(rcard).join("") || `<div class="card mu">No restaurants found for this filter.</div>`}`;
}
function loginCard(t) { return phoneLogin({ step: loginStep, phone: loginPhone, msg: loginMsg }, `<div class="mu" style="margin-top:4px">${t}</div>`); }
function feedOrders() {
  if (!user) return loginCard("Login to see your orders");
  return mine.length ? mine.slice(0, 20).map(o => `<a class="card oc s-${sOf(o)}" href="index.html?o=${o.id}" style="display:block;text-decoration:none;color:inherit">
    <div class="row"><b>${esc(o.rname)}</b><span class="pill p-${sOf(o)}">${stepName(o)}</span></div>
    <div class="mu" style="margin:4px 0">${o.items.map(x => `${x.q}× ${esc(x.n)}`).join(", ")}</div>
    <div class="row"><span class="mu">#${o.id.slice(0, 6).toUpperCase()} · ${when(o)}</span><b>₹${o.total}</b></div></a>`).join("") : `<div class="card mu">No orders yet.</div>`;
}
function feedAcct() {
  return (user ? `<div class="card"><b>${esc(user.displayName || user.phoneNumber || "Customer")}</b><div class="mu">${esc(user.email || user.phoneNumber || "")}</div><button data-a="lo" style="margin-top:10px">Logout</button></div>` : loginCard("Login to order and track")) +
    `<div class="card mu">Restaurant or delivery partner? <a href="admin.html">Partner login</a></div>`;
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
function feed() { const f = document.getElementById("feed"); if (f) f.innerHTML = tab === "food" ? feedFood() : tab === "orders" ? feedOrders() : feedAcct(); }
app.addEventListener("click", e => {
  const t = e.target.closest("[data-a]"); if (!t) return;
  const a = t.dataset.a;
  if (a === "tab") { tab = t.dataset.t; draw(); }
  else if (a === "cat") { cat = t.dataset.c; draw(); }
  else if (a === "kw") { kw = kw === t.dataset.k ? "" : t.dataset.k; draw(); }
  else if (a === "browse") { const x = document.getElementById("all"); if (x) x.scrollIntoView({ behavior: "smooth" }); }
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
app.addEventListener("input", e => { if (e.target.id === "q") { q = e.target.value; feed(); } });
app.addEventListener("change", e => { if (e.target.id === "vg") { vegOnly = e.target.checked; SV("vegOnly", vegOnly); feed(); } });
getDocs(collection(db, "restaurants")).then(s => {
  list = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => r.active !== false);
  ready = true; draw();
}).catch(e => { app.textContent = "Could not load restaurants: " + (e.code || e.message); });
onAuthStateChanged(auth, u => {
  if (unsub) { unsub(); unsub = null; }
  user = isCustomer(u) ? u : null; mine = []; if (user) { loginStep = 0; loginMsg = ""; }
  if (user) unsub = onSnapshot(query(collection(db, "orders"), where("uid", "==", user.uid)), s => {
    mine = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
    if (ready) draw();
  }, () => {});
  if (ready) draw();
});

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
