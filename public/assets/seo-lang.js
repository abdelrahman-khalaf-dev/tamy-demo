(function () {
  var AR = { desc: "طمي TAMY — فخار وطين مصري. قلة وإزازة ومج وأطباق من طمي النيل الأصيل، بأيدي حرفيين مصريين." };
  var EN = { desc: "TAMY — Egyptian pottery and clay art. Jugs, bottles, mugs and plates handcrafted from authentic Nile clay by Egyptian artisans." };
  function set(sel, val) { var el = document.querySelector(sel); if (el) el.setAttribute("content", val); }
  function sync() {
    var en = (document.documentElement.lang || "ar").toLowerCase().indexOf("en") === 0;
    var d = en ? EN.desc : AR.desc;
    set('meta[name="description"]', d);
    set('meta[property="og:description"]', d);
    set('meta[name="twitter:description"]', d);
    set('meta[property="og:locale"]', en ? "en_US" : "ar_EG");
    set('meta[property="og:locale:alternate"]', en ? "ar_EG" : "en_US");
  }
  if (document.readyState !== "loading") sync(); else document.addEventListener("DOMContentLoaded", sync);
  try { new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] }); } catch (e) {}
})();
