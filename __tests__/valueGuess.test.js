import {
  fruitPool, pickMystery, compareGuess, emojiRow, shareText, dayKey, addDays, puzzleNumber,
  nextStreak, canSaveStreak, saveStreak, starsFor, demandOf,
} from '../Code/ValueGuess/valueGuessLogic';

const CAT = [
  { id: '1', name: 'West Dragon', rarity: 'Mythical', type: 'Beast', value: '2880000000', demand: '9/10' },
  { id: '2', name: 'Kitsune', rarity: 'Mythical', type: 'Beast', value: '480000000', demand: '10/10' },
  { id: '3', name: 'Light', rarity: 'Legendary', type: 'Logia', value: '1100000', demand: '5/10' },
  { id: '4', name: 'Rocket', rarity: 'Common', type: 'Natural', value: '5000', demand: '1/10' },
  { id: '5', name: 'Hellfire Gas', rarity: 'Limited', type: 'Limited', value: '100', demand: '' },
  { id: '6', name: 'Zero', rarity: 'Rare', type: 'Natural', value: '0', demand: '2/10' },
];

describe('fruitPool', () => {
  it('keeps tradeable fruits only, sorted', () => {
    expect(fruitPool(CAT).map((f) => f.name)).toEqual(['Kitsune', 'Light', 'Rocket', 'West Dragon']);
  });
  it('accepts an id → item map', () => {
    expect(fruitPool({ a: CAT[0], b: CAT[3] }).length).toBe(2);
  });
  it('reads demand', () => expect(demandOf(CAT[0])).toBe(9));
});

describe('daily pick', () => {
  const pool = fruitPool(CAT);
  it('is the same for the same day', () => expect(pickMystery(pool, '2026-12-01')).toBe(pickMystery(pool, '2026-12-01')));
  it('numbers puzzles from the start day', () => {
    expect(puzzleNumber('2026-11-27')).toBe(1);
    expect(puzzleNumber('2026-12-01')).toBe(5);
  });
  it('uses UTC days', () => {
    expect(dayKey(Date.parse('2026-12-01T23:30:00Z'))).toBe('2026-12-01');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
  });
});

describe('compareGuess', () => {
  const pool = fruitPool(CAT);
  const by = (n) => pool.find((f) => f.name === n);
  it('all green when right', () => {
    const r = compareGuess(by('Kitsune'), by('Kitsune'));
    expect(r.correct).toBe(true);
    expect(emojiRow(r)).toBe('🟩🟩🟩🟩');
  });
  it('points up when the mystery is worth more', () => {
    const r = compareGuess(by('Light'), by('Kitsune'));
    expect(r.rarity).toEqual({ state: 'near', dir: 'up' });
    expect(r.type.state).toBe('no');
    expect(r.value.dir).toBe('up');
    expect(r.demand).toEqual({ state: 'no', dir: 'up' });
  });
  it('same rarity and type are green', () => {
    const r = compareGuess(by('West Dragon'), by('Kitsune'));
    expect(r.rarity.state).toBe('ok');
    expect(r.type.state).toBe('ok');
    expect(r.value.dir).toBe('down');
    expect(r.demand.state).toBe('near');
  });
});

describe('share text', () => {
  it('has no fruit names', () => {
    const pool = fruitPool(CAT);
    const rows = [compareGuess(pool[1], pool[0]), compareGuess(pool[0], pool[0])];
    const txt = shareText({ number: 4, rows, won: true, maxTries: 6 });
    expect(txt).toContain('Value Guess #4 2/6');
    expect(txt).not.toMatch(/Kitsune|Light/);
  });
});

describe('streak', () => {
  it('counts consecutive days and resets after a gap', () => {
    let s = nextStreak(null, '2026-12-01');
    s = nextStreak(s, '2026-12-02');
    expect(s.count).toBe(2);
    s = nextStreak(s, '2026-12-05');
    expect(s.count).toBe(1);
    expect(s.best).toBe(2);
  });
  it('can be saved once after missing exactly one day', () => {
    const s = { lastDay: '2026-12-01', count: 4, best: 4 };
    expect(canSaveStreak(s, '2026-12-03')).toBe(true);
    expect(canSaveStreak(s, '2026-12-04')).toBe(false);
    const saved = saveStreak(s, '2026-12-03');
    expect(nextStreak(saved, '2026-12-03').count).toBe(5);
    expect(canSaveStreak(saved, '2026-12-03')).toBe(false);
  });
  it('pays a chest every 7th day', () => {
    expect(starsFor({ won: true, tries: 2, streakCount: 7 })).toEqual({ base: 5, chest: 10, total: 15 });
    expect(starsFor({ won: false, tries: 6, streakCount: 3 }).total).toBe(1);
  });
});
