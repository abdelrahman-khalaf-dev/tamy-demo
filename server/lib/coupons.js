'use strict';
const db = require('../db');

const CAIRO_MS = 2 * 3600 * 1000;

function normalizeCode(raw) {
  return String(raw || '').replace(/[\u200e\u200f]/g, '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 32);
}

function cairoToday(nowMs) {
  return new Date((nowMs || Date.now()) + CAIRO_MS).toISOString().slice(0, 10);
}

function evaluateCoupon(coupon, subtotal, nowMs) {
  if (!coupon) return { ok: false, error: 'coupon_invalid' };
  if (!Number(coupon.active)) return { ok: false, error: 'coupon_inactive' };
  const today = cairoToday(nowMs);
  const starts = String(coupon.starts_at || '').slice(0, 10);
  const ends = String(coupon.ends_at || '').slice(0, 10);
  if (starts && today < starts) return { ok: false, error: 'coupon_not_started', starts_at: starts };
  if (ends && today > ends) return { ok: false, error: 'coupon_expired', ends_at: ends };
  if (coupon.max_uses !== null && coupon.max_uses !== undefined && Number(coupon.used_count) >= Number(coupon.max_uses)) {
    return { ok: false, error: 'coupon_used', max_uses: Number(coupon.max_uses) };
  }
  const min = Number(coupon.min_subtotal) || 0;
  if (subtotal < min) return { ok: false, error: 'coupon_min_subtotal', min_subtotal: min, subtotal };
  const value = Number(coupon.value) || 0;
  let discount = coupon.type === 'fixed' ? Math.round(value) : Math.floor((subtotal * value) / 100);
  if (discount > subtotal) discount = subtotal;
  if (discount <= 0) return { ok: false, error: 'coupon_invalid' };
  return { ok: true, discount, code: coupon.code, type: coupon.type, value };
}

async function loadCoupon(rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) return null;
  try {
    return await db.one('SELECT * FROM coupons WHERE code=?', [code]);
  } catch (e) {
    return null;
  }
}

async function checkCoupon(rawCode, subtotal, nowMs) {
  const coupon = await loadCoupon(rawCode);
  return evaluateCoupon(coupon, subtotal, nowMs);
}

async function claimCoupon(code) {
  try {
    const r = await db.run(
      'UPDATE coupons SET used_count = used_count + 1 WHERE code=? AND active=1 AND (max_uses IS NULL OR used_count < max_uses)',
      [normalizeCode(code)]
    );
    return !!(r && r.affectedRows);
  } catch (e) {
    return false;
  }
}

async function releaseCoupon(code) {
  try {
    await db.run(
      'UPDATE coupons SET used_count = CASE WHEN used_count > 0 THEN used_count - 1 ELSE 0 END WHERE code=?',
      [normalizeCode(code)]
    );
  } catch (e) {
    /* ignore */
  }
}

async function subtotalForItems(rawItems, maxItems, maxQty) {
  const raw = Array.isArray(rawItems) ? rawItems : [];
  if (!raw.length) return { ok: false, error: 'empty_cart' };
  if (raw.length > maxItems) return { ok: false, error: 'too_many_items' };
  const wanted = new Map();
  for (const it of raw) {
    const id = Number(it && it.id);
    const rawQty = it && (it.qty === undefined || it.qty === null || it.qty === '') ? 1 : Number(it.qty);
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'bad_item' };
    if (!Number.isInteger(rawQty) || rawQty < 1 || rawQty > maxQty) return { ok: false, error: 'bad_qty' };
    wanted.set(id, (wanted.get(id) || 0) + rawQty);
  }
  const ids = [...wanted.keys()];
  let rows = [];
  try {
    rows = await db.all(
      'SELECT id,name_ar,name_en,price,active FROM products WHERE id IN (' + ids.map(() => '?').join(',') + ')',
      ids
    );
  } catch (e) {
    return { ok: false, error: 'db_error' };
  }
  const found = new Map(rows.map((p) => [Number(p.id), p]));
  let subtotal = 0;
  for (const [id, qty] of wanted) {
    const p = found.get(id);
    if (!p) return { ok: false, error: 'unknown_product', product_id: id };
    if (!Number(p.active)) return { ok: false, error: 'product_unavailable', product_id: id };
    const price = Number(p.price);
    if (!Number.isFinite(price) || price <= 0) return { ok: false, error: 'product_unavailable', product_id: id };
    subtotal += price * qty;
  }
  if (!Number.isFinite(subtotal) || subtotal <= 0) return { ok: false, error: 'bad_total' };
  return { ok: true, subtotal, items: [...wanted].map(([id, qty]) => ({ id, qty })) };
}

module.exports = { CAIRO_MS, normalizeCode, cairoToday, evaluateCoupon, loadCoupon, checkCoupon, claimCoupon, releaseCoupon, subtotalForItems };
