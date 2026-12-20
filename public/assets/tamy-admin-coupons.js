/* TAMY — admin coupons card. Mounts inside the visible Settings card only. */
(function () {
  "use strict";
  try {
    if (!/^\/admin(\/|$)/.test(location.pathname)) return;

    var CLS = "tac-card";
    var rows = [], busy = false, loaded = false;
    var els = null, cardEl = null, timer = null;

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

    function money(n) { return (Number(n) || 0).toLocaleString("en-US"); }

    function build() {
      els = {};
      var line = adminVar("--a-line", "rgba(0,0,0,.12)");
      var ink = adminVar("--a-ink", "#2b1710");
      var card = el("div", "border:1px solid " + line + ";border-radius:18px;padding:18px;margin-top:18px;background:#fff;color:" + ink + ";direction:rtl;text-align:right");
      card.className = CLS;
      card.setAttribute("dir", "rtl");

      card.appendChild(el("strong", "display:block;font-size:15px;margin-bottom:4px", "الكوبونات"));
      card.appendChild(el("p", "margin:0 0 14px;font-size:12.5px;opacity:.65", "أكواد الخصم اللي العملاء بيستخدموها في السلة."));
      els.msg = el("p", "margin:0 0 10px;font-size:13px;min-height:18px", "");
      card.appendChild(els.msg);

      /* add form */
      var form = el("div", "display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-bottom:16px");
      function field(label, key, type, ph) {
        var wrap = el("label", "display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700");
        wrap.appendChild(el("span", "", label));
        var inp = document.createElement("input");
        inp.type = type || "text";
        if (ph) inp.placeholder = ph;
        inp.setAttribute("style", "border:1px solid " + line + ";border-radius:10px;padding:8px 10px;font:inherit;font-size:13px;background:#fff;color:" + ink);
        wrap.appendChild(inp);
        form.appendChild(wrap);
        return inp;
      }
      els.code = field("الكود", "code", "text", "TAMY10");
      els.type = (function () {
        var wrap = el("label", "display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700");
        wrap.appendChild(el("span", "", "النوع"));
        var s = document.createElement("select");
        s.setAttribute("style", "border:1px solid " + line + ";border-radius:10px;padding:8px 10px;font:inherit;font-size:13px;background:#fff;color:" + ink);
        [["percent", "نسبة %"], ["fixed", "مبلغ ثابت"]].forEach(function (o) {
          var op = document.createElement("option"); op.value = o[0]; op.textContent = o[1]; s.appendChild(op);
        });
        wrap.appendChild(s); form.appendChild(wrap); return s;
      })();
      els.value = field("القيمة", "value", "number", "10");
      els.min = field("أقل مبلغ", "min", "number", "0");
      els.starts = field("من تاريخ", "starts", "date", "");
      els.ends = field("إلى تاريخ", "ends", "date", "");
      els.max = field("أقصى استخدامات", "max", "number", "بدون حد");
      card.appendChild(form);

      els.add = el("button", "border:0;border-radius:999px;padding:10px 20px;font:inherit;font-weight:800;font-size:13px;cursor:pointer;background:#2b1710;color:#f5ead8;margin-bottom:16px", "إضافة كوبون");
      els.add.type = "button";
      card.appendChild(els.add);

      /* table */
      els.tableWrap = el("div", "overflow-x:auto");
      card.appendChild(els.tableWrap);

      els.add.addEventListener("click", onAdd);
      render();
      return card;
    }

    function msg(text, bad) {
      if (!els) return;
      els.msg.textContent = text || "";
      els.msg.style.color = bad ? "#b3261e" : "#2f7d32";
      window.setTimeout(function () { if (els) els.msg.textContent = ""; }, 4000);
    }

    function render() {
      if (!els) return;
      var line = adminVar("--a-line", "rgba(0,0,0,.12)");
      var t = document.createElement("table");
      t.setAttribute("style", "width:100%;border-collapse:collapse;font-size:12.5px");
      var head = document.createElement("tr");
      ["الكود", "النوع", "القيمة", "أقل مبلغ", "من", "إلى", "أقصى", "استُخدم", "الحالة", ""].forEach(function (h) {
        var th = document.createElement("th");
        th.textContent = h;
        th.setAttribute("style", "text-align:right;padding:8px 6px;border-bottom:1px solid " + line + ";font-size:11.5px;opacity:.6;white-space:nowrap");
        head.appendChild(th);
      });
      t.appendChild(head);

      if (!rows.length) {
        var tr = document.createElement("tr");
        var td = document.createElement("td");
        td.colSpan = 10;
        td.textContent = "مفيش كوبونات لسه.";
        td.setAttribute("style", "padding:14px 6px;opacity:.6");
        tr.appendChild(td); t.appendChild(tr);
      }

      rows.forEach(function (c) {
        var tr = document.createElement("tr");
        function cell(text, style) {
          var td = document.createElement("td");
          td.textContent = text;
          td.setAttribute("style", "padding:8px 6px;border-bottom:1px solid " + line + ";white-space:nowrap;" + (style || ""));
          tr.appendChild(td);
          return td;
        }
        cell(c.code, "font-weight:800");
        cell(c.type === "fixed" ? "مبلغ ثابت" : "نسبة %");
        cell(c.type === "fixed" ? money(c.value) + " ج" : c.value + "%");
        cell(c.minSubtotal ? money(c.minSubtotal) + " ج" : "—");
        cell(c.startsAt || "—");
        cell(c.endsAt || "—");
        cell(c.maxUses == null ? "بدون حد" : String(c.maxUses));
        cell(String(c.usedCount) + (c.ordersUsed ? " (" + c.ordersUsed + " طلب)" : ""));
        var st = cell(c.active ? "شغال" : "موقوف", "font-weight:800;color:" + (c.active ? "#2f7d32" : "#b3261e"));

        var act = document.createElement("td");
        act.setAttribute("style", "padding:8px 6px;border-bottom:1px solid " + line + ";white-space:nowrap");
        var b1 = el("button", "border:1px solid " + line + ";border-radius:999px;padding:5px 12px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;background:transparent;margin-inline-end:6px", c.active ? "إيقاف" : "تشغيل");
        b1.type = "button";
        b1.addEventListener("click", function () { onToggle(c); });
        var b2 = el("button", "border:1px solid " + line + ";border-radius:999px;padding:5px 12px;font:inherit;font-size:12px;font-weight:700;cursor:pointer;background:transparent", "حذف");
        b2.type = "button";
        b2.addEventListener("click", function () { onDelete(c); });
        act.appendChild(b1); act.appendChild(b2);
        tr.appendChild(act);
        t.appendChild(tr);
      });

      els.tableWrap.innerHTML = "";
      els.tableWrap.appendChild(t);
    }

    function load() {
      api("coupons").then(function (r) {
        if (r && r.ok) { rows = r.coupons || []; render(); }
        else if (r && r.error === "unauthorized") { msg("الجلسة انتهت — سجّل دخول تاني", true); }
      });
    }

    function onAdd() {
      try {
        var code = (els.code.value || "").trim().toUpperCase();
        if (!/^[A-Z0-9_-]{2,32}$/.test(code)) { msg("الكود لازم حروف إنجليزي أو أرقام، من 2 لـ32", true); return; }
        var value = Number(els.value.value || 0);
        if (!(value > 0)) { msg("اكتب قيمة أكبر من صفر", true); return; }
        if (els.type.value === "percent" && value > 100) { msg("النسبة مبنفعش تزيد عن 100", true); return; }
        var body = {
          code: code,
          type: els.type.value,
          value: value,
          minSubtotal: Number(els.min.value || 0),
          startsAt: els.starts.value || "",
          endsAt: els.ends.value || "",
          maxUses: els.max.value === "" ? null : Number(els.max.value),
          active: true
        };
        busy = true;
        api("coupons", body).then(function (r) {
          busy = false;
          if (r && r.ok) {
            msg("اتضاف الكوبون " + code);
            els.code.value = ""; els.value.value = ""; els.min.value = ""; els.starts.value = ""; els.ends.value = ""; els.max.value = "";
            load();
          } else {
            var e = (r && r.error) || "failed";
            msg(e === "code_exists" ? "الكود ده موجود بالفعل" : e === "bad_code" ? "الكود مش صالح" : e === "bad_type" ? "النوع مش صالح" : "حصل خطأ", true);
          }
        });
      } catch (e) { busy = false; }
    }

    function onToggle(c) {
      api("coupons", { toggle: c.id }).then(function (r) {
        if (r && r.ok) { msg(r.active ? "اتشغّل " + c.code : "اتوقف " + c.code); load(); }
        else msg("حصل خطأ", true);
      });
    }

    function onDelete(c) {
      if (!window.confirm("متأكد إنك عايز تمسح الكوبون " + c.code + "؟ مينفعش ترجع بعد كده.")) return;
      api("coupons", { delete: c.id }).then(function (r) {
        if (r && r.ok) { msg("اتمسح " + c.code); load(); }
        else msg(r && r.error === "forbidden" ? "الحذف للمدير بس" : "حصل خطأ", true);
      });
    }

    function reconcile() {
      try {
        var host = findSettingsCard();
        if (!host) {
          var stale = document.querySelectorAll("." + CLS);
          for (var i = 0; i < stale.length; i++) stale[i].parentNode.removeChild(stale[i]);
          cardEl = null; els = null;
          return;
        }
        if (!cardEl) { cardEl = build(); loaded = false; }
        var anchor = host.parentNode.querySelector(".tap-card") || host;
        if (cardEl.parentNode !== host.parentNode || cardEl.previousElementSibling !== anchor) {
          host.parentNode.insertBefore(cardEl, anchor.nextSibling);
          if (!loaded) { loaded = true; load(); }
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
