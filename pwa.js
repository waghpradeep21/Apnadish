(function () {
  if ("serviceWorker" in navigator) window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  var standalone = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone;
  if (standalone) return;
  function bar(text) {
    var d = document.createElement("div");
    d.id = "pwa-bar";
    d.style.cssText = "position:fixed;bottom:150px;right:12px;z-index:50;background:#e8590c;color:#fff;border-radius:20px;padding:9px 15px;font:600 13px system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.35);max-width:80vw";
    d.textContent = text; document.body.appendChild(d); return d;
  }
  var dp = null;
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault(); dp = e;
    if (document.getElementById("pwa-bar")) return;
    var d = bar("📲 Install app");
    d.onclick = function () { d.remove(); dp.prompt(); dp.userChoice.then(function () { dp = null; }); };
  });
  window.addEventListener("appinstalled", function () { var b = document.getElementById("pwa-bar"); if (b) b.remove(); });
  var seen = false; try { seen = localStorage.getItem("pwa-ios"); } catch (e) {}
  if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !seen) {
    window.addEventListener("load", function () {
      var d = bar("iPhone: tap Share, then Add to Home Screen  ✕");
      d.onclick = function () { try { localStorage.setItem("pwa-ios", "1"); } catch (e) {} d.remove(); };
    });
  }
})();
