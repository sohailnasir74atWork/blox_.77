import * as core from '../Code/Helper/searchCore';

const names = ['West Dragon', 'East Dragon', 'Ice', 'Icebreaker', 'Kitsune', 'Leopard', 'T-Rex',
  'Dragon Token', 'Gravity', 'Buddha', 'Venom', 'Spirit', 'Phoenix', 'Shadow', 'Lightning', 'Control'];

const es = {lang: 'es', n: {
  'west dragon': ['Dragón del oeste'], 'east dragon': ['Dragón del este'], ice: ['Hielo'],
  gravity: ['Gravedad'], buddha: ['Buda'], shadow: ['Sombra'],
}, w: {}};
const ru = {lang: 'ru', n: {}, w: {dragon: ['дракон'], west: ['западный'], ice: ['лед'], kitsune: ['кицунэ']}};
const ar = {lang: 'ar', n: {}, w: {dragon: ['تنين'], ice: ['ثلج'], leopard: ['فهد']}};

const found = q => names.filter(n => core.matchesItemName(n, q, true));

beforeEach(() => core.setAliasLists([es, ru, ar]));

test('accents, case, spaces and hyphens do not matter', () => {
  core.setAliasLists([]);
  expect(found('T REX')).toEqual(['T-Rex']);
  expect(found('trex')).toEqual(['T-Rex']);
  expect(found('phœnix')).toEqual(['Phoenix']);
  expect(found(' KITSUNE ')).toEqual(['Kitsune']);
});

test('all words in any order', () => {
  expect(found('token dragon')).toEqual(['Dragon Token']);
  expect(found('dragon west')).toEqual(['West Dragon']);
});

test('official Spanish names, with or without accents and filler words', () => {
  expect(found('dragón')).toEqual(['West Dragon', 'East Dragon', 'Dragon Token']);
  expect(found('dragon oeste')).toEqual(['West Dragon']);
  expect(found('dragón del oeste')).toEqual(['West Dragon']);
  expect(found('hielo')).toEqual(['Ice']);
  expect(found('gravedad')).toEqual(['Gravity']);
  expect(found('buda')).toEqual(['Buddha']);
  expect(found('sombra')).toEqual(['Shadow']);
});

test('Russian and Arabic word lists', () => {
  expect(found('западный дракон')).toEqual(['West Dragon']);
  expect(found('дракон')).toEqual(['West Dragon', 'East Dragon', 'Dragon Token']);
  expect(found('кицунэ')).toEqual(['Kitsune']);
  expect(found('лёд')).toEqual(['Ice']); // ё typed or not
  expect(found('تنين')).toHaveLength(3);
  expect(found('فهد')).toEqual(['Leopard']);
});

test('aliases do not leak into unrelated items', () => {
  expect(found('лед')).not.toContain('Icebreaker');
  expect(found('hielo')).not.toContain('Icebreaker');
  expect(found('западный дракон')).not.toContain('East Dragon');
});

test('did you mean: typos of English names', () => {
  expect(core.suggestNames('kitsue', names)[0]).toBe('Kitsune');
  expect(core.suggestNames('leopord', names)[0]).toBe('Leopard');
  expect(core.suggestNames('lightening', names)[0]).toBe('Lightning');
  expect(core.suggestNames('pheonix', names)[0]).toBe('Phoenix');
  expect(core.suggestNames('zz', names)).toEqual([]);
});

test('a local name becomes the English name for the trade index', () => {
  expect(core.resolveAlias('Dragón del oeste', names)).toBe('West Dragon');
  expect(core.resolveAlias('west dragon', names)).toBe('West Dragon');
  expect(core.resolveAlias('dragon', names)).toBe(null);
  // the trade screen passes lowercase catalogue names; the result is that name
  expect(core.resolveAlias('hielo', ['ice', 'icebreaker'])).toBe('ice');
});

test('only safe terms may be sent to analytics', () => {
  expect(core.safeTerm('  Dragón  Sombra ')).toBe('dragon sombra');
  expect(core.safeTerm('a')).toBe(null);
  expect(core.safeTerm('my number 0300')).toBe(null);
  expect(core.safeTerm('me@mail')).toBe(null);
  expect(core.safeTerm('add me on discord')).toBe(null);
  expect(core.safeTerm('x'.repeat(31))).toBe(null);
});

test('Arabic letter variants and hiragana fold', () => {
  core.setAliasLists([{lang: 'ar', n: {}, w: {lightning: ['صاعقة']}}, {lang: 'ja', n: {}, w: {dragon: ['ドラゴン']}}]);
  const n2 = ['Lightning', 'West Dragon'];
  expect(n2.filter(n => core.matchesItemName(n, 'صاعقه'))).toEqual(['Lightning']); // ة typed as ه
  expect(n2.filter(n => core.matchesItemName(n, 'どらごん'))).toEqual(['West Dragon']); // hiragana
});

test('Vietnamese tones, Persian letters and one-character CJK words', () => {
  core.setAliasLists([
    {lang: 'vi', n: {}, w: {dragon: ['rồng'], control: ['điều khiển']}},
    {lang: 'fa', n: {}, w: {ice: ['یخ']}},
    {lang: 'zh', n: {}, w: {dragon: ['龍', '龙']}},
  ]);
  const n2 = ['East Dragon', 'Ice', 'Control'];
  const f = q => n2.filter(n => core.matchesItemName(n, q));
  expect(f('rong')).toEqual(['East Dragon']); // typed without tone marks
  expect(f('dieu khien')).toEqual(['Control']); // đ typed as d
  expect(f('يخ')).toEqual(['Ice']); // Arabic ي for Persian ی
  expect(f('龍')).toEqual(['East Dragon']);
  expect(f('龙')).toEqual(['East Dragon']);
});

test('a keystroke over 3,500 names stays fast', () => {
  const big = [];
  for (let i = 0; i < 3500; i++) big.push(`${names[i % names.length]} ${i}`);
  big.forEach(n => core.matchesItemName(n, 'warm')); // build entries once
  const t0 = Date.now();
  for (let k = 0; k < 10; k++) big.filter(n => core.matchesItemName(n, `drag${k}`));
  expect((Date.now() - t0) / 10).toBeLessThan(25);
});

describe('telemetry', () => {
  jest.useFakeTimers();
  const events = [];
  jest.doMock('../Code/Helper/growthAnalytics', () => ({trackGrowthEvent: (e, p) => events.push([e, p])}));
  const tele = require('../Code/Helper/searchTelemetry');

  beforeEach(() => { events.length = 0; });

  test('typing collapses to one miss after the pause, then a chip pick names the typed term', () => {
    tele.reportSearchResults('values', 'drago', 0);
    tele.reportSearchResults('values', 'dragonn', 0);
    jest.advanceTimersByTime(2600);
    expect(events).toEqual([['search_miss', expect.objectContaining({term: 'dragonn', screen: 'values', lang: 'en', script: 'latin', device_lang: expect.any(String)})]]);
    tele.reportSearchPick('values', 'West Dragon', 'dragonn', 'suggestion');
    expect(events[1]).toEqual(['search_pick', expect.objectContaining({term: 'dragonn', item: 'West Dragon', via: 'suggestion', screen: 'values', lang: 'en', script: 'latin'})]);
  });

  test('found straight away through a local name: the alias is confirmed', () => {
    tele.reportSearchPick('calculator', 'Kitsune', 'кицунэ');
    // A real selection from results is also counted as search_result_select (added 2026-12-20).
    expect(events).toEqual([
      ['search_pick', expect.objectContaining({term: 'кицунэ', item: 'Kitsune', via: 'words', screen: 'calculator', lang: 'en'})],
      ['search_result_select', {screen: 'calculator'}],
    ]);
  });

  test('results found: only a search_hit, without the term; unsafe term: nothing sent', () => {
    tele.reportSearchResults('values', 'dragon', 5);
    tele.reportSearchResults('calculator', 'call 0300 1234', 0);
    jest.advanceTimersByTime(2600);
    expect(events).toEqual([['search_hit', expect.objectContaining({screen: 'values', script: 'latin'})]]);
    expect(events[0][1].term).toBeUndefined();
  });
});

describe('search v2: auto-correct and remote switches', () => {
  const item = require('../Code/Helper/itemSearch');
  test('auto-correct only when nothing matches; all-tabs fallback on by default', () => {
    core.setAliasLists([]);
    expect(item.correctQuery('qqqqqq', ['Harvester']).to).toBe(null);
    expect(item.correctQuery('harvester', ['Harvester']).to).toBe(null);
    expect(item.correctQuery('harvesterr', ['Harvester']).to).toBe('Harvester');
    expect(item.tabFallbackOn()).toBe(true);
  });
  test('a pick from auto-corrected results is sent as via auto', () => {
    jest.useFakeTimers();
    const events = [];
    jest.resetModules();
    jest.doMock('../Code/Helper/growthAnalytics', () => ({trackGrowthEvent: (e, p) => events.push([e, p])}));
    const tele = require('../Code/Helper/searchTelemetry');
    tele.reportSearchResults('calculator', 'harvesterr', 1, 'Harvester');
    tele.reportSearchPick('calculator', 'Harvester', 'harvesterr');
    expect(events.find(e => e[0] === 'search_pick')).toEqual(['search_pick', expect.objectContaining({term: 'harvesterr', item: 'Harvester', via: 'auto', screen: 'calculator', lang: 'en'})]);
  });
});
