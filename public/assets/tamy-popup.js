/* TAMY — promo popup (shown once per session, image managed from the admin panel). */
(function () {
  "use strict";
  var KEY = "tamy_popup_seen";
  try { if (sessionStorage.getItem(KEY)) return; } catch (e) {}

  var CSS =
    ".tamy-popup{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(43,23,16,.55);opacity:0;transition:opacity .22s ease}" +
    ".tamy-popup.is-on{opacity:1}" +
    ".tamy-popup-box{position:relative;max-width:min(460px,92vw);max-height:86vh;background:#f7efe2;border-radius:18px;padding:10px;box-shadow:0 24px 60px rgba(0,0,0,.35);transform:translateY(10px);transition:transform .22s ease}" +
    ".tamy-popup.is-on .tamy-popup-box{transform:none}" +
    ".tamy-popup-box img{display:block;width:100%;height:auto;max-height:calc(86vh - 20px);object-fit:contain;border-radius:12px}" +
    ".tamy-popup-close{position:absolute;top:-14px;inset-inline-end:-14px;width:36px;height:36px;border-radius:50%;border:0;background:#2b1710;color:#f5ead8;font-size:22px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 16px rgba(0,0,0,.3)}" +
    ".tamy-popup-close:hover{background:#8f3f13}" +
    ".tamy-popup-close:focus-visible{outline:3px solid #b8541f;outline-offset:2px}" +
    "@media(max-width:520px){.tamy-popup{padding:12px}.tamy-popup-box{max-width:94vw;padding:8px}.tamy-popup-close{top:-12px;inset-inline-end:-8px;width:34px;height:34px}}";

  function style() {
    var s = document.createElement("style");
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function show(src) {
    style();
    var wrap = document.createElement("div");
    wrap.className = "tamy-popup";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-label", "عرض خاص من طمي");
    var box = document.createElement("div");
    box.className = "tamy-popup-box";
    var img = document.createElement("img");
    img.src = src;
    img.alt = "عرض خاص من طمي";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "tamy-popup-close";
    btn.setAttribute("aria-label", "إغلاق الإعلان");
    btn.innerHTML = "&times;";
    box.appendChild(img);
    box.appendChild(btn);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    try { sessionStorage.setItem(KEY, "1"); } catch (e) {}
    requestAnimationFrame(function () { wrap.classList.add("is-on"); });

    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function close() {
      wrap.classList.remove("is-on");
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
      window.setTimeout(function () { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }, 220);
    }
    function onKey(e) {
      if (e.key === "Escape" || e.key === "Esc") { e.preventDefault(); close(); }
    }
    btn.addEventListener("click", close);
    wrap.addEventListener("click", function (e) { if (e.target === wrap) close(); });
    document.addEventListener("keydown", onKey);
    btn.focus();
  }

  fetch("/api/public/site", { headers: { accept: "application/json" } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      var s = (d && d.settings) || {};
      if (s.popupActive && s.popupImage) show(s.popupImage);
    })
    .catch(function () {});
})();
