// Tier list maths for TierListScreen (2026-12-15). Same rule as the website's
// tier list (blox-web src/app/[locale]/(main)/tier-list/page.tsx), so the app
// and bloxfruitscalc.com/tier-list agree:
//   score = value (else permValue) + demand (0-10) x 500,000
//   S >= 50M, A >= 15M, B >= 5M, C >= 1M, D >= 100K, F below
// Kept apart from the screen so it can be tested without React Native.

export const TIER_BANDS = [
  { tier: 'S', min: 50_000_000, color: '#f7c948' },
  { tier: 'A', min: 15_000_000, color: '#5aa9ff' },
  { tier: 'B', min: 5_000_000, color: '#4cd18a' },
  { tier: 'C', min: 1_000_000, color: '#ff9f43' },
  { tier: 'D', min: 100_000, color: '#ff5a5f' },
  { tier: 'F', min: -Infinity, color: '#a0a7b4' },
];

// Type chips; keys match the feed's `type`.
export const TIER_TYPES = ['all', 'Natural', 'Beast', 'Logia', 'Gamepass', 'Limited'];

export const parseFeed = (raw) => {
  try {
    if (!raw) return [];
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object') return [];
    return Array.isArray(parsed) ? parsed : Object.values(parsed);
  } catch (_) {
    return [];
  }
};

const num = (v) => {
  const n = Number(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export const fruitValue = (f) => num(f?.value) || num(f?.permValue);
export const fruitScore = (f) => fruitValue(f) + (parseInt(String(f?.demand ?? ''), 10) || 0) * 500_000;

// rows: the feed's fruits → { rows: [{tier, color, items}], count }
export const buildFruitTiers = (rows, type = 'all') => {
  const list = (rows || [])
    .filter((f) => f && f.name && (type === 'all' || f.type === type))
    .sort((a, b) => fruitValue(b) - fruitValue(a) || String(a.name).localeCompare(String(b.name)));
  const out = TIER_BANDS.map((b) => ({ tier: b.tier, color: b.color, items: [] }));
  list.forEach((f) => {
    const s = fruitScore(f);
    out[TIER_BANDS.findIndex((b) => s >= b.min)].items.push(f);
  });
  return { rows: out, count: list.length };
};
