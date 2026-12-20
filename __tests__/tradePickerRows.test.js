const { pickerCategories, pickerRows } = require('../Code/Trades/tradePickerRows');

const items = [
  { name: 'Harvester', type: 'Godly', value: 900 },
  { name: 'Cracked', type: 'Common', value: 1 },
  { name: 'Corrupt', type: 'Ancient', value: '2000' },
  { name: 'harvester', type: 'Godly', value: 1 },
  { name: 'Odd', type: 'Weird' },
  { type: 'Godly' },
];
const opts = { order: ['ancient', 'godly', 'common'] };

test('categories: all first, app order, unknown last', () => {
  expect(pickerCategories(items, opts)).toEqual(['all', 'ancient', 'godly', 'common', 'weird']);
  expect(pickerCategories()).toEqual(['all']);
});

test('rows: category, query, most valuable first, no duplicate names', () => {
  expect(pickerRows(items).map((r) => r.name)).toEqual(['Corrupt', 'Harvester', 'Cracked', 'Odd']);
  expect(pickerRows(items, { category: 'godly' }).map((r) => r.name)).toEqual(['Harvester']);
  expect(pickerRows(items, { query: 'rr' }).map((r) => r.name)).toEqual(['Corrupt']);
  expect(pickerRows(items, { query: 'x', match: (n) => n === 'Cracked' }).map((r) => r.name)).toEqual(['Cracked']);
  expect(pickerRows(items, { worthOf: (it) => (it.name === 'Odd' ? 1e9 : 0) })[0].name).toBe('Odd');
});
