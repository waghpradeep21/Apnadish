import { db, auth, esc, STEPS, kind, isFinal, stepName, fee, isGoogle } from "./firebase.js";
import { firebaseConfig, ADMIN_EMAIL, USER_DOMAIN } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, query, where, getDocs, getDoc, doc, setDoc, updateDoc, onSnapshot, arrayUnion } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = document.getElementById("app"), $ = id => document.getElementById(id);
const sauth = getAuth(initializeApp(firebaseConfig, "sec"));   // second auth, used only to create restaurant logins
const toEmail = s => { s = s.trim().toLowerCase(); return s.includes("@") ? s : s + "@" + USER_DOMAIN; };
const base = location.origin + location.pathname.replace("admin.html", "");
let unsub = null, first = true, rid = null, R = null;

onAuthStateChanged(auth, u => {
  if (unsub) { unsub(); unsub = null; }
  if (!u || !u.email || isGoogle(u)) return login(u ? "Please login with your restaurant username and password." : "");
  u.email.toLowerCase() === ADMIN_EMAIL.toLowerCase() ? superDash() : startRest(u);
});
function login(msg = "") {
  app.innerHTML = `<h1>Login</h1><div class="card"><input id="e" placeholder="Username" autocapitalize="none"><input id="p" type="password" placeholder="Password"><button class="big" id="go">Login</button><div class="err">${esc(msg)}</div></div>`;
  $("go").onclick = () => signInWithEmailAndPassword(auth, toEmail($("e").value), $("p").value).catch(() => login("Wrong username or password"));
}
function pwHTML(p) {
  return `<label>Current password</label><input id="${p}c" type="password"><label>New password (6+ characters)</label><input id="${p}n" type="password"><label>Confirm new password</label><input id="${p}n2" type="password"><button class="big" id="${p}go">Change password</button><div class="err" id="${p}m"></div>`;
}
async function changePw(p, after) {
  const u = auth.currentUser, m = $(p + "m"), c = $(p + "c").value, n = $(p + "n").value;
  if (n.length < 6) { m.textContent = "New password must be 6+ characters."; return; }
  if (n !== $(p + "n2").value) { m.textContent = "Passwords do not match."; return; }
  try {
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, c));
    await updatePassword(u, n);
    if (after) { await after(); return; }
    m.textContent = "Password changed ✓"; ["c", "n", "n2"].forEach(k => $(p + k).value = "");
  } catch (e) { m.textContent = "Could not change password (" + (e.code || "error") + ")."; }
}

/* ---------------- Platform admin ---------------- */
function superDash() {
  const d = new Date(), ym = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  app.innerHTML = `<div class="row"><h1>Platform admin</h1><button id="out">Logout</button></div>
  <div class="card mu">Home delivery page (all restaurants):<br><b style="word-break:break-all">${esc(base)}delivery.html</b></div>
  <div class="card"><label>Month</label><input type="month" id="mo" value="${ym}"></div>
  <div id="sum" class="mu">Loading…</div>
  <h3>Create restaurant + login</h3><div class="card">
    <input id="cn" placeholder="Restaurant name"><input id="cid" placeholder="Link id (letters, e.g. dawath)" autocapitalize="none">
    <input id="cwa" placeholder="Restaurant phone with 91"><input id="cu" placeholder="Login username" autocapitalize="none"><input id="cp" placeholder="Temporary password (6+)">
    <input id="cf" type="number" placeholder="Monthly plan fee ₹ (default 499)">
    <button class="big" id="mk">Create</button><div class="err" id="er"></div></div>
  <h3>Restaurants</h3><div id="list"></div>
  <h3>Change my password</h3><div class="card">${pwHTML("a")}</div>`;
  $("out").onclick = () => signOut(auth); $("a" + "go").onclick = () => changePw("a");
  $("mk").onclick = createRest; $("mo").onchange = load; load();
}
async function mkUser(un, pw) {
  if (!/^[a-z0-9._-]{3,}$/.test(un)) throw { code: "bad-username" };
  const c = await createUserWithEmailAndPassword(sauth, un + "@" + USER_DOMAIN, pw);
  await signOut(sauth); return c.user.uid;
}
const errTxt = e => e.code === "auth/email-already-in-use" ? "Username already taken." : e.code === "bad-username" ? "Username: 3+ letters/numbers only." : e.code === "auth/weak-password" ? "Password must be 6+ characters." : "Failed (" + (e.code || e.message) + ")";
async function createRest() {
  const g = k => $(k).value.trim(), id = g("cid").toLowerCase().replace(/[^a-z0-9-]/g, ""), un = g("cu").toLowerCase(), er = $("er");
  if (!g("cn") || !id || !un || !g("cp")) { er.textContent = "Fill name, link id, username and password."; return; }
  try {
    if ((await getDoc(doc(db, "restaurants", id))).exists()) { er.textContent = "That link id already exists."; return; }
    const uid = await mkUser(un, g("cp"));
    await setDoc(doc(db, "restaurants", id), { name: g("cn"), wa: g("cwa"), desc: "", offers: [], fee: 20, free: 300, loyalty: { every: 5, reward: "Free item" },
      boys: [], blocked: [], menu: [{ n: "Sample item", p: 100, d: "", v: true }], ownerUid: uid, username: un, mustChange: true, active: true, flat: +g("cf") || 499 });
    er.textContent = "Created ✓ Give the username and temporary password to the restaurant."; load();
  } catch (e) { er.textContent = errTxt(e); }
}
async function load() {
  const [y, m] = $("mo").value.split("-").map(Number), a = new Date(y, m - 1, 1), b = new Date(y, m, 1);
  $("sum").textContent = "Loading…";
  try {
    const [rs, os] = await Promise.all([getDocs(collection(db, "restaurants")), getDocs(query(collection(db, "orders"), where("createdAt", ">=", a), where("createdAt", "<", b)))]);
    const S = {}; os.docs.forEach(d => { const o = d.data(); if (!isFinal(o)) return; const x = S[o.rid] || (S[o.rid] = { n: 0, s: 0 }); x.n++; x.s += o.total; });
    const rows = rs.docs.map(d => ({ id: d.id, ...d.data() })); let tf = 0, ts = 0;
    rows.forEach(r => { const x = S[r.id] || { n: 0, s: 0 }; r._n = x.n; r._s = x.s; r._f = fee(x.s, r.flat); tf += r._f; ts += x.s; });
    $("sum").innerHTML = `<div class="card"><b>Platform fee this month: ₹${tf}</b><div class="mu">${rows.length} restaurants · total sales ₹${ts}</div></div>`;
    $("list").innerHTML = rows.map(r => `<div class="card"><div class="row"><b>${esc(r.name)}</b><span class="mu">${r.active === false ? "⛔ Suspended" : "✅ Active"}</span></div>
      <div class="mu" style="word-break:break-all">👤 ${esc(r.username || "-")} · ${esc(base)}?r=${esc(r.id)}</div>
      <div style="margin:6px 0">Orders: <b>${r._n}</b> · Sales: <b>₹${r._s}</b><br>Fee: <b>₹${r._f}</b> <span class="mu">(${r._s > 10000 ? "10% of sales" : "monthly plan ₹" + (r.flat || 499)})</span></div>
      <label>Monthly plan fee ₹</label><input type="number" value="${r.flat || 499}" data-flat="${r.id}">
      <button data-act="${r.id}" data-to="${r.active === false ? 1 : 0}">${r.active === false ? "Activate" : "Suspend"}</button>
      <details><summary class="mu">New login (forgot password)</summary><input placeholder="New username" id="nu-${r.id}" autocapitalize="none"><input placeholder="New password" id="np-${r.id}"><button data-nl="${r.id}">Create new login</button><div class="err" id="ne-${r.id}"></div></details></div>`).join("") || "No restaurants yet.";
    document.querySelectorAll("[data-flat]").forEach(i => i.onchange = () => updateDoc(doc(db, "restaurants", i.dataset.flat), { flat: +i.value || 499 }).then(load));
    document.querySelectorAll("[data-act]").forEach(b => b.onclick = () => updateDoc(doc(db, "restaurants", b.dataset.act), { active: b.dataset.to === "1" }).then(load));
    document.querySelectorAll("[data-nl]").forEach(b => b.onclick = async () => {
      const id = b.dataset.nl, un = $("nu-" + id).value.trim().toLowerCase(), pw = $("np-" + id).value;
      try { const uid = await mkUser(un, pw); await updateDoc(doc(db, "restaurants", id), { ownerUid: uid, username: un, mustChange: true }); load(); }
      catch (e) { $("ne-" + id).textContent = errTxt(e); }
    });
  } catch (e) { $("sum").textContent = "Could not load (" + (e.code || e.message) + ")."; }
}

/* ---------------- Restaurant ---------------- */
async function startRest(u) {
  try {
    const s = await getDocs(query(collection(db, "restaurants"), where("ownerUid", "==", u.uid)));
    if (s.empty) { app.innerHTML = `<h1>No restaurant linked</h1><div class="card mu">This login is not linked to a restaurant. Contact the admin.</div><button id="out">Logout</button>`; $("out").onclick = () => signOut(auth); return; }
    rid = s.docs[0].id; R = s.docs[0].data();
    R.boys = R.boys || []; R.offers = R.offers || []; R.loyalty = R.loyalty || { every: 0, reward: "" }; R.menu = R.menu || [];
    R.mustChange ? forcePw() : dash();
  } catch (e) { app.textContent = "Could not load: " + (e.code || e.message); }
}
function forcePw() {
  app.innerHTML = `<h1>Set a new password</h1><div class="mu">First login: change the temporary password given by the admin.</div><div class="card">${pwHTML("f")}</div>`;
  $("fgo").onclick = () => changePw("f", async () => { await updateDoc(doc(db, "restaurants", rid), { mustChange: false }); R.mustChange = false; dash(); });
}
function dash() {
  const link = base + "?r=" + rid;
  app.innerHTML = `<div class="row"><h1>${esc(R.name)}</h1><button id="out">Logout</button></div>
  <div class="card mu">Customer link (QR / WhatsApp / Instagram):<br><b style="word-break:break-all">${esc(link)}</b></div>
  <div class="card" id="mon"></div>
  <h3>Live orders</h3><div id="orders" class="mu">No orders yet.</div>
  <h3>Restaurant info</h3><div class="card">
    <label>Name</label><input id="rn" value="${esc(R.name)}">
    <label>Description (customers see this)</label><textarea id="rdesc">${esc(R.desc || "")}</textarea>
    <label>Offers (one per line)</label><textarea id="roff">${esc(R.offers.join("\n"))}</textarea>
    <label>Restaurant phone / WhatsApp (with 91)</label><input id="rwa" value="${esc(R.wa || "")}">
    <label>Delivery fee ₹</label><input id="rfee" type="number" value="${R.fee || 0}">
    <label>Free delivery above ₹ (0 = never)</label><input id="rfree" type="number" value="${R.free || 0}"></div>
  <h3>Loyalty offer</h3><div class="card">
    <label>Every how many visits is one free (e.g. 5 = 4 paid visits, 5th free; 0 = off)</label><input id="rev" type="number" value="${R.loyalty.every || 0}">
    <label>Reward (e.g. Free Gulab Jamun)</label><input id="rrw" value="${esc(R.loyalty.reward || "")}"></div>
  <h3>Delivery boys</h3><div id="boys"></div><button id="addb">+ Add delivery boy</button>
  <h3>Menu</h3><div id="menu"></div><button id="add">+ Add item</button>
  <button class="big" id="save" style="margin-top:12px">Save all</button><div class="mu" id="sm"></div>
  <h3>Change password</h3><div class="card">${pwHTML("d")}</div>`;
  $("out").onclick = () => signOut(auth); $("dgo").onclick = () => changePw("d");
  drawBoys(); drawMenu();
  $("addb").onclick = () => { readBoys(); R.boys.push({ n: "", ph: "" }); drawBoys(); };
  $("add").onclick = () => { readMenu(); R.menu.push({ n: "New item", p: 100, d: "", v: true }); drawMenu(); };
  $("save").onclick = async () => {
    readMenu(); readBoys();
    R.name = $("rn").value; R.desc = $("rdesc").value; R.offers = $("roff").value.split("\n").map(s => s.trim()).filter(Boolean);
    R.wa = $("rwa").value; R.fee = +$("rfee").value || 0; R.free = +$("rfree").value || 0;
    R.loyalty = { every: Math.max(0, Math.floor(+$("rev").value || 0)), reward: $("rrw").value.trim() };
    R.boys = R.boys.filter(b => b.n.trim() && b.ph.trim());
    try {
      await updateDoc(doc(db, "restaurants", rid), { name: R.name, desc: R.desc, offers: R.offers, wa: R.wa, fee: R.fee, free: R.free, loyalty: R.loyalty, boys: R.boys, menu: R.menu });
      $("sm").textContent = "Saved ✓"; drawBoys();
    } catch (e) { $("sm").textContent = "Could not save. Check login and rules."; }
  };
  first = true;
  unsub = onSnapshot(query(collection(db, "orders"), where("rid", "==", rid)), s => {
    if (!first && s.docChanges().some(c => c.type === "added")) beep();
    first = false;
    const list = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
    const st = new Date(); st.setDate(1); st.setHours(0, 0, 0, 0);
    const sales = list.filter(o => isFinal(o) && (o.createdAt?.seconds || 0) >= st.getTime() / 1000).reduce((a, o) => a + o.total, 0);
    $("mon").innerHTML = `<b>This month</b><div>Completed sales: <b>₹${sales}</b></div><div class="mu">Platform fee: ₹${fee(sales, R.flat)} (${sales > 10000 ? "10% of sales" : "monthly plan"})</div>`;
    $("orders").innerHTML = list.length ? list.map(card).join("") : "No orders yet.";
    document.querySelectorAll("[data-adv]").forEach(b => b.onclick = () => updateDoc(doc(db, "orders", b.dataset.adv), { status: +b.dataset.next }));
    document.querySelectorAll("[data-rej]").forEach(b => b.onclick = () => updateDoc(doc(db, "orders", b.dataset.rej), { status: -1 }));
    document.querySelectorAll("[data-blk]").forEach(b => b.onclick = () => { updateDoc(doc(db, "restaurants", rid), { blocked: arrayUnion(b.dataset.blk) }); b.textContent = "Blocked"; });
    document.querySelectorAll("[data-boy]").forEach(sel => sel.onchange = () => {
      const b = R.boys[+sel.value]; updateDoc(doc(db, "orders", sel.dataset.boy), { boy: b ? { n: b.n, ph: b.ph } : null });
    });
  });
}
function card(o) {
  const st = STEPS[kind(o)], last = st.length - 1, ph = String(o.phone || "").replace(/\D/g, "").slice(-10), open = o.status >= 0 && o.status < last;
  const sel = o.mode === "delivery" && open && R.boys.length
    ? `<select data-boy="${o.id}"><option value="">Assign delivery boy</option>${R.boys.map((b, i) => `<option value="${i}" ${o.boy && o.boy.ph === b.ph ? "selected" : ""}>${esc(b.n)}</option>`).join("")}</select>` : (o.boy ? `<div class="mu">🛵 ${esc(o.boy.n)}</div>` : "");
  return `<div class="card"><div class="row"><b>#${o.id.slice(0, 6).toUpperCase()} · ${o.mode === "delivery" ? "🛵 Delivery" : "Table " + esc(o.table)}</b><span class="mu">${stepName(o)}</span></div>
  <div class="mu">👤 ${esc(o.cname || o.name || "")}</div>
  <div style="margin:6px 0">${o.items.map(x => `${x.q} × ${esc(x.n)}`).join(", ")}</div>
  ${o.redeem ? `<div><b>🎁 FREE REWARD: ${esc(o.reward)}</b></div>` : ""}
  ${o.mode === "delivery" ? `<div class="mu">📍 ${esc(o.name)} · ${esc(o.phone)} · ${esc(o.addr)}</div>` : ""}
  ${sel}
  <div class="row" style="margin-top:8px"><b>₹${o.total} · ${esc(o.pay)}</b><span>${ph ? `<a class="btn" href="tel:+91${ph}">📞</a> ` : ""}${open ? `<button data-adv="${o.id}" data-next="${o.status + 1}">→ ${st[o.status + 1]}</button>` : (o.status === -1 ? "❌" : "✓")}</span></div>
  ${o.status === 0 ? `<div class="row" style="margin-top:6px"><button data-rej="${o.id}">Reject (fake)</button><button data-blk="${esc(o.uid)}">Block customer</button></div>` : ""}</div>`;
}
function drawMenu() {
  $("menu").innerHTML = R.menu.map((m, i) => `<div class="card row"><input class="mn" value="${esc(m.n)}" style="flex:1;margin:0"><select class="mv" style="width:96px;margin:0"><option value="1" ${m.v === false ? "" : "selected"}>🟢 Veg</option><option value="0" ${m.v === false ? "selected" : ""}>🔴 Non-veg</option></select><input class="mp" type="number" value="${m.p}" style="width:76px;margin:0"><button data-del="${i}">×</button></div>`).join("");
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { readMenu(); R.menu.splice(+b.dataset.del, 1); drawMenu(); });
}
function readMenu() {
  const n = [...document.querySelectorAll(".mn")], p = [...document.querySelectorAll(".mp")], v = [...document.querySelectorAll(".mv")];
  R.menu = R.menu.map((m, i) => n[i] ? { ...m, n: n[i].value, p: +p[i].value || 0, v: v[i].value === "1" } : m);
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
