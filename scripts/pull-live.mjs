// Pulls the live public/ files (HTML, CSS, JS) from the Cloudflare site into public/.
// Use while Cloudflare is still the source:  node scripts/pull-live.mjs
import fs from 'node:fs';
import path from 'node:path';

const LIVE = process.env.LIVE_ORIGIN || 'https://tamy-store.pages.dev';
const here = path.dirname(new URL(import.meta.url).pathname);
const PUB = path.join(here, '..', 'public');
const pages = { '/support': 'index.html', '/privacy': 'privacy.html', '/terms': 'terms.html', '/404': '404.html' };

for (const [route, file] of Object.entries(pages)) {
  const r = await fetch(LIVE + route);
  if (r.status !== 200) { console.log('skip ' + route + ' ' + r.status); continue; }
  fs.writeFileSync(path.join(PUB, file), await r.text());
  console.log('pulled ' + route + ' -> public/' + file);
}

const html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const refs = new Set(html.match(/\/assets\/[A-Za-z0-9._-]+\.(?:js|css)/g) || []);
for (const rel of refs) {
  const r = await fetch(LIVE + rel);
  if (r.status !== 200) { console.log('! ' + rel + ' ' + r.status); continue; }
  const buf = Buffer.from(await r.arrayBuffer());
  const dest = path.join(PUB, rel);
  const before = fs.existsSync(dest) ? fs.statSync(dest).size : -1;
  fs.writeFileSync(dest, buf);
  console.log(rel + ' ' + buf.length + (before < 0 ? ' NEW' : ''));
}
console.log('done. Check that index.html references only files that exist in public/assets.');
