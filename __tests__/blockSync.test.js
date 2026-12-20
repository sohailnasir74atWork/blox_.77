jest.mock('@react-native-firebase/database', () => ({
  ref: jest.fn((db, path) => ({ path })),
  update: jest.fn(() => Promise.resolve()),
}));

const { ref, update } = require('@react-native-firebase/database');
const { reconcileBlocks, syncBlocksOnLogin, setServerBlock } = require('../Code/ChatScreen/PrivateChat/blockSync');

const sorted = (a) => [...a].sort();

describe('reconcileBlocks', () => {
  test('fresh install (phone empty, first sync) restores from server', () => {
    const r = reconcileBlocks({ uid: 'me', syncedUid: null, local: [], server: { a: true, b: true } });
    expect(sorted(r.list)).toEqual(['a', 'b']);
    expect(r.add).toEqual([]);
    expect(r.remove).toEqual([]);
  });

  test('first sync with a phone list: phone wins, server healed both ways', () => {
    const r = reconcileBlocks({ uid: 'me', syncedUid: null, local: ['a', 'c'], server: { a: true, b: true } });
    expect(sorted(r.list)).toEqual(['a', 'c']);
    expect(r.add).toEqual(['c']);      // blocked from group chat, never sent
    expect(r.remove).toEqual(['b']);   // unblocked from the list, never sent
  });

  test('later sign-ins: union, never removes', () => {
    const r = reconcileBlocks({ uid: 'me', syncedUid: 'me', local: ['a'], server: { a: true, b: true } });
    expect(sorted(r.list)).toEqual(['a', 'b']);
    expect(r.remove).toEqual([]);
    const r2 = reconcileBlocks({ uid: 'me', syncedUid: 'me', local: ['a', 'x'], server: { a: true } });
    expect(r2.add).toEqual(['x']);
  });

  test('account switch on the same phone takes the new account list only', () => {
    const r = reconcileBlocks({ uid: 'B', syncedUid: 'A', local: ['a1'], server: { b1: true } });
    expect(r.list).toEqual(['b1']);
    expect(r.add).toEqual([]);
    expect(r.remove).toEqual([]);
  });

  test('ignores junk values', () => {
    const r = reconcileBlocks({ uid: 'me', syncedUid: null, local: null, server: { a: true, b: false, c: null } });
    expect(r.list).toEqual(['a']);
  });
});

describe('syncBlocksOnLogin', () => {
  beforeEach(() => { update.mockClear(); ref.mockClear(); });

  test('writes one patch and marks the user synced', async () => {
    const updateLocalState = jest.fn();
    await syncBlocksOnLogin({ db: {}, uid: 'me', serverMap: { b: true }, localList: ['a'], syncedUid: null, updateLocalState });
    expect(update).toHaveBeenCalledTimes(1);
    expect(ref).toHaveBeenCalledWith({}, 'users/me/blocked_users');
    expect(update.mock.calls[0][1]).toEqual({ a: true, b: null });
    expect(updateLocalState).toHaveBeenCalledWith('blocksSyncedUid', 'me');
  });

  test('no writes when already in step', async () => {
    const updateLocalState = jest.fn();
    await syncBlocksOnLogin({ db: {}, uid: 'me', serverMap: { a: true }, localList: ['a'], syncedUid: 'me', updateLocalState });
    expect(update).not.toHaveBeenCalled();
    expect(updateLocalState).not.toHaveBeenCalled();
  });
});

describe('setServerBlock', () => {
  beforeEach(() => update.mockClear());
  test('block and unblock', async () => {
    await setServerBlock({}, 'me', 'x', true);
    await setServerBlock({}, 'me', 'x', false);
    expect(update.mock.calls.map((c) => c[1])).toEqual([{ x: true }, { x: null }]);
  });
  test('skips self and missing ids', async () => {
    await setServerBlock({}, 'me', 'me', true);
    await setServerBlock({}, null, 'x', true);
    expect(update).not.toHaveBeenCalled();
  });
});
