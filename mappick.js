// Map picker: lets a customer choose any delivery point (for example a parent's house), not only where the phone is now.
let lib;
function loadLeaflet() {
  return lib || (lib = new Promise((res, rej) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    const js = document.createElement("script"); js.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    js.onload = () => res(window.L); js.onerror = () => { lib = null; js.remove(); rej(new Error("map")); };
    document.head.append(css, js);
  }));
}
// start: {lat,lng} to open at (or null), limitKm: service radius around centre. Resolves {lat,lng} or null.
export async function pickOnMap({ start, centre, limitKm }) {
  let L; try { L = await loadLeaflet(); } catch (e) { alert("Could not load the map. Check your internet and try again."); return null; }
  return new Promise(done => {
    const box = document.createElement("div"); box.className = "mapbox";
    box.innerHTML = `<div class="mapbar">Move the map so the pin is on the delivery house</div><div class="mapwrap"><div class="mapview"></div><div class="mappin">📍</div></div>
      <div class="mapinfo"></div><div class="mapbtns"><button data-x="no">Cancel</button><button data-x="gps">My location</button><button data-x="ok" class="act">Deliver here</button></div>`;
    document.body.appendChild(box);
    const first = start || centre || { lat: 18.6667, lng: 77.9 };
    const map = L.map(box.querySelector(".mapview")).setView([first.lat, first.lng], start || centre ? 15 : 13);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
    if (centre && limitKm > 0) L.circle([centre.lat, centre.lng], { radius: limitKm * 1000, color: "#F45B25", fillOpacity: .06 }).addTo(map);
    const ok = box.querySelector('[data-x="ok"]'), info = box.querySelector(".mapinfo");
    const check = () => {
      const d = centre && limitKm > 0 ? map.distance(map.getCenter(), [centre.lat, centre.lng]) / 1000 : 0;
      ok.disabled = d > limitKm && limitKm > 0;
      info.textContent = !(limitKm > 0) || !centre ? "" : ok.disabled ? `❌ ${d.toFixed(1)} km away. We deliver only within ${limitKm} km (orange circle).` : `✅ ${d.toFixed(1)} km away. Delivery available.`;
    };
    map.on("move", check); check();
    box.addEventListener("click", e => {
      const x = e.target.dataset.x; if (!x) return;
      if (x === "gps") return navigator.geolocation?.getCurrentPosition(p => map.setView([p.coords.latitude, p.coords.longitude], 17), () => { info.textContent = "Allow location access to use this."; }, { enableHighAccuracy: true, timeout: 15000 });
      const c = map.getCenter(); map.remove(); box.remove(); done(x === "ok" ? { lat: c.lat, lng: c.lng } : null);
    });
  });
}
