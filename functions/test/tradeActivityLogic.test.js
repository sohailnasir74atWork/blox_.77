// node --test functions/test/tradeActivityLogic.test.js — pure day/week counting.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../tradeActivityLogic');

const NOW = Date.UTC(2026, 10, 29, 0, 20);
const DAY = L.DAY_MS;
const ad = (userId, has = [], wants = []) => ({
  userId,
  hasItems: has.map(([name, type]) => ({ name, type })),
  wantsItems: wants.map(([name, type]) => ({ name, type })),
});
const daysAgo = (n) => L.dayKey(L.dayStart(NOW) - n * DAY);

test('itemKey keeps normal and permanent apart and skips placeholders', () => {
  assert.equal(L.itemKey('n', ' Kitsune '), 'n|kitsune');
  assert.notEqual(L.itemKey('n', 'Kitsune'), L.itemKey('p', 'Kitsune'));
  assert.equal(L.itemKey('n', 'Adds'), null);
  assert.equal(L.itemKey('n', ''), null);
});

test('aggregateDay counts each player once per item and side within a day', () => {
  const d = L.aggregateDay([
    ad('u1', [['Kitsune', 'n'], ['Kitsune', 'n']]),
    ad('u1', [['Kitsune', 'n']], [['Dough', 'p']]),
    ad('u2', [], [['Kitsune', 'n']]),
    ad('Anonymous', [['Kitsune', 'n']]),
  ]);
  assert.deepEqual(d.items['n|kitsune'], [1, 1]);
  assert.deepEqual(d.items['p|dough'], [0, 1]);
  assert.equal(d.ads, 3);
  assert.equal(d.players, 2);
});

test('combineDays sums the last 7 finished days and drops quiet items', () => {
  const days = {};
  for (let i = 1; i <= 7; i++) days[daysAgo(i)] = { ads: 10, items: { 'n|kitsune': [2, 3], 'n|rocket': [0, 0] } };
  days[daysAgo(0)] = { ads: 99, items: { 'n|kitsune': [50, 50] } }; // today: not finished, ignored
  const c = L.combineDays(days, NOW);
  assert.deepEqual(c.items['n|kitsune'], [14, 21, 0, 0]);
  assert.equal(c.items['n|rocket'], undefined);
  assert.equal(c.ads, 70);
  assert.equal(c.daysCounted, 7);
  assert.equal(c.unit, 'ads');
});

test('previous week only when all 7 of its days exist (no fake trend from a half week)', () => {
  const days = {};
  for (let i = 1; i <= 7; i++) days[daysAgo(i)] = { ads: 1, items: { 'n|kitsune': [1, 1] } };
  for (let i = 8; i <= 13; i++) days[daysAgo(i)] = { ads: 1, items: { 'n|kitsune': [5, 5] } };
  assert.deepEqual(L.combineDays(days, NOW).items['n|kitsune'], [7, 7, 0, 0]);
  days[daysAgo(14)] = { ads: 1, items: { 'n|kitsune': [5, 5] } };
  assert.deepEqual(L.combineDays(days, NOW).items['n|kitsune'], [7, 7, 35, 35]);
});
