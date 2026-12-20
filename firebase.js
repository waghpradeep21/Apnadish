import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth, setPersistence, browserLocalPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";
export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {});   // stay logged in on this phone (no OTP every time)
export const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const kind = o => (o.mode === "delivery" ? "delivery" : "dinein");
export const FLOW = {
  delivery: ["pending", "confirmed", "preparing", "out_for_delivery", "delivered"],
  dinein: ["pending", "confirmed", "preparing", "served"]
};
export const LABEL = { pending: "Order placed", confirmed: "Accepted", preparing: "Preparing", out_for_delivery: "Out for delivery", delivered: "Delivered", served: "Served", cancelled: "Cancelled" };
// supports old orders that stored numeric statuses (0..n, -1)
export const sOf = o => (typeof o.status === "number" ? (o.status === -1 ? "cancelled" : FLOW[kind(o)][o.status]) : o.status);
export const sidx = o => FLOW[kind(o)].indexOf(sOf(o));
export const isFinal = o => { const s = sOf(o); return s === "delivered" || s === "served"; };
export const isOpen = o => !isFinal(o) && sOf(o) !== "cancelled";
export const stepName = o => LABEL[sOf(o)] || "";
export const next = o => { const f = FLOW[kind(o)], i = f.indexOf(sOf(o)); return i >= 0 && i < f.length - 1 ? f[i + 1] : null; };
// Platform fee: 10% of monthly sales if sales > 10000, otherwise the restaurant's flat monthly plan
export const fee = (sales, flat) => (sales > 10000 ? Math.round(sales * 0.1) : (flat || 499));
export const isGoogle = u => !!u && u.providerData.some(p => p.providerId === "google.com");
export const dayStr = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
export const isCustomer = u => !!u && (!!u.phoneNumber || u.providerData.some(p => p.providerId === "google.com"));
