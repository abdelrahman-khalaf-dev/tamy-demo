'use strict';
const crypto = require('crypto');

const SESSION_COOKIE = 'koki_admin';
const GATE_COOKIE = 'koki_admin_gate';
const SESSION_TTL_SEC = 12 * 3600;
const GATE_TTL_SEC = 15 * 60;

function b64u(buf) {
  return Buffer.from(buf).toString('base64url');
}

function unb64u(str) {
  return Buffer.from(String(str), 'base64url');
}

// PBKDF2-SHA256, 100k iterations, 32-byte key — identical to the Cloudflare build,
// so password hashes created there keep working here.
function hashPassword(password, saltB64) {
  const salt = saltB64 ? unb64u(saltB64) : crypto.randomBytes(16);
  const bits = crypto.pbkdf2Sync(String(password), salt, 100000, 32, 'sha256');
  return b64u(salt) + '$' + b64u(bits);
}

function verifyPassword(password, stored) {
  const salt = String(stored).split('$')[0];
  if (!salt) return false;
  const calc = hashPassword(password, salt);
  const a = Buffer.from(calc);
  const b = Buffer.from(String(stored));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function hmac(body, secret) {
  return crypto.createHmac('sha256', String(secret)).update(body).digest();
}

function sign(payload, secret) {
  const body = b64u(JSON.stringify(payload));
  return body + '.' + b64u(hmac(body, secret));
}

function verify(token, secret) {
  if (!secret) return null;
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const expected = b64u(hmac(parts[0], secret));
  if (expected.length !== parts[1].length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts[1]))) return null;
  try {
    const payload = JSON.parse(unb64u(parts[0]).toString('utf8'));
    if (!payload || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

function cookieGet(req, name) {
  const raw = String(req.headers.cookie || '');
  const match = raw.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}

function cookieSet(req, name, value, maxAge) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = req.secure || proto === 'https' || req.protocol === 'https';
  return (
    name + '=' + encodeURIComponent(value) +
    '; Path=/; HttpOnly;' + (secure ? ' Secure;' : '') +
    ' SameSite=Strict; Max-Age=' + maxAge
  );
}

module.exports = {
  SESSION_COOKIE, GATE_COOKIE, SESSION_TTL_SEC, GATE_TTL_SEC,
  b64u, unb64u, hashPassword, verifyPassword, sign, verify, cookieGet, cookieSet,
};
