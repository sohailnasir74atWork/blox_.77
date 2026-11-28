// Trade activity per item (Blox) — the app must key fruits exactly like
// functions/tradeActivityLogic.js (n|name, p|name) and stay quiet below 3.
jest.mock('@react-native-firebase/firestore', () => ({
  getFirestore: jest.fn(() => ({})),
  doc: jest.fn(() => ({})),
  getDoc: jest.fn(),
}));
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: () => undefined, set: () => {} }) }));

const firestore = require('@react-native-firebase/firestore');
const {
  itemKey, describeActivity, loadTradeActivity, MIN_PLAYERS, __resetTradeActivityCache,
} = require('../Code/Helper/tradeActivity');
const server = require('../functions/tradeActivityLogic');

describe('itemKey', () => {
  it('matches the Cloud Function for normal and permanent fruits', () => {
    for (const [type, name] of [['n', 'Kitsune'], ['p', 'Kitsune'], ['n', '  T-Rex '], ['n', 'Adds'], ['n', '']]) {
      expect(itemKey(type, name)).toBe(server.itemKey(type, name));
    }
    expect(MIN_PLAYERS).toBe(server.MIN_PLAYERS);
  });
});

describe('describeActivity', () => {
  const data = { items: { 'n|kitsune': [120, 410, 0, 0], 'p|kitsune': [1, 1, 0, 0] } };
  it('shows the normal fruit and hides a quiet permanent one', () => {
    expect(describeActivity(data, 'n', 'Kitsune')).toEqual({ offered: 120, wanted: 410, lean: 'wanted', trendPct: null });
    expect(describeActivity(data, 'p', 'Kitsune')).toBeNull();
  });
});

describe('loadTradeActivity', () => {
  beforeEach(() => { __resetTradeActivityCache(); firestore.getDoc.mockReset(); });
  it('never throws when the document is missing or the read fails', async () => {
    firestore.getDoc.mockResolvedValueOnce({ exists: () => false });
    await expect(loadTradeActivity()).resolves.toBeNull();
    firestore.getDoc.mockRejectedValueOnce(new Error('offline'));
    await expect(loadTradeActivity()).resolves.toBeNull();
  });
});
