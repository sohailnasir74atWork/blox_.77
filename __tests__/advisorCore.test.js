import { adviseTrade, verdictFor } from '../Code/TradeAdvisor/advisorCore';
import { catalogRows, parseCatalog, parseDemand, rowKey, isPermEntry } from '../Code/TradeAdvisor/bloxPricing';

// Blox-like values (billions / millions), from the 2026-12-11 feed.
const row = (name, value, demand = null) => ({ key: name.toLowerCase(), name, value, demand });
const POOL = [
  row('Doghouse', 11520000000, 7), row('West Dragon', 2880000000, 8), row('Arcsteel Magnet', 2800000000, 8),
  row('Fruit Notifier', 2640000000, 9), row('Runic Fiend', 2490000000, 9), row('East Dragon', 2400000000, 8),
  row('Divine Portal', 2190000000, 8), row('Red Lightning', 2160000000, 7), row('Mythical Scrolls', 1110000000, 4),
  row('Werewolf', 800000000, 6), row('Dark Blade', 780000000, 9), row('Kitsune', 480000000, 9),
  row('Magnet', 330000000, 8), row('Venom', 100000000, 7), row('Spin', 7500, 1),
];

describe('verdictFor', () => {
  it('labels win / fair / loss from the player side', () => {
    expect(verdictFor(110, 100)).toBe('win');
    expect(verdictFor(100, 100)).toBe('fair');
    expect(verdictFor(96, 100)).toBe('fair');
    expect(verdictFor(90, 100)).toBe('loss');
    expect(verdictFor(5, 0)).toBe('fair');
  });
});

describe('adviseTrade', () => {
  it('returns nothing for an empty or unpriced offer', () => {
    expect(adviseTrade([], POOL)).toEqual({ total: 0, singles: [], combos: [] });
    expect(adviseTrade([row('Mystery', 0)], POOL).total).toBe(0);
  });

  it('suggests single items within 85-115% of the offer, closest first', () => {
    const r = adviseTrade([row('East Dragon', 2400000000, 8)], POOL);
    expect(r.total).toBe(2400000000);
    const names = r.singles.map((s) => s.items[0].name);
    expect(names[0]).toBe('Runic Fiend');
    expect(names).toContain('Divine Portal');
    expect(names).not.toContain('East Dragon');
    expect(names).not.toContain('Doghouse');
    r.singles.forEach((s) => {
      expect(s.value).toBeGreaterThanOrEqual(2400000000 * 0.85);
      expect(s.value).toBeLessThanOrEqual(2400000000 * 1.15);
    });
  });

  it('never offers back an item that is in the offer', () => {
    const r = adviseTrade([row('West Dragon', 2880000000, 8), row('Kitsune', 480000000, 9)], POOL);
    const all = [...r.singles, ...r.combos].flatMap((s) => s.items.map((i) => i.name));
    expect(all).not.toContain('West Dragon');
    expect(all).not.toContain('Kitsune');
  });

  it('builds two-item combos from real items, no item twice', () => {
    const total = 2880000000;
    const r = adviseTrade([row('West Dragon', total, 8)], POOL);
    expect(r.combos.length).toBeGreaterThan(0);
    const seen = new Set();
    r.combos.forEach((c) => {
      expect(c.items).toHaveLength(2);
      c.items.forEach((i) => {
        expect(i.value).toBeGreaterThanOrEqual(total * 0.2);
        expect(seen.has(i.key)).toBe(false);
        seen.add(i.key);
      });
      expect(c.value).toBeGreaterThanOrEqual(total * 0.9);
      expect(c.value).toBeLessThanOrEqual(total * 1.12);
    });
  });

  it('counts duplicates in the offer', () => {
    expect(adviseTrade([row('Kitsune', 480000000), row('Kitsune', 480000000)], POOL).total).toBe(960000000);
  });

  it('labels verdicts', () => {
    const r = adviseTrade([row('East Dragon', 2400000000, 8)], POOL);
    const portal = r.singles.find((s) => s.items[0].name === 'Divine Portal');
    expect(portal.verdict).toBe('loss');
    const fiend = r.singles.find((s) => s.items[0].name === 'Runic Fiend');
    expect(fiend.verdict).toBe('fair');
  });
});

describe('bloxPricing (calculator rules)', () => {
  const CATALOG = [
    { name: 'Kitsune', type: 'Beast', rarity: 'Mythical', value: '480000000', permValue: '900000000', demand: '9/10', permDemand: '7/10' },
    { name: 'Dough', type: 'Natural', rarity: 'Mythical', value: '30000000', permValue: null, demand: '10/10', permDemand: null },
    { name: 'Werewolf', type: 'Limited', rarity: 'Limited', value: '800000000', permValue: '0', demand: '6/10', permDemand: '0/10' },
    { name: 'Old', type: 'Limited', rarity: 'Limited', value: '5', permValue: 'N/A', demand: 'x', permDemand: '1/10' },
    { name: 'Dark Blade', type: 'Gamepass', rarity: 'gamepass', value: '780000000', permValue: '0', demand: '9/10', permDemand: '0/10' },
  ];

  it('splits Normal and Permanent, with no Permanent for gamepasses', () => {
    const rows = catalogRows(CATALOG);
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by['kitsune|n'].value).toBe(480000000);
    expect(by['kitsune|p'].value).toBe(900000000);
    expect(by['kitsune|p'].demand).toBe(7);
    expect(by['dough|p'].value).toBe(0);
    expect(by['werewolf|p'].value).toBe(0);
    expect(by['old|p'].value).toBe(0);
    expect(by['old|n'].demand).toBe(null);
    expect(by['dark blade|n'].value).toBe(780000000);
    expect(by['dark blade|p']).toBeUndefined();
  });

  it('parses the feed and entries', () => {
    expect(parseCatalog(JSON.stringify({ a: CATALOG[0] }))).toHaveLength(1);
    expect(parseCatalog('not json')).toEqual([]);
    expect(parseDemand('8/10')).toBe(8);
    expect(rowKey(' Kitsune ', true)).toBe('kitsune|p');
    expect(isPermEntry({ type: 'p' })).toBe(true);
    expect(isPermEntry({ Type: 'n' })).toBe(false);
    expect(isPermEntry({ type: 'gamepass' })).toBe(false);
  });
});
