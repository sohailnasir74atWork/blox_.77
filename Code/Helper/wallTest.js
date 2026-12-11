// wallTest.js — Android first-open paywall test (2026-12-11, identical in all 3 apps).
//
// Why: the offer wall at the end of onboarding sells to ~0.5% of viewers,
// while offers shown inside a feature sell 3–9%, and 11–22% of players who
// leave the app do so before any screen is recorded. Half of new Android
// installs now skip the onboarding wall; their first offer is the in-feature
// ones that already exist (Calculator "rising?" chip, after-ad and
// after-trade-post bars, Remove Ads), which wait 24 h after install.
// Ops/features/app-update-recommendations-2026-12-11.md (F3).
//
// Group: decided once per install, when onboarding opens, and kept in MMKV.
// GA4 user property `wall_test` = 'wall' | 'no_wall' (Android only; iOS keeps
// the wall and gets no group). Compare day-7 return, uninstalls and Pro buys.
//
// Switch: https://blox-api.b-cdn.net/config/wall_test.json {"no_wall_pct": 0..100}
// (one file for all 3 apps). 0 stops the test for new installs without an app
// update. If the file cannot be read in 3 s, the default share is used.
import { Platform } from 'react-native';
import { getAnalytics, setUserProperty } from '@react-native-firebase/analytics';

export const WALL_TEST_URL = 'https://blox-api.b-cdn.net/config/wall_test.json';
export const DEFAULT_NO_WALL_PCT = 50;
const K_GROUP = 'wallTestGroup';
const FETCH_TIMEOUT_MS = 3000;

let storage = null;
try {
  const { createMMKV } = require('react-native-mmkv');
  storage = createMMKV();
} catch (_) {}

export const clampPct = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_NO_WALL_PCT;
  return Math.max(0, Math.min(100, n));
};

// roll is 0 ≤ roll < 100.
export const pickGroup = (pct, roll) => (roll < clampPct(pct) ? 'no_wall' : 'wall');

async function readPct() {
  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => ctrl?.abort(), FETCH_TIMEOUT_MS);
    const res = await fetch(`${WALL_TEST_URL}?b=${Math.floor(Date.now() / 300000)}`, { signal: ctrl?.signal });
    clearTimeout(timer);
    if (!res.ok) return DEFAULT_NO_WALL_PCT;
    const j = await res.json();
    return clampPct(j?.no_wall_pct);
  } catch (_) {
    return DEFAULT_NO_WALL_PCT;
  }
}

/**
 * 'wall' | 'no_wall' on Android, null on iOS. Never throws.
 * Call when onboarding opens; the answer is fixed for this install afterwards.
 */
export async function wallTestGroup() {
  if (Platform.OS !== 'android') return null;
  let group = storage?.getString(K_GROUP) || null;
  if (group !== 'wall' && group !== 'no_wall') {
    group = pickGroup(await readPct(), Math.random() * 100);
    try { storage?.set(K_GROUP, group); } catch (_) {}
  }
  try { setUserProperty(getAnalytics(), 'wall_test', group).catch(() => {}); } catch (_) {}
  return group;
}
