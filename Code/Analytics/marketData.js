/**
 * marketData.js — the Market screen's lists (rebuilt 2026-11-27 as Adopt Me's
 * Market, adoptme-jan7 commit 125f220). Inputs, unchanged from the old screen:
 *   analytics  — analytics-blox.b-cdn.net (functions/aggregateTradeAnalytics)
 *   diff       — blox-api.b-cdn.net/diff.json (the last value update:
 *                { meta: { generatedAt }, changed: [{ name, type, value: { oldVal, newVal }, permValue: … }] })
 *
 * Rules (so kids never see noise presented as a trend):
 *   - "Went up / went down" means VALUE (the last value update), never trade
 *     volume. The old "movers" (trade-count %) and predictions are gone.
 *   - Trade lists only count fruits with at least MIN_TRADES posts that week,
 *     and every row shows the real count (no multiplier), never a %.
 *   - The value update says how old it is.
 */

export const MIN_TRADES = 20;
export const FREE_ROWS = 5;
export const FREE_VALUE_ROWS = 3;
// Value-change lists (owner 2026-12-21): tap "See all" and everyone gets the
// first 10 rows; past 10 is Pro.
export const FREE_CHANGE_ROWS = 10;
export const STALE_DAYS = 10;

const nameKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const num = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** Fair share of posted trades (0..100) or null. */
export const fairPct = (dist) => {
  const total = (dist?.fair || 0) + (dist?.win || 0) + (dist?.lose || 0);
  return total > 0 ? Math.round(((dist.fair || 0) / total) * 100) : null;
};

/** Asked for in this week's trade posts, MIN_TRADES+ only. */
export const askedInTrades = (a) => (a?.topWanted || [])
  .filter((x) => x?.name && x.count >= MIN_TRADES)
  .map((x) => ({ name: x.name, image: x.image, type: x.type, count: x.count }));

/** Hard to find: wanted much more than offered (both shown), MIN_TRADES+ activity. */
export const hardToFind = (a) => (a?.demandSupplyRatios || [])
  .filter((x) => x?.name && (x.total || 0) >= MIN_TRADES && x.demand > x.supply)
  .sort((p, q) => (q.demand - q.supply * 2) - (p.demand - p.supply * 2))
  .map((x) => ({ name: x.name, image: x.image, type: x.type, want: x.demand, offer: x.supply }));

/** Easy to find: most offered in trade posts. */
export const easyToFind = (a) => (a?.topOffered || [])
  .filter((x) => x?.name && x.count >= MIN_TRADES)
  .map((x) => ({ name: x.name, image: x.image, type: x.type, count: x.count }));

/** Most traded this week (both sides of posted trades). */
export const mostTraded = (a) => (a?.topTraded || [])
  .filter((x) => x?.name && x.count >= MIN_TRADES)
  .map((x) => ({ name: x.name, image: x.image, type: x.type, count: x.count }));

/**
 * The last value update from diff.json: one row per fruit, using the normal
 * value, or the permanent value when only that moved (perm: true).
 */
export const valueUpdate = (diff, now = Date.now()) => {
  const rows = [];
  (diff?.changed || []).forEach((it) => {
    if (!it?.name) return;
    const pick = (field, perm) => {
      const f = it[field];
      if (!f || typeof f !== 'object') return null;
      const from = num(f.oldVal);
      const to = num(f.newVal);
      if (!(from > 0) || !(to > 0) || from === to) return null;
      return { name: it.name, type: perm ? 'p' : 'n', perm, from, to, pct: Math.round(((to - from) / from) * 100) };
    };
    const row = pick('value', false) || pick('permValue', true);
    if (row && row.pct !== 0) rows.push(row);
  });
  const at = Date.parse(diff?.meta?.generatedAt || '') || 0;
  const days = at ? Math.max(0, Math.floor((now - at) / 86400000)) : null;
  return {
    at,
    days,
    stale: days != null && days > STALE_DAYS,
    up: rows.filter((r) => r.pct > 0).sort((p, q) => q.pct - p.pct),
    down: rows.filter((r) => r.pct < 0).sort((p, q) => p.pct - q.pct),
  };
};

/** One fruit's market picture for "Check any fruit" (Pro). */
export const fruitMarket = (a, diff, name) => {
  const k = nameKey(name);
  const find = (list) => (list || []).find((x) => nameKey(x?.name) === k);
  const upd = valueUpdate(diff);
  const change = [...upd.up, ...upd.down].find((x) => nameKey(x.name) === k) || null;
  return {
    asked: find(a?.topWanted)?.count || 0,
    offered: find(a?.topOffered)?.count || 0,
    traded: find(a?.topTraded)?.count || 0,
    change,
  };
};
