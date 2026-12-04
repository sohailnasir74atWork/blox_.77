/**
 * Silent "re-read your flags" push (2026-12-03, Firebase cost cut).
 *
 * The app no longer keeps live RTDB listeners on its own ban / mute, Pro grant
 * and staff-grant records (those listeners were re-registered on every
 * reconnect, ~118K/day, and billed as RTDB traffic). It reads them once and
 * re-reads when this function tells it to: whenever one of the records below
 * changes, the affected player's phone gets a data-only push
 * {type: 'refresh_flags'} and re-reads within seconds (Code/Helper/flagRefresh.js).
 *
 * Watched (all keyed by uid):
 *   banned_uids/{uid}        bans + mutes (email bans are mirrored here by syncEmailBan)
 *   pro_grants/{uid}         manual Pro grants
 *   jmd_granters/{uid}       Staff Access: can grant JMD
 *   mod_granters/{uid}       Staff Access: can grant mod
 *
 * Server-side enforcement does not depend on this push; if it is lost, the
 * phone catches up on its next foreground (after 10 min) or launch.
 */
const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');

if (!admin.apps.length) admin.initializeApp();

const PATHS = ['banned_uids', 'pro_grants', 'jmd_granters', 'mod_granters'];
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;

// Everything that leaves the process, so the test can stub it.
const io = {
  readToken: async (uid) => (await admin.database().ref(`users/${uid}/fcmToken`).get()).val(),
  send: (msg) => admin.messaging().send(msg),
};

async function pushRefresh(uid, path) {
  if (!UID_RE.test(uid || '')) return { sent: false, reason: 'bad-uid' };
  const token = await io.readToken(uid);
  if (typeof token !== 'string' || token.length < 20) return { sent: false, reason: 'no-token' };
  try {
    await io.send({
      token,
      data: { type: 'refresh_flags', path },
      android: { priority: 'high', ttl: 60 * 60 * 1000 },
      apns: {
        headers: { 'apns-push-type': 'background', 'apns-priority': '5' },
        payload: { aps: { 'content-available': 1 } },
      },
    });
    return { sent: true };
  } catch (e) {
    // A dead token is not our concern here; notifyPrivateMessage cleans those up.
    console.warn(`[notifyFlagChange] ${path}/${uid}: ${e?.code || e?.message}`);
    return { sent: false, reason: e?.code || 'error' };
  }
}

const triggers = {};
for (const p of PATHS) {
  const name = `notifyFlagChange_${p}`;
  triggers[name] = functions.runWith({ memory: '128MB', timeoutSeconds: 30 })
    .database.ref(`/${p}/{uid}`)
    .onWrite((_change, ctx) => pushRefresh(ctx.params.uid, p));
}

module.exports = { ...triggers, _internals: { io, pushRefresh, PATHS } };
