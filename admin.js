import { db, auth, esc, sOf, isFinal, isOpen, next, stepName, commission, itemSales, isGoogle, dayStr } from "./firebase.js";
import { slabFee, localDate, milkDue, milkDone, routeOrder, mapLinks } from "./route.js";
import { firebaseConfig, ADMIN_EMAIL, USER_DOMAIN } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";
import { collection, query, where, getDocs, getDoc, doc, setDoc, updateDoc, deleteDoc, onSnapshot, arrayUnion, serverTimestamp, addDoc, deleteField, writeBatch, increment } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { enableSound, ring, isOn, silence, testSound } from "./alarm.js";

const app = document.getElementById("app"), $ = id => document.getElementById(id);
const storage = getStorage();
let adminBanners = [], editingBannerId = null;
const sauth = getAuth(initializeApp(firebaseConfig, "sec"));   // second auth, only used to create logins
const toEmail = s => { s = s.trim().toLowerCase(); return s.includes("@") ? s : s + "@" + USER_DOMAIN; };
const base = location.origin + location.pathname.replace(/[^/]*$/, "");
let unsub = null, first = true, rid = null, R = null, ORD = [], OF = null;
let PLAT = { pfBelow: 150, pfPct: 5, commission: 15 };
let AR = [], AO = [], af = "all", aq = "", asort = "sales", amonth = "";
const ACT = { confirmed: "✅ Accept order", preparing: "👨‍🍳 Start preparing", out_for_delivery: "🛵 Out for delivery", delivered: "📦 Mark delivered", served: "🍽️ Mark served" };
const ym0 = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };

onAuthStateChanged(auth, u => {
  if (unsub) { unsub(); unsub = null; }
  ring(false); syncTracking([]);
  if (!u || !u.email || isGoogle(u)) return login(u ? "Please login with your restaurant username and password." : "");
  u.email.toLowerCase() === ADMIN_EMAIL.toLowerCase() ? superDash() : startRest(u);
});
function login(msg = "") {
  app.innerHTML = `<img class="blogo" src="logo.png" alt="ApnaDish"><h1 style="text-align:center">Partner login</h1><div class="card"><input id="e" placeholder="Username" autocapitalize="none"><input id="p" type="password" placeholder="Password"><button class="big" id="go">Login</button><div class="err">${esc(msg)}</div></div>`;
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
async function mkUser(un, pw) {
  if (!/^[a-z0-9._-]{3,}$/.test(un)) throw { code: "bad-username" };
  const c = await createUserWithEmailAndPassword(sauth, un + "@" + USER_DOMAIN, pw);
  await signOut(sauth); return c.user.uid;
}
const errTxt = e => e.code === "auth/email-already-in-use" ? "Username already taken." : e.code === "bad-username" ? "Username: 3+ letters/numbers only." : e.code === "auth/weak-password" ? "Password must be 6+ characters." : "Failed (" + (e.code || e.message) + ")";

/* ---------------- CSV ---------------- */
const cell = v => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
function csvOf(orders, names) {
  const head = ["Date", "Time", "Order ID", "Restaurant", "Type", "Table", "Status", "Customer", "Phone", "Address", "Items", "Item total", "Delivery fee", "Platform fee", "Total", "Payment", "UPI paid", "Delivery boy", "Free reward", "Offer discount"];
  const rows = orders.slice().sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0)).map(o => {
    const d = o.createdAt ? new Date(o.createdAt.seconds * 1000) : null;
    return [d ? d.toLocaleDateString("en-IN") : (o.day || ""), d ? d.toLocaleTimeString("en-IN") : "", o.id.slice(0, 6).toUpperCase(), names[o.rid] || o.rname || o.rid,
      o.mode === "delivery" ? "Delivery" : "Dine-in", o.table || "", stepName(o), o.name || o.cname || "", o.phone || "", o.mode === "delivery" ? (o.addr || "") : "",
      (o.items || []).map(x => x.q + " x " + x.n).join("; "), o.sub ?? "", o.fee ?? "", o.pf ?? "", o.total, o.pay || "", o.pay === "UPI" ? (o.paid ? "Yes" : "No") : "", o.boy ? o.boy.n : "", o.redeem ? o.reward : "", o.delOff || 0].map(cell).join(",");
  });
  return [head.map(cell).join(","), ...rows].join("\r\n");
}
function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv;charset=utf-8" }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

/* ---------------- Sound + live location helpers ---------------- */
function sndUI(n, what) {
  const el = $("snd"); if (!el) return;
  const red = "background:rgba(224,49,49,.15);color:#e03131";
  if (!isOn()) {
    el.innerHTML = `<button class="big" id="sndon" style="margin-bottom:10px">🔔 Tap to turn ON order sound</button>${n ? `<div class="banner" style="${red}">${n} ${what} waiting. Sound is OFF!</div>` : ""}`;
    $("sndon").onclick = async () => { if (await enableSound()) ring(n > 0); sndUI(n, what); };
    return;
  }
  el.innerHTML = n ? `<div class="banner" style="${red}">🔔 ${n} ${what} waiting! <button id="sndmute" style="margin-left:6px">Silence 1 min</button></div>`
    : `<div class="banner">🔔 Sound ON · screen stays awake <button id="sndtest" style="margin-left:6px">🔊 Test</button></div><div class="mu" style="margin:-4px 0 8px">Set your phone media volume to maximum.</div>`;
  const m = $("sndmute"); if (m) m.onclick = () => silence(60000);
  const t = $("sndtest"); if (t) t.onclick = () => testSound();
}
function alarm(n, what) { ring(n > 0); sndUI(n, what); }
let watchId = null, lastW = { t: 0, lat: 0, lng: 0 }, trackIds = [];
const dist = (a, b, c, d) => { const p = Math.PI / 180, x = (c - a) * p, y = (d - b) * p * Math.cos(a * p); return Math.sqrt(x * x + y * y) * 6371000; };
function syncTracking(ids) {
  trackIds = ids;
  if (ids.length && watchId === null && navigator.geolocation) {
    watchId = navigator.geolocation.watchPosition(onPos, () => { const g = $("gps"); if (g) g.textContent = "⚠️ Please allow location access so the customer can track you."; }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
  }
  if (!ids.length && watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; const g = $("gps"); if (g) g.textContent = ""; }
}
function onPos(p) {
  const la = p.coords.latitude, lo = p.coords.longitude, now = Date.now(), dt = now - lastW.t;
  if (dt < 15000) return;
  if (dt < 30000 && dist(lastW.lat, lastW.lng, la, lo) < 30) return;
  lastW = { t: now, lat: la, lng: lo };
  trackIds.forEach(id => setDoc(doc(db, "tracking", id), { lat: la, lng: lo, ts: serverTimestamp(), boyUid: auth.currentUser ? auth.currentUser.uid : "" }).catch(() => {}));
  const g = $("gps"); if (g) g.textContent = "📡 Sharing live location · " + new Date().toLocaleTimeString("en-IN");
}

/* ================= PLATFORM ADMIN ================= */
let stopMilkWatch = null;
function superDash() {
  amonth = amonth || ym0();
  app.innerHTML = `<div class="row"><div class="brand" style="margin:0"><div class="hmark" style="background:var(--card);box-shadow:var(--sh)"><img src="logo-mark.png" alt=""></div><b>ApnaDish Admin</b></div><button id="out">Logout</button></div>
  <div class="tiles" id="tiles" style="margin-top:12px"></div>
  <div class="card"><div class="row"><div style="flex:1"><label>Month</label><input type="month" id="mo" value="${amonth}" style="margin:0"></div><button id="exp" style="margin-top:16px">⬇️ Export CSV</button></div>
    <div class="mu" style="margin-top:6px">CSV has all restaurants' orders for this month (opens in Excel / Google Sheets).</div></div>
  <input id="sq" placeholder="🔍 Search restaurant, link id or username" value="${esc(aq)}">
  <div class="row" style="margin-bottom:8px"><div class="chips" id="sf" style="padding:0"></div><select id="ss" style="width:auto;margin:0"><option value="sales">Top sales</option><option value="orders">Most orders</option><option value="name">Name A-Z</option></select></div>
  <div id="list"><div class="mu">Loading…</div></div>
  <details class="card"><summary><b>⚙️ Platform settings (fees and commission)</b></summary>
    <label>Customer platform fee applies on home delivery orders below ₹</label><input id="ps-th" type="number" value="${PLAT.pfBelow}">
    <label>Platform fee % of order value (0 = off)</label><input id="ps-pct" type="number" step="0.5" value="${PLAT.pfPct}">
    <label>Default restaurant commission % per completed order</label><input id="ps-com" type="number" step="0.5" value="${PLAT.commission}">
    <label>Milk delivery: centre latitude / longitude</label><div class="row" style="gap:8px"><input id="ps-mlat" placeholder="Latitude" value="${PLAT.milkLat ?? ""}" style="margin:0"><input id="ps-mlng" placeholder="Longitude" value="${PLAT.milkLng ?? ""}" style="margin:0"></div>
    <button id="ps-mloc" style="width:100%;margin:8px 0">📍 Use my current location (milk centre)</button>
    <label>Milk delivery area (km, 0 = no limit)</label><input id="ps-mkm" type="number" step="0.5" value="${PLAT.milkKm || 0}">
    <label>Offer: free delivery for each customer's first … orders (0 = off)</label><input id="ps-fn" type="number" min="0" value="${PLAT.freeOrders || 0}">
    <label>Minimum item total for this offer ₹ (the fee is taken from your commission)</label><input id="ps-fm" type="number" min="0" value="${PLAT.freeMin ?? 249}">
    <label>Food delivery fee by distance: near limit (km)</label><input id="ps-snk" type="number" step="0.5" value="${PLAT.slabNearKm ?? 2}">
    <label>Fee up to that distance ₹</label><input id="ps-snf" type="number" value="${PLAT.slabNearFee ?? 20}">
    <label>Fee beyond it ₹ (0 = use each restaurant's own fee)</label><input id="ps-sff" type="number" value="${PLAT.slabFarFee ?? 30}">
    <label>Milk one-time delivery fee ₹</label><input id="ps-milkfee" type="number" value="${PLAT.milkFee ?? 10}">
    <button class="big" id="ps-save">Save settings</button><div class="mu" id="ps-m" style="margin-top:6px">Customers see the platform fee only at order time, when it applies. Dine-in orders have no platform fee.</div></details>
  <details class="card"><summary><b>🛵 Delivery boys</b></summary>
    <div class="mu">These delivery boys get orders from all restaurants.</div><div id="db-list"></div>
    <div id="db-form"><input id="b-n" placeholder="Name"><input id="b-p" type="tel" placeholder="Phone"><input id="b-u" placeholder="Login username" autocapitalize="none"><input id="b-w" placeholder="Password (6+)"><button class="big" id="b-add">Add delivery boy</button><div class="err" id="b-e"></div></div></details>
  <details class="card"><summary><b>➕ Create restaurant + login</b></summary>
    <input id="cn" placeholder="Restaurant name"><input id="cid" placeholder="Link id (letters, e.g. dawath)" autocapitalize="none"><input id="cwa" placeholder="Restaurant phone with 91">
    <input id="cu" placeholder="Login username" autocapitalize="none"><input id="cp" placeholder="Temporary password (6+)"><input id="cf" type="number" placeholder="Monthly plan fee ₹ (default 499)">
    <button class="big" id="mk">Create</button><div class="err" id="er"></div></details>
  <details class="card" id="banner-admin" open><summary><b>🖼️ Customer home banners</b></summary>
    <div class="mu" style="margin:4px 0 10px">Choose an image from your phone gallery. It uploads to Firebase Storage and the banner is saved in Firestore.</div>
    <label>Banner title</label><input id="bn-title" placeholder="30% OFF ON BIRYANI">
    <label>Subtitle</label><input id="bn-sub" placeholder="Delicious food, delivered fresh!">
    <label>Button text</label><input id="bn-btn" placeholder="ORDER NOW" value="ORDER NOW">
    <label>Click destination URL (optional)</label><input id="bn-url" type="url" placeholder="https://... or delivery.html">
    <label>Banner image (JPG, PNG or WEBP)</label><input id="bn-file" type="file" accept="image/jpeg,image/png,image/webp">
    <img id="bn-preview" alt="Banner preview" style="display:none;width:100%;max-height:180px;object-fit:cover;border-radius:12px;margin:4px 0 8px">
    <label>Display order (smaller number first)</label><input id="bn-order" type="number" min="0" value="1">
    <label style="display:flex;align-items:center;gap:8px"><input id="bn-active" type="checkbox" checked style="width:auto;margin:0"> Active – show to customers</label>
    <button class="big" id="bn-save">Upload & save banner</button><button id="bn-cancel" style="width:100%;margin-top:7px;display:none">Cancel edit</button><div class="mu" id="bn-msg" style="margin-top:7px"></div>
    <div class="sect">Saved banners</div><div id="bn-list"><div class="mu">Loading banners…</div></div>
  </details>
  <details class="card" id="milk-admin" open><summary><b>🥛 ApnaDish Milk – Orders & Subscriptions</b></summary>
    <div class="tiles" id="milk-tiles" style="margin:10px 0"></div>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button data-milk-tab="orders" class="chip on">One-time orders</button><button data-milk-tab="subs" class="chip">Subscriptions</button><button data-milk-tab="route" class="chip">🛵 Assign route</button><button id="milk-refresh" class="chip">Refresh</button></div>
    <div id="snd"></div>
    <div class="card" style="margin:8px 0"><b>Milk stock</b><div class="row" style="gap:8px;margin-top:6px"><input type="date" id="mo-date" style="margin:0"><button id="mo-set">🚫 Out of stock</button><button id="mo-clear">✅ In stock</button></div><div class="mu" id="mo-msg" style="margin-top:6px"></div></div>
    <div id="milk-admin-list" class="mu">Loading milk orders…</div>
  </details>
  <details class="card"><summary><b>🎨 Appearance</b></summary>${window.ApnaTheme ? ApnaTheme.html() : ""}</details>
  <details class="card"><summary><b>🔑 Change my password</b></summary>${pwHTML("a")}</details>
  <div class="card mu">Home delivery page:<br><b style="word-break:break-all">${esc(base)}delivery.html</b></div>`;
  $("ss").value = asort;
  $("out").onclick = () => signOut(auth); $("ago").onclick = () => changePw("a"); $("mk").onclick = createRest;
  setupBannerAdmin();
  setupBoyAdmin();
  setupMilkAdmin();
  if (stopMilkWatch) stopMilkWatch();
  let seen = -1;
  stopMilkWatch = onSnapshot(query(collection(db, "milkOrders"), where("status", "==", "pending")), q => {
    const n = q.docs.filter(d => d.data().deliverySlot === "Now" && d.data().startDate === localDate()).length;
    alarm(n, "instant milk order(s)");
    if (seen >= 0 && q.docs.length !== seen) loadMilkAdmin();
    seen = q.docs.length;
  }, () => {});
  unsub = () => { stopMilkWatch(); stopMilkWatch = null; };
  $("ps-save").onclick = async () => {
    const v = { pfBelow: Math.max(0, +$("ps-th").value || 0), pfPct: Math.max(0, +$("ps-pct").value || 0), commission: Math.max(0, +$("ps-com").value || 0), freeOrders: Math.max(0, Math.floor(+$("ps-fn").value || 0)), freeMin: Math.max(0, +$("ps-fm").value || 0), slabNearKm: Math.max(0, +$("ps-snk").value || 0), slabNearFee: Math.max(0, +$("ps-snf").value || 0), slabFarFee: Math.max(0, +$("ps-sff").value || 0), milkFee: Math.max(0, +$("ps-milkfee").value || 0) };
    const mlat = parseFloat($("ps-mlat").value), mlng = parseFloat($("ps-mlng").value), mkm = Math.max(0, +$("ps-mkm").value || 0);
    if (mkm > 0 && !(isFinite(mlat) && isFinite(mlng))) { $("ps-m").textContent = "Set the milk centre location first."; return; }
    Object.assign(v, { milkKm: mkm, milkLat: isFinite(mlat) ? mlat : null, milkLng: isFinite(mlng) ? mlng : null, milkCos: isFinite(mlat) ? Math.cos(mlat * Math.PI / 180) : null });
    try { await setDoc(doc(db, "settings", "platform"), v, { merge: true }); PLAT = { ...PLAT, ...v }; $("ps-m").textContent = "Saved ✓"; load(); } catch (e) { $("ps-m").textContent = "Could not save."; }
  };
  $("ps-mloc").onclick = () => navigator.geolocation?.getCurrentPosition(p => { $("ps-mlat").value = p.coords.latitude.toFixed(6); $("ps-mlng").value = p.coords.longitude.toFixed(6); }, () => { $("ps-m").textContent = "Allow location access."; }, { enableHighAccuracy: true, timeout: 20000 });
  $("mo").onchange = () => { amonth = $("mo").value || ym0(); load(); };
  $("sq").oninput = e => { aq = e.target.value; renderList(); };
  $("ss").onchange = e => { asort = e.target.value; renderList(); };
  $("exp").onclick = () => { const names = {}; AR.forEach(r => names[r.id] = r.name); if (!AO.length) { alert("No orders in this month."); return; } download("apnadish-orders-" + amonth + ".csv", csvOf(AO, names)); };
  $("list").addEventListener("click", async e => {
    const t = e.target.closest("[data-edit],[data-act]"); if (!t) return;
    if (t.dataset.edit) return adminEdit(t.dataset.edit);
    await updateDoc(doc(db, "restaurants", t.dataset.act), { active: t.dataset.to === "1" }); load();
  });
  load();
}
let milkAdminTab = "orders", milkOrdersCache = [], milkSubsCache = [];
async function setupMilkAdmin() {
  const box = $("milk-admin-list"); if (!box) return;
  document.querySelectorAll("[data-milk-tab]").forEach(b => b.onclick = () => {
    milkAdminTab = b.dataset.milkTab;
    document.querySelectorAll("[data-milk-tab]").forEach(x => x.classList.toggle("on", x === b));
    renderMilkAdmin();
  });
  $("milk-refresh").onclick = loadMilkAdmin;
  const showStock = () => { $("mo-msg").textContent = PLAT.milkOutDate && PLAT.milkOutDate >= localDate() ? "Out of stock on " + PLAT.milkOutDate + ": one-time orders for that day are blocked." : "In stock."; };
  const setStock = async milkOutDate => {
    try { await setDoc(doc(db, "settings", "platform"), { milkOutDate }, { merge: true }); PLAT.milkOutDate = milkOutDate; showStock(); }
    catch (e) { $("mo-msg").textContent = "Could not save (" + (e.code || e.message) + ")."; }
  };
  $("mo-date").value = localDate();
  $("mo-set").onclick = () => setStock($("mo-date").value || localDate());
  $("mo-clear").onclick = () => setStock("");
  getDoc(doc(db, "settings", "platform")).then(p => { if (p.exists()) PLAT.milkOutDate = p.data().milkOutDate || ""; showStock(); }).catch(() => {});
  box.addEventListener("click", async e => {
    const b = e.target.closest("[data-milk-update],[data-milk-paid]"); if (!b) return;
    const isSub = b.dataset.collection === "milkSubscriptions", id = b.dataset.milkUpdate || b.dataset.milkPaid;
    const col = isSub ? "milkSubscriptions" : "milkOrders";
    try {
      if (b.dataset.milkPaid) await updateDoc(doc(db,col,id), { paid: true, paymentStatus: "paid", paidAt: serverTimestamp() });
      else await updateDoc(doc(db,col,id), { status: b.dataset.status, updatedAt: serverTimestamp() });
      await loadMilkAdmin();
    } catch(err) { alert("Could not update milk record: " + (err.code || err.message)); }
  });
  await loadMilkAdmin();
}
async function loadMilkAdmin() {
  const box = $("milk-admin-list"); if (!box) return;
  box.textContent = "Loading milk orders and subscriptions…";
  try {
    const [os, ss] = await Promise.all([getDocs(collection(db,"milkOrders")), getDocs(collection(db,"milkSubscriptions"))]);
    milkOrdersCache = os.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
    milkSubsCache = ss.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
    const all=[...milkOrdersCache,...milkSubsCache];
    const pending=all.filter(x=>["pending","confirmed","active"].includes(x.status)).length;
    const revenue=all.filter(x=>x.paid===true||x.paymentStatus==="paid").reduce((n,x)=>n+(Number(x.total)||0),0);
    $("milk-tiles").innerHTML=`<div class="tile"><b>${milkOrdersCache.length}</b><span>One-time orders</span></div><div class="tile"><b>${milkSubsCache.length}</b><span>Subscriptions</span></div><div class="tile"><b>${pending}</b><span>Active / pending</span></div><div class="tile"><b>₹${revenue.toLocaleString("en-IN")}</b><span>Paid total</span></div>`;
    renderMilkAdmin();
  } catch(e) { box.textContent="Could not load milk records ("+(e.code||e.message)+"). Check Firestore rules."; }
}
function renderMilkAdmin() {
  const box=$("milk-admin-list"); if(!box)return;
  if(milkAdminTab==="route") return renderMilkRoute(box);
  const rows=milkAdminTab==="orders"?milkOrdersCache:milkSubsCache;
  if(!rows.length){box.innerHTML=`<div class="card mu">No ${milkAdminTab==="orders"?"one-time milk orders":"milk subscriptions"} found.</div>`;return;}
  box.innerHTML=rows.map(x=>{
    const sub=milkAdminTab==="subs", date=x.startDate||"-", paid=x.paid===true||x.paymentStatus==="paid";
    const status=String(x.status||"pending");
    const dateTxt=x.createdAt?.seconds?new Date(x.createdAt.seconds*1000).toLocaleString("en-IN"):"";
    return `<article class="card" style="margin:9px 0;padding:12px"><div class="row"><b>${esc(x.customerName||"Customer")}</b><span class="pill">${esc(status)}</span></div>
      <div class="mu">${esc(x.phone||"")} · ${esc(x.quantityMl===1000?"1 Litre":"500 ml")} · ${esc(x.deliverySlot||"Morning")}</div>
      <div style="margin:7px 0"><b>₹${Number(x.total||0).toLocaleString("en-IN")}</b> · ${esc(sub?(x.plan||"")+" / "+(x.days||0)+" days":"One-time order")} · ${paid?"Paid":"Payment pending"}</div>
      <div class="mu">${esc(x.address||"")}${x.loc?` · <a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${Number(x.loc.lat)},${Number(x.loc.lng)}">📍 Map</a>`:""}<br>Start: ${esc(date)} ${dateTxt?"· Placed: "+esc(dateTxt):""}</div>
      ${sub?`<div class="mu">Free milk days: ${Number(x.freeMilkDays||0)} · Free delivery · ${Number(x.quantityMl||500)} ml per day</div>`:`<div class="mu">Delivery fee: ₹${Number(x.deliveryFee??10)}</div>`}
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px"><select data-status-select="${x.id}" data-collection="${sub?"milkSubscriptions":"milkOrders"}" style="flex:1;min-width:140px;margin:0"><option value="pending" ${status==="pending"?"selected":""}>Pending</option><option value="confirmed" ${status==="confirmed"?"selected":""}>Confirmed</option><option value="active" ${status==="active"?"selected":""}>Active</option><option value="delivered" ${status==="delivered"?"selected":""}>Delivered</option><option value="paused" ${status==="paused"?"selected":""}>Paused</option><option value="cancelled" ${status==="cancelled"?"selected":""}>Cancelled</option></select>
      <button data-milk-update="${x.id}" data-collection="${sub?"milkSubscriptions":"milkOrders"}" data-status="${status}" onclick="this.dataset.status=this.parentElement.querySelector('select').value">Update status</button>
      ${!paid?`<button data-milk-paid="${x.id}" data-collection="${sub?"milkSubscriptions":"milkOrders"}">Mark paid</button>`:`<span class="pill p-delivered">Paid ✓</span>`}</div></article>`;
  }).join("");
}

/* milk delivery boys and route assignment */
let milkDate = "", milkSlot = "Morning";
async function renderMilkRoute(box) {
  milkDate = milkDate || localDate();
  let boys = [];
  try { boys = (await getDocs(collection(db, "milkBoys"))).docs.map(d => ({ uid: d.id, ...d.data() })); }
  catch (e) { box.textContent = "Could not load milk delivery boys (" + (e.code || e.message) + "). Publish the new Firestore rules."; return; }
  if (milkAdminTab !== "route") return;
  const all = [...milkOrdersCache.map(x => ({ ...x, col: "milkOrders" })), ...milkSubsCache.map(x => ({ ...x, col: "milkSubscriptions" }))];
  const due = routeOrder(all.filter(x => (x.deliverySlot || "Morning") === milkSlot && milkDue(x, x.col === "milkSubscriptions", milkDate)),
    PLAT.milkLat != null ? { lat: PLAT.milkLat, lng: PLAT.milkLng } : null);
  const name = uid => boys.find(b => b.uid === uid)?.n;
  box.innerHTML = `<div class="row" style="gap:8px"><input type="date" id="mr-date" value="${milkDate}" style="margin:0"><select id="mr-slot" style="margin:0">${["Now", "Morning", "Evening"].map(v => `<option ${v === milkSlot ? "selected" : ""}>${v}</option>`).join("")}</select></div>
    <div class="mu" style="margin:8px 0">${due.length} deliveries. Listed in route order. Confirm a subscription first so that it appears here.</div>
    ${due.map((x, i) => `<label class="card" style="display:block;margin:6px 0;color:var(--tx)"><input type="checkbox" class="mr-pick" value="${i}" ${x.boyUid ? "" : "checked"} style="width:auto;margin-right:8px"><b>${i + 1}. ${esc(x.customerName || "Customer")}</b> · ${x.quantityMl === 1000 ? "1 L" : "500 ml"}<div class="mu">${esc(x.address || "")}<br>${name(x.boyUid) ? "🛵 " + esc(name(x.boyUid)) : "Not assigned"}${milkDone(x, x.col === "milkSubscriptions", milkDate) ? " · ✅ Delivered" : ""}</div></label>`).join("")}
    <div class="row" style="gap:8px"><select id="mr-boy" style="margin:0;flex:1"><option value="">Unassign</option>${boys.map(b => `<option value="${esc(b.uid)}">${esc(b.n)}</option>`).join("")}</select><button class="act" id="mr-go">Assign selected</button></div>
    <div class="err" id="mr-e"></div>
    <details class="card" style="margin-top:10px"><summary><b>Milk delivery boys (${boys.length})</b></summary>
      ${boys.map(b => `<div class="row" style="padding:6px 0"><span>🛵 <b>${esc(b.n)}</b> · ${esc(b.ph)}<div class="mu">login: ${esc(b.un || "-")}</div></span><button data-mrm="${esc(b.uid)}">Remove</button></div>`).join("")}
      <input id="mb-n" placeholder="Name"><input id="mb-p" type="tel" placeholder="Phone"><input id="mb-u" placeholder="Login username" autocapitalize="none"><input id="mb-w" placeholder="Password (6+)"><button id="mb-add" class="big">Add milk delivery boy</button></details>`;
  const say = t => { $("mr-e").textContent = t; };
  $("mr-date").onchange = e => { milkDate = e.target.value || localDate(); renderMilkRoute(box); };
  $("mr-slot").onchange = e => { milkSlot = e.target.value; renderMilkRoute(box); };
  $("mr-go").onclick = async () => {
    const boyUid = $("mr-boy").value, picked = [...box.querySelectorAll(".mr-pick:checked")].map(c => due[+c.value]);
    if (!picked.length) return say("Select at least one delivery.");
    $("mr-go").disabled = true;
    try { await Promise.all(picked.map(x => updateDoc(doc(db, x.col, x.id), { boyUid }))); await loadMilkAdmin(); }
    catch (e) { say("Could not assign (" + (e.code || e.message) + ")."); $("mr-go").disabled = false; }
  };
  $("mb-add").onclick = async () => {
    const n = $("mb-n").value.trim(), ph = $("mb-p").value.trim(), un = $("mb-u").value.trim().toLowerCase(), pw = $("mb-w").value;
    if (!n || !ph) return say("Enter name and phone.");
    $("mb-add").disabled = true;
    try { const uid = await mkUser(un, pw); await setDoc(doc(db, "milkBoys", uid), { n, ph, un }); renderMilkRoute(box); }
    catch (e) { say(errTxt(e)); $("mb-add").disabled = false; }
  };
  box.querySelectorAll("[data-mrm]").forEach(b => b.onclick = async () => {
    if (!confirm("Remove this milk delivery boy?")) return;
    try { await deleteDoc(doc(db, "milkBoys", b.dataset.mrm)); renderMilkRoute(box); } catch (e) { say("Could not remove."); }
  });
}
function milkBoyDash(u, me) {
  let orders = [], subs = [], slot = new Date().getHours() < 13 ? "Morning" : "Evening", err = "";
  const draw = () => {
    const today = localDate();
    const mine = routeOrder([...orders.map(x => ({ ...x, col: "milkOrders" })), ...subs.map(x => ({ ...x, col: "milkSubscriptions" }))]
      .filter(x => (x.deliverySlot || "Morning") === slot && milkDue(x, x.col === "milkSubscriptions", today)),
      PLAT.milkLat != null ? { lat: PLAT.milkLat, lng: PLAT.milkLng } : null);
    const todo = mine.filter(x => !milkDone(x, x.col === "milkSubscriptions", today));
    app.innerHTML = `<div id="snd"></div><div class="row"><h1>🥛 ${esc(me.n)}</h1><button id="out">Logout</button></div>
      <div class="tabs">${["Now", "Morning", "Evening"].map(v => `<button class="${v === slot ? "on" : ""}" data-slot="${v}">${v}</button>`).join("")}</div>
      <div class="mu" style="margin-bottom:8px">Today ${today}: ${todo.length} to deliver, ${mine.length - todo.length} done</div>
      ${err ? `<div class="card err">${esc(err)}</div>` : ""}
      ${mapLinks(todo).map((l, i) => `<a class="btn big" style="display:block;margin-bottom:6px" target="_blank" rel="noopener" href="${esc(l)}">🗺️ Route part ${i + 1}</a>`).join("")}
      ${todo.map((x, i) => `<div class="card"><b>${i + 1}. ${esc(x.customerName || "Customer")}</b> · ${x.quantityMl === 1000 ? "1 Litre" : "500 ml"}<div class="mu">${esc(x.address || "")}</div>
        ${x.col === "milkOrders" && !x.paid ? `<div><b>Collect ₹${Number(x.total || 0)}</b></div>` : ""}
        <div class="row" style="gap:8px;margin-top:8px"><a class="btn" href="tel:${esc(x.phone || "")}">📞 Call</a>${x.loc ? `<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${Number(x.loc.lat)},${Number(x.loc.lng)}">📍 Map</a>` : ""}<button class="act" data-md="${esc(x.id)}" data-col="${x.col}">✅ Delivered</button></div></div>`).join("") || `<div class="card mu">Nothing left to deliver.</div>`}`;
    $("out").onclick = () => signOut(auth);
    app.querySelectorAll("[data-slot]").forEach(b => b.onclick = () => { slot = b.dataset.slot; draw(); });
    app.querySelectorAll("[data-md]").forEach(b => b.onclick = async () => {
      if (!confirm("Mark as delivered?")) return;
      const col = b.dataset.col, data = col === "milkOrders" ? { status: "delivered" } : { deliveredDates: [...(subs.find(x => x.id === b.dataset.md)?.deliveredDates || []), today] };
      try { err = ""; await updateDoc(doc(db, col, b.dataset.md), data); } catch (e) { err = "Could not save (" + (e.code || e.message) + ")."; draw(); }
    });
  };
  const watch = (col, set) => onSnapshot(query(collection(db, col), where("boyUid", "==", u.uid)), s => { set(s.docs.map(d => ({ id: d.id, ...d.data() }))); draw(); }, e => { err = e.code || e.message; draw(); });
  const a = watch("milkOrders", v => { orders = v; const n = v.filter(x => x.deliverySlot === "Now" && x.startDate === localDate() && !["delivered", "cancelled"].includes(x.status)).length; if (n) slot = "Now"; alarm(n, "instant milk order(s)"); }), b = watch("milkSubscriptions", v => subs = v);
  const t = setInterval(draw, 600000);
  unsub = () => { a(); b(); clearInterval(t); };
  draw();
}

function setupBannerAdmin() {
  const file = $("bn-file"), preview = $("bn-preview"), msg = $("bn-msg");
  if (!file) return;
  file.onchange = () => {
    const f = file.files && file.files[0];
    if (!f) { preview.style.display = "none"; preview.removeAttribute("src"); return; }
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { msg.textContent = "Please choose a JPG, PNG or WEBP image."; file.value = ""; return; }
    if (f.size > 8 * 1024 * 1024) { msg.textContent = "Image must be 8 MB or smaller."; file.value = ""; return; }
    preview.src = URL.createObjectURL(f); preview.style.display = "block"; msg.textContent = "Image selected. It will upload when you save.";
  };
  $("bn-save").onclick = saveBanner;
  $("bn-cancel").onclick = resetBannerForm;
  $("bn-list").onclick = async e => {
    const b = e.target.closest("[data-banner-edit],[data-banner-delete],[data-banner-toggle]"); if (!b) return;
    const item = adminBanners.find(x => x.id === (b.dataset.bannerEdit || b.dataset.bannerDelete || b.dataset.bannerToggle)); if (!item) return;
    if (b.dataset.bannerEdit) {
      editingBannerId = item.id; $("bn-title").value = item.title || ""; $("bn-sub").value = item.subtitle || "";
      $("bn-btn").value = item.buttonText || "ORDER NOW"; $("bn-url").value = item.targetUrl || ""; $("bn-order").value = item.order ?? 1;
      $("bn-active").checked = item.active !== false; file.value = ""; preview.src = item.imageUrl || ""; preview.style.display = item.imageUrl ? "block" : "none";
      $("bn-save").textContent = "Save banner changes"; $("bn-cancel").style.display = "block"; msg.textContent = "Editing banner. Choose a new image only if you want to replace it.";
      $("banner-admin").scrollIntoView({behavior:"smooth",block:"start"});
    } else if (b.dataset.bannerToggle) {
      try { await updateDoc(doc(db,"banners",item.id),{active:item.active===false}); await loadAdminBanners(); }
      catch(err){ msg.textContent = "Could not update banner: "+(err.code||err.message); }
    } else if (b.dataset.bannerDelete) {
      if (!confirm("Delete this banner?")) return;
      try { if (item.storagePath) await deleteObject(storageRef(storage,item.storagePath)).catch(()=>{}); await deleteDoc(doc(db,"banners",item.id)); await loadAdminBanners(); if(editingBannerId===item.id) resetBannerForm(); }
      catch(err){ msg.textContent = "Could not delete banner: "+(err.code||err.message); }
    }
  };
  loadAdminBanners();
}
async function loadAdminBanners() {
  const box=$("bn-list"); if(!box) return;
  try {
    const snap=await getDocs(collection(db,"banners"));
    adminBanners=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.order||0)-(b.order||0));
    box.innerHTML=adminBanners.map(x=>`<div class="card" style="padding:9px"><div class="row" style="align-items:flex-start"><img src="${esc(x.imageUrl||"")}" alt="" style="width:96px;height:62px;object-fit:cover;border-radius:9px"><div style="flex:1;min-width:0"><b>${esc(x.title||"Untitled banner")}</b><div class="mu">${esc(x.subtitle||"")}</div><span class="pill ${x.active===false?"p-cancelled":"p-delivered"}">${x.active===false?"Inactive":"Active"}</span></div></div><div class="row" style="margin-top:8px;flex-wrap:wrap"><button data-banner-edit="${x.id}">Edit</button><button data-banner-toggle="${x.id}">${x.active===false?"Activate":"Deactivate"}</button><button data-banner-delete="${x.id}" class="danger">Delete</button></div></div>`).join("")||`<div class="mu">No banners yet. Add your first banner above.</div>`;
  } catch(e){box.textContent="Could not load banners ("+(e.code||e.message)+"). Check Firestore rules.";}
}
async function shrink(file) {
  try {
    const img = await createImageBitmap(file), k = Math.min(1, 1200 / img.width), c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise(r => c.toBlob(r, "image/webp", .82));
    return out && out.size < file.size ? out : file;
  } catch (e) { return file; }
}
async function saveBanner() {
  const msg=$("bn-msg"), button=$("bn-save"), file=$("bn-file").files?.[0];
  const title=$("bn-title").value.trim(), subtitle=$("bn-sub").value.trim(), targetUrl=$("bn-url").value.trim();
  if(!title){msg.textContent="Enter a banner title.";return;}
  if(!editingBannerId && !file){msg.textContent="Choose a banner image from your phone.";return;}
  if(targetUrl && !/^(https:\/\/|http:\/\/|\/|\.\/|[a-zA-Z0-9_-]+\.html)/.test(targetUrl)){msg.textContent="Enter a valid website URL or a page in this app.";return;}
  button.disabled=true; msg.textContent="Uploading image and saving banner…";
  try {
    const old=adminBanners.find(x=>x.id===editingBannerId); let imageUrl=old?.imageUrl||"", storagePath=old?.storagePath||"";
    if(file){
      if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>8*1024*1024) throw new Error("Choose JPG, PNG or WEBP up to 8 MB.");
      const safe=file.name.toLowerCase().replace(/[^a-z0-9._-]/g,"-"); storagePath=`banners/${Date.now()}-${safe}`;
      const small=await shrink(file); const uploaded=await uploadBytes(storageRef(storage,storagePath),small,{contentType:small.type||file.type}); imageUrl=await getDownloadURL(uploaded.ref);
      if(old?.storagePath) await deleteObject(storageRef(storage,old.storagePath)).catch(()=>{});
    }
    const data={title,subtitle,buttonText:$("bn-btn").value.trim()||"ORDER NOW",targetUrl,imageUrl,storagePath,order:Math.max(0,Number($("bn-order").value)||0),active:$("bn-active").checked,updatedAt:serverTimestamp()};
    if(editingBannerId) await updateDoc(doc(db,"banners",editingBannerId),data); else await addDoc(collection(db,"banners"),{...data,createdAt:serverTimestamp()});
    msg.textContent="Banner saved successfully. Customers will receive the update live."; resetBannerForm(); await loadAdminBanners();
  } catch(e){msg.textContent="Save failed: "+(e.code||e.message||"unknown error")+". Check Firebase Storage setup and rules.";}
  finally{button.disabled=false;}
}
function resetBannerForm(){
  editingBannerId=null; ["bn-title","bn-sub","bn-url"].forEach(id=>$(id).value=""); $("bn-btn").value="ORDER NOW"; $("bn-order").value="1"; $("bn-active").checked=true; $("bn-file").value=""; $("bn-preview").style.display="none"; $("bn-preview").removeAttribute("src"); $("bn-save").textContent="Upload & save banner"; $("bn-cancel").style.display="none"; $("bn-msg").textContent="";
}

function setupBoyAdmin() {
  const draw = async () => {
    let boys = [];
    try { boys = (await getDocs(collection(db, "deliveryBoys"))).docs.map(d => ({ uid: d.id, ...d.data() })); }
    catch (e) { $("db-list").textContent = "Could not load (" + (e.code || e.message) + "). Publish the new Firestore rules."; return; }
    $("db-list").innerHTML = boys.map(b => `<div class="card row"><span>🛵 <b>${esc(b.n)}</b> · ${esc(b.ph)}<div class="mu">login: ${esc(b.un || "-")}</div></span><button data-rmb="${esc(b.uid)}">Remove</button></div>`).join("") || `<div class="mu" style="margin:8px 0">No delivery boys yet.</div>`;
    $("db-list").querySelectorAll("[data-rmb]").forEach(b => b.onclick = async () => {
      if (!confirm("Remove this delivery boy?")) return;
      try { await deleteDoc(doc(db, "deliveryBoys", b.dataset.rmb)); draw(); } catch (e) { $("b-e").textContent = "Could not remove (" + (e.code || e.message) + ")."; }
    });
  };
  $("b-add").onclick = async () => {
    const n = $("b-n").value.trim(), ph = $("b-p").value.trim(), un = $("b-u").value.trim().toLowerCase(), pw = $("b-w").value, er = $("b-e");
    if (!n || !ph) { er.textContent = "Enter name and phone."; return; }
    const btn = $("b-add"); btn.disabled = true;
    try {
      const uid = await mkUser(un, pw); await setDoc(doc(db, "deliveryBoys", uid), { n, ph, un });
      ["b-n", "b-p", "b-u", "b-w"].forEach(k => $(k).value = ""); er.textContent = ""; draw();
    } catch (e) { er.textContent = errTxt(e); }
    btn.disabled = false;
  };
  loadBoys = draw; draw();
}
let loadBoys = () => {};
// one-time move: old per-restaurant delivery boys go to the common list; restaurant logins are marked as partners
async function migrateStaff() {
  try {
    const old = {};
    AR.forEach(r => { if (r.boys) old[r.id] = r.boys; });
    (await getDocs(collection(db, "restaurantPrivate"))).docs.forEach(d => { old[d.id] = d.data().boys || []; });
    for (const id in old) {
      for (const b of old[id]) if (b.uid) await setDoc(doc(db, "deliveryBoys", b.uid), { n: b.n, ph: b.ph, un: b.un || "" });
      await deleteDoc(doc(db, "restaurantPrivate", id));
      const r = AR.find(x => x.id === id);
      if (r && (r.boys || r.boyUids?.length)) await updateDoc(doc(db, "restaurants", id), { boys: deleteField(), boyUids: deleteField() });
    }
    for (const r of AR) if (r.ownerUid) await setDoc(doc(db, "partners", r.ownerUid), { rid: r.id });
    if (Object.keys(old).length) loadBoys();
  } catch (e) { console.warn("Could not update delivery boy list (publish the new Firestore rules)", e); }
}
async function createRest() {
  const g = k => $(k).value.trim(), id = g("cid").toLowerCase().replace(/[^a-z0-9-]/g, ""), un = g("cu").toLowerCase(), er = $("er");
  if (!g("cn") || !id || !un || !g("cp")) { er.textContent = "Fill name, link id, username and password."; return; }
  try {
    if ((await getDoc(doc(db, "restaurants", id))).exists()) { er.textContent = "That link id already exists."; return; }
    const uid = await mkUser(un, g("cp"));
    await setDoc(doc(db, "restaurants", id), { name: g("cn"), wa: g("cwa"), desc: "", offers: [], fee: 20, free: 300, prep: 20, dtime: 15, loyalty: { every: 5, reward: "Free item" },
      blocked: [], menu: [{ n: "Sample item", p: 100, d: "", v: true, a: true }], ownerUid: uid, username: un, mustChange: true, active: true, open: true, flat: +g("cf") || 499 });
    await setDoc(doc(db, "partners", uid), { rid: id });
    er.textContent = "Created ✓ Give the username and temporary password to the restaurant."; load();
  } catch (e) { er.textContent = errTxt(e); }
}
async function load() {
  const [y, m] = amonth.split("-").map(Number), a = new Date(y, m - 1, 1), b = new Date(y, m, 1);
  try {
    const [rs, os, ps] = await Promise.all([getDocs(collection(db, "restaurants")), getDocs(query(collection(db, "orders"), where("createdAt", ">=", a), where("createdAt", "<", b))), getDoc(doc(db, "settings", "platform"))]);
    if (ps.exists()) { PLAT = { ...PLAT, ...ps.data() }; if ($("ps-th")) { $("ps-th").value = PLAT.pfBelow; $("ps-pct").value = PLAT.pfPct; $("ps-com").value = PLAT.commission; $("ps-mlat").value = PLAT.milkLat ?? ""; $("ps-mlng").value = PLAT.milkLng ?? ""; $("ps-mkm").value = PLAT.milkKm || 0; $("ps-fn").value = PLAT.freeOrders || 0; $("ps-fm").value = PLAT.freeMin ?? 249; $("ps-snk").value = PLAT.slabNearKm ?? 2; $("ps-snf").value = PLAT.slabNearFee ?? 20; $("ps-sff").value = PLAT.slabFarFee ?? 30; $("ps-milkfee").value = PLAT.milkFee ?? 10; } }
    AO = os.docs.map(d => ({ id: d.id, ...d.data() }));
    const S = {}; AO.forEach(o => { if (!isFinal(o)) return; const x = S[o.rid] || (S[o.rid] = { n: 0, s: 0, p: 0 }); x.n++; x.s += itemSales(o); if (o.mode !== "dinein") x.c = (x.c || 0) + itemSales(o); x.p += o.pf || 0; x.d = (x.d || 0) + (o.delOff || 0); });
    AR = rs.docs.map(d => ({ id: d.id, ...d.data() }));
    await migrateStaff();
    AR.forEach(r => { const x = S[r.id] || { n: 0, s: 0, p: 0 }; r._n = x.n; r._s = x.s; r._p = x.p; r._d = x.d || 0; r._din = x.s - (x.c || 0); r._f = commission(x.c || 0, r.rate ?? PLAT.commission) - r._d; });
    renderList();
  } catch (e) { $("list").textContent = "Could not load (" + (e.code || e.message) + ")."; }
}
function renderList() {
  if (!$("tiles") || !$("list")) return;
  const tf = AR.reduce((x, r) => x + r._f, 0), ts = AR.reduce((x, r) => x + r._s, 0), to = AR.reduce((x, r) => x + r._n, 0), tp = AR.reduce((x, r) => x + (r._p || 0), 0);
  $("tiles").innerHTML = `<div class="tile"><b>${AR.length}</b><span>Restaurants</span></div><div class="tile"><b>${to}</b><span>Completed orders</span></div><div class="tile"><b>₹${ts}</b><span>Total sales (items)</span></div><div class="tile"><b>₹${tf}</b><span>Commission</span></div><div class="tile"><b>₹${tp}</b><span>Customer platform fees</span></div><div class="tile"><b>₹${tf + tp}</b><span>Platform revenue</span></div>`;
  const cnt = { all: AR.length, on: AR.filter(r => r.active !== false && r.open !== false).length, off: AR.filter(r => r.active !== false && r.open === false).length, sus: AR.filter(r => r.active === false).length };
  $("sf").innerHTML = [["all", "All"], ["on", "🟢 Online"], ["off", "🔴 Offline"], ["sus", "⛔ Suspended"]].map(([k, l]) => `<button class="chip ${af === k ? "on" : ""}" data-f="${k}">${l} (${cnt[k]})</button>`).join("");
  document.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { af = b.dataset.f; renderList(); });
  const t = aq.trim().toLowerCase();
  let rows = AR.filter(r => (!t || (r.name + " " + r.id + " " + (r.username || "")).toLowerCase().includes(t)) &&
    (af === "all" || (af === "on" && r.active !== false && r.open !== false) || (af === "off" && r.active !== false && r.open === false) || (af === "sus" && r.active === false)));
  rows.sort((x, y) => asort === "name" ? x.name.localeCompare(y.name) : asort === "orders" ? y._n - x._n : y._s - x._s);
  $("list").innerHTML = rows.map(r => `<div class="card"><div class="row"><b>${esc(r.name)}</b><span><span class="chip2 ${r.active === false ? "c-sus" : "c-on"}">${r.active === false ? "Suspended" : "Active"}</span><span class="chip2 ${r.open === false ? "c-off" : "c-on"}">${r.open === false ? "Offline" : "Online"}</span></span></div>
    <div class="mu">/${esc(r.id)} · 👤 ${esc(r.username || "-")}</div>
    <div class="stats" style="margin:8px 0"><div class="stat"><b>${r._n}</b><span>Orders</span></div><div class="stat"><b>₹${r._s}</b><span>Sales</span></div><div class="stat"><b>₹${r._f}</b><span>${r._f < 0 ? "You owe" : "Commission"}</span></div></div>${r._din ? `<div class="mu" style="margin-bottom:8px">Dine-in sales ₹${r._din}: no commission.</div>` : ""}${r._d ? `<div class="mu" style="margin-bottom:8px">Free delivery offer: ₹${r._d} already taken off the commission.</div>` : ""}
    <div class="row"><button data-edit="${r.id}">✏️ Edit details</button><button data-act="${r.id}" data-to="${r.active === false ? 1 : 0}">${r.active === false ? "Activate" : "Suspend"}</button></div></div>`).join("") || `<div class="card mu">No restaurants found.</div>`;
}
async function adminEdit(id) {
  const s = await getDoc(doc(db, "restaurants", id)); if (!s.exists()) return superDash();
  const E = { id, ...s.data() };
  E.menu = E.menu || [];
  const v = x => esc(x ?? "");
  app.innerHTML = `<div class="row"><button id="bk">‹ All restaurants</button><button id="sv" class="act">Save all</button></div>
  <h1>${esc(E.name)}</h1><div class="mu">/${esc(id)} · login: ${esc(E.username || "-")}</div><div class="banner" id="sm0" style="display:none"></div>
  <div class="sect">Basic</div><div class="card"><label>Restaurant name</label><input id="e-name" value="${v(E.name)}"><label>Food photos for the home page card (max 4)</label><textarea id="e-ph" rows="3" placeholder="One image link per line">${v((E.photos || []).join("\n"))}</textarea><input type="file" id="e-phf" accept="image/*" multiple><div class="mu" id="e-phm">Choose photos to upload, then press Save.</div><label>Restaurant logo image URL</label><input id="e-logo" type="url" placeholder="https://... logo image link" value="${v(E.logoUrl)}"><div class="mu">Paste a public image URL (square PNG/JPG/WebP recommended). Customers will see this logo on restaurant cards.</div><label>Description (customers see this)</label><textarea id="e-desc">${v(E.desc)}</textarea><label>Restaurant phone / WhatsApp (with 91)</label><input id="e-wa" type="tel" value="${v(E.wa)}"></div>
  <div class="sect">Offers</div><div class="card"><label>One offer per line</label><textarea id="e-off">${esc((E.offers || []).join("\n"))}</textarea></div>
  <div class="sect">Menu prices for home delivery</div><div class="card"><div class="mu" style="margin-bottom:8px">Dine-in (table QR) customers see the restaurant price. Home delivery customers see the delivery price you enter here. Leave blank to use the restaurant price.</div>
    ${E.menu.map((m, i) => `<div class="row" style="padding:6px 0;gap:8px"><span style="flex:1">${m.v === false ? "🔴" : "🟢"} ${esc(m.n)}<div class="mu">Restaurant price: ₹${m.p}</div></span><input id="dp-${i}" type="number" placeholder="₹${m.p}" value="${m.dp > 0 ? m.dp : ""}" style="width:100px;margin:0"></div>`).join("") || `<div class="mu">No menu items yet.</div>`}</div>
  <div class="sect">Delivery and timing</div><div class="card"><label>Delivery fee ₹</label><input id="e-fee" type="number" value="${E.fee ?? 0}"><label>Free delivery above ₹ (0 = never)</label><input id="e-free" type="number" value="${E.free ?? 0}">
    <label>Food ready time (minutes)</label><input id="e-prep" type="number" value="${E.prep || 20}"><label>Delivery travel time (minutes)</label><input id="e-dt" type="number" value="${E.dtime || 15}">
    <label>Home delivery area limit (km, 0 = no limit)</label><input id="e-rad" type="number" step="0.5" value="${E.radius || 0}"><label>Dine-in allowed within (meters, 0 = no check)</label><input id="e-dine" type="number" value="${Math.round((E.dineKm || 0) * 1000)}"></div>
  <div class="sect">Restaurant location (needed for distance limits)</div><div class="card"><div class="row" style="gap:8px"><input id="e-lat" placeholder="Latitude" value="${E.lat ?? ""}" style="margin:0"><input id="e-lng" placeholder="Longitude" value="${E.lng ?? ""}" style="margin:0"></div>
    <button id="e-loc" style="width:100%;margin-top:8px">📍 Use my current location (stand at the restaurant)</button></div>
  <div class="sect">Payments and plan</div><div class="card"><label>UPI ID (e.g. name@okbank)</label><input id="e-upi" value="${v(E.upi)}" autocapitalize="none"><label>Commission % on completed orders (blank = default ${PLAT.commission}%)</label><input id="e-rate" type="number" step="0.5" value="${E.rate ?? ""}"></div>
  <div class="sect">Loyalty</div><div class="card"><label>Every how many visits is one free (0 = off)</label><input id="e-ev" type="number" value="${(E.loyalty && E.loyalty.every) || 0}"><label>Reward (e.g. Free Gulab Jamun)</label><input id="e-er" value="${v(E.loyalty && E.loyalty.reward)}"></div>
  <div class="sect">Restaurant login</div><div class="card mu">Current username: <b>${esc(E.username || "-")}</b>. Forgot password? Create a new login.<input id="l-u" placeholder="New username" autocapitalize="none" style="margin-top:8px"><input id="l-p" placeholder="New temporary password"><button id="l-go" style="width:100%">Create new login</button><div class="err" id="l-e"></div></div>
  <div class="sect">Orders</div><div class="card"><button id="ex" style="width:100%">⬇️ Export this restaurant's orders (${amonth || ym0()})</button><div class="mu" id="xr" style="margin-top:6px"></div></div>
  <div class="sect">Danger zone</div><div class="card"><button class="danger" id="dl">🗑 Delete this restaurant</button><div class="mu" style="margin-top:6px">Removes the restaurant from the app. Past orders stay in the database.</div></div>`;
  const flash = t => { const m = $("sm0"); m.style.display = "block"; m.textContent = t; m.scrollIntoView({ behavior: "smooth", block: "center" }); };
  $("bk").onclick = () => superDash();
  $("e-phf").onchange = async ev => {
    const files = [...ev.target.files], box = $("e-ph"), m = $("e-phm"), have = box.value.split("\n").filter(x => x.trim());
    ev.target.disabled = true;
    try {
      for (const file of files.slice(0, 4 - have.length)) {
        m.textContent = "Uploading " + file.name + "…";
        const small = await shrink(file), safe = file.name.toLowerCase().replace(/[^a-z0-9._-]/g, "-");
        const up = await uploadBytes(storageRef(storage, `banners/rest-${id}-${Date.now()}-${safe}`), small, { contentType: small.type || file.type });
        have.push(await getDownloadURL(up.ref)); box.value = have.join("\n");
      }
      m.textContent = have.length >= 4 && files.length ? "Maximum 4 photos. Press Save." : "Uploaded. Press Save.";
    } catch (e) { m.textContent = "Upload failed (" + (e.code || e.message) + "). You can paste image links instead."; }
    ev.target.disabled = false;
  };
  $("e-loc").onclick = () => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => { $("e-lat").value = p.coords.latitude.toFixed(6); $("e-lng").value = p.coords.longitude.toFixed(6); }, () => flash("Could not get location. Allow location access."), { enableHighAccuracy: true, timeout: 20000 }) : 0;
  $("sv").onclick = async () => {
    const g = k => $(k).value, num = (k, d = 0) => (+g(k)) || d;
    const lat = g("e-lat").trim() === "" || !isFinite(+g("e-lat")) ? null : +g("e-lat"), lng = g("e-lng").trim() === "" || !isFinite(+g("e-lng")) ? null : +g("e-lng"), upi = g("e-upi").trim();
    const data = { photos: g("e-ph").split("\n").map(x => x.trim()).filter(Boolean).slice(0, 4), name: g("e-name").trim() || E.name, logoUrl: g("e-logo").trim(), desc: g("e-desc"), wa: g("e-wa").trim(), offers: g("e-off").split("\n").map(x => x.trim()).filter(Boolean),
      fee: num("e-fee"), free: num("e-free"), prep: Math.max(1, num("e-prep", 20)), dtime: Math.max(0, num("e-dt", 15)), radius: Math.max(0, num("e-rad")), dineKm: Math.max(0, num("e-dine") / 1000),
      lat, lng, cosLat: lat == null ? null : Math.cos(lat * Math.PI / 180), upi: /^[\w.\-]{2,}@[\w]{2,}$/.test(upi) ? upi : "", rate: g("e-rate").trim() === "" ? null : Math.max(0, +g("e-rate") || 0), menu: E.menu.map((m, i) => ({ ...m, dp: Math.max(0, +($("dp-" + i) ? $("dp-" + i).value : 0) || 0) })),
      loyalty: { every: Math.max(0, Math.floor(num("e-ev"))), reward: g("e-er").trim() } };
    try { await updateDoc(doc(db, "restaurants", id), data); flash("Saved ✓"); } catch (e) { flash("Could not save. Check login and rules."); }
  };
  $("l-go").onclick = async () => {
    const un = $("l-u").value.trim().toLowerCase(), pw = $("l-p").value, er = $("l-e");
    try { const uid = await mkUser(un, pw); await updateDoc(doc(db, "restaurants", id), { ownerUid: uid, username: un, mustChange: true }); er.textContent = ""; flash("New login created ✓ Give the new username and password to the restaurant."); }
    catch (e) { er.textContent = errTxt(e); }
  };
  $("ex").onclick = async () => {
    const ym = amonth || ym0();
    try {
      const q = await getDocs(query(collection(db, "orders"), where("rid", "==", id), where("month", "==", ym)));
      const o = q.docs.map(d => ({ id: d.id, ...d.data() }));
      if (!o.length) { $("xr").textContent = "No orders in this month."; return; }
      download("orders-" + id + "-" + ym + ".csv", csvOf(o, { [id]: E.name })); $("xr").textContent = o.length + " orders exported.";
    } catch (e) { $("xr").textContent = "Could not export."; }
  };
  $("dl").onclick = async () => {
    const t = prompt('This permanently deletes "' + E.name + '". Type DELETE to confirm.');
    if (t !== "DELETE") return;
    try { await deleteDoc(doc(db, "restaurantPrivate", id)); await deleteDoc(doc(db, "restaurants", id)); superDash(); } catch (e) { flash("Could not delete."); }
  };
}

/* ================= RESTAURANT ================= */
async function startRest(u) {
  try {
    const s = await getDocs(query(collection(db, "restaurants"), where("ownerUid", "==", u.uid)));
    if (s.empty) {
      try { const fb = await getDoc(doc(db, "deliveryBoys", u.uid)); if (fb.exists()) return boyDash(u, fb.data()); } catch (e) {}
      try {
        const mb = await getDoc(doc(db, "milkBoys", u.uid));
        if (mb.exists()) {
          try { const ps = await getDoc(doc(db, "settings", "platform")); if (ps.exists()) PLAT = { ...PLAT, ...ps.data() }; } catch (e) {}
          return milkBoyDash(u, mb.data());
        }
      } catch (e) {}
      app.innerHTML = `<h1>No restaurant linked</h1><div class="card mu">This login is not linked to a restaurant. Contact the admin.</div><button id="out">Logout</button>`; $("out").onclick = () => signOut(auth); return;
    }
    rid = s.docs[0].id; R = s.docs[0].data();
    try { R.boys = (await getDocs(collection(db, "deliveryBoys"))).docs.map(d => ({ uid: d.id, ...d.data() })); } catch (e) { R.boys = []; }
    R.boys = R.boys || []; R.offers = R.offers || []; R.loyalty = R.loyalty || { every: 0, reward: "" }; R.menu = R.menu || [];
    try { const ps = await getDoc(doc(db, "settings", "platform")); if (ps.exists()) PLAT = { ...PLAT, ...ps.data() }; } catch (e) {}
    R.mustChange ? forcePw() : dash();
  } catch (e) { app.textContent = "Could not load: " + (e.code || e.message); }
}
function forcePw() {
  app.innerHTML = `<h1>Set a new password</h1><div class="mu">First login: change the temporary password given by the admin.</div><div class="card">${pwHTML("f")}</div>`;
  $("fgo").onclick = () => changePw("f", async () => { await updateDoc(doc(db, "restaurants", rid), { mustChange: false }); R.mustChange = false; dash(); });
}
function dash() {
  const link = base + "?r=" + rid, kv = (k, v) => `<div class="kv"><span>${k}</span><span>${v}</span></div>`;
  app.innerHTML = `<div class="rhead"><div class="row"><div><div style="opacity:.85;font-size:12px">Restaurant</div><div style="font-size:22px;font-weight:900">${esc(R.name)}</div></div><button class="ghost" id="out">Logout</button></div>
    <div class="row" style="margin-top:12px;background:rgba(255,255,255,.2);border-radius:14px;padding:10px 12px"><div><b id="opl"></b><div style="font-size:12px;opacity:.92" id="ops"></div></div><label class="tg"><input type="checkbox" id="opn" ${R.open === false ? "" : "checked"}><i></i></label></div></div>
  <div id="snd"></div>
  <div class="tabs"><button class="on" id="t-orders">🔔 Orders</button><button id="t-menu">🍽️ Menu</button><button id="t-more">⚙️ More</button></div>
  <div id="pn-orders"><div class="card" id="mon"></div><div class="tabs" id="otabs"></div><div id="orders"></div></div>
  <div id="pn-menu" class="hide"><div class="card mu">Edit items, prices, veg / non-veg and stock. Tap <b>Save menu</b> to show changes to customers.</div><div id="menu"></div>
    <button id="add" style="width:100%">+ Add item</button><button class="big" id="save" style="margin-top:12px">Save menu</button><div class="mu" id="sm" style="margin-top:6px"></div></div>
  <div id="pn-more" class="hide">
    <div class="sect">Your links</div><div class="card mu">Customer link (WhatsApp / Instagram):<br><b style="word-break:break-all">${esc(link)}</b><br><br>Table QR link (Dine-in):<br><b style="word-break:break-all">${esc(link)}&amp;m=dinein</b></div>
    <div class="sect">Table QR codes</div><div class="card"><label>Number of tables</label><input id="qn" type="number" min="1" max="100" value="10"><button class="big" id="qg">Generate QR codes</button><div class="mu" id="qm" style="margin-top:6px">One QR per table. The table number fills in automatically when customers scan.</div></div><div id="qrsheet"></div>
    <div class="sect">Reports</div><div class="card"><label>Month</label><input type="month" id="xm" value="${ym0()}"><button id="xb" style="width:100%">⬇️ Export orders CSV</button><div class="mu" id="xr" style="margin:6px 0"></div>
      <button id="msb" style="width:100%">Show this month's sales and commission</button><div class="mu" id="msr" style="margin-top:6px"></div></div>
    <div class="sect">Restaurant details (set by ApnaDish admin)</div><div class="card">
      ${kv("📞 Phone", esc(R.wa || "-"))}${kv("🛵 Delivery fee", R.fee === 0 ? "Free" : "₹" + (R.fee || 0))}${kv("🎁 Free delivery above", R.free ? "₹" + R.free : "-")}
      ${kv("⏱ Food ready time", (R.prep || 20) + " min")}${kv("🛵 Delivery time", (R.dtime || 15) + " min")}${kv("📍 Delivery area", R.radius ? R.radius + " km" : "No limit")}
      ${kv("💰 Commission", (R.rate ?? PLAT.commission) + "% of completed orders")}${kv("💳 UPI ID", esc(R.upi || "-"))}${kv("⭐ Loyalty", R.loyalty.every >= 2 ? "Every " + R.loyalty.every + "th visit: " + esc(R.loyalty.reward || "") : "Off")}
      ${kv("🎉 Offers", R.offers.length ? R.offers.map(esc).join("<br>") : "-")}${kv("🛵 Delivery boys", R.boys.length ? R.boys.map(b => esc(b.n)).join(", ") : "None")}
      <div class="mu" style="margin-top:8px">To change these, contact the ApnaDish admin.</div></div>
    <div class="sect">Appearance</div><div class="card">${window.ApnaTheme ? ApnaTheme.html() : ""}</div>
    <div class="sect">Account</div><div class="card"><b>Change password</b>${pwHTML("d")}</div></div>`;
  const setOpen = () => { $("opl").textContent = R.open === false ? "🔴 Offline" : "🟢 Online"; $("ops").textContent = R.open === false ? "Customers cannot place orders" : "Accepting orders"; };
  setOpen();
  $("opn").onchange = async e => {
    const on = e.target.checked;
    try { await updateDoc(doc(db, "restaurants", rid), { open: on }); R.open = on; setOpen(); } catch (er) { e.target.checked = !on; $("ops").textContent = "Could not change. Check internet."; }
  };
  $("out").onclick = () => signOut(auth); $("dgo").onclick = () => changePw("d");
  ["orders", "menu", "more"].forEach(k => $("t-" + k).onclick = () => ["orders", "menu", "more"].forEach(j => { $("pn-" + j).classList.toggle("hide", j !== k); $("t-" + j).classList.toggle("on", j === k); }));
  drawMenu(); $("qg").onclick = genQR;
  $("add").onclick = () => { readMenu(); R.menu.push({ n: "New item", p: 100, d: "", v: true, a: true }); drawMenu(); };
  $("save").onclick = async () => {
    readMenu();
    try { await updateDoc(doc(db, "restaurants", rid), { menu: R.menu }); $("sm").textContent = "Saved ✓"; } catch (e) { $("sm").textContent = "Could not save. Check login and rules."; }
  };
  $("xb").onclick = async () => {
    const ym = $("xm").value || ym0(); $("xr").textContent = "Preparing…";
    try {
      const q = await getDocs(query(collection(db, "orders"), where("rid", "==", rid), where("month", "==", ym)));
      const o = q.docs.map(d => ({ id: d.id, ...d.data() }));
      if (!o.length) { $("xr").textContent = "No orders in this month."; return; }
      download("orders-" + rid + "-" + ym + ".csv", csvOf(o, { [rid]: R.name })); $("xr").textContent = o.length + " orders exported.";
    } catch (e) { $("xr").textContent = "Could not export."; }
  };
  $("msb").onclick = async () => {
    $("msr").textContent = "Loading…";
    try {
      const s = await getDocs(query(collection(db, "orders"), where("rid", "==", rid), where("month", "==", ym0())));
      const done = s.docs.map(d => d.data()).filter(isFinal), sales = done.reduce((x, o) => x + itemSales(o), 0), pct = R.rate ?? PLAT.commission;
      const dine = done.filter(o => o.mode === "dinein").reduce((x, o) => x + itemSales(o), 0), base = sales - dine;   // no commission on dine-in
      const off = s.docs.map(d => d.data()).filter(isFinal).reduce((x, o) => x + (o.delOff || 0), 0), net = commission(base, pct) - off;
      $("msr").innerHTML = `This month: <b>₹${sales}</b> item sales${dine ? ` (dine-in ₹${dine}, no commission)` : ""} · Commission (${pct}%): <b>₹${commission(base, pct)}</b>${off ? ` · ApnaDish free delivery: <b>−₹${off}</b> · ${net < 0 ? "ApnaDish pays you" : "To pay"}: <b>₹${Math.abs(net)}</b>` : ""} · You receive: <b>₹${sales - net}</b>`;
    } catch (e) { $("msr").textContent = "Could not load."; }
  };
  first = true;
  unsub = dayWatch(() => onSnapshot(query(collection(db, "orders"), where("rid", "==", rid), where("day", "in", [dayStr(), dayStr(new Date(Date.now() - 864e5))])), s => {
    first = false;
    ORD = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
    showOrders();
  }));
}
// restart the orders listener when the date changes, so a page left open overnight still gets new orders
function dayWatch(listen) {
  let day = dayStr(), stop = listen();
  const t = setInterval(() => { if (dayStr() !== day) { day = dayStr(); stop(); stop = listen(); } }, 30000);
  return () => { clearInterval(t); stop(); };
}
function showOrders() {
  const g = o => { const s = sOf(o); return s === "pending" ? "new" : (s === "cancelled" || isFinal(o)) ? "done" : "act"; };
  const cnt = { new: 0, act: 0, done: 0 }; ORD.forEach(o => cnt[g(o)]++);
  if (OF === null) OF = cnt.new ? "new" : cnt.act ? "act" : "new";
  alarm(cnt.new, "new order(s)");
  $("t-orders").textContent = "🔔 Orders" + (cnt.new ? " (" + cnt.new + ")" : "");
  const sales = ORD.filter(o => isFinal(o) && o.day === dayStr()).reduce((x, o) => x + itemSales(o), 0);
  $("mon").innerHTML = `<div class="stats" style="margin:0"><div class="stat"><b>${cnt.new}</b><span>New</span></div><div class="stat"><b>${cnt.act}</b><span>Active</span></div><div class="stat"><b>₹${sales}</b><span>Today's sales</span></div></div>`;
  $("otabs").innerHTML = [["new", "🔔 New"], ["act", "🍳 Active"], ["done", "✅ Done"]].map(([k, l]) => `<button class="${OF === k ? "on" : ""}" data-of="${k}">${l} (${cnt[k]})</button>`).join("");
  let list = ORD.filter(o => g(o) === OF); if (OF !== "done") list = list.slice().reverse();
  $("orders").innerHTML = list.length ? list.map(card).join("") : `<div class="card mu">No ${OF === "new" ? "new" : OF === "act" ? "active" : "completed"} orders.</div>`;
  document.querySelectorAll("[data-of]").forEach(b => b.onclick = () => { OF = b.dataset.of; showOrders(); });
  document.querySelectorAll("[data-adv]").forEach(b => b.onclick = () => {
    const id = b.dataset.adv, data = { status: b.dataset.next };
    if (b.dataset.next === "confirmed") {
      const o = ORD.find(x => x.id === id), el = $("eta-" + id), m = (el ? +el.value : (R.prep || 20)) + (o && o.mode === "delivery" ? (R.dtime || 15) : 0);
      data.etaMin = m; data.etaAt = Date.now() + m * 60000;
    }
    const cur = ORD.find(x => x.id === id);
    if (cur && cur.mode === "delivery" && !cur.boyUid) data.boyUid = null;   // open to all delivery boys
    updateDoc(doc(db, "orders", id), data);
  });
  document.querySelectorAll("[data-rej]").forEach(b => b.onclick = async () => {
    const why = (prompt("Why are you cancelling this order? (required)") ?? null);
    if (why === null) return;
    if (!why.trim()) { alert("Please enter a reason to cancel."); return; }
    const o = ORD.find(x => x.id === b.dataset.rej), ref = doc(db, "orders", b.dataset.rej);
    const data = { status: "cancelled", cancelReason: why.trim().slice(0, 150), cancelBy: "restaurant" };
    b.disabled = true;
    try {
      if (o?.freeDel) {   // give the customer their free delivery back
        try { const bt = writeBatch(db); bt.update(ref, data); bt.update(doc(db, "users", o.uid), { freeUsed: increment(-1), lastRefund: o.id }); await bt.commit(); return; }
        catch (e) { console.warn("Could not return the free delivery", e); }
      }
      await updateDoc(ref, data);
    } catch (e) { b.disabled = false; alert("Could not cancel (" + (e.code || e.message) + ")."); }
  });
  document.querySelectorAll("[data-blk]").forEach(b => b.onclick = () => { updateDoc(doc(db, "restaurants", rid), { blocked: arrayUnion(b.dataset.blk) }); b.textContent = "Blocked"; });
  document.querySelectorAll("[data-boy]").forEach(sel => sel.onchange = async () => {
    const orderId = sel.dataset.boy, current = ORD.find(x => x.id === orderId);
    const b = sel.value === "" ? null : R.boys[+sel.value];
    if (b && current) {
      const active = ORD.filter(x => x.id !== orderId && x.mode === "delivery" && x.boy && x.boy.ph === b.ph && isOpen(x));
      const nearby = active.every(x => sameDeliveryArea(x, current));
      if (active.length && !nearby) {
        alert(`${b.n} already has an active delivery in another area. Assign this order after that delivery is completed, or choose another delivery boy. Same/nearby location orders (within 1 km) can be grouped.`);
        sel.value = current.boy ? String(R.boys.findIndex(x => x.ph === current.boy.ph)) : "";
        return;
      }
    }
    try { await updateDoc(doc(db, "orders", orderId), { boy: b ? { n: b.n, ph: b.ph } : null, boyUid: b && b.uid ? b.uid : null, boyAck: false }); }
    catch (e) { alert("Could not assign delivery boy: " + (e.code || e.message)); }
  });
}

// Orders can be batched for one delivery partner only when their drop-off points
// are close (1 km) or their normalized addresses match exactly.
function sameDeliveryArea(a, b) {
  const al = a.loc, bl = b.loc;
  if (al && bl && Number.isFinite(+al.lat) && Number.isFinite(+al.lng) && Number.isFinite(+bl.lat) && Number.isFinite(+bl.lng)) {
    const rad = n => n * Math.PI / 180, dLat = rad(+bl.lat - +al.lat), dLng = rad(+bl.lng - +al.lng);
    const h = Math.sin(dLat/2)**2 + Math.cos(rad(+al.lat))*Math.cos(rad(+bl.lat))*Math.sin(dLng/2)**2;
    const km = 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1-h));
    return km <= 1;
  }
  const norm = v => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "").trim();
  const aa = norm(a.addr || a.address), ba = norm(b.addr || b.address);
  return !!aa && aa === ba;
}

// compares a new order with the current menu, to catch tampered prices
function priceProblem(o) {
  let sum = 0;
  for (const x of o.items || []) {
    const m = R.menu.find(m => m.n === x.n);
    if (!m) return "An item is not on your menu.";
    const p = o.mode === "delivery" && m.dp > 0 ? m.dp : m.p;
    if (x.p !== p || !(x.q > 0)) return `Price of ${esc(x.n)} does not match the menu (₹${p}).`;
    sum += p * x.q;
  }
  if (sum !== o.sub) return "Item total is wrong.";
  if (o.mode === "delivery" && !(R.free && sum >= R.free) && (o.fee || 0) + (o.delOff || 0) < slabFee(PLAT, R, o.loc)) return "Delivery fee is less than your fee.";
  return "";
}
function card(o) {
  const s = sOf(o), nx = next(o), ph = String(o.phone || "").replace(/\D/g, "").slice(-10), open = isOpen(o);
  const t = o.createdAt ? new Date(o.createdAt.seconds * 1000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "";
  const sel = o.mode === "delivery" && open && R.boys.length
    ? `<select data-boy="${o.id}"><option value="">Assign delivery boy</option>${R.boys.map((b, i) => `<option value="${i}" ${o.boy && o.boy.ph === b.ph ? "selected" : ""}>${esc(b.n)}</option>`).join("")}</select>` : (o.boy ? `<div class="mu">🛵 ${esc(o.boy.n)}</div>` : "");
  const warn = s === "pending" ? priceProblem(o) : "";
  return `<div class="card oc s-${s}">${warn ? `<div class="banner" style="background:rgba(224,49,49,.15);color:#e03131">⚠️ ${warn} Check before accepting.</div>` : ""}<div class="row"><b>#${o.id.slice(0, 6).toUpperCase()}</b><span class="pill p-${s}">${stepName(o)}</span></div>
  <div class="row mu" style="margin-top:4px"><span>${o.mode === "delivery" ? "🛵 Delivery" : "🍽️ Table " + esc(o.table)} · ${t}</span><span>${o.pay === "UPI" ? (o.paid ? "✅ UPI paid" : "💳 UPI not paid") : "💵 Cash"}</span></div>
  <div class="items">${o.items.map(x => `<div class="row"><span>${x.q} × ${esc(x.n)}</span><span class="mu">₹${x.p * x.q}</span></div>`).join("")}</div>
  ${o.fee || o.pf ? `<div class="mu" style="text-align:right">Items ₹${o.sub ?? o.total}${o.fee ? " · Delivery ₹" + o.fee : ""}${o.pf ? " · Platform fee ₹" + o.pf : ""} · Customer pays ₹${o.total}</div>` : ""}
  ${o.freeDel ? `<div class="banner">🛵 ApnaDish free delivery: do not collect the ₹${o.delOff} fee. It is taken off your commission.</div>` : ""}
  ${o.redeem ? `<div class="banner">🎁 FREE REWARD: ${esc(o.reward)}</div>` : ""}
  <div class="row"><span>👤 <b>${esc(o.cname || o.name || "")}</b>${o.mode === "delivery" ? `<div class="mu">📍 ${esc(o.name)} · ${esc(o.phone)}<br>${esc(o.addr)}</div>` : `<div class="mu">📱 ${esc(o.phone)}</div>`}</span>${ph ? `<a class="btn" href="tel:+91${ph}">📞 Call</a>` : ""}</div>
  <div style="margin-top:8px">${sel}${sel && !o.boy && ["confirmed", "preparing"].includes(s) ? '<div class="mu">Delivery boys can also accept this order themselves.</div>' : ""}</div>
  ${o.boy && open ? `<div class="mu">${o.boyAck ? "✅ Accepted by " + esc(o.boy.n) : "⏳ Waiting for " + esc(o.boy.n) + " to accept"}</div>` : ""}
  ${s === "pending" ? `<div class="row" style="margin-top:8px"><span class="mu">⏱ Food ready in</span><select id="eta-${o.id}" style="width:auto;margin:0">${[...new Set([10, 15, 20, 25, 30, 40, 45, 60, R.prep || 20])].sort((x, y) => x - y).map(m => `<option value="${m}" ${m === (R.prep || 20) ? "selected" : ""}>${m} min</option>`).join("")}</select></div>` : ""}
  ${o.loc && o.mode === "delivery" ? `<a class="btn" style="margin-top:6px" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${o.loc.lat},${o.loc.lng}">📍 Customer location</a>` : ""}
  <div class="row tot" style="margin-top:8px"><b>₹${o.total}</b>${nx ? `<button class="act" data-adv="${o.id}" data-next="${nx}">${ACT[nx]}</button>` : (s === "cancelled" ? `<span class="mu">Cancelled</span>` : `<span class="mu">Completed ✓</span>`)}</div>
  ${o.pay === "UPI" && !o.paid && s !== "cancelled" ? `<div style="margin-top:8px"><button data-paid="${o.id}">💳 Mark UPI payment received</button></div>` : ""}
  ${["pending", "confirmed", "preparing"].includes(s) ? `<div class="row" style="margin-top:8px"><button data-rej="${o.id}">Cancel order</button>${s === "pending" ? `<button data-blk="${esc(o.uid)}">Block customer</button>` : ""}</div>` : ""}
  ${s === "cancelled" ? `<div class="mu" style="margin-top:8px">Cancelled by ${esc(o.cancelBy || "-")}${o.cancelReason ? ": " + esc(o.cancelReason) : ""}</div>${o.paid ? `<div class="banner" style="color:#e03131">💸 UPI payment was received. Refund ₹${o.total} to the customer.</div>` : ""}` : ""}</div>`;
}
function drawMenu() {
  $("menu").innerHTML = R.menu.map((m, i) => `<div class="card"><div class="row" style="gap:8px"><input class="mn" value="${esc(m.n)}" style="flex:1;margin:0"><input class="mp" type="number" value="${m.p}" style="width:84px;margin:0"></div>
    <div class="row" style="margin-top:10px"><select class="mv" style="width:auto;margin:0"><option value="1" ${m.v === false ? "" : "selected"}>🟢 Veg</option><option value="0" ${m.v === false ? "selected" : ""}>🔴 Non-veg</option></select>
      <span class="row" style="gap:8px"><span class="mu">In stock</span><label class="tg"><input class="ma" type="checkbox" ${m.a === false ? "" : "checked"}><i></i></label></span><button data-del="${i}">🗑</button></div></div>`).join("") || `<div class="card mu">No items yet.</div>`;
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { readMenu(); R.menu.splice(+b.dataset.del, 1); drawMenu(); });
}
function readMenu() {
  const n = [...document.querySelectorAll(".mn")], p = [...document.querySelectorAll(".mp")], v = [...document.querySelectorAll(".mv")], a = [...document.querySelectorAll(".ma")];
  R.menu = R.menu.map((m, i) => n[i] ? { ...m, n: n[i].value, p: +p[i].value || 0, v: v[i].value === "1", a: a[i].checked } : m);
}
/* ---------------- Table QR codes ---------------- */
function loadQR() {
  if (window.QRCode) return Promise.resolve();
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
}
async function genQR() {
  const n = Math.max(1, Math.min(100, Math.floor(+$("qn").value || 0)));
  $("qm").textContent = "Generating…";
  try { await loadQR(); } catch (e) { $("qm").textContent = "Could not load the QR library. Check your internet."; return; }
  $("qrsheet").innerHTML = `<div class="row noprint" style="margin:10px 0"><b>${n} QR codes</b><button id="qp">🖨 Print / Save as PDF</button></div><div class="qgrid" id="qgrid"></div>`;
  for (let t = 1; t <= n; t++) {
    const cell2 = document.createElement("div"); cell2.className = "qrc";
    cell2.innerHTML = `<div class="qn">${esc(R.name)}</div><div class="qb"></div><div class="qt">Table ${t}</div><div class="qs">Scan to order</div>`;
    $("qgrid").appendChild(cell2);
    new QRCode(cell2.querySelector(".qb"), { text: base + "?r=" + rid + "&m=dinein&t=" + t, width: 170, height: 170, correctLevel: QRCode.CorrectLevel.M });
  }
  $("qp").onclick = () => window.print();
  $("qm").textContent = "Ready. Tap Print, then choose Save as PDF or print directly.";
}

/* ================= DELIVERY BOY ================= */
function boyCard(o) {
  const st = sOf(o), ph = String(o.phone || "").replace(/\D/g, "").slice(-10);
  const nav = o.loc ? `https://www.google.com/maps/dir/?api=1&destination=${o.loc.lat},${o.loc.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.addr || "")}`;
  return `<div class="card oc s-${st}"><div class="row"><b>#${o.id.slice(0, 6).toUpperCase()} · ₹${o.total}</b><span class="pill p-${st}">${stepName(o)}</span></div>
  <div>🍽️ Pickup: <b>${esc(o.rname)}</b>${o.rphone ? ` · <a href="tel:+${String(o.rphone).replace(/\D/g, "")}">Call</a>` : ""}</div>
  <div class="items">${o.items.map(x => `<div class="row"><span>${x.q} × ${esc(x.n)}</span></div>`).join("")}</div>
  <div>👤 <b>${esc(o.name)}</b></div><div class="mu">📍 ${esc(o.addr)}${o.loc ? " (pinned location)" : ""}</div>
  <div class="row" style="margin:8px 0">${ph ? `<a class="btn" href="tel:+91${ph}">📞 Call</a>` : ""}<a class="btn" target="_blank" rel="noopener" href="${nav}">🗺 Navigate</a></div>
  <div><b>${o.pay === "Cash" ? "Collect ₹" + o.total + " cash" : (o.paid ? "✅ Paid online. Nothing to collect." : "UPI payment not confirmed yet")}</b></div>
  ${!o.boyAck ? `<button class="big" style="margin-top:8px" data-ack="${o.id}">✅ Accept delivery</button>`
    : st === "pending" ? `<div class="mu" style="margin-top:8px">Waiting for the kitchen to accept.</div>`
    : st === "out_for_delivery" ? `<input id="otp-${o.id}" type="tel" inputmode="numeric" maxlength="4" placeholder="Customer's 4-digit OTP" style="margin-top:8px"><button class="big" data-dv="${o.id}">📦 Verify OTP and deliver</button><div class="err" id="oe-${o.id}"></div>`
    : `<button class="big" style="margin-top:8px" data-bs="${o.id}" data-to="out_for_delivery">🛵 Start delivery</button>`}</div>`;
}
function boyDash(u, me) {
  app.innerHTML = `<div class="row"><h1>🛵 ${esc(me.n)}</h1><button id="out">Logout</button></div>
  <div id="snd"></div><div class="mu" id="gps" style="margin-bottom:8px"></div>
  <div id="pool"></div><div id="bo" class="mu">No active deliveries.</div><h3>Appearance</h3><div class="card">${window.ApnaTheme ? ApnaTheme.html() : ""}</div><h3>Change password</h3><div class="card">${pwHTML("b")}</div>`;
  $("out").onclick = () => signOut(auth); $("bgo").onclick = () => changePw("b");
  const otpMsg = {};
  let waiting = 0, open = [], poolMsg = "";
  const ringBoy = () => alarm(waiting + open.length, "delivery request(s)");
  const drawPool = () => {
    const box = $("pool"); if (!box) return;
    box.innerHTML = (poolMsg ? `<div class="card err">${esc(poolMsg)}</div>` : "") + (open.length ? `<h3>New orders (all restaurants)</h3>` + open.map(o => `<div class="card"><div class="row"><b>🍽️ ${esc(o.rname)}</b><b>₹${o.total}</b></div>
      <div class="mu">${o.items.map(x => `${x.q} × ${esc(x.n)}`).join(", ")}<br>📍 ${esc(o.addr)}</div><button class="big" data-claim="${o.id}" style="margin-top:8px">✅ Accept delivery</button></div>`).join("") : "");
    box.querySelectorAll("[data-claim]").forEach(b => b.onclick = async () => {
      b.disabled = true; poolMsg = "";
      try { await updateDoc(doc(db, "orders", b.dataset.claim), { boyUid: u.uid, boy: { n: me.n, ph: me.ph }, boyAck: true }); }
      catch (e) { poolMsg = e.code === "permission-denied" ? "Another delivery boy already took that order." : "Could not accept (" + (e.code || e.message) + ")."; drawPool(); }
    });
  };
  const stopPool = dayWatch(() => onSnapshot(query(collection(db, "orders"), where("boyUid", "==", null), where("mode", "==", "delivery"), where("status", "in", ["confirmed", "preparing"])), s => {
    const days = [dayStr(), dayStr(new Date(Date.now() - 864e5))];
    open = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(o => days.includes(o.day)).sort((x, y) => (x.createdAt?.seconds || 9e12) - (y.createdAt?.seconds || 9e12));
    drawPool(); ringBoy();
  }, e => { poolMsg = "Could not load new orders (" + (e.code || e.message) + ")."; drawPool(); }));
  const stopMine = dayWatch(() => onSnapshot(query(collection(db, "orders"), where("boyUid", "==", u.uid), where("day", "in", [dayStr(), dayStr(new Date(Date.now() - 864e5))])), s => {
    const list = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(isOpen).sort((x, y) => (x.createdAt?.seconds || 9e12) - (y.createdAt?.seconds || 9e12));
    $("bo").innerHTML = list.length ? list.map(boyCard).join("") : "No active deliveries.";
    document.querySelectorAll("[data-ack]").forEach(b => b.onclick = () => updateDoc(doc(db, "orders", b.dataset.ack), { boyAck: true }));
    document.querySelectorAll("[data-dv]").forEach(b => b.onclick = async () => {
      const id = b.dataset.dv, v = ($("otp-" + id).value || "").trim(), o = list.find(x => x.id === id);
      const say = t => { otpMsg[id] = t; const e = $("oe-" + id); if (e) e.textContent = t; };
      if (!/^\d{4}$/.test(v)) return say("Enter the 4-digit OTP from the customer.");
      const n = (o.otpCount || 0) + 1;
      if (n > 5) return say("5 wrong tries. Ask the restaurant to mark this order delivered.");
      b.disabled = true; say("");
      try { await updateDoc(doc(db, "orders", id), { otpTry: v, otpCount: n }); }
      catch (e) { b.disabled = false; return say("Could not check the OTP (" + (e.code || "error") + ")."); }
      try { await updateDoc(doc(db, "orders", id), { status: "delivered" }); deleteDoc(doc(db, "tracking", id)).catch(() => {}); }
      catch (e) { b.disabled = false; say(`Wrong OTP. ${5 - n} tries left.`); }
    });
    list.forEach(o => { const e = $("oe-" + o.id); if (e && otpMsg[o.id]) e.textContent = otpMsg[o.id]; });
    document.querySelectorAll("[data-bs]").forEach(b => b.onclick = () => updateDoc(doc(db, "orders", b.dataset.bs), { status: b.dataset.to }));
    waiting = list.filter(o => !o.boyAck).length; ringBoy();
    syncTracking(list.filter(o => sOf(o) === "out_for_delivery").map(o => o.id));
  }, () => {}));
  unsub = () => { stopPool(); stopMine(); };
}
