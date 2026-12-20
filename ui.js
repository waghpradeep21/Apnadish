export function splash(sub, name, key) {
  try { if (sessionStorage.getItem("sp-" + key)) return; sessionStorage.setItem("sp-" + key, "1"); } catch (e) {}
  const d = document.createElement("div");
  d.id = "splash";
  d.innerHTML = '<img class="sp-img' + (key === "home" ? " big" : "") + '" src="logo.png" alt="ApnaDish"><div class="sp-w"></div><div class="sp-n"></div>';
  d.querySelector(".sp-w").textContent = sub;
  d.querySelector(".sp-n").textContent = name;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2400);
}
