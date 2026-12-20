/* TAMY — offer banner (announce band) text / button / link from the admin panel (settings banner_*). */
(function () {
  "use strict";
  try {
    var state = { ar: "", en: "", btnAr: "", btnEn: "", link: "" };
    var has = false, timer = null;

    function isEn() {
      return (document.documentElement.lang || "").toLowerCase().indexOf("en") === 0;
    }
    function force(node, prop, value) {
      try { node.style.setProperty(prop, value, "important"); } catch (e) {}
    }
    function apply() {
      if (!has) return;
      var card = document.querySelector(".announce-band-card");
      if (!card) return;
      var en = isEn();
      var text = (en ? state.en : state.ar) || state.ar || "";
      var btn = (en ? state.btnEn : state.btnAr) || state.btnAr || "";
      var rot = card.querySelector(".announce-band-rotator");
      if (rot && text) {
        var ps = rot.querySelectorAll("p");
        for (var i = 0; i < ps.length; i++) {
          var p = ps[i];
          if (i === 0) {
            if (p.textContent !== text) p.textContent = text;
            force(p, "opacity", "1");
            force(p, "transform", "none");
          } else {
            force(p, "display", "none");
          }
        }
      }
      var cta = card.querySelector(".announce-band-cta");
      if (!cta) return;
      if (btn) {
        var span = cta.querySelector("span");
        if (span && span.textContent !== btn) span.textContent = btn;
      }
      if (state.link && cta.getAttribute("href") !== state.link) cta.setAttribute("href", state.link);
    }
    function schedule() {
      if (timer) return;
      timer = window.setTimeout(function () { timer = null; apply(); }, 150);
    }
    function run() {
      fetch("/api/public/site", { headers: { accept: "application/json" }, cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          var s = d && d.settings ? d.settings : null;
          if (!s) return;
          state.ar = s.bannerAr || "";
          state.en = s.bannerEn || "";
          state.btnAr = s.bannerBtnAr || "";
          state.btnEn = s.bannerBtnEn || "";
          state.link = s.bannerLink || "";
          has = !!(state.ar || state.en || state.btnAr || state.btnEn || state.link);
          if (!has) return;
          apply();
          window.setTimeout(apply, 700);
          window.setTimeout(apply, 1800);
        })
        .catch(function () {});
    }

    /* a saved link wins over the built-in "shop the offer" navigation */
    document.addEventListener("click", function (e) {
      try {
        if (!state.link) return;
        var t = e.target;
        var a = t && t.closest ? t.closest(".announce-band-cta") : null;
        if (!a) return;
        e.preventDefault();
        e.stopPropagation();
        window.location.href = state.link;
      } catch (err) {}
    }, true);

    function start() {
      try {
        run();
        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
        new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["lang", "dir"] });
        window.setInterval(apply, 1500);
      } catch (e) {}
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  } catch (e) {}
})();
