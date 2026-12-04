/**
 * functions/notifyPrivateMessage.js with RTDB, FCM and Supabase stubbed.
 * Counts RTDB reads per DM (cost fix 2026-12-01: 6 → 4 on a cold instance,
 * 1 when the recipient's slow values are cached).
 *
 *   node --test functions/test/notifyPrivateMessage.node-test.js
 */
const test = require('node:test');
const assert = require('assert');
const admin = require('firebase-admin');

// ---- stubs -----------------------------------------------------------------
let db = {};            // path -> value
let reads = [];         // paths read
let removed = [];       // paths removed
let sent = [];          // tokens pushed to
let deadTokens = new Set();
const norm = (p) => p.replace(/^\//, '');
const stub = (k, f) => Object.defineProperty(admin, k, { value: f, configurable: true, writable: true });
stub('database', () => ({
  ref: (p) => ({
    once: async () => { reads.push(norm(p)); return { val: () => (norm(p) in db ? db[norm(p)] : null) }; },
    remove: async () => { removed.push(norm(p)); delete db[norm(p)]; },
  }),
}));
stub('messaging', () => ({
  send: async (m) => {
    if (deadTokens.has(m.token)) {
      const e = new Error('dead'); e.code = 'messaging/registration-token-not-registered'; throw e;
    }
    sent.push(m.token);
    return 'id';
  },
}));
let muted = false;
require.cache[require.resolve('../_supabaseAdmin')] = {
  exports: {
    getSupabaseAdmin: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { muted, receiver_name: 'Sam' } }) };
      return { from: () => q };
    },
  },
};
process.env.SUPABASE_WEBHOOK_SECRET = 's3cret';
const mod = require('../notifyPrivateMessage');
const fn = mod.notifyPrivateMessage;
const { slowCache, SLOW_TTL_MS } = mod._internals;

function fakeRes() {
  const res = { statusCode: 200, body: undefined };
  res.status = (c) => { res.statusCode = c; return res; };
  res.send = (b) => { res.body = b; return res; };
  return res;
}
let n = 0;
async function dm(rec = {}) {
  const res = fakeRes();
  await fn({
    method: 'POST',
    headers: { 'x-webhook-secret': 's3cret' },
    body: { type: 'INSERT', record: { id: ++n, chat_id: 'c1', sender_id: 'A', recipient_id: 'B', text: 'hi', ...rec } },
  }, res);
  return res;
}
function reset(state = {}) {
  db = { 'users/B/fcmToken': 'tokB', 'users/B/lang': 'es', ...state };
  reads = []; removed = []; sent = []; deadTokens = new Set(); muted = false;
  slowCache.clear();
}

// ---- tests -----------------------------------------------------------------
test('cold instance: 4 RTDB reads (was 6), push sent', async () => {
  reset();
  const r = await dm();
  assert.strictEqual(r.body, 'OK');
  assert.deepStrictEqual(sent, ['tokB']);
  assert.deepStrictEqual(reads.sort(), ['activeChats/B', 'users/B/chatOffGeneral', 'users/B/fcmToken', 'users/B/lang'].sort());
});

test('warm instance, same recipient: only activeChats is read', async () => {
  reset();
  await dm();
  reads = [];
  const r = await dm();
  assert.strictEqual(r.body, 'OK');
  assert.deepStrictEqual(reads, ['activeChats/B']);
  assert.deepStrictEqual(sent, ['tokB', 'tokB']);
});

test('cache expires after the TTL', async () => {
  reset();
  await dm();
  for (const v of slowCache.values()) v.at -= SLOW_TTL_MS + 1;
  reads = [];
  await dm();
  assert.strictEqual(reads.length, 4);
});

test('recipient on this chat in the foreground: skipped (presence read only then)', async () => {
  reset({ 'activeChats/B': 'c1', 'presence/B': true });
  const r = await dm();
  assert.strictEqual(r.body, 'Skipped: recipient on this chat');
  assert.ok(reads.includes('presence/B'));
  assert.deepStrictEqual(sent, []);
});

test('on this chat but app in background: push sent', async () => {
  reset({ 'activeChats/B': 'c1', 'presence/B': false });
  assert.strictEqual((await dm()).body, 'OK');
});

test('activeChats on another chat: presence not read', async () => {
  reset({ 'activeChats/B': 'other' });
  await dm();
  assert.ok(!reads.includes('presence/B'));
});

test('muted: skipped', async () => {
  reset(); muted = true;
  assert.strictEqual((await dm()).body, 'Skipped: muted');
});

test('trade door: reads chatOffTrade only, and honours it', async () => {
  reset({ 'users/B/chatOffTrade': true });
  const r = await dm({ origin: 'trade' });
  assert.strictEqual(r.body, 'Skipped: recipient unavailable for this chat type');
  assert.ok(reads.includes('users/B/chatOffTrade') && !reads.includes('users/B/chatOffGeneral'));
});

test('general door off: skipped; trade door still pushes', async () => {
  reset({ 'users/B/chatOffGeneral': true });
  assert.strictEqual((await dm()).body, 'Skipped: recipient unavailable for this chat type');
  assert.strictEqual((await dm({ origin: 'trade' })).body, 'OK');
});

test('missing token is not cached: a token saved later is used at once', async () => {
  reset({ 'users/B/fcmToken': null });
  assert.strictEqual((await dm()).body, 'Skipped: no fcmToken');
  db['users/B/fcmToken'] = 'tokNew';
  assert.strictEqual((await dm()).body, 'OK');
  assert.deepStrictEqual(sent, ['tokNew']);
});

test('stale cached token: re-read fresh, retry with the new token, nothing removed', async () => {
  reset();
  await dm();                       // caches tokB
  db['users/B/fcmToken'] = 'tokNew'; // app saved a new token
  deadTokens.add('tokB');
  const r = await dm();
  assert.strictEqual(r.body, 'OK');
  assert.deepStrictEqual(sent, ['tokB', 'tokNew']);
  assert.deepStrictEqual(removed, []);
  reads = [];
  await dm();                       // new token now cached
  assert.deepStrictEqual(reads, ['activeChats/B']);
});

test('really dead token: removed from RTDB, 500 (as before)', async () => {
  reset();
  deadTokens.add('tokB');
  const r = await dm();
  assert.strictEqual(r.statusCode, 500);
  assert.deepStrictEqual(removed, ['users/B/fcmToken']);
});

test('language still applied for non-text messages', async () => {
  reset();
  let body;
  stub('messaging', () => ({ send: async (m) => { body = m.notification.body; return 'id'; } }));
  await dm({ text: '', image_url: 'x' });
  assert.ok(body && body.length > 0);
});
