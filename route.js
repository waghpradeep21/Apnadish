// Shared helpers for delivery fee slabs and milk delivery routes.
export const localDate = (add = 0) => { const d = new Date(); d.setDate(d.getDate() + add); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };

// Delivery fee by distance (set in admin > Platform settings). Must match dueFee() in firestore.rules.
export function slabFee(set, rest, loc) {
  if (!(set.slabFarFee > 0) || rest.lat == null) return rest.fee || 0;
  if (!loc) return set.slabNearFee || 0;
  const x = (loc.lng - rest.lng) * rest.cosLat * 111.32, y = (loc.lat - rest.lat) * 110.57;
  return x * x + y * y <= (set.slabNearKm || 0) ** 2 ? (set.slabNearFee || 0) : set.slabFarFee;
}

// Is this milk record due on the given date?
export function milkDue(x, sub, date) {
  if (x.status === "cancelled" || x.status === "paused") return false;
  if (!sub) return x.startDate === date;
  if (!["confirmed", "active"].includes(x.status) || !x.startDate) return false;
  const n = Math.round((Date.parse(date) - Date.parse(x.startDate)) / 864e5);
  return n >= 0 && n < (x.days || 0);
}
export const milkDone = (x, sub, date) => sub ? (x.deliveredDates || []).includes(date) : x.status === "delivered";

// Nearest-next-stop order, starting from the milk centre (straight-line distance).
export function routeOrder(list, start) {
  const left = list.filter(x => x.loc), out = [];
  let at = start || left[0]?.loc;
  while (left.length) {
    const d = x => Math.hypot((x.loc.lat - at.lat) * 110.57, (x.loc.lng - at.lng) * 111.32 * Math.cos(at.lat * Math.PI / 180));
    let best = 0; left.forEach((x, i) => { if (d(x) < d(left[best])) best = i; });
    const [x] = left.splice(best, 1); out.push(x); at = x.loc;
  }
  return out.concat(list.filter(x => !x.loc));
}
// Google Maps directions links, 4 stops each (phone browsers accept only a few stops per link)
export function mapLinks(list) {
  const pts = list.filter(x => x.loc).map(x => Number(x.loc.lat) + "," + Number(x.loc.lng)), out = [];
  for (let i = 0; i < pts.length; i += 4) {
    const g = pts.slice(i, i + 4), dest = g.pop();
    out.push("https://www.google.com/maps/dir/?api=1&destination=" + dest + (g.length ? "&waypoints=" + encodeURIComponent(g.join("|")) : ""));
  }
  return out;
}
