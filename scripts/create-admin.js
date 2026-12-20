'use strict';
// Create (or reset) an admin account for the dashboard.
// Usage:  node scripts/create-admin.js email@example.com password [name]
const db = require('../server/db');
const { hashPassword } = require('../server/lib/auth');

async function main() {
  const email = String(process.argv[2] || '').trim().toLowerCase();
  const password = String(process.argv[3] || '');
  const name = String(process.argv[4] || '').trim().slice(0, 80);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('اكتب إيميل صحيح. مثال: node scripts/create-admin.js admin@tamy.com MyPass123');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('الباسورد لازم 8 حروف أو أرقام على الأقل.');
    process.exit(1);
  }

  const existing = await db.one('SELECT id FROM admins WHERE lower(email)=?', [email]);
  const hash = hashPassword(password);

  if (existing) {
    await db.run('UPDATE admins SET pass_hash=?, name=?, active=1 WHERE id=?', [hash, name, existing.id]);
    console.log('تم تحديث حساب: ' + email);
  } else {
    const any = await db.one("SELECT id FROM admins WHERE role='manager' LIMIT 1");
    const role = any ? 'moderator' : 'manager';
    await db.run('INSERT INTO admins(email,pass_hash,name,role,active,created_by) VALUES(?,?,?,?,1,?)', [email, hash, name, role, 'setup']);
    console.log('تم إنشاء حساب: ' + email + ' (' + role + ')');
  }
  await db.pool.end();
}

main().catch((e) => {
  console.error('حصل خطأ: ' + (e && e.message));
  process.exit(1);
});
