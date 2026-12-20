'use strict';
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

function env(name, fallback) {
  const v = process.env[name];
  return v === undefined || v === '' ? fallback : v;
}

const config = {
  port: Number(env('PORT', 3000)),
  db: {
    host: env('DB_HOST', 'localhost'),
    port: Number(env('DB_PORT', 3306)),
    user: env('DB_USER', 'root'),
    password: env('DB_PASSWORD', ''),
    database: env('DB_NAME', 'tamy'),
    ...(env('DB_SSL', '0') === '1'
      ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: env('DB_SSL_VERIFY', '1') === '1' } }
      : {}),
  },
  sessionSecret: env('SESSION_SECRET', ''),
  adminEnabled: env('ADMIN_ENABLED', '1') === '1',
  publicOrigin: env('PUBLIC_ORIGIN', '').replace(/\/+$/, ''),
  publicDir: path.join(__dirname, '..', 'public'),
};

if (!config.sessionSecret || config.sessionSecret.length < 16) {
  console.error('[tamy] SESSION_SECRET is missing or too short. Set it in .env (at least 16 characters).');
}

module.exports = config;
