// "Re-read your account flags now" signal (2026-12-03, Firebase cost cut).
//
// Ban, Pro-grant and staff-grant records used to be live RTDB listeners for
// the whole session. They change for a handful of players a day, but every
// listener is re-registered on each reconnect (RTDB bills that protocol
// traffic). They are now one-time reads that re-run when:
//   - a silent push {type: 'refresh_flags'} arrives — sent by the Cloud
//     Function notifyFlagChange the moment an admin/mod changes the record
//     (Firebase/FrontendNotificationHandling.js, index.js), and
//   - the app returns to the foreground after FOREGROUND_GAP_MS.
// Server-side enforcement is unchanged (chat RLS / functions check bans), so a
// missed push only delays the phone's own UI until the next foreground.
import { AppState } from 'react-native';

export const FOREGROUND_GAP_MS = 10 * 60 * 1000;
const listeners = new Set();
let lastForegroundRefresh = Date.now();

export const onFlagsRefresh = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const requestFlagsRefresh = (reason = 'manual') => {
  listeners.forEach((fn) => { try { fn(reason); } catch (_) {} });
};

export const isFlagRefreshMessage = (remoteMessage) =>
  remoteMessage?.data?.type === 'refresh_flags';

try {
  AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    if (Date.now() - lastForegroundRefresh < FOREGROUND_GAP_MS) return;
    lastForegroundRefresh = Date.now();
    requestFlagsRefresh('foreground');
  });
} catch (_) {}
