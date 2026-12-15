import { buildFruitTiers, fruitScore } from '../Code/Helper/tierList';

const fruit = (name, value, demand = '0/10', type = 'Natural', extra = {}) => ({ name, id: name, value: String(value), demand, type, ...extra });

describe('buildFruitTiers (same rule as bloxfruitscalc.com/tier-list)', () => {
  test('score = value + demand x 500K into S/A/B/C/D/F', () => {
    const rows = [
      fruit('Dragon', 60_000_000), fruit('Kitsune', 14_000_000, '4/10'), fruit('Dough', 5_000_000),
      fruit('Light', 900_000, '1/10'), fruit('Spin', 100_000), fruit('Rocket', 5_000),
    ];
    expect(fruitScore(rows[1])).toBe(16_000_000);
    const { rows: out, count } = buildFruitTiers(rows);
    expect(count).toBe(6);
    expect(out.map((r) => r.items.map((x) => x.name))).toEqual([['Dragon'], ['Kitsune'], ['Dough'], ['Light'], ['Spin'], ['Rocket']]);
  });

  test('type filter and permValue fallback', () => {
    const rows = [fruit('Leopard', 0, '0/10', 'Beast', { permValue: '20000000' }), fruit('Magma', 2_000_000, '0/10', 'Logia')];
    const beast = buildFruitTiers(rows, 'Beast');
    expect(beast.count).toBe(1);
    expect(beast.rows[1].items[0].name).toBe('Leopard');
  });
});
