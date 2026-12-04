// node --test functions/test/notifyFlagChange.node-test.js
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'demo', databaseURL: 'https://demo.firebaseio.com' });
const test = require('node:test');
const assert = require('node:assert');
const m = require('../notifyFlagChange');
const { io, pushRefresh } = m._internals;

test('exports one trigger per watched path', () => {
  assert.deepEqual(Object.keys(m).filter((k) => k !== '_internals').sort(),
    ['notifyFlagChange_banned_uids', 'notifyFlagChange_jmd_granters', 'notifyFlagChange_mod_granters', 'notifyFlagChange_pro_grants']);
});

test('sends a data-only silent push to the player token', async () => {
  let msg;
  io.readToken = async () => 'x'.repeat(40);
  io.send = async (m2) => { msg = m2; };
  const r = await pushRefresh('abcUID123', 'banned_uids');
  assert.deepEqual(r, { sent: true });
  assert.equal(msg.data.type, 'refresh_flags');
  assert.equal(msg.notification, undefined);
  assert.equal(msg.apns.payload.aps['content-available'], 1);
});

test('no token or bad uid → nothing sent', async () => {
  let called = 0;
  io.send = async () => { called++; };
  io.readToken = async () => null;
  assert.equal((await pushRefresh('abcUID123', 'pro_grants')).sent, false);
  assert.equal((await pushRefresh('../evil', 'pro_grants')).reason, 'bad-uid');
  assert.equal(called, 0);
});

test('send error is swallowed and reported', async () => {
  io.readToken = async () => 'x'.repeat(40);
  io.send = async () => { const e = new Error('x'); e.code = 'messaging/registration-token-not-registered'; throw e; };
  const r = await pushRefresh('abcUID123', 'mod_granters');
  assert.equal(r.sent, false);
});
