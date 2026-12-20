'use strict';
const db = require('../db');

const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; script-src 'self' 'sha256-gOAd6Tk3DaA012guxJ1QAiANSkHFFdRU4yAPd6NNQSw='; connect-src 'self'; frame-src 'self' blob:; worker-src 'self' blob:; media-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://wa.me";

function clientIp(req) {
  const direct = req.headers['cf-connecting-ip'];
  if (direct) return String(direct).trim();
  const fwd = String(req.headers['x-forwarded-for'] || '');
  const first = (fwd.split(',')[0] || '').trim();
  if (first) return first;
  return String((req.socket && req.socket.remoteAddress) || '').trim();
}

function clientKey(req) {
  const ip = clientIp(req) || 'unknown';
  const ua = String(req.headers['user-agent'] || '').slice(0, 100).toLowerCase();
  return ip + '|' + ua;
}

async function rateLimit(key, limit, windowSec) {
  const now = Date.now();
  const windowMs = windowSec * 1000;
  try {
    const row = await db.one('SELECT hits, window_started FROM rate_limits WHERE `key`=?', [key]);
    const started = row ? Number(row.window_started) || 0 : 0;
    if (!row || now - started > windowMs) {
      await db.run(
        'INSERT INTO rate_limits(`key`,hits,window_started) VALUES(?,1,?) ON DUPLICATE KEY UPDATE hits=1, window_started=VALUES(window_started)',
        [key, now]
      );
      return { allowed: true, count: 1, retryAfter: 0 };
    }
    const hits = Number(row.hits) + 1;
    await db.run('UPDATE rate_limits SET hits=? WHERE `key`=?', [hits, key]);
    const retryAfter = Math.max(1, Math.ceil((started + windowMs - now) / 1000));
    return { allowed: hits <= limit, count: hits, retryAfter };
  } catch (e) {
    return { allowed: true, count: 0, retryAfter: 0 };
  }
}

async function checkLimit(key, limit, windowSec) {
  const now = Date.now();
  try {
    const row = await db.one('SELECT hits, window_started FROM rate_limits WHERE `key`=?', [key]);
    if (!row) return { allowed: true, count: 0, retryAfter: 0 };
    const started = Number(row.window_started) || 0;
    if (now - started > windowSec * 1000) return { allowed: true, count: 0, retryAfter: 0 };
    const hits = Number(row.hits) || 0;
    const remaining = Math.ceil((started + windowSec * 1000 - now) / 1000);
    return { allowed: hits < limit, count: hits, retryAfter: Math.max(30, Math.min(120, remaining)) };
  } catch (e) {
    return { allowed: true, count: 0, retryAfter: 0 };
  }
}

async function hitLimit(key, windowSec) {
  const now = Date.now();
  try {
    const row = await db.one('SELECT hits, window_started FROM rate_limits WHERE `key`=?', [key]);
    if (!row || now - (Number(row.window_started) || 0) > windowSec * 1000) {
      await db.run(
        'INSERT INTO rate_limits(`key`,hits,window_started) VALUES(?,1,?) ON DUPLICATE KEY UPDATE hits=1, window_started=VALUES(window_started)',
        [key, now]
      );
    } else {
      await db.run('UPDATE rate_limits SET hits=hits+1 WHERE `key`=?', [key]);
    }
  } catch (e) {
    /* ignore */
  }
}

async function forget(key) {
  try {
    await db.run('DELETE FROM rate_limits WHERE `key`=?', [key]);
  } catch (e) {
    /* ignore */
  }
}

function harden(res) {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  if (!res.getHeader('Content-Security-Policy')) res.setHeader('Content-Security-Policy', CSP);
  return res;
}

function jsonBody(data, status = 200, headers = {}) {
  return {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
    body: JSON.stringify(data),
  };
}

module.exports = { CSP, clientIp, clientKey, rateLimit, checkLimit, hitLimit, forget, harden, jsonBody };
