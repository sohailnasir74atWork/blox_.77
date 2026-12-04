/**
 * Publish the app's non-secret launch settings to Bunny CDN (2026-12-03).
 *
 * Why: every app launch used to open a Realtime Database connection just to
 * read a handful of tiny settings (ad switches, offer-wall flag, iOS version,
 * trading-server link, stock prices). RTDB bills each connection's protocol
 * overhead — ~118K connects/day, the biggest part of the $65/mo RTDB bill.
 * The app now reads one cached CDN file instead (Code/Helper/appConfig.js).
 *
 * The Realtime Database stays the place where these values are EDITED (by the
 * owner in the console, by the stock functions): every write to one of the
 * paths below re-publishes the file within seconds. A schedule re-publishes
 * every 30 min as a safety net.
 *
 * NEVER add secrets here — the file is public. The Translate key (`api`) stays
 * in RTDB and is read by the app directly.
 *
 * File: https://blox-api.b-cdn.net/config/app.json  (storage zone blox-data-de)
 * The app adds ?b=<5-minute bucket>, so a change is live for everyone within
 * 5 minutes without purging the CDN.
 */
const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');

if (!admin.apps.length) admin.initializeApp();

const PATHS = [
  'collapsible_banners_v2',
  'natural_break_per_session',
  'single_offer_wall',
  'free_translation',
  'ios_version',
  'server',
  'calcData',
  'previousStock',
  // Remote server switch for the app's Supabase client: "cloud" | "self"
  // (Code/Supabase/client.js). Only those two values mean anything; the
  // addresses are built into the app.
  'supabase_server',
];
// blox-data-de is the zone behind the blox-api.b-cdn.net pull zone (blox-data has no CDN in front).
const STORAGE_URL = 'https://storage.bunnycdn.com/blox-data-de/config/app.json';
const SECRET = 'BUNNY_BLOX_DATA_KEY';

// Everything that leaves the process, so the test can stub it.
const io = {
  read: async (path) => (await admin.database().ref(path).get()).val(),
  storageKey: () => process.env[SECRET],
  put: (url, init) => fetch(url, init),
  now: () => Date.now(),
};

async function buildConfig() {
  const values = await Promise.all(PATHS.map((p) => io.read(p)));
  const cfg = { v: 1, updated: io.now() };
  PATHS.forEach((p, i) => { cfg[p] = values[i] === undefined ? null : values[i]; });
  return cfg;
}

async function publish(reason) {
  const key = io.storageKey();
  if (!key) {
    console.error(`[publishAppConfig] ${SECRET} is not set`);
    return { ok: false, reason: 'no-key' };
  }
  const cfg = await buildConfig();
  const body = JSON.stringify(cfg);
  const res = await io.put(STORAGE_URL, {
    method: 'PUT',
    headers: { AccessKey: key, 'Content-Type': 'application/json' },
    body,
  });
  if (!res.ok) {
    console.error(`[publishAppConfig] upload failed ${res.status} (${reason})`);
    return { ok: false, status: res.status };
  }
  console.log(`[publishAppConfig] published ${body.length} bytes (${reason})`);
  return { ok: true, bytes: body.length };
}

const RUNTIME = { secrets: [SECRET], memory: '128MB', timeoutSeconds: 30 };

// One trigger per edited path; all of them publish the whole (tiny) file.
const triggers = {};
for (const p of PATHS) {
  const name = `publishAppConfigOn_${p.replace(/[^A-Za-z0-9]/g, '_')}`;
  triggers[name] = functions.runWith(RUNTIME).database.ref(`/${p}`)
    .onWrite(() => publish(`write ${p}`));
}

const publishAppConfigScheduled = functions.runWith(RUNTIME)
  .pubsub.schedule('every 30 minutes')
  .onRun(() => publish('schedule'));

module.exports = { ...triggers, publishAppConfigScheduled, _internals: { io, buildConfig, publish, PATHS } };
