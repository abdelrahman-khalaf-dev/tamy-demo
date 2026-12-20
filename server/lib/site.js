'use strict';
const db = require('../db');

function utcNow() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

async function buildSite() {
  const now = utcNow();
  const [products, settings, categories, testimonials] = await Promise.all([
    db.all('SELECT id,name_ar,name_en,price,compare_price,detail_ar,detail_en,image_key,category,tone FROM products WHERE active=1 ORDER BY sort ASC, id ASC'),
    db.all('SELECT `key`,value FROM settings'),
    db.all('SELECT slug,name_ar,name_en,sort FROM categories ORDER BY sort ASC, slug ASC'),
    db.all('SELECT id,name_ar,name_en,body_ar,body_en,date_label,image_data FROM testimonials WHERE active=1 ORDER BY sort ASC, id ASC'),
  ]);
  const map = {};
  (settings || []).forEach((row) => { map[row.key] = row.value; });
  let announcements = [];
  try {
    announcements = await db.all(
      'SELECT id,text_ar,text_en,text2_ar,text2_en,link1,link2,starts_at,ends_at FROM announcements WHERE active=1 AND (starts_at IS NULL OR starts_at=? OR starts_at<=?) AND (ends_at IS NULL OR ends_at=? OR ends_at>=?) ORDER BY sort ASC, id ASC',
      [now, now, now, now]
    );
  } catch (e) {
    announcements = [];
  }
  return {
    products: (products || []).map((p) => ({
      id: p.id,
      category: p.category || 'drinkware',
      image: p.image_key ? (p.image_key.startsWith('/') ? p.image_key : '/img/' + p.image_key) : '/assets/kokis/mug-koki.png',
      name: { ar: p.name_ar, en: p.name_en },
      detail: { ar: p.detail_ar || '', en: p.detail_en || '' },
      price: p.price,
      comparePrice: p.compare_price || 0,
      tone: p.tone || 'tone-rose',
    })),
    categories: (categories || []).map((c) => ({
      slug: c.slug,
      name: { ar: c.name_ar || c.slug, en: c.name_en || c.name_ar || c.slug },
    })),
    testimonials: (testimonials || []).map((t) => ({
      id: t.id,
      name: { ar: t.name_ar, en: t.name_en || t.name_ar },
      body: { ar: t.body_ar, en: t.body_en || t.body_ar },
      date: t.date_label || '',
      image: t.image_data || '',
    })),
    homepage: null,
    announcements: (announcements || []).map((a) => ({
      id: a.id,
      ar: a.text_ar || '',
      en: a.text_en || a.text_ar || '',
      ar2: a.text2_ar || '',
      en2: a.text2_en || a.text2_ar || '',
      link1: a.link1 || '',
      link2: a.link2 || '',
      startsAt: a.starts_at || '',
      endsAt: a.ends_at || '',
    })),
    announcementsActive: (map.ads_active === undefined ? '1' : String(map.ads_active)) !== '0',
    settings: {
      whatsappNumber: map.whatsapp || '201096817010',
      shippingFlat: 0,
      announcement: map.ad_ar || map.announcement || '',
      announcementEn: map.ad_en || '',
      announcementLink: map.ad_link || '',
      announcementActive: (map.ad_active === undefined ? '' : String(map.ad_active)) !== '0',
      email: map.email || '',
      supportWhatsapp: map.support_whatsapp || '',
      instagram: map.instagram || '',
      popupImage: map.popup_image || '',
      popupActive: String(map.popup_active || '') === '1',
      instapayNumber: map.instapay_number || '',
      instapayName: map.instapay_name || '',
      vodafoneCashNumber: map.vodafone_cash_number || '',
      vodafoneCashName: map.vodafone_cash_name || '',
      bannerAr: map.banner_ar || '',
      bannerEn: map.banner_en || '',
      bannerBtnAr: map.banner_btn_ar || '',
      bannerBtnEn: map.banner_btn_en || '',
      bannerLink: map.banner_link || '',
    },
  };
}

let cache = { t: 0, data: null };

async function getSiteCached(ttlMs = 60000) {
  const now = Date.now();
  if (cache.data && now - cache.t < ttlMs) return cache.data;
  const data = await buildSite();
  cache = { t: now, data };
  return data;
}

module.exports = { buildSite, getSiteCached };
