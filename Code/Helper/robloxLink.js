/**
 * Sign in with Roblox, client side (2026-12-14).
 *
 * Roblox stopped returning profile descriptions, so the old "code in your
 * bio" check can't pass any more. The player now logs in on Roblox's own page:
 *   1. startRobloxLink() asks functions/robloxOAuth.js robloxStart for a
 *      one-time Roblox login URL and opens it in the browser.
 *   2. Roblox sends the browser to robloxCallback, which writes the verified
 *      name onto users/{uid} (clients can't: RTDB rules).
 *   3. When the app is back in front, readRobloxFields() re-reads the record.
 */
import { Linking, NativeModules, Platform } from 'react-native';
import { getAuth, getIdToken } from '@react-native-firebase/auth';
import { ref, get } from '@react-native-firebase/database';

const FUNCTIONS_URL = 'https://us-central1-fruiteblocks.cloudfunctions.net';
const TIMEOUT_MS = 20000;

// Our own trip to Roblox's login page: no app-open ad when the player comes
// back (same switch the purchase sheet and share sheet use). 30 minutes,
// the same as the server's login window.
const skipReturnAd = () => {
  try { require('../Ads/openApp').default.skipNextForeground(30 * 60 * 1000); } catch (_) { /* ads optional */ }
};

// In-app sign-in window (2026-12-15): iOS ASWebAuthenticationSession / Android
// Chrome Custom Tab (native module RobloxAuthTab, ios/RobloxAuthTab.swift,
// RobloxAuthTabModule.kt), so the player stays in the app and both share the
// browser's Roblox login. Builds without the module use the browser app.
const AuthTab = NativeModules.RobloxAuthTab;
const APP_SCHEME = 'bloxvalues';

/**
 * login: the page ends at bloxvalues://roblox-login. On iOS the sheet hands
 * that URL back here; on Android it arrives through Linking as before.
 * Link mode (Settings) has no return URL, so on iOS it keeps using Safari:
 * Settings re-reads the record when the app comes back to the front.
 */
async function openRobloxPage(url, { login }) {
  skipReturnAd();
  const useSheet = AuthTab && typeof AuthTab.open === 'function' && (login || Platform.OS === 'android');
  if (useSheet) {
    let back;
    let failed = false;
    try {
      // Rejects only when the window could not open (no Custom Tabs browser,
      // sheet refused): then fall back to the browser app below. A closed
      // sheet resolves empty (null/undefined), not an error.
      back = await AuthTab.open(url, APP_SCHEME);
    } catch (_) {
      failed = true;
    }
    if (!failed) {
      if (Platform.OS === 'ios') {
        if (typeof back === 'string') handleReturnUrl(back);
        else emit({ ok: false, error: 'cancelled' });
      }
      return;
    }
  }
  await Linking.openURL(url);
}

/** Opens Roblox's login page. Resolves { ok: true } or { ok: false, error }. */
export async function startRobloxLink() {
  const user = getAuth().currentUser;
  if (!user) return { ok: false, error: 'sign_in' };
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  try {
    const token = await getIdToken(user);
    const res = await fetch(`${FUNCTIONS_URL}/robloxStart`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: '{}',
      signal: ctrl ? ctrl.signal : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || typeof json.url !== 'string' || !json.url.startsWith('https://apis.roblox.com/')) {
      return { ok: false, error: json.error || 'generic' };
    }
    await openRobloxPage(json.url, { login: false });
    return { ok: true };
  } catch (_) {
    return { ok: false, error: 'generic' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** The three Roblox fields from the server copy of users/{uid}. */
export async function readRobloxFields(db, uid) {
  if (!db || !uid) return null;
  const [name, id, verified] = await Promise.all([
    get(ref(db, `users/${uid}/robloxUsername`)),
    get(ref(db, `users/${uid}/robloxUserId`)),
    get(ref(db, `users/${uid}/robloxUsernameVerified`)),
  ]);
  return {
    robloxUsername: name.exists() ? name.val() : '',
    robloxUserId: id.exists() ? id.val() : null,
    robloxUsernameVerified: verified.exists() ? verified.val() === true : false,
  };
}

// ── Sign in with Roblox (sign-in screen) ─────────────────────────────────
// robloxLoginStart gives a Roblox login URL plus a nonce only this app knows.
// After the Roblox login, robloxCallback sends the browser to
// bloxvalues://roblox-login?code=… ; we swap code + nonce for a Firebase
// custom token (robloxLoginRedeem) and sign in. The nonce is kept in MMKV so
// it survives Android killing the app while the player is in the browser.
let mmkv = null;
try {
  const { createMMKV } = require('react-native-mmkv');
  mmkv = createMMKV({ id: 'roblox-login' });
} catch (_) {}
const NONCE_KEY = 'nonce';
const NONCE_AT_KEY = 'nonceAt';
const NONCE_TTL_MS = 40 * 60 * 1000;
const RETURN_PREFIX = 'bloxvalues://roblox-login';

async function post(name, body) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  try {
    const res = await fetch(`${FUNCTIONS_URL}/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: ctrl ? ctrl.signal : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return res.ok ? json : { error: json.error || 'generic' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Opens Roblox's login for "Sign in with Roblox". Resolves { ok } / { ok: false, error }. */
export async function startRobloxSignIn() {
  try {
    const json = await post('robloxLoginStart');
    if (typeof json.url !== 'string' || !json.url.startsWith('https://apis.roblox.com/') || typeof json.nonce !== 'string') {
      return { ok: false, error: json.error || 'generic' };
    }
    mmkv?.set(NONCE_KEY, json.nonce);
    mmkv?.set(NONCE_AT_KEY, Date.now());
    // Not awaited: on iOS it resolves only when the sheet closes.
    openRobloxPage(json.url, { login: true }).catch(() => emit({ ok: false, error: 'generic' }));
    return { ok: true };
  } catch (_) {
    return { ok: false, error: 'generic' };
  }
}

let redeeming = false;
const listeners = new Set();
/** Hear when a Roblox sign-in finishes: fn({ ok, error }). Returns unsubscribe. */
export const onRobloxSignInResult = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (r) => listeners.forEach((fn) => { try { fn(r); } catch (_) {} });

// Busy while the code from the browser is being swapped for a sign-in (a few
// seconds): the sign-in button and the app-wide spinner show it.
const busyListeners = new Set();
/** isRobloxSignInBusy(): true while a Roblox sign-in is finishing. */
export const isRobloxSignInBusy = () => redeeming;
/** Hear busy on/off: fn(boolean). Returns unsubscribe. */
export const onRobloxSignInBusy = (fn) => { busyListeners.add(fn); return () => busyListeners.delete(fn); };
const setBusy = (b) => { redeeming = b; busyListeners.forEach((fn) => { try { fn(b); } catch (_) {} }); };

async function handleReturnUrl(url) {
  if (typeof url !== 'string' || !url.startsWith(RETURN_PREFIX) || redeeming) return;
  const m = /[?&]code=([A-Za-z0-9_-]+)/.exec(url);
  const nonce = mmkv?.getString(NONCE_KEY);
  const at = mmkv?.getNumber(NONCE_AT_KEY) || 0;
  if (!m || !nonce || Date.now() - at > NONCE_TTL_MS) { emit({ ok: false, error: 'expired' }); return; }
  setBusy(true);
  try {
    const json = await post('robloxLoginRedeem', { code: m[1], nonce });
    if (typeof json.token !== 'string') { emit({ ok: false, error: json.error || 'generic' }); return; }
    const { signInWithCustomToken } = require('@react-native-firebase/auth');
    await signInWithCustomToken(getAuth(), json.token);
    mmkv?.remove(NONCE_KEY);
    emit({ ok: true });
  } catch (_) {
    emit({ ok: false, error: 'generic' });
  } finally {
    setBusy(false);
  }
}

/** Call once at app start (App.js). Catches the link back from the browser. */
export function installRobloxSignInListener() {
  Linking.getInitialURL().then(handleReturnUrl).catch(() => {});
  const sub = Linking.addEventListener('url', ({ url }) => handleReturnUrl(url));
  return () => sub.remove();
}
