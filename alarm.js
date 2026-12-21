// Loud looping alarm (generated sound) + vibration + keeps the screen awake. Needs one tap ("turn ON sound") because browsers block audio otherwise.
let audio = null, on = false, want = false, muteUntil = 0, vibTimer = null, wake = null, vis = false, ringing = false;
function wavUrl() {
  // Loud siren: square-ish 2.2k / 2.9k Hz beeps (phone speakers are loudest in this range), 8 beeps then a short pause, loops every 3s.
  const sr = 22050, n = sr * 3, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  const seq = []; for (let i = 0; i < 8; i++) seq.push([i * 0.30, i * 0.30 + 0.22, i % 2 ? 2900 : 2200]);
  for (let i = 0; i < n; i++) {
    const t = i / sr; let s = 0;
    for (const [a, b, f] of seq) if (t >= a && t < b) {
      const env = Math.min(1, (t - a) / .004, (b - t) / .006), ph = (t * f) % 1;
      s = (0.78 * (ph < 0.5 ? 1 : -1) + 0.22 * Math.sin(2 * Math.PI * f * t)) * env;
    }
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767 * 0.98, true);
  }
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}
async function lock() { try { wake = await navigator.wakeLock.request("screen"); } catch (e) {} }
export const isOn = () => on;
export async function enableSound() {
  if (!audio) { audio = new Audio(wavUrl()); audio.loop = true; audio.volume = 1; }
  try { await audio.play(); audio.pause(); audio.currentTime = 0; } catch (e) { return false; }
  on = true; lock();
  if (!vis) { vis = true; document.addEventListener("visibilitychange", () => { if (on && document.visibilityState === "visible") lock(); }); }
  return true;
}
function apply() {
  const should = want && on && Date.now() >= muteUntil;
  if (should && !ringing) {
    ringing = true; audio.volume = 1; audio.play().catch(() => {});
    vibTimer = setInterval(() => { try { navigator.vibrate && navigator.vibrate([500, 150, 500]); } catch (e) {} }, 3000);
  } else if (!should && ringing) {
    ringing = false; audio.pause(); audio.currentTime = 0; clearInterval(vibTimer);
  }
}
export function ring(w) { want = w; apply(); }
export function silence(ms) { muteUntil = Date.now() + ms; apply(); setTimeout(apply, ms + 200); }
export function testSound() {
  if (!audio || ringing) return;
  audio.currentTime = 0; audio.volume = 1; audio.play().catch(() => {});
  setTimeout(() => { if (!ringing) { audio.pause(); audio.currentTime = 0; } }, 2600);
}
