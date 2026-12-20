/* TAMY — footer legal links + language toggle for the privacy/terms pages. */
(function () {
  "use strict";
  function isArabic() {
    return document.documentElement.lang !== "en";
  }
  function addFooterLinks() {
    var box = document.querySelector(".footer-links");
    if (!box) return false;
    if (box.querySelector("a.footer-legal")) return true;
    var ar = isArabic();
    var items = [
      ["/privacy", ar ? "سياسة الخصوصية" : "Privacy policy"],
      ["/terms", ar ? "الشروط والأحكام" : "Terms of use"]
    ];
    for (var i = 0; i < items.length; i++) {
      var a = document.createElement("a");
      a.className = "footer-legal";
      a.setAttribute("href", items[i][0]);
      a.textContent = items[i][1];
      box.appendChild(a);
    }
    return true;
  }
  if (document.body) {
    if (!addFooterLinks()) {
      var obs = new MutationObserver(function () { addFooterLinks(); });
      obs.observe(document.body, { childList: true, subtree: true });
      window.setTimeout(function () { obs.disconnect(); }, 30000);
    }
  }
  var btn = document.getElementById("langToggle");
  if (btn) {
    var apply = function (toEn) {
      document.documentElement.lang = toEn ? "en" : "ar";
      document.documentElement.dir = toEn ? "ltr" : "rtl";
      var blocks = document.querySelectorAll("[data-lang]");
      for (var i = 0; i < blocks.length; i++) {
        blocks[i].hidden = blocks[i].getAttribute("data-lang") !== (toEn ? "en" : "ar");
      }
      btn.textContent = toEn ? "عربي" : "EN";
      try { localStorage.setItem("tamy_legal_lang", toEn ? "en" : "ar"); } catch (e) {}
    };
    btn.addEventListener("click", function () { apply(document.documentElement.lang !== "en"); });
    try {
      if (localStorage.getItem("tamy_legal_lang") === "en") apply(true);
    } catch (e) {}
  }
})();
