import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";
export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
// Login is stored on this phone by Firebase by default, so customers stay logged in across pages (do NOT call setPersistence at startup, it can log users out between pages).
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
// Commission charged to restaurants on completed orders (percent), and item value of an order
export const commission = (sales, pct = 15) => Math.round(sales * pct / 100);
export const itemSales = o => o.sub ?? Math.max(0, (o.total || 0) - (o.fee || 0) - (o.pf || 0));
export const fee = sales => commission(sales);
export const isGoogle = u => !!u && u.providerData.some(p => p.providerId === "google.com");
export const dayStr = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
// Customers sign in with Google or phone OTP. Partner/admin password logins are not customers (the Firestore rules reject their orders).
export const isCustomer = u => !!u && u.providerData.some(p => p.providerId === "google.com" || p.providerId === "phone");
