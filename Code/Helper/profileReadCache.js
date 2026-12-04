// Short-lived memory for profile-drawer reads (2026-12-03, Firebase cost cut).
//
// Opening a player's profile made ~10 separate RTDB reads and 8–10 Firestore
// reads, every time — players often open the same profiles again within
// minutes (chat, trades). Each read is remembered per player for a short time;
// any write the viewer makes about that player (follow, review, staff action)
// clears that player's entries, so what they just did shows at once.
import { ref, get } from '@react-native-firebase/database';
import { getDoc, doc, getCountFromServer } from '@react-native-firebase/firestore';

export const PROFILE_TTL_MS = 10 * 60 * 1000;
export const COUNT_TTL_MS = 2 * 60 * 1000;
const MAX_ENTRIES = 600;

const cache = new Map(); // key -> { at, value | promise }

const remember = (key, ttl, load) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.p;
  const p = load().catch((e) => { cache.delete(key); throw e; });
  cache.set(key, { at: Date.now(), p });
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
  return p;
};

// RTDB get with memory. `path` like `users/<uid>/OS`.
export const memoGet = (db, path, ttl = PROFILE_TTL_MS) =>
  remember(`rtdb:${path}`, ttl, () => get(ref(db, path)));

// Firestore single document with memory.
export const memoDoc = (fs, col, id, ttl = PROFILE_TTL_MS) =>
  remember(`doc:${col}/${id}`, ttl, () => getDoc(doc(fs, col, id)));

// Firestore count with memory (shorter: counts move when people follow).
export const memoCount = (key, q, ttl = COUNT_TTL_MS) =>
  remember(`count:${key}`, ttl, () => getCountFromServer(q));

// Forget everything about one player (after the viewer changed something).
export const invalidateProfile = (uid) => {
  if (!uid) return;
  for (const k of [...cache.keys()]) if (k.includes(uid)) cache.delete(k);
};

export const clearProfileCache = () => cache.clear();
