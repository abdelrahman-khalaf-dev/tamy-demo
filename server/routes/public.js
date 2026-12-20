'use strict';
const express = require('express');
const db = require('../db');
const { clientKey, clientIp, checkLimit, hitLimit, jsonBody } = require('../lib/guard');
const { normalizeCode, checkCoupon, subtotalForItems } = require('../lib/coupons');
const { buildSite } = require('../lib/site');

const router = express.Router();

const MAX_ITEMS = 20;
const MAX_QTY = 20;
const MAX_BODY = 4000;
const NOT_FOUND = { ok: false, error: 'not_found' };

function utcNow() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function send(res, out) {
  return res.status(out.status).set(out.headers).send(out.body);
}

function isJson(req) {
  return String(req.headers['content-type'] || '').toLowerCase().includes('application/json');
}

function token() {
  return require('crypto').randomBytes(16).toString('hex');
}

// POST /api/public/coupon
router.post('/coupon', async (req, res) => {
  const key = 'coupon:' + clientKey(req);
  const rl = await checkLimit(key, 60, 3600);
  if (!rl.allowed) {
    return send(res, jsonBody({ ok: false, error: 'rate_limited', retry_after: rl.retryAfter }, 429, { 'retry-after': String(rl.retryAfter) }));
  }
  if (!isJson(req)) return send(res, jsonBody({ ok: false, error: 'bad_content_type' }, 415));
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const code = normalizeCode(body.code);
  if (!code) return send(res, jsonBody({ ok: false, error: 'coupon_invalid' }, 400));
  const cart = await subtotalForItems(body.items, MAX_ITEMS, MAX_QTY);
  if (!cart.ok) return send(res, jsonBody({ ok: false, error: cart.error, product_id: cart.product_id }, 400));
  const check = await checkCoupon(code, cart.subtotal, Date.now());
  await hitLimit(key, 3600);
  if (!check.ok) {
    return send(res, jsonBody({
      ok: false,
      error: check.error,
      subtotal: cart.subtotal,
      min_subtotal: check.min_subtotal,
      starts_at: check.starts_at,
      ends_at: check.ends_at,
      max_uses: check.max_uses,
    }, 400));
  }
  return send(res, jsonBody({
    ok: true,
    code: check.code,
    type: check.type,
    value: check.value,
    subtotal: cart.subtotal,
    discount: check.discount,
    total: cart.subtotal - check.discount,
  }));
});

// GET /api/public/order?id=&token=
router.get('/order', async (req, res) => {
  const getKey = 'order-get:' + clientKey(req);
  const lim = await checkLimit(getKey, 30, 3600);
  if (!lim.allowed) {
    return send(res, jsonBody({ ok: false, error: 'rate_limited', retry_after: lim.retryAfter }, 429, { 'retry-after': String(lim.retryAfter) }));
  }
  const id = Number(req.query.id) || 0;
  const tok = String(req.query.token || '').trim();
  if (!id || !tok) return send(res, jsonBody({ ok: false, error: 'missing_fields' }, 400));
  let order;
  try {
    order = await db.one(
      'SELECT id,customer_name,phone,governorate,address,payment,items,subtotal,discount,coupon_code,total,note,status,created_at,shipping,deposit,payment_status,payment_ref,token FROM orders WHERE id=?',
      [id]
    );
  } catch (e) {
    return send(res, jsonBody({ ok: false, error: 'db_error' }, 500));
  }
  if (!order || !order.token || String(order.token) !== tok) return send(res, jsonBody(NOT_FOUND, 404));
  let items = [];
  try {
    items = JSON.parse(order.items || '[]');
  } catch (e) {
    items = [];
  }
  await hitLimit(getKey, 3600);
  const settings = await db.all('SELECT `key`,value FROM settings');
  const map = {};
  (settings || []).forEach((row) => { map[row.key] = row.value; });
  return send(res, jsonBody({
    ok: true,
    order: {
      id: order.id,
      customer_name: order.customer_name,
      phone: order.phone,
      governorate: order.governorate,
      address: order.address,
      payment: order.payment,
      items,
      subtotal: order.subtotal || 0,
      discount: order.discount || 0,
      coupon_code: order.coupon_code || '',
      total: order.total,
      note: order.note,
      status: order.status,
      created_at: order.created_at,
      shipping: order.shipping || 0,
      deposit: order.deposit || 0,
      payment_status: order.payment_status || 'awaiting',
      payment_ref: order.payment_ref || '',
    },
    pay: {
      instapayNumber: map.instapay_number || '',
      instapayName: map.instapay_name || '',
      vodafoneCashNumber: map.vodafone_cash_number || '',
      vodafoneCashName: map.vodafone_cash_name || '',
      supportWhatsapp: map.support_whatsapp || map.whatsapp || '',
    },
  }));
});

// POST /api/public/order  (customer submits the transfer reference)
router.post('/order', async (req, res) => {
  const refKey = 'ref:' + clientKey(req);
  const rl = await checkLimit(refKey, 10, 3600);
  if (!rl.allowed) {
    return send(res, jsonBody({ ok: false, error: 'rate_limited', retry_after: rl.retryAfter }, 429, { 'retry-after': String(rl.retryAfter) }));
  }
  if (!isJson(req)) return send(res, jsonBody({ ok: false, error: 'bad_content_type' }, 415));
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const id = Number(body.id) || 0;
  const tok = String(body.token || '').trim();
  const ref = String(body.ref || '').trim().slice(0, 60);
  if (!id || !tok) return send(res, jsonBody({ ok: false, error: 'missing_fields' }, 400));
  if (!ref) return send(res, jsonBody({ ok: false, error: 'missing_fields' }, 400));
  const order = await db.one('SELECT id,token,payment_status,payment_ref FROM orders WHERE id=?', [id]);
  if (!order || !order.token || String(order.token) !== tok) return send(res, jsonBody(NOT_FOUND, 404));
  const already = String(order.payment_status || '') === 'submitted' || String(order.payment_ref || '').trim() !== '';
  if (already) return send(res, jsonBody({ ok: false, error: 'already_submitted', ref: order.payment_ref || '' }, 409));
  await db.run("UPDATE orders SET payment_ref=?, payment_status='submitted' WHERE id=? AND (payment_ref IS NULL OR payment_ref='')", [ref, id]);
  await hitLimit(refKey, 3600);
  return send(res, jsonBody({ ok: true, id, ref, payment_status: 'submitted' }));
});

// GET /api/public/site
router.get('/site', async (req, res) => {
  const out = await buildSite();
  return send(res, jsonBody(out));
});

// GET /api/public/support?t=
router.get('/support', async (req, res) => {
  const t = String(req.query.t || '').trim();
  if (!/^[a-f0-9]{32}$/.test(t)) return send(res, jsonBody({ ok: false, error: 'bad_token' }, 400));
  const ticket = await db.one('SELECT id,token,name,subject,status,created_at,updated_at FROM tickets WHERE token=?', [t]);
  if (!ticket) return send(res, jsonBody({ ok: false, error: 'not_found' }, 404));
  const messages = await db.all(
    'SELECT author,author_name,body,created_at FROM ticket_messages WHERE ticket_id=? ORDER BY id ASC',
    [ticket.id]
  );
  const safe = { ...ticket };
  delete safe.token;
  return send(res, jsonBody({ ok: true, ticket: safe, messages: messages || [] }));
});

// POST /api/public/support
router.post('/support', async (req, res) => {
  const ip = clientIp(req);
  const key = 'support:' + clientKey(req);
  const hourKey = 'support-hour:' + clientKey(req);
  const burst = await checkLimit(key, 5, 600);
  if (!burst.allowed) {
    return send(res, jsonBody({ ok: false, error: 'rate_limited', retry_after: burst.retryAfter }, 429, { 'retry-after': String(burst.retryAfter) }));
  }
  const hourly = await checkLimit(hourKey, 10, 3600);
  if (!hourly.allowed) {
    return send(res, jsonBody({ ok: false, error: 'rate_limited', retry_after: hourly.retryAfter }, 429, { 'retry-after': String(hourly.retryAfter) }));
  }
  if (!isJson(req)) return send(res, jsonBody({ ok: false, error: 'bad_content_type' }, 415));
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const name = String(body.name || '').trim().slice(0, 80);
  const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
  const phone = String(body.phone || '').trim().slice(0, 40);
  const subject = String(body.subject || '').trim().slice(0, 160);
  const message = String(body.message || '').trim();
  const logo = typeof body.logo === 'string' ? body.logo : '';
  const kind = String(body.type || 'support').trim().slice(0, 24) || 'support';
  if (!name || !message) return send(res, jsonBody({ ok: false, error: 'missing_fields' }, 400));
  if (message.length > MAX_BODY) return send(res, jsonBody({ ok: false, error: 'message_too_long' }, 413));
  if (!email && !phone) return send(res, jsonBody({ ok: false, error: 'need_contact' }, 400));
  if (logo && !/^data:image\/(png|jpe?g|webp);base64,/.test(logo)) return send(res, jsonBody({ ok: false, error: 'bad_logo' }, 400));
  if (logo.length > 400000) return send(res, jsonBody({ ok: false, error: 'logo_too_large' }, 413));
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, jsonBody({ ok: false, error: 'bad_email' }, 400));
  if (phone && !/^[0-9+\s()-]{6,20}$/.test(phone)) return send(res, jsonBody({ ok: false, error: 'bad_phone' }, 400));
  const t = token();
  const r = await db.run(
    "INSERT INTO tickets(token,name,email,phone,subject,status,ip,type,logo_data) VALUES(?,?,?,?,?,'new',?,?,?)",
    [t, name, email, phone, subject, ip, kind, logo]
  );
  const id = r.insertId;
  await db.run('INSERT INTO ticket_messages(ticket_id,author,author_name,body) VALUES(?,?,?,?)', [id, 'customer', name, message]);
  await hitLimit(key, 600);
  await hitLimit(hourKey, 3600);
  return send(res, jsonBody({ ok: true, id, link: '/support/?t=' + t }));
});

module.exports = router;
