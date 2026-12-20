/* TAMY — admin card: edit the header marquee lines (settings ad_ar / ad_en). */
(function () {
  "use strict";
  try {
    if (!/^\/admin(\/|$)/.test(location.pathname)) return;

    var CLS = "tan-card";
    var els = null, cardEl = null, timer = null, loaded = false;

    function adminVar(n, f) {
      try { var v = getComputedStyle(document.documentElement).getPropertyValue(n); return (v || "").trim() || f; }
      catch (e) { return f; }
    }
    function el(t, s, x) { var n = document.createElement(t); if (s) n.setAttribute("style", s); if (x != null) n.textContent = x; return n; }
    function visible(n) { try { return !!(n && n.offsetParent !== null && n.getClientRects().length); } catch (e) { return false; } }
    function api(path, body) {
      var o = { credentials: "include", headers: { accept: "application/json" } };
      if (body) { o.method = "POST"; o.headers["content-type"] = "application/json"; o.body = JSON.stringify(body); }
      return fetch("/api/admin/" + path, o).then(function (r) { return r.json().catch(function () { return null; }); }).catch(function () { return null; });
    }
    function findSettingsCard() {
      var cards = document.querySelectorAll(".adm-card");
      for (var i = 0; i < cards.length; i++) {
        var c = cards[i];
        if (!visible(c)) continue;
        var head = c.querySelector("h1,h2,h3,h4,strong,.adm-card-title");
        var title = head ? (head.textContent || "").trim() : "";
        if (!/^(الإعدادات|Settings)$/.test(title)) continue;
        if (!/(واتساب|WhatsApp)/i.test(c.textContent || "")) continue;
        if (c.querySelectorAll("input").length < 3) continue;
        return c;
      }
      return null;
    }

    function ta(label, ph) {
      var wrap = el("label", "display:flex;flex-direction:column;gap:6px;font-size:12px;font-weight:700;margin-bottom:10px");
      wrap.appendChild(el("span", "", label));
      var t = document.createElement("textarea");
      t.rows = 4;
      t.placeholder = ph;
      t.setAttribute("style", "border:1px solid " + adminVar("--a-line", "rgba(0,0,0,.12)") + ";border-radius:10px;padding:10px;font:inherit;font-size:13px;line-height:1.7;resize:vertical;background:#fff;color:" + adminVar("--a-ink", "#2b1710"));
      wrap.appendChild(t);
      return { wrap: wrap, area: t };
    }

    function build() {
      els = {};
      var line = adminVar("--a-line", "rgba(0,0,0,.12)");
      var ink = adminVar("--a-ink", "#2b1710");
      var card = el("div", "border:1px solid " + line + ";border-radius:18px;padding:18px;margin-top:18px;background:#fff;color:" + ink + ";direction:rtl;text-align:right");
      card.className = CLS;
      card.setAttribute("dir", "rtl");

      card.appendChild(el("strong", "display:block;font-size:15px;margin-bottom:4px", "شريط العروض"));
      card.appendChild(el("p", "margin:0 0 14px;font-size:12.5px;opacity:.65", "الجمل اللي بتتحرك فوق الهيدر. سطر واحد = جملة واحدة. لو سيبتها فاضية هيرجع النص الأصلي."));
      els.msg = el("p", "margin:0 0 10px;font-size:13px;min-height:18px", "");
      card.appendChild(els.msg);

      var ar = ta("العربي", "وراء كل قطعة حكاية\nقلة ومج وأطباق من طمي النيل");
      els.ar = ar.area; card.appendChild(ar.wrap);
      var en = ta("الإنجليزي", "Every piece has a story");
      els.en = en.area; card.appendChild(en.wrap);

      els.preview = el("p", "margin:0 0 14px;font-size:12px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis", "");
      card.appendChild(els.preview);

      els.save = el("button", "border:0;border-radius:999px;padding:10px 20px;font:inherit;font-weight:800;font-size:13px;cursor:pointer;background:#2b1710;color:#f5ead8", "حفظ");
      els.save.type = "button";
      els.save.addEventListener("click", save);
      card.appendChild(els.save);

      els.ar.addEventListener("input", preview);
      els.en.addEventListener("input", preview);
      return card;
    }

    function preview() {
      try {
        var first = (els.ar.value || "").split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
        els.preview.textContent = first.length ? "معاينة: " + first.join("  ✦  ") : "";
      } catch (e) {}
    }

    function msg(text, bad) {
      if (!els) return;
      els.msg.textContent = text || "";
      els.msg.style.color = bad ? "#b3261e" : "#2f7d32";
      window.setTimeout(function () { if (els) els.msg.textContent = ""; }, 4000);
    }

    function load() {
      if (loaded) return;
      loaded = true;
      api("settings").then(function (r) {
        try {
          if (r && r.ok && r.settings) {
            els.ar.value = r.settings.ad_ar || "";
            els.en.value = r.settings.ad_en || "";
            preview();
          }
        } catch (e) {}
      });
    }

    function save() {
      try {
        var body = { ad_ar: els.ar.value || "", ad_en: els.en.value || "" };
        els.save.disabled = true;
        api("settings", body).then(function (r) {
          els.save.disabled = false;
          if (r && r.ok) { msg("اتحفظ — افتح الرئيسية عشان تشوف الشريط"); loaded = true; }
          else msg("حصل خطأ في الحفظ", true);
        });
      } catch (e) { if (els) els.save.disabled = false; }
    }

    function reconcile() {
      try {
        var host = findSettingsCard();
        if (!host) {
          var stale = document.querySelectorAll("." + CLS);
          for (var i = 0; i < stale.length; i++) stale[i].parentNode.removeChild(stale[i]);
          cardEl = null; els = null; loaded = false;
          return;
        }
        if (!cardEl) { cardEl = build(); loaded = false; }
        var anchor = host.parentNode.querySelector(".tac-card") || host.parentNode.querySelector(".tap-card") || host;
        if (cardEl.parentNode !== host.parentNode || cardEl.previousElementSibling !== anchor) {
          host.parentNode.insertBefore(cardEl, anchor.nextSibling);
          load();
        }
        var dups = document.querySelectorAll("." + CLS);
        for (var j = 0; j < dups.length; j++) if (dups[j] !== cardEl) dups[j].parentNode.removeChild(dups[j]);
      } catch (e) {}
    }

    function schedule() {
      if (timer) return;
      timer = window.setTimeout(function () { timer = null; reconcile(); }, 120);
    }

    function start() {
      try {
        reconcile();
        var obs = new MutationObserver(schedule);
        obs.observe(document.body, { childList: true, subtree: true });
        window.addEventListener("popstate", schedule);
        window.setInterval(schedule, 1500);
      } catch (e) {}
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  } catch (e) {}
})();
