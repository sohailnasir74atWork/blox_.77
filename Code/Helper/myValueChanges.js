// myValueChanges.js — "Your items that changed" on the Values screen
// (2026-11-29, features LOG "My items that changed"; owner: one general
// "values updated" push, then the app shows the player's own items first).
//
// Pure: matches the latest diff.json (blox-api.b-cdn.net/diff.json, written by
// the values publisher) against the fruits the player owns or wants. Nothing
// is sent anywhere and nothing is read from Firestore: the diff is already
// cached for the Trending badges and the lists live on the phone
// (LocalGlobelStats ownedFruits / profileOwnedFruits / wishlistFruits).
//
// A Blox item is name + kind: 'n' (normal, field `value`) or 'p' (permanent,
// field `permValue`). Only real value moves count — demand / status / robux
// changes are not shown, and a value that went to 0 or empty (an item losing
// its permanent price) is not a "change" a player can act on.

export const DIFF_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // same as analyticsDataHelper

const norm = (s) => String(s || '').toLowerCase().trim().replace(/\s+/g, ' ');
const kindOf = (t) => (t === 'p' ? 'p' : 'n');
export const changeKey = (name, type) => `${norm(name)}|${kindOf(type)}`;

const move = (v) => {
  if (!v || typeof v !== 'object') return null;
  const oldVal = Number(v.oldVal);
  const newVal = Number(v.newVal);
  if (!Number.isFinite(oldVal) || !Number.isFinite(newVal) || oldVal <= 0 || newVal <= 0) return null;
  if (oldVal === newVal) return null;
  return { oldVal, newVal, pct: ((newVal - oldVal) / oldVal) * 100 };
};

/** diff.json (object or text) → { at, byKey: { 'kitsune|p': {name, type, oldVal, newVal, pct} } } or null when missing / older than 7 days. */
export const readDiff = (raw, now = Date.now()) => {
  let d = raw;
  if (typeof raw === 'string') {
    try { d = JSON.parse(raw); } catch (_) { return null; }
  }
  if (!d || typeof d !== 'object' || !Array.isArray(d.changed)) return null;
  const at = Date.parse(d.meta?.generatedAt || '');
  if (!Number.isFinite(at) || now - at > DIFF_MAX_AGE_MS) return null;
  const byKey = {};
  for (const it of d.changed) {
    if (!it?.name) continue;
    for (const [field, type] of [['value', 'n'], ['permValue', 'p']]) {
      const m = move(it[field]);
      if (m) byKey[changeKey(it.name, type)] = { name: it.name, type, ...m };
    }
  }
  return { at, byKey };
};

/**
 * The player's items that changed in the latest update, biggest move first.
 * owned / wishlist: arrays of { name, type: 'n'|'p' } (Name/Type accepted too).
 * An item on both lists shows once, as owned.
 * → [{ name, type, oldVal, newVal, pct, list: 'owned'|'wishlist' }]
 */
export const myChanges = (diff, owned = [], wishlist = []) => {
  if (!diff?.byKey) return [];
  const out = new Map();
  const add = (list, tag) => {
    for (const it of Array.isArray(list) ? list : []) {
      const key = changeKey(it?.name ?? it?.Name, it?.type ?? it?.Type);
      const c = diff.byKey[key];
      if (c && !out.has(key)) out.set(key, { ...c, list: tag });
    }
  };
  add(owned, 'owned');
  add(wishlist, 'wishlist');
  return [...out.values()].sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
};

/** 1,234,000,000 → "1.23B"; 110,000,000 → "110M"; 950,000 → "950K". */
export const shortValue = (n) => {
  const v = Number(n) || 0;
  const a = Math.abs(v);
  const fmt = (x) => String(parseFloat(x.toFixed(x < 10 ? 2 : x < 100 ? 1 : 0)));
  if (a >= 1e9) return `${fmt(v / 1e9)}B`;
  if (a >= 1e6) return `${fmt(v / 1e6)}M`;
  if (a >= 1e3) return `${fmt(v / 1e3)}K`;
  return String(v);
};
