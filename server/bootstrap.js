'use strict';
// Creates the first dashboard account on boot, but only when the admins table
// is empty and ADMIN_EMAIL + ADMIN_PASSWORD are set. Lets the store be set up
// from hPanel without a terminal.
const db = require('./db');
const config = require('./config');
const { hashPassword } = require('./lib/auth');

async function ensureFirstAdmin() {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');
  if (!email || !password) return;
  try {
    const any = await db.one('SELECT id FROM admins LIMIT 1');
    if (any) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      console.error('[tamy] ADMIN_EMAIL is not a valid email, skipped');
      return;
    }
    if (password.length < 8) {
      console.error('[tamy] ADMIN_PASSWORD must be at least 8 characters, skipped');
      return;
    }
    await db.run(
      'INSERT INTO admins(email,pass_hash,name,role,active,created_by) VALUES(?,?,?,?,1,?)',
      [email, hashPassword(password), '', 'manager', 'bootstrap']
    );
    console.log('[tamy] created the first dashboard account: ' + email);
    console.log('[tamy] remove ADMIN_PASSWORD from the environment variables now');
  } catch (e) {
    console.error('[tamy] could not create the first admin: ' + (e && e.message));
  }
}

module.exports = { ensureFirstAdmin };
