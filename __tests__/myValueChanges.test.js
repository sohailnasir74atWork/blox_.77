// "Your items that changed": matching the latest diff against the player's lists.
const { readDiff, myChanges, shortValue, changeKey } = require('../Code/Helper/myValueChanges');

const NOW = Date.parse('2026-11-29T12:00:00Z');
const diffOf = (changed, generatedAt = '2026-11-28T18:49:07Z') => ({ meta: { generatedAt }, changed });

const DIFF = diffOf([
  { name: 'Kitsune', permValue: { oldVal: '2000000000', newVal: '2400000000' } },
  { name: 'Venom', value: { oldVal: 110000000, newVal: 99000000 }, robux: { oldVal: 2450, newVal: 0 } },
  { name: 'West Dragon', demand: { oldVal: '9/10', newVal: '8/10' } }, // demand only: not a value change
  { name: 'Dough', permValue: { oldVal: '500000000', newVal: null } }, // lost its perm price: not shown
]);

describe('readDiff', () => {
  it('keeps value and permValue moves apart and ignores demand / status / robux', () => {
    const d = readDiff(JSON.stringify(DIFF), NOW);
    expect(Object.keys(d.byKey).sort()).toEqual(['kitsune|p', 'venom|n']);
    expect(d.byKey['venom|n'].pct).toBeCloseTo(-10);
  });

  it('is null for a diff older than 7 days or broken text', () => {
    expect(readDiff(diffOf(DIFF.changed, '2026-11-20T00:00:00Z'), NOW)).toBeNull();
    expect(readDiff('{oops', NOW)).toBeNull();
    expect(readDiff(null, NOW)).toBeNull();
  });
});

describe('myChanges', () => {
  const d = readDiff(DIFF, NOW);

  it('shows only the player\'s items, owned before wishlist, biggest move first', () => {
    const rows = myChanges(d, [{ name: 'Venom', type: 'n' }], [{ Name: 'kitsune', Type: 'p' }, { name: 'Venom', type: 'n' }]);
    // Kitsune perm +20% beats Venom -10%; Venom is on both lists and shows once, as owned.
    expect(rows.map((r) => [r.name, r.type, r.list])).toEqual([['Kitsune', 'p', 'wishlist'], ['Venom', 'n', 'owned']]);
  });

  it('normal and permanent are different items', () => {
    expect(myChanges(d, [{ name: 'Kitsune', type: 'n' }], [])).toEqual([]);
    expect(changeKey(' Kitsune ', 'p')).toBe('kitsune|p');
  });

  it('is empty without a diff or lists', () => {
    expect(myChanges(null, [{ name: 'Venom', type: 'n' }])).toEqual([]);
    expect(myChanges(d, undefined, undefined)).toEqual([]);
  });
});

describe('shortValue', () => {
  it('abbreviates like the app', () => {
    expect(shortValue(2400000000)).toBe('2.4B');
    expect(shortValue(1234000000)).toBe('1.23B');
    expect(shortValue(110000000)).toBe('110M');
    expect(shortValue(950000)).toBe('950K');
    expect(shortValue(12)).toBe('12');
  });
});
