import {
  MIN_TRADES, fairPct, askedInTrades, hardToFind, easyToFind, mostTraded, valueUpdate, fruitMarket,
} from '../Code/Analytics/marketData';

const A = {
  statusDistribution: { fair: 504, win: 264, lose: 253 },
  topWanted: [{ name: 'Kitsune', count: 352 }, { name: 'Rocket', count: 4 }],
  topOffered: [{ name: 'Venom', count: 1488 }, { name: 'Spin', count: 3 }],
  topTraded: [{ name: 'Venom', count: 1672 }, { name: 'Bomb', count: 9 }],
  demandSupplyRatios: [
    { name: '+1 Fruit Storage', demand: 169, supply: 35, total: 204 },
    { name: 'Tiny', demand: 9, supply: 0, total: 9 },
    { name: 'Common', demand: 10, supply: 40, total: 50 },
  ],
};

const DIFF = {
  meta: { generatedAt: '2026-11-26T01:36:33.457Z' },
  changed: [
    { name: 'West Dragon', value: { oldVal: '2940000000', newVal: '2880000000' }, permValue: { oldVal: '5760000000', newVal: '5640000000' } },
    { name: 'Lightning', value: { oldVal: '100', newVal: '150' } },
    { name: 'Dough', value: { oldVal: '500', newVal: '500' }, permValue: { oldVal: '1000', newVal: '1200' } },
    { name: 'Broken', value: { oldVal: 'x', newVal: '5' } },
  ],
};

test('fair share', () => {
  expect(fairPct(A.statusDistribution)).toBe(49);
  expect(fairPct({})).toBeNull();
});

test('trade lists drop fruits under MIN_TRADES and keep real counts', () => {
  expect(MIN_TRADES).toBe(20);
  expect(askedInTrades(A)).toEqual([{ name: 'Kitsune', image: undefined, type: undefined, count: 352 }]);
  expect(easyToFind(A).map((x) => x.name)).toEqual(['Venom']);
  expect(mostTraded(A).map((x) => x.name)).toEqual(['Venom']);
  expect(hardToFind(A)).toEqual([{ name: '+1 Fruit Storage', image: undefined, type: undefined, want: 169, offer: 35 }]);
});

test('value update: value first, perm when only perm moved, sorted, dated', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  const u = valueUpdate(DIFF, now);
  expect(u.days).toBe(1);
  expect(u.stale).toBe(false);
  expect(u.up.map((x) => [x.name, x.pct, x.perm])).toEqual([['Lightning', 50, false], ['Dough', 20, true]]);
  expect(u.down.map((x) => [x.name, x.pct])).toEqual([['West Dragon', -2]]);
  expect(valueUpdate(DIFF, Date.parse('2026-12-20T00:00:00Z')).stale).toBe(true);
  expect(valueUpdate(null).up).toEqual([]);
});

test('fruit market card', () => {
  const m = fruitMarket(A, DIFF, 'venom');
  expect(m).toEqual({ asked: 0, offered: 1488, traded: 1672, change: null });
  expect(fruitMarket(A, DIFF, 'Lightning').change.pct).toBe(50);
});
