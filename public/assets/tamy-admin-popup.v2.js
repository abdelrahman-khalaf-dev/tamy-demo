/* TAMY — admin "Discount popup" card. Mounts ONLY inside the visible Settings card. */
(function () {
  "use strict";
  try {
    if (!/^\/admin(\/|$)/.test(location.pathname)) return;

    var CLS = "tap-card";
    var state = { image: "", active: false, busy: false, note: "", err: "", loaded: false };
    var els = null, cardEl = null, timer = null;

    function adminVar(name, fallback) {
      try {
        var v = getComputedStyle(document.documentElement).getPropertyValue(name);
        return (v || "").trim() || fallback;
      } catch (e) { return fallback; }
    }
    function el(tag, style, text) {
      var n = document.createElement(tag);
      if (style) n.setAttribute("style", style);
      if (text != null) n.textContent = text;
      return n;
    }
    function visible(node) {
      try { return !!(node && node.offsetParent !== null && node.getClientRects().length); } catch (e) { return false; }
    }
    function api(path, body) {
      var opts = { credentials: "include", headers: { accept: "application/json" } };
      if (body) {
        opts.method = "POST";
        opts.headers["content-type"] = "application/json";
        opts.body = JSON.stringify(body);
      }
      return fetch("/api/admin/" + path, opts)
        .then(function (r) { return r.json().catch(function () { return null; }); })
        .catch(function () { return null; });
    }

    /* The settings card: visible, titled exactly "الإعدادات"/"Settings",
       and holding the WhatsApp number field. Nothing else qualifies. */
    function findSettingsCard() {
      var cards = document.querySelectorAll(".adm-card");
      for (var i = 0; i < cards.length; i++) {
        var c = cards[i];
        if (!visible(c)) continue;
        var head = c.querySelector("h1,h2,h3,h4,strong,.adm-card-title");
        var title = head ? (head.textContent || "").trim() : "";
        if (!/^(الإعدادات|Settings)$/.test(title)) continue;
        var txt = c.textContent || "";
        if (!/(واتساب|WhatsApp)/i.test(txt)) continue;
        var inputs = c.querySelectorAll("input");
        if (inputs.length < 3) continue;
        return c;
      }
      return null;
    }

    function build() {
      els = {};
      var line = adminVar("--a-line", "rgba(0,0,0,.12)");
      var ink = adminVar("--a-ink", "#2b1710");
      var card = el("div", "border:1px solid " + line + ";border-radius:18px;padding:18px;margin-top:18px;background:#fff;color:" + ink);
      card.className = CLS;
      card.setAttribute("dir", "rtl");

      var head = el("div", "display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px");
      head.appendChild(el("strong", "font-size:15px", "بوب أب الخصم"));
      var actions = el("div", "display:flex;gap:8px;flex-wrap:wrap");
      els.upload = el("button", "border:0;border-radius:999px;padding:9px 16px;font:inherit;font-weight:700;font-size:13px;cursor:pointer;background:#2b1710;color:#f5ead8", "رفع صورة");
      els.upload.type = "button";
      els.toggle = el("button", "border:1px solid " + line + ";border-radius:999px;padding:9px 16px;font:inherit;font-weight:700;font-size:13px;cursor:pointer;background:transparent;color:" + ink, "إيقاف");
      els.toggle.type = "button";
      els.remove = el("button", "border:1px solid " + line + ";border-radius:999px;padding:9px 16px;font:inherit;font-weight:700;font-size:13px;cursor:pointer;background:transparent;color:" + ink, "حذف");
      els.remove.type = "button";
      actions.appendChild(els.upload); actions.appendChild(els.toggle); actions.appendChild(els.remove);
      head.appendChild(actions); card.appendChild(head);

      els.file = document.createElement("input");
      els.file.type = "file"; els.file.accept = "image/*"; els.file.style.display = "none";
      card.appendChild(els.file);

      els.status = el("p", "margin:0 0 10px;font-size:13px;opacity:.8", "الحالة: مفيش صورة");
      card.appendChild(els.status);
      els.msg = el("p", "margin:0 0 10px;font-size:13px;min-height:18px", "");
      card.appendChild(els.msg);
      els.previewWrap = el("div", "display:flex;justify-content:center;margin-top:6px");
      els.preview = document.createElement("img");
      els.preview.alt = "";
      els.preview.style.cssText = "max-width:320px;width:100%;border-radius:18px;border:1px solid " + line + ";display:none";
      els.previewWrap.appendChild(els.preview); card.appendChild(els.previewWrap);

      els.file.addEventListener("change", onPick);
      els.upload.addEventListener("click", function () { try { els.file.click(); } catch (e) {} });
      els.toggle.addEventListener("click", onToggle);
      els.remove.addEventListener("click", onRemove);
      render();
      return card;
    }

    function render() {
      if (!els) return;
      els.status.textContent = "الحالة: " + (!state.image ? "مفيش صورة" : state.active ? "ظاهر للزوار" : "متوقف");
      els.toggle.textContent = state.active ? "إيقاف" : "تشغيل";
      els.toggle.style.display = state.image ? "" : "none";
      els.remove.style.display = state.image ? "" : "none";
      els.upload.textContent = state.image ? "تغيير الصورة" : "رفع صورة";
      els.upload.disabled = state.busy;
      els.toggle.disabled = state.busy;
      els.remove.disabled = state.busy;
      if (state.image) { els.preview.src = state.image; els.preview.style.display = "block"; }
      else { els.preview.removeAttribute("src"); els.preview.style.display = "none"; }
      els.msg.textContent = state.err || state.note || "";
      els.msg.style.color = state.err ? "#b3261e" : "#2f7d32";
    }

    function flash(msg, bad) {
      state.note = bad ? "" : msg;
      state.err = bad ? msg : "";
      render();
      window.setTimeout(function () { state.note = ""; state.err = ""; render(); }, 4000);
    }

    function post(image, active) {
      state.busy = true; render();
      return api("popup", { image: image, active: active }).then(function (r) {
        state.busy = false;
        if (r && r.ok) { state.image = image; state.active = !!active && !!image; render(); return true; }
        var code = (r && r.error) || "failed";
        flash(code === "too_large" ? "الصورة كبيرة، جرّب صورة أصغر" : code === "bad_image" ? "الملف مش صورة مدعومة" : "حصل خطأ في الرفع", true);
        render();
        return false;
      });
    }

    function onPick(e) {
      try {
        var f = e.target.files && e.target.files[0];
        if (!f) return;
        if (!/^image\//.test(f.type)) { flash("الملف مش صورة", true); return; }
        state.busy = true; render();
        var reader = new FileReader();
        reader.onload = function () {
          var img = new Image();
          img.onload = function () {
            try {
              var q = 0.82, out = "";
              for (var i = 0; i < 4; i++) {
                var c = document.createElement("canvas");
                var scale = Math.min(1, 900 / img.width);
                c.width = Math.max(1, Math.round(img.width * scale));
                c.height = Math.max(1, Math.round(img.height * scale));
                var ctx = c.getContext("2d");
                if (!ctx) break;
                ctx.drawImage(img, 0, 0, c.width, c.height);
                out = c.toDataURL("image/webp", q);
                if (out.length * 0.75 <= 380 * 1024) break;
                q -= 0.15;
              }
              if (!out) { state.busy = false; flash("مش قادر أقرا الصورة", true); return; }
              post(out, true).then(function (ok) {
                if (ok) flash("اتحفظ — الصورة هتظهر للزوار");
                try { els.file.value = ""; } catch (e2) {}
              });
            } catch (err) { state.busy = false; render(); flash("مش قادر أعالج الصورة", true); }
          };
          img.onerror = function () { state.busy = false; render(); flash("مش قادر أقرا الصورة", true); };
          img.src = String(reader.result);
        };
        reader.onerror = function () { state.busy = false; render(); flash("مش قادر أقرا الملف", true); };
        reader.readAsDataURL(f);
      } catch (err) { state.busy = false; render(); }
    }

    function onToggle() {
      try {
        if (!state.image) return;
        post(state.image, !state.active).then(function (ok) { if (ok) flash(state.active ? "اتفعّل" : "اتوقف"); });
      } catch (e) {}
    }
    function onRemove() {
      try {
        state.busy = true; render();
        api("popup", { image: "", active: false }).then(function (r) {
          state.busy = false;
          if (r && r.ok) { state.image = ""; state.active = false; render(); flash("اتمسح"); }
          else { render(); flash("حصل خطأ", true); }
        });
      } catch (e) { state.busy = false; render(); }
    }

    function loadState() {
      if (state.loaded) return;
      state.loaded = true;
      api("settings").then(function (r) {
        try {
          if (r && r.ok && r.settings) {
            state.image = r.settings.popup_image || "";
            var v = r.settings.popup_active;
            state.active = v === true || v === 1 || v === "1" || v === "true";
            render();
          }
        } catch (e) {}
      });
    }

    /* Keep exactly one card, and only next to the visible settings card. */
    function reconcile() {
      try {
        var host = findSettingsCard();
        if (!host) {
          var stale = document.querySelectorAll("." + CLS);
          for (var i = 0; i < stale.length; i++) stale[i].parentNode.removeChild(stale[i]);
          cardEl = null; els = null;
          return;
        }
        if (!cardEl) { cardEl = build(); }
        if (cardEl.parentNode !== host.parentNode || cardEl.previousElementSibling !== host) {
          host.parentNode.insertBefore(cardEl, host.nextSibling);
          loadState();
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
        window.setInterval(schedule, 1200);
      } catch (e) {}
    }

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  } catch (e) {}
})();
