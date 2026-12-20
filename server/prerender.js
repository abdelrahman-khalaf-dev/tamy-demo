'use strict';
const T = require('./prerender-templates');
const { getSiteCached } = require('./lib/site');

const TAMY_ROUTES = T.TAMY_ROUTES;

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function priceBlock(p) {
  const now = '<span class="price-now">' + esc(p.price) + ' <small>EGP</small></span>';
  if (p.comparePrice && Number(p.comparePrice) > Number(p.price)) {
    const off = Math.round((1 - Number(p.price) / Number(p.comparePrice)) * 100);
    return '<strong dir="ltr" class="price-block"><s class="price-old">' + esc(p.comparePrice) + '</s><span class="price-off">-' + off + '%</span>' + now + '</strong>';
  }
  return '<strong dir="ltr" class="price-block">' + now + '</strong>';
}

function card(p, i) {
  const name = (p.name && (p.name.ar || p.name.en)) || '';
  const detail = (p.detail && (p.detail.ar || p.detail.en)) || '';
  return T.TAMY_CARD_TPL
    .replace(/__NAME__/g, esc(name))
    .replace(/__DETAIL__/g, esc(detail))
    .replace(/__IMG__/g, esc(p.image || ''))
    .replace(/__INDEX__/g, String(i + 1).padStart(2, '0'))
    .replace(/__TONE__/g, esc(p.tone || 'clay'))
    .replace(/__PRICE__/g, priceBlock(p));
}

function rail(p) {
  const name = (p.name && (p.name.ar || p.name.en)) || '';
  return T.TAMY_RAIL_TPL
    .replace(/__NAME__/g, esc(name))
    .replace(/__IMG__/g, esc(p.image || ''))
    .replace(/__PRICE__/g, esc(p.price));
}

function noScript(products) {
  const rows = products.slice(0, 30).map((p) => {
    const name = (p.name && (p.name.ar || p.name.en)) || '';
    const detail = (p.detail && (p.detail.ar || p.detail.en)) || '';
    return '<li><a href="/shop">' + esc(name) + '</a> — ' + esc(detail) + ' — ' + esc(p.price) + ' EGP</li>';
  }).join('');
  return '<noscript><div style="max-width:1100px;margin:0 auto;padding:24px;font-family:Cairo,system-ui,sans-serif;direction:rtl;text-align:right">' +
    '<p style="font-size:20px;font-weight:700;margin:0 0 12px">طمي TAMY — فخار وطين مصري. قلة وإزازة ومج وأطقم من طمي النيل الأصيل، بأيدي حرفيين مصريين.</p>' +
    '<ul style="line-height:1.9;margin:0;padding-inline-start:20px">' + rows + '</ul>' +
    '<p style="margin-top:12px"><a href="/shop">تسوّق كل القطع</a></p></div></noscript>';
}

function render(bodyTpl, products, rails) {
  let out = bodyTpl;
  if (rails) {
    const chunks = [];
    for (let k = 0; k < rails; k += 1) {
      const start = k * 4;
      chunks.push(products.slice(start, start + 4).map(rail).join(''));
    }
    out = out.replace(/<div class="rail-track"><\/div>/g, () => {
      const g = chunks.shift();
      return '<div class="rail-track">' + (g || '') + '</div>';
    });
  }
  return out.replace(/<div class="product-grid"><\/div>/g, () =>
    '<div class="product-grid">' + products.slice(0, 12).map(card).join('') + '</div>'
  );
}

async function prerender(path, html) {
  if (path !== '/' && path !== '/shop') return html;
  try {
    const data = await getSiteCached();
    const products = (data && data.products) || [];
    const body = path === '/' ? render(T.TAMY_HOME_BODY, products, 4) : render(T.TAMY_SHOP_BODY, products, 0);
    let out = html.replace('<div id="root"></div>', '<div id="root">' + T.TAMY_HEADER + body + '</div>');
    out = out.replace('</body>', noScript(products) + '</body>');
    return out;
  } catch (e) {
    return html;
  }
}

module.exports = { prerender, TAMY_ROUTES };
