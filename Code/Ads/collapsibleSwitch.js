// Remote on/off switch for Android collapsible banners (bugs LOG 2026-10-22:
// on some phones the expanded ad would not collapse and could not be closed).
// RTDB /collapsible_banners_v2; only an explicit `true` turns collapsible on.
// v2 (2026-11-22): builds with the banner fixes (patched
// react-native-google-mobile-ads: collapsible AdView kept at the collapsed size,
// slot snapped up to whole pixels; failed refresh keeps the slot open) read a new
// key, so turning collapsible on never reaches the older builds that still show
// the expanded ad twice. Older builds keep reading /collapsible_banners_enabled.
// Missing, denied (no read rule deployed yet) or a failed read → plain banners. Flip it in the Firebase console; no release needed.
//
// The last value is kept in MMKV, so a banner that mounts before this
// session's RTDB read returns already uses it. bannerAds.js reads the switch
// once when a banner mounts: a change never re-requests a banner that is
// already on screen (no loaded impression is thrown away) and applies to the
// next banner that mounts.
import { getAppConfig, onAppConfig, readSetting } from '../Helper/appConfig';

const K_ENABLED = 'collapsibleBannersV2';

let storage = null;
try {
  const { createMMKV } = require('react-native-mmkv');
  storage = createMMKV();
} catch (_) {}

let enabled = false;
try {
  enabled = storage?.getBoolean(K_ENABLED) === true;
} catch (_) {}

let subscribed = false;

const setEnabled = (on) => {
  enabled = on;
  try { storage?.set(K_ENABLED, on); } catch (_) {}
};

// Read from the CDN settings file (Helper/appConfig.js, 2026-12-03) instead of
// keeping an RTDB listener open for the whole session — the listener kept a
// billed RTDB connection alive from the first JS line, even when signed out.
// A change in the RTDB console reaches phones within ~5 minutes.
const subscribe = () => {
  if (subscribed) return;
  subscribed = true;
  const cfg = getAppConfig();
  if (cfg && Object.prototype.hasOwnProperty.call(cfg, 'collapsible_banners_v2')) { const v = cfg['collapsible_banners_v2']; setEnabled(v === true); }
  onAppConfig((next) => { const v = next?.['collapsible_banners_v2']; setEnabled(v === true); });
  // First launch with no cached file: one read (CDN, else RTDB once).
  if (!cfg) readSetting('collapsible_banners_v2').then((v) => { if (v !== undefined) { setEnabled(v === true); } }).catch(() => {});
};

subscribe();

export const collapsibleBannersEnabled = () => {
  subscribe();
  return enabled;
};
