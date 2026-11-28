// Cost (2026-11-28): chat sender profiles come from ONE chat_profiles request
// (supabase/064) instead of four, lookups that land together share it, and
// the four direct reads stay as the fallback when the function is missing.

const mockStore = new Map();
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k) => mockStore.get(k),
    set: (k, v) => mockStore.set(k, v),
    remove: (k) => mockStore.delete(k),
  }),
}));
jest.mock('@react-native-firebase/database', () => ({
  ref: () => ({}),
  get: () => Promise.resolve({ exists: () => false, val: () => null }),
}));
jest.mock('../Code/Supabase/featureFlags', () => ({ SUPABASE_USERS_ENABLED: true }));
jest.mock('../Code/Helper/customBadges', () => ({
  normalizeWorn: (w) => ({ styles: w?.styles ?? null, custom: w?.custom ?? null }),
}));

const mockCalls = { rpc: [], direct: 0 };
let mockRpcFails = false;
const identity = (uid) => ({ uid, displayName: `name-${uid}`, avatar: null, lastGameWinAt: null });
jest.mock('../Code/Supabase/userBackend', () => {
  const direct = (fn) => (...a) => { mockCalls.direct += 1; return Promise.resolve(fn(...a)); };
  const batch = (fn) => (uids) => { mockCalls.direct += 1; return Promise.resolve(new Map(uids.map((u) => [u, fn(u)]))); };
  return {
    getChatProfilesBatch: (uids) => {
      mockCalls.rpc.push([...uids]);
      if (mockRpcFails) return Promise.resolve(null);
      return Promise.resolve(new Map(uids.map((u) => [u, {
        identity: identity(u),
        roles: u === 'mod' ? { uid: u, isModerator: true, badgeStyles: null, customBadges: null } : null,
        cosmetics: { uid: u, isPro: u === 'pro', topBadge: null, activeItems: {} },
        roblox: null,
      }])));
    },
    getIdentity: direct(identity),
    getRoles: direct(() => null),
    getRoblox: direct(() => null),
    getCosmetics: direct(() => null),
    getIdentityBatch: batch(identity),
    getRolesBatch: batch(() => null),
    getRobloxBatch: batch(() => null),
    getCosmeticsBatch: batch(() => null),
  };
});

const { getOrFetchProfile, warmProfileCache, getCachedProfile } = require('../Code/Helper/profileCache');
const db = {};

beforeEach(() => {
  mockStore.clear();
  mockCalls.rpc = [];
  mockCalls.direct = 0;
  mockRpcFails = false;
});

test('lookups that land together share one request; same uid is fetched once', async () => {
  const results = await Promise.all([
    getOrFetchProfile(db, 'a'), getOrFetchProfile(db, 'pro'), getOrFetchProfile(db, 'mod'), getOrFetchProfile(db, 'a'),
  ]);
  expect(mockCalls.rpc).toEqual([['a', 'pro', 'mod']]);
  expect(mockCalls.direct).toBe(0);
  expect(results[0].displayName).toBe('name-a');
  expect(results[1].isPro).toBe(true);
  expect(results[2].isModerator).toBe(true);
  expect(results[3]).toEqual(results[0]);
  // Cached afterwards: no new request.
  await getOrFetchProfile(db, 'pro');
  expect(mockCalls.rpc.length).toBe(1);
});

test('falls back to the four direct reads when chat_profiles is unavailable', async () => {
  mockRpcFails = true;
  const p = await getOrFetchProfile(db, 'b');
  expect(p.displayName).toBe('name-b');
  expect(mockCalls.direct).toBe(4);
});

test('warmProfileCache uses one request for the batch, or the 4 batched reads as fallback', async () => {
  await warmProfileCache(db, ['x', 'y', 'pro']);
  expect(mockCalls.rpc).toEqual([['x', 'y', 'pro']]);
  expect(mockCalls.direct).toBe(0);
  expect(getCachedProfile('pro').isPro).toBe(true);

  mockRpcFails = true;
  await warmProfileCache(db, ['z']);
  expect(mockCalls.direct).toBe(4);
  expect(getCachedProfile('z').displayName).toBe('name-z');
});
