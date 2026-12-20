'use strict';
const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL || 8),
  queueLimit: 0,
  charset: 'utf8mb4_unicode_ci',
  dateStrings: true,
  timezone: 'Z',
  supportBigNumbers: true,
  multipleStatements: false,
});

pool.on('connection', (conn) => {
  conn.query("SET time_zone = '+00:00'");
});

async function all(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function one(sql, params = []) {
  const rows = await all(sql, params);
  return rows[0] || null;
}

async function run(sql, params = []) {
  const [res] = await pool.query(sql, params);
  return res;
}

module.exports = { pool, all, one, run };
