import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";
export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const STEPS = {
  delivery: ["Order placed","Accepted","Preparing","Out for delivery","Delivered"],
  dinein: ["Order placed","Accepted","Preparing","Served"]
};
export const kind = o => (o.mode === "delivery" ? "delivery" : "dinein");
export const isFinal = o => o.status === STEPS[kind(o)].length - 1;
export const stepName = o => (o.status === -1 ? "Rejected" : STEPS[kind(o)][o.status]);
// Platform fee: 10% of monthly sales if sales > 10000, otherwise the restaurant's flat monthly plan
export const fee = (sales, flat) => (sales > 10000 ? Math.round(sales * 0.1) : (flat || 499));
export const isGoogle = u => !!u && u.providerData.some(p => p.providerId === "google.com");
