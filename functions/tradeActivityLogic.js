// tradeActivityLogic.js — pure counting for Blox "This week in trade ads"
// (2026-11-29, features LOG "Trade activity per item"). No Firebase imports,
// so the app's jest tests can load it (__tests__/tradeActivity.test.js).
//
// Why daily totals here, when MM2 / Adopt Me re-read the whole week:
// Blox has ~27,000 trade ads a week (20x MM2) and deletes them after 7 days.
// Re-reading the week twice a day would be ~55k reads a day. Instead each
// finished UTC day is counted ONCE (~4k reads) into a small per-day document,
// and the week is the sum of the last 7 days. Cost ≈ 4k reads a day.
//
// Unit: within one day each player counts once per item and side; the week is
// the sum of 7 days, so a player who lists Kitsune on 3 days counts 3 times.
// That is "trade ads, at most one per player per day" — the app says "ads",
// not "players", for Blox.

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 7;
// Same as the app's MIN_PLAYERS: items below it are never shown, so not stored.
const MIN_PLAYERS = 3;
const SKIP_NAMES = new Set(['add', 'adds', 'overpay', 'o/p', 'op', 'offers', 'offer']);

const norm = (v) => String(v == null ? '' : v).toLowerCase().replace(/\s+/g, ' ').trim();

/** `${type}|${name}`; type is 'n' (normal) or 'p' (permanent) on Blox trades. */
const itemKey = (type, name) => {
  const n = norm(name);
  if (!n || SKIP_NAMES.has(n)) return null;
  return `${norm(type)}|${n}`;
};

const toMs = (ts) => {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'number') return ts;
  if (typeof ts._seconds === 'number') return ts._seconds * 1000;
  return null;
};

/** 'YYYY-MM-DD' of a UTC day. */
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
/** Midnight UTC that starts the day containing ms. */
const dayStart = (ms) => Math.floor(ms / DAY_MS) * DAY_MS;

/**
 * One day's trades → { ads, players, items: { key: [offeredBy, wantedBy] } }.
 * Every item is kept (a day is small; the 7-day sum decides what is shown).
 */
const aggregateDay = (trades) => {
  const sets = new Map();
  const players = new Set();
  let ads = 0;
  for (const t of trades || []) {
    const uid = t && typeof t.userId === 'string' ? t.userId.trim() : '';
    if (!uid || uid === 'Anonymous') continue;
    ads++;
    players.add(uid);
    for (const [list, slot] of [[t.hasItems, 0], [t.wantsItems, 1]]) {
      if (!Array.isArray(list)) continue;
      for (const it of list) {
        const key = itemKey(it && (it.type || it.Type), it && (it.name || it.Name));
        if (!key) continue;
        let s = sets.get(key);
        if (!s) { s = [new Set(), new Set()]; sets.set(key, s); }
        s[slot].add(uid);
      }
    }
  }
  const items = {};
  for (const [key, s] of sets) items[key] = [s[0].size, s[1].size];
  return { ads, players: players.size, items };
};

/**
 * Day documents → the `current` document the app reads.
 * @param {Object<string, {ads:number, items:Object}>} days  keyed by 'YYYY-MM-DD'
 * @param {number} nowMs
 * @returns {{v:number, unit:string, windowDays:number, daysCounted:number, ads:number,
 *            items:Object<string, number[]>}}
 *   items[key] = [offered, wanted, offeredPrevWeek, wantedPrevWeek]; the previous
 *   week is filled only when all 7 of its days exist, so a half week never
 *   shows up as a fake trend.
 */
const combineDays = (days, nowMs, { minPlayers = MIN_PLAYERS } = {}) => {
  const today = dayStart(nowMs);
  const week = [];
  const prev = [];
  for (let i = 1; i <= WINDOW_DAYS; i++) week.push(dayKey(today - i * DAY_MS));
  for (let i = WINDOW_DAYS + 1; i <= 2 * WINDOW_DAYS; i++) prev.push(dayKey(today - i * DAY_MS));
  const prevComplete = prev.every((k) => days && days[k]);

  const sums = new Map();
  const add = (k, row, off) => {
    let s = sums.get(k);
    if (!s) { s = [0, 0, 0, 0]; sums.set(k, s); }
    s[off] += Number(row[0]) || 0;
    s[off + 1] += Number(row[1]) || 0;
  };
  let ads = 0;
  let daysCounted = 0;
  for (const k of week) {
    const d = days && days[k];
    if (!d) continue;
    daysCounted++;
    ads += Number(d.ads) || 0;
    for (const [key, row] of Object.entries(d.items || {})) add(key, row, 0);
  }
  if (prevComplete) {
    for (const k of prev) for (const [key, row] of Object.entries(days[k].items || {})) add(key, row, 2);
  }
  const items = {};
  for (const [key, s] of sums) if (s[0] + s[1] >= minPlayers) items[key] = s;
  return { v: 1, unit: 'ads', windowDays: WINDOW_DAYS, daysCounted, ads, items };
};

module.exports = {
  aggregateDay, combineDays, itemKey, norm, toMs, dayKey, dayStart,
  DAY_MS, WINDOW_DAYS, MIN_PLAYERS, SKIP_NAMES,
};
