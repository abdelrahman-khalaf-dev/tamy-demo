'use strict';
const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const { clientKey, checkLimit, hitLimit, jsonBody } = require('../lib/guard');
const { normalizeCode, checkCoupon, claimCoupon, releaseCoupon } = require('../lib/coupons');

const api = express.Router();
const img = express.Router();

const PAYMENTS = ['cod', 'instapay', 'vodafone'];
const MAX_ITEMS = 20;
const MAX_QTY = 20;

function normalizePhone(raw) {
  return String(raw || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[\s()\-]/g, '')
    .slice(0, 20);
}

function send(res, out) {
  return res.status(out.status).set(out.headers).send(out.body);
}

api.get('/products', async (req, res) => {
  const rows = await db.all(
    'SELECT id,name_ar,name_en,price,compare_price,detail_ar,detail_en,image_key,category,tone,sort FROM products WHERE active=1 ORDER BY sort ASC, id ASC'
  );
  return res.status(200).json({
    ok: true,
    products: (rows || []).map((p) => ({
      id: p.id,
      name: { ar: p.name_ar, en: p.name_en },
      price: p.price,
      comparePrice: p.compare_price || 0,
      detail: { ar: p.detail_ar, en: p.detail_en },
      image: p.image_key ? '/img/' + p.image_key : '',
      category: p.category,
      tone: p.tone,
    })),
  });
});

api.post('/orders', async (req, res) => {
  const limitKey = 'orders:' + clientKey(req);
  const rl = await checkLimit(limitKey, 10, 600);
  if (!rl.allowed) {
    return send(res, jsonBody({ ok: false, error: 'rate_limited', retry_after: rl.retryAfter }, 429, { 'retry-after': String(rl.retryAfter) }));
  }
  let ordersOpen = true;
  try {
    const flag = await db.one("SELECT value FROM settings WHERE `key`='orders_open'");
    if (flag && String(flag.value) === '0') ordersOpen = false;
  } catch (e) {
    /* ignore */
  }
  if (!ordersOpen) {
    return send(res, jsonBody({
      ok: false,
      error: 'review_mode',
      message: 'نسخة معاينة — الطلبات مش بتتنفذ / Review preview — orders are not accepted',
    }, 403));
  }
  if (!String(req.headers['content-type'] || '').toLowerCase().includes('application/json')) {
    return send(res, jsonBody({ ok: false, error: 'bad_content_type' }, 415));
  }
  const body = req.body;
  if (!body || typeof body !== 'object') return send(res, jsonBody({ ok: false, error: 'bad_json' }, 400));

  const name = String(body.name || '').trim().slice(0, 80);
  const phone = normalizePhone(body.phone);
  const governorate = String(body.governorate || '').trim().slice(0, 60);
  const address = String(body.address || '').trim().slice(0, 400);
  const note = String(body.note || '').trim().slice(0, 600);
  const payment = String(body.payment || '').trim().toLowerCase();
  if (!name || !phone) return send(res, jsonBody({ ok: false, error: 'missing_fields' }, 400));
  if (!/^\+?[0-9]{7,15}$/.test(phone)) return send(res, jsonBody({ ok: false, error: 'bad_phone' }, 400));
  if (!PAYMENTS.includes(payment)) return send(res, jsonBody({ ok: false, error: 'bad_payment' }, 400));

  const raw = Array.isArray(body.items) ? body.items : [];
  if (!raw.length) return send(res, jsonBody({ ok: false, error: 'empty_cart' }, 400));
  if (raw.length > MAX_ITEMS) return send(res, jsonBody({ ok: false, error: 'too_many_items' }, 400));
  const wanted = new Map();
  for (const it of raw) {
    const id = Number(it && it.id);
    const rawQty = it && (it.qty === undefined || it.qty === null || it.qty === '') ? 1 : Number(it.qty);
    if (!Number.isInteger(id) || id <= 0) return send(res, jsonBody({ ok: false, error: 'bad_item' }, 400));
    if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > MAX_QTY) return send(res, jsonBody({ ok: false, error: 'bad_qty', max: MAX_QTY }, 400));
    wanted.set(id, (wanted.get(id) || 0) + rawQty);
  }
  const ids = [...wanted.keys()];
  let rows = [];
  try {
    rows = await db.all(
      'SELECT id,name_ar,name_en,price,active,stock FROM products WHERE id IN (' + ids.map(() => '?').join(',') + ')',
      ids
    );
  } catch (e) {
    return send(res, jsonBody({ ok: false, error: 'db_error' }, 500));
  }
  const found = new Map(rows.map((p) => [Number(p.id), p]));
  const items = [];
  let subtotal = 0;
  for (const [id, qty] of wanted) {
    const p = found.get(id);
    if (!p) return send(res, jsonBody({ ok: false, error: 'unknown_product', product_id: id }, 400));
    if (!Number(p.active)) return send(res, jsonBody({ ok: false, error: 'product_unavailable', product_id: id }, 400));
    const price = Number(p.price);
    if (!Number.isFinite(price) || price <= 0) return send(res, jsonBody({ ok: false, error: 'product_unavailable', product_id: id }, 400));
    if (p.stock !== null && p.stock !== undefined && Number(p.stock) < qty) {
      return send(res, jsonBody({ ok: false, error: 'out_of_stock', product_id: id, available: Number(p.stock) }, 409));
    }
    subtotal += price * qty;
    items.push({ id, name_ar: p.name_ar, name_en: p.name_en, price, qty });
  }
  if (!Number.isFinite(subtotal) || subtotal <= 0) return send(res, jsonBody({ ok: false, error: 'bad_total' }, 400));

  const couponCode = normalizeCode(body.coupon);
  let discount = 0;
  let appliedCode = '';
  if (couponCode) {
    const check = await checkCoupon(couponCode, subtotal, Date.now());
    if (!check.ok) {
      return send(res, jsonBody({
        ok: false,
        error: check.error,
        min_subtotal: check.min_subtotal,
        subtotal: check.subtotal,
        starts_at: check.starts_at,
        ends_at: check.ends_at,
      }, 400));
    }
    if (!(await claimCoupon(couponCode))) return send(res, jsonBody({ ok: false, error: 'coupon_used' }, 409));
    discount = check.discount;
    appliedCode = check.code;
  }
  const total = subtotal - discount;
  const deposit = Math.round(total / 2);

  let r;
  try {
    r = await db.run(
      'INSERT INTO orders(customer_name,phone,governorate,address,payment,items,subtotal,discount,coupon_code,total,deposit,note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      [name, phone, governorate, address, payment, JSON.stringify(items), subtotal, discount, appliedCode, total, deposit, note]
    );
  } catch (e) {
    if (appliedCode) await releaseCoupon(appliedCode);
    return send(res, jsonBody({ ok: false, error: 'db_error' }, 500));
  }
  const orderId = r.insertId;

  let tok = '';
  try {
    tok = crypto.randomUUID().replace(/-/g, '');
    await db.run('UPDATE orders SET token=? WHERE id=?', [tok, orderId]);
  } catch (e) {
    tok = '';
  }
  try {
    for (const item of items) {
      await db.run('UPDATE products SET stock = stock - ? WHERE id = ? AND stock IS NOT NULL AND stock >= ?', [item.qty, item.id, item.qty]);
    }
  } catch (e) {
    /* ignore */
  }
  await hitLimit(limitKey, 600);
  return send(res, jsonBody({ ok: true, order_id: orderId, subtotal, discount, coupon: appliedCode, total, deposit, token: tok }));
});

img.get('/:key(*)', async (req, res) => {
  const key = String(req.params.key || '');
  const match = key.match(/^p(\d+)$/);
  if (!match) return res.status(404).type('text/plain').send('Not found');
  const row = await db.one('SELECT image_data FROM products WHERE id=?', [Number(match[1])]);
  const data = row && row.image_data ? String(row.image_data) : '';
  const comma = data.indexOf(',');
  if (!data || comma < 0) return res.status(404).type('text/plain').send('Not found');
  const header = data.slice(0, comma);
  const mime = (header.match(/data:([^;]+);base64/) || [])[1] || 'image/png';
  const buf = Buffer.from(data.slice(comma + 1), 'base64');
  res.setHeader('content-type', mime);
  res.setHeader('cache-control', 'public, max-age=300');
  return res.status(200).send(buf);
});

module.exports = { api, img };
