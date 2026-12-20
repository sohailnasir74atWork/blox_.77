// Rows for the trade-search item picker (player suggestion 2026-12-20: pick
// items from a grid instead of typing). Pure, so it is tested on its own.
// Each app passes how to read an item's category and worth, and the order
// its category chips should take.
const defaultType = (it) => String(it?.type || it?.category || '').toLowerCase().trim();
const defaultWorth = (it) => Number(it?.value ?? it?.Value ?? 0) || 0;

// Category chips: 'all' first, then the app's order, then anything new.
export const pickerCategories = (items = [], { order = [], typeOf = defaultType } = {}) => {
  const present = new Set(items.map(typeOf).filter(Boolean));
  const known = order.filter((c) => present.has(c));
  const extra = [...present].filter((c) => !order.includes(c)).sort();
  return ['all', ...known, ...extra];
};

// Most valuable first (what people trade most), one row per name.
export const pickerRows = (items = [], { category = 'all', query = '', match, typeOf = defaultType, worthOf = defaultWorth } = {}) => {
  const q = String(query || '').trim();
  const seen = new Set();
  const out = [];
  for (const it of items) {
    const name = it?.name;
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    if (category !== 'all' && typeOf(it) !== category) continue;
    if (q && !(match ? match(name, q) : key.includes(q.toLowerCase()))) continue;
    seen.add(key);
    out.push(it);
  }
  return out.sort((a, b) => worthOf(b) - worthOf(a));
};
