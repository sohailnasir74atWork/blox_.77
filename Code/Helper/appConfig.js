// App launch settings from the CDN instead of the Realtime Database (2026-12-03).
//
// Why: each launch used to open an RTDB connection just to read a handful of
// tiny settings, and RTDB bills every connection's protocol overhead (~118K
// connects/day, most of the $65/mo RTDB bill). A Cloud Function
// (functions/publishAppConfig.js) re-publishes these values to Bunny every
// time one of them changes in RTDB, so editing them in the Firebase console
// works exactly as before — the app just reads one cached file.
//
// Freshness: the URL carries a 5-minute bucket (?b=…), so a change reaches
// every phone within ~5 minutes without purging the CDN. The app re-reads on
// launch and when it returns to the foreground (at most once per bucket).
//
// Fallback (no loss of function): if the file cannot be fetched and nothing is
// cached yet, readSetting() reads that one value from RTDB like before.
//
// Never put secrets in that file: it is public. The Translate key (`api`) is
// read from RTDB (see readPrivateSetting, cached 24 h).
import { AppState } from 'react-native';
import { getApp, getApps } from '@react-native-firebase/app';
import { getDatabase, ref, get } from '@react-native-firebase/database';

export const APP_CONFIG_URL = 'https://blox-api.b-cdn.net/config/app.json';
const BUCKET_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const K_CONFIG = 'appConfigV1';
const PRIVATE_TTL_MS = 24 * 60 * 60 * 1000;

let storage = null;
try {
  const { createMMKV } = require('react-native-mmkv');
  storage = createMMKV();
} catch (_) {}

const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch (_) { return null; } };

let config = parse(storage?.getString(K_CONFIG));
let lastFetchAt = 0;
let inflight = null;
const listeners = new Set();

export const getAppConfig = () => config;

// Called with the new config whenever a fresh copy arrives. Returns unsubscribe.
export const onAppConfig = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const fetchWithTimeout = (url) => {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
  return fetch(url, ctrl ? { signal: ctrl.signal } : undefined).finally(() => t && clearTimeout(t));
};

// Re-read the file at most once per 5-minute bucket (force = pull-to-refresh).
export function refreshAppConfig({ force = false } = {}) {
  if (!force && config && Date.now() - lastFetchAt < BUCKET_MS) return Promise.resolve(config);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const bucket = Math.floor(Date.now() / BUCKET_MS);
      const res = await fetchWithTimeout(`${APP_CONFIG_URL}?b=${bucket}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const next = await res.json();
      if (next && typeof next === 'object' && next.v === 1) {
        config = next;
        lastFetchAt = Date.now();
        try { storage?.set(K_CONFIG, JSON.stringify(next)); } catch (_) {}
        listeners.forEach((fn) => { try { fn(next); } catch (_) {} });
      }
    } catch (e) {
      // keep the cached copy; readSetting() falls back to RTDB if there is none
      if (__DEV__) console.warn('[appConfig] fetch failed:', e?.message);
    } finally {
      inflight = null;
    }
    return config;
  })();
  return inflight;
}

const rtdbGet = async (path) => {
  if (!getApps().length) return undefined;
  const snap = await get(ref(getDatabase(getApp()), path));
  return snap.exists() ? snap.val() : null;
};

// One public setting: CDN copy if we have one, otherwise a one-time RTDB read.
export async function readSetting(path, { force = false } = {}) {
  const cfg = await refreshAppConfig({ force });
  if (cfg && Object.prototype.hasOwnProperty.call(cfg, path)) return cfg[path];
  try { return await rtdbGet(path); } catch (_) { return undefined; }
}

// A private value (not on the CDN), cached on the phone for 24 h.
export async function readPrivateSetting(path, { force = false } = {}) {
  const k = `private:${path}`;
  const cached = parse(storage?.getString(k));
  if (!force && cached && Date.now() - cached.at < PRIVATE_TTL_MS) return cached.value;
  try {
    const value = await rtdbGet(path);
    if (value !== undefined) {
      try { storage?.set(k, JSON.stringify({ at: Date.now(), value })); } catch (_) {}
    }
    return value;
  } catch (_) {
    return cached ? cached.value : undefined;
  }
}

// Launch + every return to the foreground (once per bucket at most), and every
// 5 min while the app is open, so a remote switch (e.g. `supabase_server`)
// reaches phones that stay open. One small CDN request (~3 KB, cached at the
// edge); nothing while the app is in the background.
refreshAppConfig();
let openTimer = null;
// The timer checks the app state itself: at module load AppState.currentState
// is often 'unknown' (before Android reports 'active'), so starting only when
// it read 'active' left the timer off for the whole session (found in the
// 2026-12-04 switch test). Every tick re-reads the file (force) — the tick IS
// the 5-minute gate.
const startOpenTimer = () => {
  if (openTimer) return;
  openTimer = setInterval(() => {
    if (AppState.currentState === 'background') return;
    refreshAppConfig({ force: true });
  }, BUCKET_MS);
};
const stopOpenTimer = () => { if (openTimer) { clearInterval(openTimer); openTimer = null; } };
export const getAppConfigFetchedAt = () => lastFetchAt; // diagnostics
try {
  if (AppState.currentState !== 'background') startOpenTimer();
  AppState.addEventListener('change', (s) => {
    if (s === 'active') { refreshAppConfig(); startOpenTimer(); } else if (s === 'background') stopOpenTimer();
  });
} catch (_) {}
