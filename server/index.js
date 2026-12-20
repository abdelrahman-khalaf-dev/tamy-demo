'use strict';
const path = require('path');
const fs = require('fs');
const express = require('express');
const config = require('./config');
const { harden } = require('./lib/guard');
const { prerender, TAMY_ROUTES } = require('./prerender');
const publicRoutes = require('./routes/public');
const storeRoutes = require('./routes/store');
const adminRoutes = require('./routes/admin');
const { ensureFirstAdmin } = require('./bootstrap');

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.disable('etag');

const PUBLIC = config.publicDir;
const htmlCache = new Map();

function readHtml(name) {
  const file = path.join(PUBLIC, name);
  const st = fs.statSync(file);
  const hit = htmlCache.get(file);
  if (hit && hit.mtime === st.mtimeMs) return hit.body;
  const body = fs.readFileSync(file, 'utf8');
  htmlCache.set(file, { mtime: st.mtimeMs, body });
  return body;
}

function rewriteOrigin(text) {
  if (!config.publicOrigin) return text;
  return text.split('https://tamy-store.pages.dev').join(config.publicOrigin);
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch (e) {
    return false;
  }
}

app.use((req, res, next) => {
  harden(res);
  next();
});

app.use((req, res, next) => {
  const p = req.path || '';
  const isApi = p === '/api' || p.indexOf('/api/') === 0;
  if (!isApi) return next();
  let verdict = '';
  const origin = req.headers.origin;
  if (origin) {
    try {
      verdict = new URL(origin).host === (req.headers.host || '') ? origin : 'deny';
    } catch (e) {
      verdict = 'deny';
    }
  }
  const selfOrigin = (req.protocol || 'https') + '://' + (req.headers.host || '');
  if (verdict === 'deny' && req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(403).set({
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': selfOrigin,
      vary: 'Origin',
      'cache-control': 'no-store',
    }).send(JSON.stringify({ ok: false, error: 'cross_origin_blocked' }));
  }
  res.setHeader('access-control-allow-origin', verdict === 'deny' || verdict === '' ? selfOrigin : verdict);
  const vary = res.getHeader('vary');
  res.setHeader('vary', vary ? String(vary) + ', Origin' : 'Origin');
  next();
});

app.use(express.json({ limit: '3mb', type: ['application/json', 'application/*+json'] }));

app.use('/api/public', publicRoutes);
app.use('/api', storeRoutes.api);
app.use('/img', storeRoutes.img);
app.use('/api/admin', adminRoutes);

app.get(['/sitemap.xml', '/robots.txt'], (req, res, next) => {
  if (!config.publicOrigin) return next();
  const name = req.path.slice(1);
  try {
    const body = rewriteOrigin(fs.readFileSync(path.join(PUBLIC, name), 'utf8'));
    res.setHeader('content-type', name.endsWith('.xml') ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8');
    res.setHeader('cache-control', 'public, max-age=3600');
    return res.status(200).send(body);
  } catch (e) {
    return next();
  }
});

app.use(express.static(PUBLIC, {
  index: false,
  redirect: false,
  dotfiles: 'ignore',
  setHeaders(res, filePath) {
    const rel = '/' + path.relative(PUBLIC, filePath).split(path.sep).join('/');
    if (/^\/assets\/(index-|ThreeExperience-)/.test(rel)) {
      res.setHeader('cache-control', 'public, max-age=31536000, immutable');
    } else if (/^\/assets\/(tamy|kokis)\//.test(rel)) {
      res.setHeader('cache-control', 'public, max-age=86400, stale-while-revalidate=604800');
    } else if (/^\/(favicon-32\.png|apple-touch-icon-180\.png)$/.test(rel)) {
      res.setHeader('cache-control', 'public, max-age=604800');
    } else if (/^\/(robots\.txt|sitemap\.xml)$/.test(rel)) {
      res.setHeader('cache-control', 'public, max-age=3600');
    }
  },
}));

async function sendPage(req, res, status, opts) {
  const o = opts || {};
  let html;
  try {
    html = readHtml('index.html');
  } catch (e) {
    return res.status(500).type('text/plain').send('index.html is missing');
  }
  if (o.prerenderPath) html = await prerender(o.prerenderPath, html);
  if (o.adminInject) html = html.replace('</body>', '<script src="/assets/tamy-admin-popup.v2.js" defer></script><script src="/assets/tamy-admin-coupons.js" defer></script><script src="/assets/tamy-admin-announce.js" defer></script><script src="/assets/tamy-admin-banner.js" defer></script></body>');
  html = rewriteOrigin(html);
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', o.prerenderPath ? 'public, max-age=0, must-revalidate' : 'no-store');
  return res.status(status).send(html);
}

function sendHtmlFile(req, res, file, status) {
  let html;
  try {
    html = rewriteOrigin(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return sendPage(req, res, 404, {});
  }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  return res.status(status).send(html);
}

function send404Page(res) {
  try {
    const html = rewriteOrigin(readHtml('404.html'));
    res.status(404).set('content-type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (e) {
    return res.status(404).type('text/plain').send('Not found');
  }
}

app.use(async (req, res) => {
  const rawPath = String(req.path || '/');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send404Page(res);
  if (rawPath.indexOf('/assets/') === 0) return send404Page(res);
  if (rawPath === '/api' || rawPath.indexOf('/api/') === 0) return send404Page(res);

  const clean = rawPath.replace(/\/+$/, '') || '/';

  if (clean === '/') return sendPage(req, res, 200, { prerenderPath: '/' });
  if (clean === '/shop') return sendPage(req, res, 200, { prerenderPath: '/shop' });
  if (clean === '/support') return sendPage(req, res, 200, {});
  if (clean.indexOf('/admin') === 0) return sendPage(req, res, 200, { adminInject: true });

  if (!path.extname(clean)) {
    const htmlFile = path.join(PUBLIC, clean.slice(1) + '.html');
    if (isFile(htmlFile)) return sendHtmlFile(req, res, htmlFile, 200);
  }
  if (TAMY_ROUTES.has(clean)) return sendPage(req, res, 200, {});
  return sendPage(req, res, 404, {});
});

app.use((err, req, res, next) => {
  const isApi = (req.path || '').indexOf('/api/') === 0;
  if (err && err.type === 'entity.parse.failed') {
    if (isApi) return res.status(400).set({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).send(JSON.stringify({ ok: false, error: 'bad_json' }));
    return res.status(400).type('text/plain').send('Bad request');
  }
  if (err && err.type === 'entity.too.large') {
    if (isApi) return res.status(413).set({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).send(JSON.stringify({ ok: false, error: 'too_large' }));
    return res.status(413).type('text/plain').send('Too large');
  }
  console.error('[tamy] error', req.method, req.originalUrl, err && err.message);
  if (isApi) return res.status(500).set({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }).send(JSON.stringify({ ok: false, error: 'server_error' }));
  return res.status(500).type('text/plain').send('Server error');
});

ensureFirstAdmin();

const server = app.listen(config.port, () => {
  console.log('[tamy] listening on port ' + config.port);
  console.log('[tamy] admin: ' + (config.adminEnabled ? 'enabled' : 'disabled'));
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));

module.exports = app;
