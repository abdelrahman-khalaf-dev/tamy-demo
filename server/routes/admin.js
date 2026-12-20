'use strict';
const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const { clientIp, rateLimit, forget } = require('../lib/guard');
const {
  SESSION_COOKIE, GATE_COOKIE, SESSION_TTL_SEC, GATE_TTL_SEC,
  hashPassword, verifyPassword, sign, verify, cookieGet, cookieSet,
} = require('../lib/auth');

const router = express.Router();

const MAX_IMAGE = 900000;
const CAIRO_MS = 2 * 3600 * 1000;
const PERMS = {
  manager: ['dashboard', 'orders', 'products', 'stock', 'customers', 'reports', 'settings', 'users', 'tickets', 'testimonials', 'coupons'],
  moderator: ['dashboard', 'orders', 'products', 'stock', 'customers', 'reports', 'settings', 'tickets', 'testimonials', 'coupons'],
};
const ROLES = Object.keys(PERMS);
const ORDER_STATUS = ['new', 'confirmed', 'preparing', 'shipped', 'done', 'cancelled'];
const TICKET_STATUS = ['new', 'open', 'closed'];

function j(res, data, status = 200, headers = {}) {
  return res.status(status).set({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }).send(JSON.stringify(data));
}

function cairoDate(ts) {
  const d = new Date(String(ts || '').replace(' ', 'T') + 'Z');
  if (isNaN(d.getTime())) return new Date(0);
  return new Date(d.getTime() + CAIRO_MS);
}

function ymd(d) {
  return d.toISOString().slice(0, 10);
}

function cairoTodayStr() {
  return new Date(Date.now() + CAIRO_MS).toISOString().slice(0, 10);
}

function itemsOf(raw) {
  if (Array.isArray(raw)) return raw;
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

function productOut(p) {
  return {
    id: p.id,
    name: { ar: p.name_ar, en: p.name_en },
    price: p.price,
    comparePrice: p.compare_price || 0,
    detail: { ar: p.detail_ar, en: p.detail_en },
    image: p.image_key ? (String(p.image_key).startsWith('/') ? p.image_key : '/img/' + p.image_key) : '',
    category: p.category,
    tone: p.tone,
    active: !!p.active,
    sort: p.sort,
  };
}

function couponOut(c) {
  return {
    id: c.id,
    code: c.code,
    type: c.type,
    value: Number(c.value) || 0,
    minSubtotal: Number(c.min_subtotal) || 0,
    startsAt: c.starts_at || '',
    endsAt: c.ends_at || '',
    maxUses: c.max_uses === null || c.max_uses === undefined ? null : Number(c.max_uses),
    usedCount: Number(c.used_count) || 0,
    active: !!c.active,
    note: c.note || '',
    createdAt: c.created_at,
    ordersUsed: Number(c.orders_used) || 0,
    discountTotal: Number(c.discount_total) || 0,
  };
}

function userOut(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name || '',
    role: u.role || 'moderator',
    active: !!u.active,
    createdAt: u.created_at,
    lastLoginAt: u.last_login_at || '',
  };
}

async function currentUser(req) {
  const tok = cookieGet(req, SESSION_COOKIE);
  if (!tok) return null;
  const payload = await verify(tok, config.sessionSecret);
  if (!payload || !payload.uid) return null;
  if (payload.jti) {
    try {
      const revoked = await db.one('SELECT jti FROM revoked_sessions WHERE jti=?', [String(payload.jti)]);
      if (revoked) return null;
    } catch (e) {
      /* ignore */
    }
  }
  const row = await db.one('SELECT id,email,name,role,active FROM admins WHERE id=?', [payload.uid]);
  if (!row || !row.active) return null;
  const role = ROLES.indexOf(row.role) >= 0 ? row.role : 'moderator';
  return { id: row.id, email: row.email, name: row.name || '', role, perms: PERMS[role] };
}

async function gateOpen(req, me) {
  const tok = cookieGet(req, GATE_COOKIE);
  if (!tok) return false;
  const payload = await verify(tok, config.sessionSecret);
  return !!(payload && payload.gate && Number(payload.uid) === Number(me.id));
}

function jsonReq(req) {
  return req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

router.all('*', async (req, res) => {
  try {
    await handle(req, res);
  } catch (err) {
    if (!res.headersSent) j(res, { ok: false, error: 'server_error' }, 500);
  }
});

async function handle(req, res) {
  if (!config.adminEnabled) return j(res, { ok: false, error: 'admin_disabled' }, 403);
  const rawPath = String(req.path || '');
  const route = rawPath.replace(/^\/+/, '').replace(/\/+$/, '');
  const method = String(req.method || '').toUpperCase();
  const params = req.query || {};

  if (route === 'login' && method === 'POST') {
    const ip = clientIp(req) || 'unknown';
    if (!String(req.headers['content-type'] || '').toLowerCase().includes('application/json')) {
      return j(res, { ok: false, error: 'bad_content_type' }, 415);
    }
    const burst = await rateLimit('login:' + ip, 5, 60);
    if (!burst.allowed) {
      return j(res, { ok: false, error: 'rate_limited', retry_after: burst.retryAfter }, 429, { 'retry-after': String(burst.retryAfter) });
    }
    const lock = await rateLimit('loginfail:' + ip, 10, 900);
    if (!lock.allowed) {
      return j(res, { ok: false, error: 'temporarily_locked', retry_after: lock.retryAfter }, 429, { 'retry-after': String(lock.retryAfter) });
    }
    const body = jsonReq(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) return j(res, { ok: false, error: 'missing_fields' }, 400);
    const row = await db.one('SELECT id,email,name,role,active,pass_hash FROM admins WHERE lower(email)=?', [email]);
    const okPass = row ? verifyPassword(password, row.pass_hash) : false;
    if (!row || !okPass) {
      const wait = Math.min(200 * (lock.count || 1), 1500);
      await sleep(wait);
      return j(res, { ok: false, error: 'bad_credentials' }, 401);
    }
    if (!row.active) return j(res, { ok: false, error: 'account_disabled' }, 403);
    await forget('loginfail:' + ip);
    const role = ROLES.indexOf(row.role) >= 0 ? row.role : 'moderator';
    await db.run('UPDATE admins SET last_login_at=NOW() WHERE id=?', [row.id]);
    const jti = crypto.randomUUID().replace(/-/g, '');
    const tok = await sign({ uid: row.id, email: row.email, role, jti, exp: Date.now() + SESSION_TTL_SEC * 1000 }, config.sessionSecret);
    try {
      await db.run('DELETE FROM revoked_sessions WHERE exp < ?', [Date.now()]);
    } catch (e) {
      /* ignore */
    }
    return j(res, { ok: true, email: row.email, name: row.name || '', role, perms: PERMS[role] }, 200, {
      'set-cookie': cookieSet(req, SESSION_COOKIE, tok, SESSION_TTL_SEC),
    });
  }

  if (route === 'logout' && method === 'POST') {
    const tok = cookieGet(req, SESSION_COOKIE);
    if (tok) {
      const payload = await verify(tok, config.sessionSecret);
      if (payload && payload.jti) {
        try {
          await db.run('REPLACE INTO revoked_sessions(jti,exp) VALUES(?,?)', [String(payload.jti), Number(payload.exp) || 0]);
        } catch (e) {
          /* ignore */
        }
      }
    }
    return j(res, { ok: true }, 200, { 'set-cookie': cookieSet(req, SESSION_COOKIE, '', 0) });
  }

  const me = await currentUser(req);
  if (!me) return j(res, { ok: false, error: 'unauthorized' }, 401);
  const can = (perm) => me.perms.indexOf(perm) >= 0;
  const deny = () => j(res, { ok: false, error: 'forbidden' }, 403);
  const managerOnly = () => (me.role === 'manager' ? null : j(res, { ok: false, error: 'manager_only' }, 403));

  if (route === 'me' && method === 'GET') {
    return j(res, { ok: true, email: me.email, name: me.name, role: me.role, perms: me.perms });
  }

  if (route === 'gate' && method === 'POST') {
    if (me.role !== 'manager') return deny();
    const ip = clientIp(req);
    const lock = await rateLimit('gatefail:' + ip, 10, 900);
    if (!lock.allowed) {
      return j(res, { ok: false, error: 'temporarily_locked', retry_after: lock.retryAfter }, 429, { 'retry-after': String(lock.retryAfter) });
    }
    const body = jsonReq(req);
    const password = String(body.password || '');
    if (!password) return j(res, { ok: false, error: 'missing_fields' }, 400);
    const row = await db.one('SELECT pass_hash FROM admins WHERE id=?', [me.id]);
    const okPass = row ? verifyPassword(password, row.pass_hash) : false;
    if (!okPass) {
      const wait = Math.min(200 * (lock.count || 1), 1200);
      await sleep(wait);
      return j(res, { ok: false, error: 'bad_password' }, 401);
    }
    await forget('gatefail:' + ip);
    const tok = await sign({ uid: me.id, gate: true, exp: Date.now() + GATE_TTL_SEC * 1000 }, config.sessionSecret);
    return j(res, { ok: true, expiresIn: GATE_TTL_SEC }, 200, { 'set-cookie': cookieSet(req, GATE_COOKIE, tok, GATE_TTL_SEC) });
  }

  if (route === 'stats' && method === 'GET') {
    if (!can('dashboard')) return deny();
    const orders = await db.all('SELECT id,total,status,items,created_at FROM orders ORDER BY id DESC LIMIT 5000');
    const today = ymd(new Date(Date.now() + CAIRO_MS));
    const month = today.slice(0, 7);
    const statusCounts = { new: 0, confirmed: 0, shipped: 0, done: 0, cancelled: 0 };
    const dayMap = {};
    for (let i = 29; i >= 0; i -= 1) {
      dayMap[ymd(new Date(Date.now() + CAIRO_MS - i * 86400000))] = { orders: 0, revenue: 0 };
    }
    const products = {};
    let revenue = 0;
    let paidOrders = 0;
    let todayOrders = 0;
    let todayRevenue = 0;
    let monthOrders = 0;
    let monthRevenue = 0;
    (orders || []).forEach((o) => {
      const st = ORDER_STATUS.indexOf(o.status) >= 0 ? o.status : 'new';
      statusCounts[st] += 1;
      const key = ymd(cairoDate(o.created_at));
      const total = Number(o.total) || 0;
      const counted = st !== 'cancelled';
      if (dayMap[key]) {
        dayMap[key].orders += 1;
        if (counted) dayMap[key].revenue += total;
      }
      if (key === today) {
        todayOrders += 1;
        if (counted) todayRevenue += total;
      }
      if (key.slice(0, 7) === month) {
        monthOrders += 1;
        if (counted) monthRevenue += total;
      }
      if (counted) {
        revenue += total;
        paidOrders += 1;
      }
      itemsOf(o.items).forEach((it) => {
        const name = String((it && it.name) || (it && it.id) || '—');
        const qty = Number(it && it.qty) || 1;
        const line = (Number(it && it.price) || 0) * qty;
        if (!products[name]) products[name] = { name, qty: 0, revenue: 0 };
        products[name].qty += qty;
        if (counted) products[name].revenue += line;
      });
    });
    const top = Object.values(products).sort((a, b) => b.qty - a.qty).slice(0, 6);
    const series = Object.keys(dayMap).sort().map((k) => ({ date: k, orders: dayMap[k].orders, revenue: dayMap[k].revenue }));
    const tkRows = await db.all('SELECT status, count(*) AS c FROM tickets GROUP BY status');
    const tickets = { new: 0, open: 0, closed: 0, total: 0 };
    (tkRows || []).forEach((r) => {
      const s = TICKET_STATUS.indexOf(r.status) >= 0 ? r.status : 'new';
      tickets[s] += Number(r.c) || 0;
      tickets.total += Number(r.c) || 0;
    });
    const prodRow = await db.one('SELECT count(*) AS c FROM products WHERE active = 1');
    const prodTotal = (prodRow && prodRow.c) || 0;
    let catTotal = 0;
    try {
      const catRow = await db.one('SELECT count(*) AS c FROM categories');
      catTotal = (catRow && catRow.c) || 0;
    } catch (e) {
      catTotal = 0;
    }
    const custRow = await db.one('SELECT count(DISTINCT phone) AS c FROM orders');
    const custTotal = (custRow && custRow.c) || 0;
    let lowStockRows = [];
    try {
      lowStockRows = await db.all(
        'SELECT id,name_ar,name_en,stock,low_stock_at FROM products WHERE stock IS NOT NULL AND stock <= COALESCE(low_stock_at, 5) ORDER BY stock ASC, id ASC LIMIT 20'
      );
    } catch (e) {
      lowStockRows = [];
    }
    const awaitingDeposit = (orders || []).filter((o) => {
      const st = ORDER_STATUS.indexOf(o.status) >= 0 ? o.status : 'new';
      return st !== 'cancelled' && st !== 'done';
    }).length;
    return j(res, {
      ok: true,
      stats: {
        ordersTotal: (orders || []).length,
        paidOrders,
        revenue,
        avgOrder: paidOrders ? Math.round(revenue / paidOrders) : 0,
        today: { orders: todayOrders, revenue: todayRevenue },
        month: { orders: monthOrders, revenue: monthRevenue },
        statusCounts,
        top,
        series,
        tickets,
        products: { total: Number(prodTotal), categories: Number(catTotal) },
        customers: Number(custTotal),
        lowStock: lowStockRows,
        deposits: { collected: 0, awaiting: awaitingDeposit },
        timezone: 'Africa/Cairo',
        generatedAt: new Date().toISOString(),
      },
    });
  }

  if (route === 'orders' && method === 'GET') {
    if (!can('orders')) return deny();
    const wantArchived = params.archived === '1';
    const rows = await db.all(
      wantArchived
        ? 'SELECT * FROM orders WHERE archived_at IS NOT NULL ORDER BY id DESC LIMIT 500'
        : 'SELECT * FROM orders WHERE archived_at IS NULL ORDER BY id DESC LIMIT 500'
    );
    return j(res, { ok: true, orders: rows.map((o) => ({ ...o, items: itemsOf(o.items) })) });
  }

  if (route === 'orders' && method === 'POST') {
    if (!can('orders')) return deny();
    const body = jsonReq(req);
    const id = Number(body.id);
    if (!id) return j(res, { ok: false, error: 'bad_input' }, 400);
    const exists = await db.one('SELECT id FROM orders WHERE id=?', [id]);
    if (!exists) return j(res, { ok: false, error: 'not_found' }, 404);
    if (body.archive || body.restore) {
      const blocked = managerOnly();
      if (blocked) return blocked;
      if (body.archive) {
        await db.run('UPDATE orders SET archived_at=NOW() WHERE id=?', [id]);
        return j(res, { ok: true, archived: id });
      }
      await db.run('UPDATE orders SET archived_at=NULL WHERE id=?', [id]);
      return j(res, { ok: true, restored: id });
    }
    const fields = [];
    const values = [];
    if (body.status !== undefined) {
      const status = String(body.status || '');
      if (ORDER_STATUS.indexOf(status) < 0) return j(res, { ok: false, error: 'bad_status' }, 400);
      fields.push('status=?');
      values.push(status);
    }
    if (body.shipping !== undefined) {
      fields.push('shipping=?');
      values.push(Math.max(0, Math.floor(Number(body.shipping) || 0)));
    }
    if (body.deposit !== undefined) {
      fields.push('deposit=?');
      values.push(Math.max(0, Math.floor(Number(body.deposit) || 0)));
    }
    if (body.payment_ref !== undefined) {
      fields.push('payment_ref=?');
      values.push(String(body.payment_ref || '').slice(0, 60));
    }
    if (body.payment_status !== undefined) {
      fields.push('payment_status=?');
      values.push(String(body.payment_status || '').slice(0, 30));
    }
    if (!fields.length) return j(res, { ok: false, error: 'nothing_to_update' }, 400);
    values.push(id);
    await db.run('UPDATE orders SET ' + fields.join(', ') + ' WHERE id=?', values);
    const row = await db.one('SELECT * FROM orders WHERE id=?', [id]);
    return j(res, { ok: true, order: row });
  }

  if (route === 'products' && method === 'GET') {
    if (!can('products')) return deny();
    const rows = await db.all('SELECT * FROM products ORDER BY sort ASC, id ASC');
    return j(res, { ok: true, products: rows.map(productOut) });
  }

  if (route === 'products' && method === 'POST') {
    if (!can('products')) return deny();
    const body = jsonReq(req);
    if (body.delete && body.id) {
      const blocked = managerOnly();
      if (blocked) return blocked;
      await db.run('DELETE FROM products WHERE id=?', [Number(body.id)]);
      return j(res, { ok: true, deleted: Number(body.id) });
    }
    const nameAr = String((body.name && body.name.ar) || '').trim();
    const nameEn = String((body.name && body.name.en) || '').trim();
    const price = Number(body.price);
    const comparePrice = Number(body.comparePrice) || 0;
    if (!nameAr || !nameEn || !Number.isFinite(price) || price < 0) return j(res, { ok: false, error: 'missing_fields' }, 400);
    if (comparePrice > 0 && comparePrice <= price) return j(res, { ok: false, error: 'compare_price_too_low' }, 400);
    const fields = [
      nameAr,
      nameEn,
      Math.round(price),
      Math.round(comparePrice),
      String((body.detail && body.detail.ar) || ''),
      String((body.detail && body.detail.en) || ''),
      String(body.category || 'mugs'),
      String(body.tone || 'tone-rose'),
      body.active === false ? 0 : 1,
      Number(body.sort) || 0,
    ];
    if (body.id) {
      await db.run(
        'UPDATE products SET name_ar=?,name_en=?,price=?,compare_price=?,detail_ar=?,detail_en=?,category=?,tone=?,active=?,sort=? WHERE id=?',
        [...fields, Number(body.id)]
      );
      return j(res, { ok: true, id: Number(body.id) });
    }
    const r = await db.run(
      'INSERT INTO products(name_ar,name_en,price,compare_price,detail_ar,detail_en,category,tone,active,sort) VALUES(?,?,?,?,?,?,?,?,?,?)',
      fields
    );
    return j(res, { ok: true, id: r.insertId });
  }

  if (route === 'image' && method === 'POST') {
    if (!can('products')) return deny();
    const body = jsonReq(req);
    const id = Number(body.id);
    const dataUrl = String(body.dataUrl || '');
    if (!id || !/^data:image\/(png|jpeg|jpg|webp);base64,/.test(dataUrl)) return j(res, { ok: false, error: 'bad_image' }, 400);
    if (dataUrl.length > MAX_IMAGE) return j(res, { ok: false, error: 'too_large', limit: MAX_IMAGE }, 413);
    await db.run('UPDATE products SET image_key=?, image_data=? WHERE id=?', ['p' + id, dataUrl, id]);
    return j(res, { ok: true, image: '/img/p' + id });
  }

  if (route === 'settings' && method === 'GET') {
    if (!can('settings')) return deny();
    const rows = await db.all('SELECT `key`,value FROM settings');
    const out = {};
    rows.forEach((r) => { out[r.key] = r.value; });
    return j(res, { ok: true, settings: out });
  }

  if (route === 'settings' && method === 'POST') {
    if (!can('settings')) return deny();
    const body = jsonReq(req);
    const allowed = ['whatsapp', 'shipping_note', 'announcement', 'support_note', 'ad_ar', 'ad_en', 'ad_link', 'ad_active', 'vodafone_cash_number', 'vodafone_cash_name', 'instapay_number', 'instapay_name', 'support_whatsapp', 'instagram', 'email', 'popup_image', 'popup_active', 'banner_ar', 'banner_en', 'banner_btn_ar', 'banner_btn_en', 'banner_link'];
    const keys = Object.keys(body || {}).filter((k) => allowed.indexOf(k) >= 0);
    for (const k of keys) {
      await db.run(
        'INSERT INTO settings(`key`,value) VALUES(?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)',
        [k, String(body[k] == null ? '' : body[k])]
      );
    }
    return j(res, { ok: true, saved: keys });
  }

  if (route === 'popup' && method === 'POST') {
    if (!can('settings')) return deny();
    const body = jsonReq(req);
    const img = String(body.image || '');
    if (img && !/^data:image\/(png|jpeg|jpg|webp);base64,/.test(img)) return j(res, { ok: false, error: 'bad_image' }, 400);
    if (img.length > 400000) return j(res, { ok: false, error: 'too_large', limit: 400000 }, 413);
    const active = body.active === false || String(body.active) === '0' ? '0' : '1';
    await db.run('INSERT INTO settings(`key`,value) VALUES(?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)', ['popup_image', img]);
    await db.run('INSERT INTO settings(`key`,value) VALUES(?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)', ['popup_active', img ? active : '0']);
    return j(res, { ok: true, active: img ? active : '0', bytes: img.length });
  }

  if (route === 'stock' && method === 'GET') {
    if (!can('stock')) return deny();
    const rows = await db.all('SELECT id,name_ar,name_en,stock,low_stock_at,active,category FROM products ORDER BY sort ASC, id ASC');
    return j(res, { ok: true, products: rows || [] });
  }

  if (route === 'stock' && method === 'POST') {
    if (!can('stock')) return deny();
    const body = jsonReq(req);
    const id = Number(body.id);
    if (!id) return j(res, { ok: false, error: 'bad_input' }, 400);
    const raw = body.stock;
    const stock = raw === '' || raw === null || raw === undefined ? null : Math.max(0, Math.floor(Number(raw)));
    if (stock !== null && !Number.isFinite(stock)) return j(res, { ok: false, error: 'bad_input' }, 400);
    const thresholdRaw = body.low_stock_at;
    const threshold = thresholdRaw === '' || thresholdRaw === null || thresholdRaw === undefined ? null : Math.max(0, Math.floor(Number(thresholdRaw)));
    if (threshold !== null && !Number.isFinite(threshold)) return j(res, { ok: false, error: 'bad_input' }, 400);
    await db.run('UPDATE products SET stock=?, low_stock_at=COALESCE(?, low_stock_at) WHERE id=?', [stock, threshold, id]);
    const row = await db.one('SELECT id,name_ar,name_en,stock,low_stock_at FROM products WHERE id=?', [id]);
    return j(res, { ok: true, product: row });
  }


  if (route === 'customers' && method === 'GET') {
    if (!can('customers')) return deny();
    const id = params.id;
    if (id) {
      const rows = await db.all('SELECT * FROM orders WHERE phone=? ORDER BY id DESC LIMIT 200', [String(id)]);
      return j(res, { ok: true, phone: id, orders: (rows || []).map((o) => ({ ...o, items: itemsOf(o.items) })) });
    }
    const rows = await db.all(
      "SELECT phone, MAX(customer_name) AS name, COUNT(*) AS orders, SUM(CASE WHEN status='cancelled' THEN 0 ELSE total END) AS spent, MAX(created_at) AS last_at, MAX(governorate) AS governorate FROM orders WHERE archived_at IS NULL GROUP BY phone ORDER BY last_at DESC LIMIT 500"
    );
    return j(res, {
      ok: true,
      customers: (rows || []).map((r) => ({
        ...r,
        orders: Number(r.orders) || 0,
        spent: Number(r.spent) || 0,
      })),
    });
  }

  if (route === 'customers' && method === 'POST') {
    if (!can('customers')) return deny();
    const blocked = managerOnly();
    if (blocked) return blocked;
    const body = jsonReq(req);
    const phone = String(body.phone || '').trim();
    if (!phone) return j(res, { ok: false, error: 'bad_input' }, 400);
    if (body.archive) {
      const r = await db.run('UPDATE orders SET archived_at=NOW() WHERE phone=? AND archived_at IS NULL', [phone]);
      return j(res, { ok: true, archived_orders: (r && r.affectedRows) || 0 });
    }
    if (body.restore) {
      const r = await db.run('UPDATE orders SET archived_at=NULL WHERE phone=?', [phone]);
      return j(res, { ok: true, restored_orders: (r && r.affectedRows) || 0 });
    }
    return j(res, { ok: false, error: 'bad_input' }, 400);
  }

  if (route === 'reports' && method === 'GET') {
    if (!can('reports')) return deny();
    const from = String(params.from || '').slice(0, 10);
    const to = String(params.to || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
      return j(res, { ok: false, error: 'bad_range' }, 400);
    }
    const rows = await db.all(
      'SELECT * FROM orders WHERE date(created_at) >= ? AND date(created_at) <= ? ORDER BY id DESC LIMIT 5000',
      [from, to]
    );
    const orders = (rows || []).map((o) => ({ ...o, items: itemsOf(o.items) }));
    const live = orders.filter((o) => String(o.status) !== 'cancelled');
    const revenue = live.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
    const units = live.reduce((sum, o) => sum + (o.items || []).reduce((a, i) => a + (Number(i.qty) || 1), 0), 0);
    const avg = live.length ? Math.round(revenue / live.length) : 0;
    const byDay = {};
    live.forEach((o) => {
      const key = String(o.created_at || '').slice(0, 10);
      if (!key) return;
      byDay[key] = byDay[key] || { date: key, revenue: 0, orders: 0 };
      byDay[key].revenue += Number(o.total) || 0;
      byDay[key].orders += 1;
    });
    const series = [];
    for (let t = new Date(from + 'T00:00:00Z'); t <= new Date(to + 'T00:00:00Z'); t = new Date(t.getTime() + 86400000)) {
      const key = t.toISOString().slice(0, 10);
      series.push(byDay[key] || { date: key, revenue: 0, orders: 0 });
    }
    const topMap = {};
    live.forEach((o) => (o.items || []).forEach((i) => {
      const nmAr = typeof i.name === 'string' ? i.name : (i.name && i.name.ar) || '—';
      const nmEn = typeof i.name === 'string' ? i.name : (i.name && i.name.en) || nmAr;
      const key = String(i.id || nmAr);
      topMap[key] = topMap[key] || { name: nmAr, nameEn: nmEn, qty: 0, revenue: 0 };
      topMap[key].qty += Number(i.qty) || 1;
      topMap[key].revenue += (Number(i.price) || 0) * (Number(i.qty) || 1);
    }));
    const statusCounts = {};
    orders.forEach((o) => {
      statusCounts[o.status] = (statusCounts[o.status] || 0) + 1;
    });
    let tickets = [];
    try {
      tickets = await db.all(
        'SELECT id, token, name, email, phone, subject, status, type, created_at FROM tickets WHERE date(created_at) >= ? AND date(created_at) <= ? ORDER BY id DESC LIMIT 500',
        [from, to]
      );
    } catch (e) {
      tickets = [];
    }
    return j(res, {
      ok: true,
      from,
      to,
      generated_at: new Date().toISOString(),
      summary: {
        orders: orders.length,
        live: live.length,
        cancelled: orders.length - live.length,
        revenue,
        avg,
        units,
        discounts: live.reduce((sum, o) => sum + (Number(o.discount) || 0), 0),
        couponOrders: live.filter((o) => String(o.coupon_code || '') !== '').length,
        tickets: tickets.length,
      },
      series,
      statusCounts,
      top: Object.keys(topMap).map((k) => topMap[k]).sort((a, b) => b.qty - a.qty).slice(0, 10),
      orders: orders.map((o) => ({
        id: o.id,
        created_at: o.created_at,
        customer_name: o.customer_name,
        phone: o.phone,
        governorate: o.governorate,
        address: o.address,
        payment: o.payment,
        note: o.note,
        status: o.status,
        subtotal: o.subtotal || 0,
        discount: o.discount || 0,
        coupon: o.coupon_code || '',
        total: o.total,
        shipping: o.shipping || 0,
        deposit: o.deposit || 0,
        items: o.items,
      })),
      tickets: tickets.map((t) => ({ id: t.id, name: t.name, phone: t.phone, email: t.email, subject: t.subject, type: t.type, status: t.status, created_at: t.created_at })),
    });
  }

  if (route === 'coupons' && method === 'GET') {
    if (!can('coupons')) return deny();
    let rows = [];
    try {
      rows = await db.all(
        "SELECT c.*, (SELECT count(*) FROM orders o WHERE o.coupon_code=c.code AND o.status<>'cancelled') AS orders_used, (SELECT COALESCE(SUM(o.discount),0) FROM orders o WHERE o.coupon_code=c.code AND o.status<>'cancelled') AS discount_total FROM coupons c ORDER BY c.active DESC, c.id DESC LIMIT 500"
      );
    } catch (e) {
      return j(res, { ok: false, error: 'db_error' }, 500);
    }
    return j(res, { ok: true, coupons: rows.map(couponOut), today: cairoTodayStr() });
  }

  if (route === 'coupons' && method === 'POST') {
    if (!can('coupons')) return deny();
    const body = jsonReq(req);
    if (body.delete) {
      const blocked = managerOnly();
      if (blocked) return blocked;
      const id2 = Number(body.delete) || 0;
      if (!id2) return j(res, { ok: false, error: 'bad_input' }, 400);
      await db.run('DELETE FROM coupons WHERE id=?', [id2]);
      return j(res, { ok: true, deleted: id2 });
    }
    if (body.toggle !== undefined) {
      const id2 = Number(body.id) || Number(body.toggle) || 0;
      if (!id2) return j(res, { ok: false, error: 'bad_input' }, 400);
      const row = await db.one('SELECT id,active FROM coupons WHERE id=?', [id2]);
      if (!row) return j(res, { ok: false, error: 'not_found' }, 404);
      const next = Number(row.active) ? 0 : 1;
      await db.run('UPDATE coupons SET active=? WHERE id=?', [next, id2]);
      return j(res, { ok: true, id: id2, active: !!next });
    }
    const code = String(body.code || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!/^[A-Z0-9_-]{2,32}$/.test(code)) return j(res, { ok: false, error: 'bad_code' }, 400);
    const type = String(body.type || 'percent').toLowerCase();
    if (type !== 'percent' && type !== 'fixed') return j(res, { ok: false, error: 'bad_type' }, 400);
    const value = Math.round(Number(body.value) || 0);
    if (type === 'percent' && (value < 1 || value > 100)) return j(res, { ok: false, error: 'bad_value' }, 400);
    if (type === 'fixed' && (value < 1 || value > 100000)) return j(res, { ok: false, error: 'bad_value' }, 400);
    const minSubtotal = Math.max(0, Math.round(Number(body.minSubtotal !== undefined ? body.minSubtotal : body.min_subtotal) || 0));
    const startsAt = String(body.startsAt !== undefined ? body.startsAt : (body.starts_at !== undefined ? body.starts_at : '')).slice(0, 10);
    const endsAt = String(body.endsAt !== undefined ? body.endsAt : (body.ends_at !== undefined ? body.ends_at : '')).slice(0, 10);
    if (startsAt && !/^\d{4}-\d{2}-\d{2}$/.test(startsAt)) return j(res, { ok: false, error: 'bad_date' }, 400);
    if (endsAt && !/^\d{4}-\d{2}-\d{2}$/.test(endsAt)) return j(res, { ok: false, error: 'bad_date' }, 400);
    if (startsAt && endsAt && startsAt > endsAt) return j(res, { ok: false, error: 'bad_range' }, 400);
    const rawMax = body.maxUses !== undefined ? body.maxUses : body.max_uses;
    const maxUses = rawMax === null || rawMax === undefined || String(rawMax).trim() === '' ? null : Math.max(1, Math.round(Number(rawMax) || 0));
    const active = body.active === false ? 0 : 1;
    const note = String(body.note || '').slice(0, 200);
    const id = Number(body.id) || 0;
    try {
      if (id) {
        const exists = await db.one('SELECT id FROM coupons WHERE id=?', [id]);
        if (!exists) return j(res, { ok: false, error: 'not_found' }, 404);
        const clash = await db.one('SELECT id FROM coupons WHERE code=? AND id<>?', [code, id]);
        if (clash) return j(res, { ok: false, error: 'code_exists' }, 409);
        await db.run(
          'UPDATE coupons SET code=?,type=?,value=?,min_subtotal=?,starts_at=?,ends_at=?,max_uses=?,active=?,note=? WHERE id=?',
          [code, type, value, minSubtotal, startsAt, endsAt, maxUses, active, note, id]
        );
        const row = await db.one('SELECT * FROM coupons WHERE id=?', [id]);
        return j(res, { ok: true, coupon: couponOut(row) });
      }
      const clash = await db.one('SELECT id FROM coupons WHERE code=?', [code]);
      if (clash) return j(res, { ok: false, error: 'code_exists' }, 409);
      const r = await db.run(
        'INSERT INTO coupons(code,type,value,min_subtotal,starts_at,ends_at,max_uses,active,note) VALUES(?,?,?,?,?,?,?,?,?)',
        [code, type, value, minSubtotal, startsAt, endsAt, maxUses, active, note]
      );
      const row = await db.one('SELECT * FROM coupons WHERE id=?', [r.insertId]);
      return j(res, { ok: true, coupon: couponOut(row) });
    } catch (e) {
      return j(res, { ok: false, error: 'db_error' }, 500);
    }
  }

  if (route === 'announcements' && method === 'GET') {
    if (!can('settings')) return deny();
    let rows = [];
    try {
      rows = await db.all('SELECT id,text_ar,text_en,text2_ar,text2_en,link1,link2,starts_at,ends_at,coupon_code,sort,active FROM announcements ORDER BY sort ASC, id ASC');
    } catch (e) {
      rows = [];
    }
    const flag = await db.one("SELECT value FROM settings WHERE `key`='ads_active'");
    return j(res, { ok: true, announcements: rows, active: !(flag && String(flag.value) === '0') });
  }

  if (route === 'announcements' && method === 'POST') {
    if (!can('settings')) return deny();
    const body = jsonReq(req);
    if (body.toggle !== undefined) {
      const on = String(body.toggle) === '0' || body.toggle === false ? '0' : '1';
      await db.run("INSERT INTO settings(`key`,value) VALUES('ads_active',?) ON DUPLICATE KEY UPDATE value=VALUES(value)", [on]);
      return j(res, { ok: true, active: on === '1' });
    }
    if (body.coupon_code !== undefined && body.text === undefined) {
      const annId = Number(body.id) || 0;
      if (!annId) return j(res, { ok: false, error: 'bad_input' }, 400);
      const code = String(body.coupon_code || '').trim().toUpperCase().slice(0, 32);
      if (code) {
        const exists = await db.one('SELECT id FROM coupons WHERE code=?', [code]);
        if (!exists) return j(res, { ok: false, error: 'unknown_coupon' }, 400);
      }
      await db.run('UPDATE announcements SET coupon_code=? WHERE id=?', [code, annId]);
      return j(res, { ok: true, id: annId, coupon_code: code });
    }
    if (body.delete) {
      const blocked = managerOnly();
      if (blocked) return blocked;
      await db.run('DELETE FROM announcements WHERE id=?', [Number(body.delete)]);
      return j(res, { ok: true, deleted: Number(body.delete) });
    }
    if (body.move) {
      const id2 = Number(body.move);
      const dir = body.dir === 'up' ? -1 : 1;
      const rows = await db.all('SELECT id,sort FROM announcements ORDER BY sort ASC, id ASC');
      const idx = rows.findIndex((r) => r.id === id2);
      if (idx < 0) return j(res, { ok: false, error: 'not_found' }, 404);
      const swap = idx + dir;
      if (swap < 0 || swap >= rows.length) return j(res, { ok: true, moved: false });
      await db.run('UPDATE announcements SET sort=? WHERE id=?', [idx, rows[swap].id]);
      await db.run('UPDATE announcements SET sort=? WHERE id=?', [swap, id2]);
      return j(res, { ok: true, moved: true });
    }
    const textAr = String((body.text && body.text.ar) || '').trim();
    const textEn = String((body.text && body.text.en) || '').trim();
    if (!textAr) return j(res, { ok: false, error: 'missing_fields' }, 400);
    const text2Ar = String((body.text2 && body.text2.ar) || '').trim().slice(0, 200);
    const text2En = String((body.text2 && body.text2.en) || '').trim().slice(0, 200);
    const link1 = String(body.link1 || '').trim().slice(0, 300);
    const link2 = String(body.link2 || '').trim().slice(0, 300);
    const startsAt = String(body.starts_at || '').trim().slice(0, 20);
    const endsAt = String(body.ends_at || '').trim().slice(0, 20);
    const active = body.active === false ? 0 : 1;
    const id = Number(body.id) || 0;
    if (id) {
      await db.run(
        'UPDATE announcements SET text_ar=?,text_en=?,text2_ar=?,text2_en=?,link1=?,link2=?,starts_at=?,ends_at=?,active=? WHERE id=?',
        [textAr.slice(0, 200), textEn.slice(0, 200), text2Ar, text2En, link1, link2, startsAt, endsAt, active, id]
      );
      return j(res, { ok: true, id });
    }
    const maxSort = await db.one('SELECT COALESCE(MAX(sort),-1)+1 AS n FROM announcements');
    const r = await db.run(
      'INSERT INTO announcements(text_ar,text_en,text2_ar,text2_en,link1,link2,starts_at,ends_at,sort,active) VALUES(?,?,?,?,?,?,?,?,?,?)',
      [textAr.slice(0, 200), textEn.slice(0, 200), text2Ar, text2En, link1, link2, startsAt, endsAt, maxSort ? maxSort.n : 0, active]
    );
    return j(res, { ok: true, id: r.insertId });
  }

  if (route === 'testimonials' && method === 'GET') {
    if (!can('testimonials')) return deny();
    const rows = await db.all('SELECT id,name_ar,name_en,body_ar,body_en,date_label,image_data,sort,active FROM testimonials ORDER BY sort ASC, id ASC');
    return j(res, { ok: true, testimonials: rows || [] });
  }

  if (route === 'testimonials' && method === 'POST') {
    if (!can('testimonials')) return deny();
    const body = jsonReq(req);
    if (body.delete) {
      const blocked = managerOnly();
      if (blocked) return blocked;
      await db.run('DELETE FROM testimonials WHERE id=?', [Number(body.delete)]);
      return j(res, { ok: true, deleted: Number(body.delete) });
    }
    if (body.move) {
      const id2 = Number(body.move);
      const dir = body.dir === 'up' ? -1 : 1;
      const rows = await db.all('SELECT id,sort FROM testimonials ORDER BY sort ASC, id ASC');
      const idx = rows.findIndex((r) => r.id === id2);
      if (idx < 0) return j(res, { ok: false, error: 'not_found' }, 404);
      const swap = idx + dir;
      if (swap < 0 || swap >= rows.length) return j(res, { ok: true, moved: false });
      await db.run('UPDATE testimonials SET sort=? WHERE id=?', [idx, rows[swap].id]);
      await db.run('UPDATE testimonials SET sort=? WHERE id=?', [swap, id2]);
      return j(res, { ok: true, moved: true });
    }
    const nameAr = String((body.name && body.name.ar) || '').trim();
    const bodyAr = String((body.body && body.body.ar) || '').trim();
    if (!nameAr || !bodyAr) return j(res, { ok: false, error: 'missing_fields' }, 400);
    const nameEn = String((body.name && body.name.en) || '').trim();
    const bodyEn = String((body.body && body.body.en) || '').trim();
    const dateLabel = String(body.date || '').trim().slice(0, 40);
    const active = body.active === false ? 0 : 1;
    const id = Number(body.id) || 0;
    if (id) {
      await db.run(
        'UPDATE testimonials SET name_ar=?,name_en=?,body_ar=?,body_en=?,date_label=?,active=? WHERE id=?',
        [nameAr, nameEn, bodyAr, bodyEn, dateLabel, active, id]
      );
      if (typeof body.image === 'string') {
        if (body.image.length > 400000) return j(res, { ok: false, error: 'too_large' }, 400);
        await db.run('UPDATE testimonials SET image_data=? WHERE id=?', [body.image, id]);
      }
      return j(res, { ok: true, id });
    }
    const maxSort = await db.one('SELECT COALESCE(MAX(sort),-1)+1 AS n FROM testimonials');
    const r = await db.run(
      'INSERT INTO testimonials(name_ar,name_en,body_ar,body_en,date_label,image_data,sort,active) VALUES(?,?,?,?,?,?,?,?)',
      [nameAr, nameEn, bodyAr, bodyEn, dateLabel, typeof body.image === 'string' && body.image.length <= 400000 ? body.image : '', maxSort ? maxSort.n : 0, active]
    );
    return j(res, { ok: true, id: r.insertId });
  }

  if (route === 'categories' && method === 'GET') {
    if (!can('products')) return deny();
    const rows = await db.all('SELECT slug,name_ar,name_en,sort FROM categories ORDER BY sort ASC, slug ASC');
    return j(res, { ok: true, categories: (rows || []).map((c) => ({ slug: c.slug, name: { ar: c.name_ar, en: c.name_en || '' }, sort: c.sort })) });
  }

  if (route === 'categories' && method === 'POST') {
    if (!can('products')) return deny();
    const body = jsonReq(req);
    if (body.delete) {
      const blocked = managerOnly();
      if (blocked) return blocked;
      const slug = String(body.slug || '').trim();
      if (!slug) return j(res, { ok: false, error: 'bad_input' }, 400);
      const used = await db.one('SELECT count(*) AS c FROM products WHERE category=?', [slug]);
      if (used && Number(used.c) > 0) return j(res, { ok: false, error: 'category_in_use', count: Number(used.c) }, 400);
      await db.run('DELETE FROM categories WHERE slug=?', [slug]);
      return j(res, { ok: true, deleted: slug });
    }
    const rows = Array.isArray(body.categories) ? body.categories : body.slug ? [body] : [];
    if (!rows.length) return j(res, { ok: false, error: 'bad_input' }, 400);
    let saved = 0;
    for (const row of rows) {
      const slug = String(row.slug || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      const nameAr = String((row.name && row.name.ar) || '').trim().slice(0, 60);
      const nameEn = String((row.name && row.name.en) || '').trim().slice(0, 60);
      const sort = Number(row.sort) || 0;
      if (!slug || !nameAr) return j(res, { ok: false, error: 'missing_fields' }, 400);
      await db.run(
        'INSERT INTO categories(slug,name_ar,name_en,sort) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE name_ar=VALUES(name_ar), name_en=VALUES(name_en), sort=VALUES(sort)',
        [slug, nameAr, nameEn, sort]
      );
      saved += 1;
    }
    return j(res, { ok: true, saved });
  }

  if (route === 'users' && method === 'GET') {
    if (!can('users') || me.role !== 'manager') return deny();
    if (!(await gateOpen(req, me))) return j(res, { ok: false, error: 'gate_required' }, 403);
    const rows = await db.all('SELECT id,email,name,role,active,created_at,last_login_at FROM admins ORDER BY id ASC');
    return j(res, { ok: true, users: (rows || []).map(userOut), roles: ROLES, perms: PERMS });
  }

  if (route === 'users' && method === 'POST') {
    if (!can('users') || me.role !== 'manager') return deny();
    if (!(await gateOpen(req, me))) return j(res, { ok: false, error: 'gate_required' }, 403);
    const body = jsonReq(req);
    const id = Number(body.id) || 0;
    if (body.delete && id) {
      if (id === me.id) return j(res, { ok: false, error: 'cannot_delete_self' }, 400);
      const target = await db.one('SELECT id,role,active FROM admins WHERE id=?', [id]);
      if (!target) return j(res, { ok: false, error: 'not_found' }, 404);
      if (target.role === 'manager') return j(res, { ok: false, error: 'manager_protected' }, 403);
      await db.run('DELETE FROM admins WHERE id=?', [id]);
      return j(res, { ok: true, deleted: id });
    }
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim().slice(0, 80);
    const password = String(body.password || '');
    const active = body.active === false ? 0 : 1;
    const requestedRole = String(body.role || '').trim();
    if (requestedRole && ROLES.indexOf(requestedRole) < 0) return j(res, { ok: false, error: 'bad_role' }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return j(res, { ok: false, error: 'bad_email' }, 400);
    if (id) {
      const target = await db.one('SELECT id,email,role,active FROM admins WHERE id=?', [id]);
      if (!target) return j(res, { ok: false, error: 'not_found' }, 404);
      if (target.role === 'manager' && ((requestedRole && requestedRole !== 'manager') || !active)) {
        return j(res, { ok: false, error: 'manager_protected' }, 403);
      }
      const role = target.role === 'manager' ? 'manager' : 'moderator';
      if (id === me.id && !active) return j(res, { ok: false, error: 'cannot_disable_self' }, 400);
      const clash = await db.one('SELECT id FROM admins WHERE lower(email)=? AND id<>?', [email, id]);
      if (clash) return j(res, { ok: false, error: 'email_taken' }, 409);
      if (password && password.length < 8) return j(res, { ok: false, error: 'weak_password' }, 400);
      if (password) {
        await db.run('UPDATE admins SET email=?,name=?,role=?,active=?,pass_hash=? WHERE id=?', [email, name, role, active, hashPassword(password), id]);
      } else {
        await db.run('UPDATE admins SET email=?,name=?,role=?,active=? WHERE id=?', [email, name, role, active, id]);
      }
      return j(res, { ok: true, id });
    }
    if (password.length < 8) return j(res, { ok: false, error: 'weak_password' }, 400);
    const exists = await db.one('SELECT id FROM admins WHERE lower(email)=?', [email]);
    if (exists) return j(res, { ok: false, error: 'email_taken' }, 409);
    const r = await db.run(
      'INSERT INTO admins(email,pass_hash,name,role,active,created_by) VALUES(?,?,?,?,?,?)',
      [email, hashPassword(password), name, 'moderator', active, me.email]
    );
    return j(res, { ok: true, id: r.insertId });
  }

  if (route === 'tickets' && method === 'GET') {
    if (!can('tickets')) return deny();
    const id = Number(params.id) || 0;
    if (id) {
      const t = await db.one('SELECT * FROM tickets WHERE id=?', [id]);
      if (!t) return j(res, { ok: false, error: 'not_found' }, 404);
      const msgs = await db.all('SELECT id,author,author_name,body,created_at FROM ticket_messages WHERE ticket_id=? ORDER BY id ASC', [id]);
      return j(res, { ok: true, ticket: t, messages: msgs || [] });
    }
    const rows = await db.all(
      "SELECT t.*, (SELECT count(*) FROM ticket_messages m WHERE m.ticket_id=t.id) AS messages FROM tickets t ORDER BY CASE t.status WHEN 'new' THEN 0 WHEN 'open' THEN 1 ELSE 2 END, t.id DESC LIMIT 200"
    );
    const counts = { new: 0, open: 0, closed: 0, total: 0 };
    const byType = {};
    (rows || []).forEach((r) => {
      const s = TICKET_STATUS.indexOf(r.status) >= 0 ? r.status : 'new';
      counts[s] += 1;
      counts.total += 1;
      const type = String(r.type || 'support');
      byType[type] = (byType[type] || 0) + 1;
    });
    return j(res, { ok: true, tickets: rows || [], counts, byType });
  }

  if (route === 'tickets' && method === 'POST') {
    if (!can('tickets')) return deny();
    const body = jsonReq(req);
    const id = Number(body.id);
    if (!id) return j(res, { ok: false, error: 'bad_input' }, 400);
    const ticket = await db.one('SELECT id,status FROM tickets WHERE id=?', [id]);
    if (!ticket) return j(res, { ok: false, error: 'not_found' }, 404);
    if (body.delete) {
      const blocked = managerOnly();
      if (blocked) return blocked;
      await db.run('DELETE FROM ticket_messages WHERE ticket_id=?', [id]);
      await db.run('DELETE FROM tickets WHERE id=?', [id]);
      return j(res, { ok: true, deleted: id });
    }
    const status = String(body.status || '');
    if (status) {
      if (TICKET_STATUS.indexOf(status) < 0) return j(res, { ok: false, error: 'bad_status' }, 400);
      await db.run('UPDATE tickets SET status=?, updated_at=NOW() WHERE id=?', [status, id]);
      return j(res, { ok: true, id, status });
    }
    const text = String(body.body || '').trim();
    if (!text) return j(res, { ok: false, error: 'empty_reply' }, 400);
    if (text.length > 4000) return j(res, { ok: false, error: 'too_long' }, 400);
    await db.run('INSERT INTO ticket_messages(ticket_id,author,author_name,body) VALUES(?,?,?,?)', [id, 'admin', me.name || me.email, text]);
    await db.run("UPDATE tickets SET status='open', updated_at=NOW() WHERE id=?", [id]);
    return j(res, { ok: true, id, replied: true });
  }

  return j(res, { ok: false, error: 'not_found' }, 404);
}

module.exports = router;

