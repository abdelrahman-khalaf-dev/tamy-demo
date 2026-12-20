/* TAMY — replace the header marquee text with the lines saved from the admin panel. */
(function () {
  "use strict";
  try {
    var applied = false;

    function lines(v) {
      return String(v || "").split(/\r?\n/).map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 0; });
    }

    function apply(list) {
      if (!list || !list.length) return;
      var marquee = document.querySelector(".announce-marquee");
      if (!marquee) return;
      var runs = marquee.querySelectorAll(".announce-run");
      var changed = false;
      for (var r = 0; r < runs.length; r++) {
        var items = runs[r].querySelectorAll(".announce-item");
        if (!items.length) continue;
        for (var i = 0; i < items.length; i++) {
          var next = list[i % list.length];
          if (items[i].textContent !== next) { items[i].textContent = next; changed = true; }
        }
      }
      if (changed) applied = true;
    }

    function run() {
      fetch("/api/public/site", { headers: { accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || !d.settings) return;
          var isEn = (document.documentElement.lang || "").toLowerCase().indexOf("en") === 0;
          var raw = isEn ? d.settings.announcementEn : d.settings.announcement;
          var list = lines(raw);
          if (!list.length) return;
          apply(list);
          /* the site re-renders on language switch — re-apply once shortly after */
          window.setTimeout(function () { apply(list); }, 900);
        })
        .catch(function () {});
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
    else run();
  } catch (e) {}
})();
