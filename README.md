# متجر طمي — نسخة Hostinger (Node + MySQL)

النسخة دي بتشغّل نفس المتجر، بس على استضافة Hostinger بسيرفر Node وقاعدة MySQL.

## اللي جوه

```
package.json          المكتبات المطلوبة
.env.example          نموذج الإعدادات (انسخه لـ .env)
خطوات-الرفع.txt        خطوات الرفع بالتفصيل بالعربي — ابدأ من هنا
server/               السيرفر (Express)
  index.js            نقطة البداية: الصفحات + الملفات الثابتة + توجيه الطلبات
  config.js           قراءة إعدادات .env
  db.js               الاتصال بـ MySQL
  prerender.js        تحضير صفحات / و /shop على السيرفر
  prerender-templates.js  قوالب الصفحات (منقولة من نسخة Cloudflare)
  lib/                الأمان، الجلسات، الكوبونات، الحمايات
  routes/             المسارات: public, store, admin
db/
  01-schema.sql       جداول MySQL
  02-seed.sql         المنتجات والإعدادات والكوبون
scripts/
  create-admin.js     إنشاء حساب دخول للوحة التحكم
public/               الموقع نفسه (HTML + CSS + JS + الصور)
```

## التشغيل على جهازك (اختياري)

```bash
npm install
cp .env.example .env      # واملا بيانات قاعدة البيانات
mysql -u USER -p DBNAME < db/01-schema.sql
mysql -u USER -p DBNAME < db/02-seed.sql
node scripts/create-admin.js you@example.com YourPassword
npm start
```

بعد كده: http://localhost:3000 واللوحة على http://localhost:3000/admin

## الرفع على Hostinger

اقرأ `خطوات-الرفع.txt` — فيه كل خطوة بالتفصيل.

## تحديث الملفات من الموقع الحي (مؤقت)

لحد ما نقفل Cloudflare، لو اتغير حاجة على الموقع الحي:

    node scripts/pull-live.mjs

بينزّل index/privacy/terms/404 وكل ملفات js و css اللي index.html بيشاور عليها. بعدها راجع الأسماء، شغّل الاختبارات، وأعد بناء الـzip.
