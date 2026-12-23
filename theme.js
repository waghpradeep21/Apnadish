(function () {
  var K = "apnadish-theme";
  function get() { try { return localStorage.getItem(K) || "auto"; } catch (e) { return "auto"; } }
  function isDark(v) { return v === "dark" || (v === "auto" && window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches); }
  function apply(v) {
    var r = document.documentElement;
    if (v === "light" || v === "dark") r.setAttribute("data-theme", v); else r.removeAttribute("data-theme");
    var m = document.getElementById("tc"); if (m) m.setAttribute("content", isDark(v) ? "#101A15" : "#F45B25");
    var b = document.querySelectorAll("[data-theme-set]");
    for (var i = 0; i < b.length; i++) b[i].classList.toggle("on", b[i].getAttribute("data-theme-set") === v);
  }
  function set(v) { try { localStorage.setItem(K, v); } catch (e) {} apply(v); }
  document.addEventListener("click", function (e) { var t = e.target.closest && e.target.closest("[data-theme-set]"); if (t) set(t.getAttribute("data-theme-set")); });
  if (window.matchMedia) { try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", function () { apply(get()); }); } catch (e) {} }
  window.ApnaTheme = {
    get: get, set: set,
    html: function () {
      var c = get();
      return '<div class="tabs" style="margin:8px 0 0">' + [["auto", "🌓 Auto"], ["light", "☀️ Light"], ["dark", "🌙 Dark"]].map(function (x) {
        return '<button data-theme-set="' + x[0] + '" class="' + (c === x[0] ? "on" : "") + '">' + x[1] + '</button>';
      }).join("") + '</div>';
    }
  };
  apply(get());
  document.addEventListener("DOMContentLoaded", function () { apply(get()); });
})();
