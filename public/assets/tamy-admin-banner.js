/* TAMY — admin card: offer banner text / button / link (settings banner_*). */
(function () {
  "use strict";
  try {
    if (!/^\/admin(\/|$)/.test(location.pathname)) return;

    var CLS = "tbn-card";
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

    function field(label, ph, opts) {
      opts = opts || {};
      var wrap = el("label", "display:flex;flex-direction:column;gap:6px;font-size:12px;font-weight:700;margin-bottom:10px");
      wrap.appendChild(el("span", "", label));
      var t;
      if (opts.area) { t = document.createElement("textarea"); t.rows = 2; }
      else { t = document.createElement("input"); t.type = "text"; }
      t.placeholder = ph || "";
      t.setAttribute("style", "border:1px solid " + adminVar("--a-line", "rgba(0,0,0,.12)") + ";border-radius:10px;padding:10px;font:inherit;font-size:13px;line-height:1.7;background:#fff;color:" + adminVar("--a-ink", "#2b1710") + (opts.ltr ? ";direction:ltr;text-align:left" : "") + (opts.area ? ";resize:vertical" : ""));
      wrap.appendChild(t);
      return { wrap: wrap, input: t };
    }

    function build() {
      els = {};
      var line = adminVar("--a-line", "rgba(0,0,0,.12)");
      var ink = adminVar("--a-ink", "#2b1710");
      var card = el("div", "border:1px solid " + line + ";border-radius:18px;padding:18px;margin-top:18px;background:#fff;color:" + ink + ";direction:rtl;text-align:right");
      card.className = CLS;
      card.setAttribute("dir", "rtl");

      card.appendChild(el("strong", "display:block;font-size:15px;margin-bottom:4px", "بانر العرض"));
      card.appendChild(el("p", "margin:0 0 14px;font-size:12.5px;opacity:.65", "البانر الكبير اللي تحت الهيدر (الأمبلم + النص + الزرار). أي خانة تسيبها فاضية هتفضل زي الأصل."));
      els.msg = el("p", "margin:0 0 10px;font-size:13px;min-height:18px", "");
      card.appendChild(els.msg);

      var a = field("نص البانر — عربي", "قلة ومج وأطباق من طمي النيل", { area: true });
      els.ar = a.input; card.appendChild(a.wrap);
      var b = field("نص البانر — إنجليزي", "Jugs, mugs and plates from Nile clay", { area: true, ltr: true });
      els.en = b.input; card.appendChild(b.wrap);
      var c = field("نص الزرار — عربي", "تسوق العرض");
      els.btnAr = c.input; card.appendChild(c.wrap);
      var d = field("نص الزرار — إنجليزي", "Shop the offer", { ltr: true });
      els.btnEn = d.input; card.appendChild(d.wrap);
      var e = field("لينك الزرار", "https://... أو /shop", { ltr: true });
      els.link = e.input; card.appendChild(e.wrap);

      els.preview = el("div", "border:1px dashed " + line + ";border-radius:14px;padding:14px;margin:0 0 14px;text-align:center;background:radial-gradient(120% 130% at 50% 0%,#c97a4e1a,#c97a4e00 60%),#fff");
      card.appendChild(els.preview);

      var row = el("div", "display:flex;gap:10px;flex-wrap:wrap;align-items:center");
      els.save = el("button", "border:0;border-radius:999px;padding:10px 20px;font:inherit;font-weight:800;font-size:13px;cursor:pointer;background:#2b1710;color:#f5ead8", "حفظ");
      els.save.type = "button";
      els.save.addEventListener("click", save);
      row.appendChild(els.save);
      els.clear = el("button", "border:1px solid " + line + ";border-radius:999px;padding:9px 16px;font:inherit;font-weight:700;font-size:12.5px;cursor:pointer;background:#fff;color:" + ink, "رجّع الأصلي");
      els.clear.type = "button";
      els.clear.addEventListener("click", function () { clearAll(); });
      row.appendChild(els.clear);
      card.appendChild(row);

      [els.ar, els.en, els.btnAr, els.btnEn, els.link].forEach(function (n) { n.addEventListener("input", preview); });
      return card;
    }

    function preview() {
      try {
        var en = /^en/i.test(document.documentElement.lang || "");
        var text = (en ? els.en.value : els.ar.value) || els.ar.value || "نص البانر";
        var btn = (en ? els.btnEn.value : els.btnAr.value) || els.btnAr.value || "تسوق العرض";
        els.preview.textContent = "";
        els.preview.appendChild(el("p", "margin:0 0 10px;font-size:15px;font-weight:800;line-height:1.5", text));
        els.preview.appendChild(el("span", "display:inline-block;border:1px solid #b4502a61;color:#a8552f;border-radius:999px;padding:6px 16px;font-size:12px;font-weight:700", btn));
        var lk = (els.link.value || "").trim();
        if (lk) els.preview.appendChild(el("p", "margin:8px 0 0;font-size:11px;opacity:.6;direction:ltr", lk));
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
            els.ar.value = r.settings.banner_ar || "";
            els.en.value = r.settings.banner_en || "";
            els.btnAr.value = r.settings.banner_btn_ar || "";
            els.btnEn.value = r.settings.banner_btn_en || "";
            els.link.value = r.settings.banner_link || "";
            preview();
          }
        } catch (e) {}
      });
    }

    function save() {
      try {
        var body = {
          banner_ar: els.ar.value || "",
          banner_en: els.en.value || "",
          banner_btn_ar: els.btnAr.value || "",
          banner_btn_en: els.btnEn.value || "",
          banner_link: (els.link.value || "").trim()
        };
        els.save.disabled = true;
        api("settings", body).then(function (r) {
          els.save.disabled = false;
          if (r && r.ok) { msg("اتحفظ — افتح الرئيسية عشان تشوف البانر"); loaded = true; }
          else msg("حصل خطأ في الحفظ", true);
        });
      } catch (e) { if (els) els.save.disabled = false; }
    }

    function clearAll() {
      try {
        els.ar.value = ""; els.en.value = ""; els.btnAr.value = ""; els.btnEn.value = ""; els.link.value = "";
        preview();
        els.clear.disabled = true;
        api("settings", { banner_ar: "", banner_en: "", banner_btn_ar: "", banner_btn_en: "", banner_link: "" }).then(function (r) {
          els.clear.disabled = false;
          if (r && r.ok) msg("رجعت للبانر الأصلي"); else msg("حصل خطأ", true);
        });
      } catch (e) { if (els) els.clear.disabled = false; }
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
        var anchor = host.parentNode.querySelector(".tan-card") || host.parentNode.querySelector(".tac-card") || host.parentNode.querySelector(".tap-card") || host;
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
        new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
        window.addEventListener("popstate", schedule);
        window.setInterval(schedule, 1500);
      } catch (e) {}
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  } catch (e) {}
})();
