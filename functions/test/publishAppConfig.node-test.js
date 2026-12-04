// node --test functions/test/publishAppConfig.node-test.js
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'demo', databaseURL: 'https://demo.firebaseio.com' });
const test = require('node:test');
const assert = require('node:assert');
const { _internals } = require('../publishAppConfig');
const { io, publish, PATHS } = _internals;

const DB = { collapsible_banners_v2: true, single_offer_wall: true, free_translation: false, ios_version: '9.2',
  server: { a: { link: 'x' } }, calcData: { test: { Leopard: 1 } }, previousStock: { normalStock: {} }, api: 'SECRET-KEY' };

test('publishes every listed path, nothing else (never the api key)', async () => {
  let sent;
  io.read = async (p) => DB[p];
  io.storageKey = () => 'k';
  io.now = () => 123;
  io.put = async (url, init) => { sent = { url, init }; return { ok: true }; };
  const r = await publish('test');
  assert.equal(r.ok, true);
  assert.equal(sent.url, 'https://storage.bunnycdn.com/blox-data-de/config/app.json');
  assert.equal(sent.init.headers.AccessKey, 'k');
  const body = JSON.parse(sent.init.body);
  for (const p of PATHS) assert.ok(p in body, p);
  assert.equal(body.natural_break_per_session, null);
  assert.equal(body.updated, 123);
  assert.ok(!sent.init.body.includes('SECRET-KEY'));
  assert.ok(!('api' in body));
});

test('no key → no upload', async () => {
  let called = false;
  io.storageKey = () => undefined;
  io.put = async () => { called = true; return { ok: true }; };
  const r = await publish('test');
  assert.equal(r.ok, false);
  assert.equal(called, false);
});

test('upload error is reported', async () => {
  io.storageKey = () => 'k';
  io.put = async () => ({ ok: false, status: 401 });
  const r = await publish('test');
  assert.deepEqual(r, { ok: false, status: 401 });
});
