/**
 * blockSync.js — keep the phone's block list and the server copy in step
 * (2026-12-20, bugs LOG 2026-12-03 "blocked users come back").
 *
 * Before: the block list lived only in MMKV (`bannedUsers`). Blocks made from
 * group chat or the feed report, and unblocks from the Blocked users screen,
 * never reached RTDB /users/{uid}/blocked_users, and nothing ever read RTDB
 * back. A reinstall / new phone / cleared data emptied the list, and the server
 * (which now refuses DMs from blocked senders, supabase/067) did not know.
 *
 * Now: every block/unblock writes RTDB too (one tiny write), and at sign-in the
 * list is reconciled with `blocked_users` from the user record the app already
 * loads (getUserRecordWithoutShop) — no extra read.
 */
import { ref, update } from '@react-native-firebase/database';

const asList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x) : []);
const serverList = (map) =>
  map && typeof map === 'object'
    ? Object.keys(map).filter((k) => map[k] === true || (map[k] && typeof map[k] === 'object'))
    : [];

/**
 * Pure: decide the phone's list and what to write to the server.
 *  - account switch on this phone      → server list, no writes
 *  - first sync for this user, phone empty → restore from server
 *  - first sync, phone has a list      → phone wins (it holds unblocks the
 *                                         server never heard of): add + remove
 *  - later sign-ins                    → union; push phone-only entries
 *                                         (a block write that failed). Removal
 *                                         only ever happens by an explicit unblock.
 */
export function reconcileBlocks({ uid, syncedUid, local, server }) {
  const phone = asList(local);
  const srv = serverList(server);
  const srvSet = new Set(srv);
  const phoneSet = new Set(phone);

  if (syncedUid && syncedUid !== uid) return { list: srv, add: [], remove: [] };
  if (!syncedUid) {
    if (phone.length === 0) return { list: srv, add: [], remove: [] };
    return {
      list: phone,
      add: phone.filter((id) => !srvSet.has(id)),
      remove: srv.filter((id) => !phoneSet.has(id)),
    };
  }
  const add = phone.filter((id) => !srvSet.has(id));
  return { list: [...srv, ...add], add, remove: [] };
}

const sameList = (a, b) => {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
};

/** Sign-in: reconcile and apply. Never throws. */
export async function syncBlocksOnLogin({ db, uid, serverMap, localList, syncedUid, updateLocalState }) {
  try {
    if (!db || !uid || typeof updateLocalState !== 'function') return;
    const { list, add, remove } = reconcileBlocks({ uid, syncedUid, local: localList, server: serverMap });
    if (!sameList(list, asList(localList))) updateLocalState('bannedUsers', list);
    if (add.length || remove.length) {
      const patch = {};
      add.forEach((id) => { patch[id] = true; });
      remove.forEach((id) => { patch[id] = null; });
      await update(ref(db, `users/${uid}/blocked_users`), patch);
    }
    if (syncedUid !== uid) updateLocalState('blocksSyncedUid', uid);
  } catch (e) {
    console.warn('[blockSync] login sync failed:', e?.message || e);
  }
}

/** One block/unblock → server copy. Never throws. */
export async function setServerBlock(db, myUid, otherUid, blocked) {
  try {
    if (!db || !myUid || !otherUid || myUid === otherUid) return;
    await update(ref(db, `users/${myUid}/blocked_users`), { [otherUid]: blocked ? true : null });
  } catch (e) {
    console.warn('[blockSync] server write failed:', e?.message || e);
  }
}
