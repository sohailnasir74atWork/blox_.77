/**
 * bloxPricing.js — Blox catalogue rows for the trade advisor (2026-12-11).
 *
 * Prices each fruit the way the calculator does (HomeScreen adjustedData):
 * a fruit is two tradable variants, Normal (`value`, `demand`) and Permanent
 * (`permValue`, `permDemand`); a permValue of 0 / "0" / "N/A" / null means no
 * Permanent price, and gamepasses (rarity "gamepass") have no Permanent at
 * all. Each variant is its own candidate, keyed "<name>|n" or "<name>|p".
 * Pure, so __tests__/advisorCore.test.js can run it.
 */

const price = (v) => {
  if (v === 'N/A') return 0;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** "8/10" → 8; anything else → null. */
export const parseDemand = (s) => {
  const m = /^\s*(\d+(?:\.\d+)?)\s*\/\s*10\s*$/.exec(String(s ?? ''));
  return m ? Number(m[1]) : null;
};

export const rowKey = (name, perm) => `${String(name || '').trim().toLowerCase()}|${perm ? 'p' : 'n'}`;

const isGamepass = (f) => String(f?.rarity || '').toLowerCase() === 'gamepass';

/** localState.data (JSON string, array or object) → the catalogue list. */
export const parseCatalog = (raw) => {
  try {
    if (!raw) return [];
    const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(p)) return p;
    return p && typeof p === 'object' ? Object.values(p) : [];
  } catch {
    return [];
  }
};

/**
 * Every variant as { key, name, perm, value, demand, item }. Rows with no
 * price (value 0) are kept so an owned fruit can still show as a chip; the
 * caller filters them out of the candidates.
 */
export const catalogRows = (catalog) => {
  const rows = [];
  (catalog || []).forEach((f) => {
    const name = String(f?.name || '').trim();
    if (!name) return;
    rows.push({ key: rowKey(name, false), name, perm: false, value: price(f.value), demand: parseDemand(f.demand), item: f });
    if (!isGamepass(f)) {
      rows.push({ key: rowKey(name, true), name, perm: true, value: price(f.permValue), demand: parseDemand(f.permDemand), item: f });
    }
  });
  return rows;
};

/** My Stuff entries use type 'p' for Permanent ('f' / 'gamepass' otherwise);
 *  calculator slots use Type 'p' / 'n'. */
export const isPermEntry = (it) => (it?.type || it?.Type) === 'p' || it?.perm === true;
