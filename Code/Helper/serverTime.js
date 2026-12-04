/**
 * serverTime.js — Tamper-proof server time utility
 *
 * Problem: Firebase `.info/serverTimeOffset` becomes inaccurate when users
 * change their device clock after the SDK connects. This lets them cheat
 * daily rewards, ad cooldowns, and streak systems.
 *
 * Solution: Write `serverTimestamp()` to RTDB and read it back. The server
 * generates the timestamp, so it's immune to device clock manipulation.
 */

import { ref, set, get, serverTimestamp } from '@react-native-firebase/database';

// Cached offset (serverTime − Date.now()) from the last probe
let _probeOffset = 0;
let _lastProbeAt = 0;
let _monoAtProbe = null;
const MONO_REUSE_MS = 30 * 60 * 1000;
const CLOCK_JUMP_MS = 60 * 1000;
const monoNow = () => {
  try {
    const p = global.performance;
    return p && typeof p.now === 'function' ? p.now() : null;
  } catch (_) { return null; }
};

/**
 * Get authoritative server time via a write-then-read probe.
 * Always returns real server time regardless of device clock.
 *
 * @param {object} db  - Firebase RTDB instance
 * @param {string} uid - User ID (writes to _serverTime/{uid}; legacy fallback users/{uid}/_st)
 * @param {boolean} [forceProbe=false] - Skip the 30-second cache
 * @returns {Promise<Date>}
 */
export const getServerTime = async (db, uid, forceProbe = false) => {
  if (!db) return new Date();

  // Reuse the last probe while it is provably still right (2026-12-03, was a
  // flat 30 s): count elapsed time on the monotonic clock, which the user
  // cannot change. If the wall clock moved differently from it (clock changed,
  // or the phone slept), or 30 min passed, probe again. This keeps the
  // anti-cheat guarantee while quick app switches no longer cost an RTDB
  // write + read each (each probe kept/opened a billed RTDB connection).
  const now = Date.now();
  if (!forceProbe && _lastProbeAt) {
    const mono = monoNow();
    if (mono !== null && _monoAtProbe !== null) {
      const monoElapsed = mono - _monoAtProbe;
      const wallElapsed = now - _lastProbeAt;
      if (monoElapsed >= 0 && monoElapsed < MONO_REUSE_MS && Math.abs(wallElapsed - monoElapsed) < CLOCK_JUMP_MS) {
        return new Date(_lastProbeAt + _probeOffset + monoElapsed);
      }
    } else if ((now - _lastProbeAt) < 30000) {
      return new Date(now + _probeOffset);
    }
  }

  // Probe: write serverTimestamp(), read back the server-generated value.
  //
  // 2026-09: the probe lives at `_serverTime/{uid}` instead of
  // `users/{uid}/_st`. Every write under /users/{uid} fires the
  // mirrorUsersToSupabase Cloud Function (512 MB) for nothing — this probe
  // alone was ~80% of all its invocations. If the new path is rejected
  // (rules not deployed yet on some environment) we fall back to the legacy
  // path so behaviour is identical to older builds.
  if (uid) {
    const probeOnce = async (path) => {
      const probeRef = ref(db, path);
      await set(probeRef, serverTimestamp());
      const snap = await get(probeRef);
      const ts = snap.val();
      if (ts && typeof ts === 'number') {
        _probeOffset = ts - Date.now();
        _lastProbeAt = Date.now();
        _monoAtProbe = monoNow();
        return new Date(ts);
      }
      return null;
    };
    try {
      const d = await probeOnce(`_serverTime/${uid}`);
      if (d) return d;
    } catch (e) {
      try {
        const d = await probeOnce(`users/${uid}/_st`);
        if (d) return d;
      } catch (e2) {
        console.warn('[serverTime] probe failed:', e2?.message || e?.message);
      }
    }
  }

  // Fallback: .info/serverTimeOffset (less reliable after clock change)
  try {
    const snap = await get(ref(db, '.info/serverTimeOffset'));
    const offset = snap.val() || 0;
    // Better than nothing for the sync helpers when no probe has worked
    // (signed out); a real probe still wins once one succeeds.
    if (!_lastProbeAt) _probeOffset = offset;
    return new Date(Date.now() + offset);
  } catch {}

  return new Date();
};

/**
 * Instant server-time estimate using the cached probe offset.
 * Use for UI display (countdowns). NOT for anti-cheat validation.
 */
export const getServerTimeQuick = () => new Date(Date.now() + _probeOffset);

/** Sync ms-epoch server-time estimate (cached offset). See getServerTimeQuick. */
export const serverNowMs = () => Date.now() + _probeOffset;

/** True once at least one successful probe has populated the offset. */
export const isServerTimeWarm = () => _lastProbeAt > 0;

/**
 * Warm the cached offset with a real probe. Call once early (app start /
 * sign-in / foreground) so the synchronous getServerTimeQuick()/serverNowMs()
 * helpers are accurate for sync call sites (ban countdowns) that can't await.
 * Best-effort — swallows errors. Ported from adoptme-jan7.
 */
export const warmServerTime = async (db, uid) => {
  try {
    await getServerTime(db, uid, true);
  } catch {}
};

/** Format a Date as "YYYY-MM-DD" in UTC */
export const formatServerDate = (d) =>
  `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
