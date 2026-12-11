/**
 * fruitGuideHelper.js — data for the item detail screen (FruitDetailModal,
 * 2026-12-11): the bloxfruitscalc.com item-page guide and the value history.
 *
 * Both are published by the Blox values run (DataFetching BLOXFRUITVALUES
 * `npm run all` -> fruit-info/app-guide.mjs) to the Blox data zone on Bunny:
 *
 *   https://blox-api.b-cdn.net/guide/<lang>/<slug>.json   ~1–4 KB per item
 *     = { n, facts, base, moves:[{key,name,mastery,cooldown,text}], text, fb }
 *   https://blox-api.b-cdn.net/history.json               ~20 KB, all items
 *     = { since, lastUpdate, items: { "<name>": [["YYYY-MM-DD", value, permValue], ...] } }
 *
 * Guide files are cached 7 days per item and language, history 6 hours, in
 * MMKV. No Firebase / Supabase reads. fb: true = English (no up-to-date
 * translation in this language).
 */

const CDN = 'https://blox-api.b-cdn.net';
// Guide languages on the CDN (the website's 15). App languages not listed
// here (fil) get English.
const GUIDE_LANGS = ['en', 'ar', 'de', 'es', 'fa', 'fr', 'id', 'it', 'ja', 'ko', 'pt', 'ru', 'tr', 'vi', 'zh-TW'];
const GUIDE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 24 * 60 * 60 * 1000;
const HISTORY_TTL_MS = 6 * 60 * 60 * 1000;
const HISTORY_KEY = 'history';

let cache;
try {
  const { createMMKV } = require('react-native-mmkv');
  cache = createMMKV({ id: 'fruit-guide-cache' });
} catch (e) {
  cache = { getString: () => undefined, set: () => {}, remove: () => {} };
}

// Must match slugify() in DataFetching/BLOXFRUITVALUES/fruit-info/app-guide.mjs.
export const slugForItem = (name) =>
  String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

export const guideLang = (lng) => {
  const raw = String(lng || 'en');
  if (/^zh[-_](tw|hant)/i.test(raw)) return 'zh-TW';
  const l = raw.toLowerCase().split(/[-_]/)[0];
  return GUIDE_LANGS.includes(l) ? l : 'en';
};

const memo = new Map();

// Cached JSON fetch: fresh copy within ttl, else the network, else a stale copy.
// A 404 is remembered (as null) for missTtl.
const cachedJson = async (key, url, ttl, missTtl = ttl) => {
  if (memo.has(key)) return memo.get(key);
  let stale = null;
  const cached = cache.getString(key);
  if (cached) {
    try {
      const { t, d } = JSON.parse(cached);
      if (Date.now() - t < (d ? ttl : missTtl)) {
        memo.set(key, d);
        return d;
      }
      stale = d;
    } catch (e) {
      cache.remove(key);
    }
  }
  try {
    const res = await fetch(url);
    let d = null;
    if (res.ok) d = await res.json();
    else if (res.status !== 404) throw new Error(`HTTP ${res.status}`);
    cache.set(key, JSON.stringify({ t: Date.now(), d }));
    memo.set(key, d);
    return d;
  } catch (e) {
    return stale;
  }
};

/** The item's guide in `lng` (English when that language has none), or null. */
export const loadFruitGuide = (name, lng) => {
  const slug = slugForItem(name);
  if (!slug) return Promise.resolve(null);
  const lang = guideLang(lng);
  return cachedJson(`g/${lang}/${slug}`, `${CDN}/guide/${lang}/${encodeURIComponent(slug)}.json`, GUIDE_TTL_MS, MISS_TTL_MS);
};

/**
 * Value history for one item: { normal: [{date, value}], perm: [{date, value}] }.
 * The item's live value (from the catalogue the app already has) is appended as
 * today's point, so the line always reaches the value the list shows.
 */
export const loadFruitHistory = async (item) => {
  const all = await cachedJson(HISTORY_KEY, `${CDN}/history.json`, HISTORY_TTL_MS);
  const rows = all?.items?.[item?.name] || [];
  const today = new Date().toISOString().slice(0, 10);
  const series = (idx, live) => {
    const pts = rows.filter((r) => Number(r[idx]) > 0).map((r) => ({ date: r[0], value: Number(r[idx]) }));
    const now = Number(live);
    if (now > 0) {
      const last = pts[pts.length - 1];
      if (last && last.date === today) last.value = now;
      else pts.push({ date: today, value: now, isCurrent: true });
    }
    return pts;
  };
  return { ok: !!all, normal: series(1, item?.value), perm: series(2, item?.permValue) };
};
