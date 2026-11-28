/**
 * valueGuessLogic.js — Value Guess, the daily mystery fruit (2026-11-27).
 * Pure functions only (jest: __tests__/valueGuess.test.js); the screen is
 * ValueGuessScreen.jsx.
 *
 * Everyone gets the same mystery on the same UTC day: the pool is the
 * catalogue's tradeable fruits (Natural / Beast / Logia with a value), sorted
 * by name, and the day key picks one with a fixed hash. Clue columns are the
 * four facts the catalogue really has for every fruit: rarity, type, value
 * and demand.
 */

// Plain code-point order on lower-cased names. localeCompare goes through
// Intl on Android Hermes and took seconds for a few thousand items, freezing
// the screen (2026-11-28). The order only has to be stable, not linguistic.
const byText = (a, b) => {
  const x = String(a).toLowerCase();
  const y = String(b).toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

export const MAX_TRIES = 6;
export const PRO_EXTRA_TRIES = 1;
export const AD_EXTRA_TRIES = 2;
export const START_DAY = '2026-11-27'; // puzzle #1 (launch day)
export const RARITY_ORDER = ['Common', 'Uncommon', 'Rare', 'Legendary', 'Mythical'];
const FRUIT_TYPES = new Set(['Natural', 'Beast', 'Logia']);
const DAY_MS = 24 * 60 * 60 * 1000;

const num = (v) => {
  const n = Number(String(v ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
export const demandOf = (item) => {
  const m = String(item?.demand ?? '').match(/(\d+(?:\.\d+)?)\s*\/\s*10/);
  return m ? Number(m[1]) : null;
};

/** Catalogue (array or id → item map) → the guessable fruits, sorted by name. */
export const fruitPool = (catalogue) => {
  const list = Array.isArray(catalogue) ? catalogue : Object.values(catalogue || {});
  const seen = new Set();
  return list
    .filter((it) => it && FRUIT_TYPES.has(it.type) && RARITY_ORDER.includes(it.rarity) && num(it.value) > 0 && it.name)
    .filter((it) => { const k = it.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .map((it) => ({ id: it.id, name: it.name, rarity: it.rarity, type: it.type, value: num(it.value), demand: demandOf(it) }))
    .sort((a, b) => byText(a.name, b.name));
};

/** UTC calendar day of a timestamp, 'YYYY-MM-DD'. */
export const dayKey = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (key, n) => dayKey(Date.parse(`${key}T00:00:00Z`) + n * DAY_MS);
export const puzzleNumber = (key) => Math.floor((Date.parse(`${key}T00:00:00Z`) - Date.parse(`${START_DAY}T00:00:00Z`)) / DAY_MS) + 1;

// FNV-1a: small, fixed, the same on every phone.
const hash = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
};
export const pickMystery = (pool, key) => (pool.length ? pool[hash(`blox-value-guess:${key}`) % pool.length] : null);

/**
 * One clue row. state: 'ok' (same), 'near' (close), 'no'.
 * dir: 'up' / 'down' = the mystery's is higher / lower than this guess.
 */
export const compareGuess = (guess, answer) => {
  const ri = RARITY_ORDER.indexOf(guess.rarity);
  const ra = RARITY_ORDER.indexOf(answer.rarity);
  const rarity = ri === ra ? { state: 'ok' } : { state: Math.abs(ri - ra) === 1 ? 'near' : 'no', dir: ra > ri ? 'up' : 'down' };
  const type = { state: guess.type === answer.type ? 'ok' : 'no' };
  let value;
  if (guess.value === answer.value) value = { state: 'ok' };
  else {
    const close = Math.abs(guess.value - answer.value) / Math.max(answer.value, 1) <= 0.25;
    value = { state: close ? 'near' : 'no', dir: answer.value > guess.value ? 'up' : 'down' };
  }
  let demand;
  if (guess.demand == null || answer.demand == null) demand = { state: 'no' };
  else if (guess.demand === answer.demand) demand = { state: 'ok' };
  else demand = { state: Math.abs(guess.demand - answer.demand) <= 1 ? 'near' : 'no', dir: answer.demand > guess.demand ? 'up' : 'down' };
  return { correct: guess.name === answer.name, rarity, type, value, demand };
};

const SQUARE = { ok: '🟩', near: '🟨', no: '⬛' };
export const emojiRow = (row) => (row.correct ? '🟩🟩🟩🟩' : [row.rarity, row.type, row.value, row.demand].map((c) => SQUARE[c.state]).join(''));

export const shareText = ({ number, rows, won, maxTries }) =>
  `Value Guess #${number} ${won ? rows.length : 'X'}/${maxTries} 🍎\n${rows.map(emojiRow).join('\n')}`;

/**
 * Streak after finishing today's puzzle. streak = { lastDay, count, best }.
 * Playing (won or not) keeps it; skipping a day breaks it unless it was saved.
 */
export const nextStreak = (streak, today) => {
  const s = streak || { lastDay: null, count: 0, best: 0 };
  if (s.lastDay === today) return s;
  const count = s.lastDay === addDays(today, -1) ? s.count + 1 : 1;
  return { lastDay: today, count, best: Math.max(s.best || 0, count) };
};

/** Missed exactly yesterday with a streak of 2+: one video can save it. */
export const canSaveStreak = (streak, today) =>
  !!streak && streak.count >= 2 && streak.lastDay === addDays(today, -2) && streak.savedFor !== today;

/** Bridge the missed day so finishing today continues the streak. */
export const saveStreak = (streak, today) => ({ ...streak, lastDay: addDays(today, -1), savedFor: today });

/** Stars for today's finish; every 7th streak day adds the chest. */
export const starsFor = ({ won, tries, streakCount }) => {
  const base = won ? (tries <= 2 ? 5 : 3) : 1;
  const chest = streakCount > 0 && streakCount % 7 === 0 ? 10 : 0;
  return { base, chest, total: base + chest };
};
