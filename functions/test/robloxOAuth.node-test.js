/* eslint-disable no-console */
/**
 * Sign in with Roblox logic (functions/_robloxOAuthCore.js). No emulators:
 * RTDB and Roblox are in-memory fakes behind core.io.
 *
 *   node functions/test/robloxOAuth.node-test.js
 */
const assert = require('assert');
const crypto = require('crypto');
const path = require('path');

const core = require(path.join(__dirname, '..', '_robloxOAuthCore.js'));

let db;
let clock;
let roblox; // what the fake Roblox answers
let calls;
let authUsers;
let created;

function reset() {
  db = {
    users: {
      alice: { displayName: 'Alice', robloxUsername: 'typed_name', robloxUsernameVerified: false },
      bob: { displayName: 'Bob', robloxUsername: 'SameKid', robloxUserId: '555', robloxUsernameVerified: true },
    },
    roblox_links: { 555: 'bob' },
  };
  clock = 1_800_000_000_000;
  roblox = { token: { ok: true, json: { access_token: 'at1' } }, info: { ok: true, json: { sub: '555', preferred_username: 'SameKid' } } };
  calls = [];
  authUsers = new Set(['alice', 'bob']);
  created = [];
}

const getPath = (p) => p.split('/').reduce((o, k) => (o == null ? undefined : o[k]), db);
const setPath = (p, v) => {
  const ks = p.split('/');
  let o = db;
  for (const k of ks.slice(0, -1)) { if (o[k] == null) o[k] = {}; o = o[k]; }
  if (v === null) delete o[ks[ks.length - 1]];
  else o[ks[ks.length - 1]] = JSON.parse(JSON.stringify(v));
};

Object.assign(core.io, {
  now: () => clock,
  clientId: () => '4070592274804680308',
  clientSecret: () => 'test-secret',
  redirectUri: () => 'https://us-central1-fruiteblocks.cloudfunctions.net/robloxCallback',
  get: async (p) => { const v = getPath(p); return v === undefined ? null : JSON.parse(JSON.stringify(v)); },
  set: async (p, v) => setPath(p, v),
  update: async (u) => { for (const [p, v] of Object.entries(u)) setPath(p, v); },
  authUserExists: async (uid) => authUsers.has(uid),
  createAuthUser: async (props) => { const uid = `new${authUsers.size}`; authUsers.add(uid); created.push(props); return uid; },
  createCustomToken: async (uid) => `token-for-${uid}`,
  fetch: async (url, init = {}) => {
    calls.push({ url, init });
    const r = url.includes('/token') ? roblox.token : roblox.info;
    return { ok: r.ok, json: async () => r.json };
  },
});

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const stateFrom = (url) => new URL(url).searchParams.get('state');

test('start builds a PKCE authorize URL and stores a one-time state', async () => {
  const { url } = await core.start('alice');
  const u = new URL(url);
  assert.strictEqual(u.origin + u.pathname, 'https://apis.roblox.com/oauth/v1/authorize');
  assert.strictEqual(u.searchParams.get('client_id'), '4070592274804680308');
  assert.strictEqual(u.searchParams.get('scope'), 'openid profile');
  assert.strictEqual(u.searchParams.get('code_challenge_method'), 'S256');
  const saved = db.roblox_oauth[u.searchParams.get('state')];
  assert.strictEqual(saved.uid, 'alice');
  const expect = crypto.createHash('sha256').update(saved.verifier).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.strictEqual(u.searchParams.get('code_challenge'), expect);
  assert.strictEqual(saved.exp, clock + core.STATE_TTL_MS);
  assert.ok(!url.includes('test-secret'), 'secret must never be in the URL');
});

test('start rejects a missing uid', async () => {
  await assert.rejects(core.start(''), (e) => e.reason === 'sign_in');
});

test('callback verifies alice and moves the Roblox link away from bob', async () => {
  const state = stateFrom((await core.start('alice')).url);
  const r = await core.callback({ code: 'c1', state });
  assert.deepStrictEqual(r, { ok: true, status: 200, name: 'SameKid' });
  assert.strictEqual(db.users.alice.robloxUsername, 'SameKid');
  assert.strictEqual(db.users.alice.robloxUserId, '555');
  assert.strictEqual(db.users.alice.robloxUsernameVerified, true);
  assert.strictEqual(db.users.alice.robloxVerifyMethod, 'oauth');
  assert.strictEqual(db.users.bob.robloxUsernameVerified, false);
  assert.strictEqual(db.roblox_links['555'], 'alice');
  assert.strictEqual(db.roblox_oauth[state], undefined, 'state is used up');
  const tokenCall = calls.find((c) => c.url.includes('/token'));
  const body = new URLSearchParams(tokenCall.init.body);
  assert.strictEqual(body.get('code'), 'c1');
  assert.strictEqual(body.get('client_secret'), 'test-secret');
  assert.ok(body.get('code_verifier'));
});

test('a state works only once', async () => {
  const state = stateFrom((await core.start('alice')).url);
  await core.callback({ code: 'c1', state });
  const again = await core.callback({ code: 'c1', state });
  assert.strictEqual(again.ok, false);
  assert.strictEqual(again.reason, 'expired');
});

test('an expired state is refused and nothing changes', async () => {
  const state = stateFrom((await core.start('alice')).url);
  clock += core.STATE_TTL_MS + 1;
  const r = await core.callback({ code: 'c1', state });
  assert.strictEqual(r.reason, 'expired');
  assert.strictEqual(db.users.alice.robloxUsernameVerified, false);
  assert.strictEqual(calls.length, 0);
});

test('a made-up state is refused', async () => {
  const r = await core.callback({ code: 'c1', state: 'A'.repeat(32) });
  assert.strictEqual(r.reason, 'expired');
  const bad = await core.callback({ code: 'c1', state: '../users/bob' });
  assert.strictEqual(bad.reason, 'bad_request');
});

test('player pressing Cancel on Roblox changes nothing', async () => {
  const state = stateFrom((await core.start('alice')).url);
  const r = await core.callback({ error: 'access_denied', state });
  assert.strictEqual(r.reason, 'cancelled');
  assert.strictEqual(db.users.alice.robloxUsernameVerified, false);
});

test('token exchange failure changes nothing', async () => {
  roblox.token = { ok: false, json: {} };
  const state = stateFrom((await core.start('alice')).url);
  const r = await core.callback({ code: 'c1', state });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'token_failed');
  assert.strictEqual(db.users.alice.robloxUsernameVerified, false);
});

test('odd userinfo (bad name) is refused', async () => {
  roblox.info = { ok: true, json: { sub: '777', preferred_username: '<script>' } };
  const state = stateFrom((await core.start('alice')).url);
  const r = await core.callback({ code: 'c1', state });
  assert.strictEqual(r.reason, 'userinfo_failed');
  assert.strictEqual(db.users.alice.robloxUsernameVerified, false);
});

test('a deleted app account is never recreated', async () => {
  const state = stateFrom((await core.start('alice')).url);
  delete db.users.alice;
  const r = await core.callback({ code: 'c1', state });
  assert.strictEqual(r.reason, 'no_account');
  assert.strictEqual(db.users.alice, undefined);
});

test('relinking the same account keeps bob untouched when ids differ', async () => {
  roblox.info = { ok: true, json: { sub: '999', preferred_username: 'Other_Kid' } };
  const state = stateFrom((await core.start('alice')).url);
  await core.callback({ code: 'c1', state });
  assert.strictEqual(db.users.bob.robloxUsernameVerified, true);
  assert.strictEqual(db.users.alice.robloxUsername, 'Other_Kid');
});

const loginFlow = async () => {
  const { url, nonce } = await core.startLogin();
  const state = stateFrom(url);
  const r = await core.callback({ code: 'c1', state });
  return { r, nonce, state };
};

test('login: linked Roblox account opens that app account', async () => {
  const { r, nonce } = await loginFlow();
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.login, true);
  assert.strictEqual(r.isNew, false);
  const { token } = await core.redeemLogin({ code: r.code, nonce });
  assert.strictEqual(token, 'token-for-bob');
  assert.strictEqual(created.length, 0);
});

test('login: new Roblox player gets a full verified account', async () => {
  roblox.info = { ok: true, json: { sub: '4242', preferred_username: 'Kid_One', picture: 'https://tr.rbxcdn.com/abc/150/150/AvatarHeadshot/Png' } };
  const { r, nonce } = await loginFlow();
  assert.strictEqual(r.isNew, true);
  const uid = db.roblox_links['4242'];
  const rec = db.users[uid];
  assert.strictEqual(rec.displayName, 'Kid_One');
  assert.strictEqual(rec.robloxUsernameVerified, true);
  assert.strictEqual(rec.avatar, 'https://tr.rbxcdn.com/abc/150/150/AvatarHeadshot/Png');
  assert.strictEqual(rec.isPro, false);
  assert.strictEqual(created[0].displayName, 'Kid_One');
  assert.strictEqual((await core.redeemLogin({ code: r.code, nonce })).token, `token-for-${uid}`);
});

test('login: a non-Roblox picture URL is ignored', async () => {
  roblox.info = { ok: true, json: { sub: '4243', preferred_username: 'Kid_Two', picture: 'https://evil.example/x.png' } };
  await loginFlow();
  assert.ok(!db.users[db.roblox_links['4243']].avatar.includes('evil'));
});

test('login: link to a deleted app account makes a fresh one', async () => {
  delete db.users.bob;
  const { r } = await loginFlow();
  assert.strictEqual(r.isNew, true);
  assert.notStrictEqual(db.roblox_links['555'], 'bob');
});

test('login: code needs the right nonce and works once', async () => {
  const { r, nonce } = await loginFlow();
  await assert.rejects(core.redeemLogin({ code: r.code, nonce: 'wrong' }), (e) => e.reason === 'expired');
  await assert.rejects(core.redeemLogin({ code: r.code, nonce }), (e) => e.reason === 'expired');
});

test('login: code expires', async () => {
  const { r, nonce } = await loginFlow();
  clock += core.LOGIN_CODE_TTL_MS + 1;
  await assert.rejects(core.redeemLogin({ code: r.code, nonce }), (e) => e.reason === 'expired');
});

test('login: page sends the browser back to the app with the code', async () => {
  const { r } = await loginFlow();
  const html = core.renderPage(r);
  assert.ok(html.includes(`bloxvalues://roblox-login?code=${r.code}`));
  assert.ok(!html.includes('<script'));
});

test('result page escapes the name and has no script', async () => {
  const html = core.renderPage({ ok: true, name: 'A_b' });
  assert.ok(html.includes('@A_b'));
  assert.ok(!html.includes('<script'));
  assert.ok(core.renderPage({ ok: false, reason: 'weird' }).includes('Something went wrong'));
});

// --- Websites (2026-12-20) ---
const SITE = 'https://bloxfruitscalc.com';
core.io.webOrigins = () => [SITE];

test('web login: returns to the site page with the code, app flow unchanged', async () => {
  const { url, nonce } = await core.startLogin({ returnTo: `${SITE}/en/auth/roblox?next=%2Ftrades#x` });
  const r = await core.callback({ code: 'c1', state: stateFrom(url) });
  const back = new URL(core.webRedirect(r));
  assert.strictEqual(back.origin + back.pathname, `${SITE}/en/auth/roblox`);
  assert.strictEqual(back.searchParams.get('next'), '/trades');
  assert.strictEqual(back.hash, '');
  assert.strictEqual((await core.redeemLogin({ code: back.searchParams.get('code'), nonce })).token, 'token-for-bob');
  const app = await core.startLogin();
  const ra = await core.callback({ code: 'c2', state: stateFrom(app.url) });
  assert.strictEqual(core.webRedirect(ra), null);
});

test('web login: other sites, tricks and long URLs are refused', async () => {
  for (const bad of ['https://evil.example/auth', 'https://www.adoptmevalues.app.evil.example/', `https://user:pw@${SITE.slice(8)}/`,
    'javascript:alert(1)', 'http://localhost/', 'https://localhost:3000/', `${SITE}/${'a'.repeat(300)}`, 42]) {
    await assert.rejects(core.startLogin({ returnTo: bad }), (e) => e.reason === 'bad_return', String(bad));
  }
  await core.startLogin({ returnTo: 'http://localhost:3000/auth/roblox' });
});

test('web link: settings page gets linked + name, errors come back too', async () => {
  const { url } = await core.start('alice', { returnTo: `${SITE}/settings` });
  const r = await core.callback({ code: 'c1', state: stateFrom(url) });
  const back = new URL(core.webRedirect(r));
  assert.strictEqual(back.searchParams.get('roblox'), 'linked');
  assert.strictEqual(back.searchParams.get('name'), 'SameKid');
  assert.strictEqual(db.users.alice.robloxUsernameVerified, true);
  const c = await core.start('alice', { returnTo: `${SITE}/settings` });
  const rc = await core.callback({ error: 'access_denied', state: stateFrom(c.url) });
  assert.strictEqual(new URL(core.webRedirect(rc)).searchParams.get('roblox_error'), 'cancelled');
  assert.strictEqual(core.webRedirect(await core.callback({ state: 'x'.repeat(30) })), null);
});

test('web origins: CORS check matches exact origins only', async () => {
  assert.strictEqual(core.isWebOrigin(SITE), true);
  assert.strictEqual(core.isWebOrigin('http://localhost:3005'), true);
  assert.strictEqual(core.isWebOrigin(`${SITE}.evil.example`), false);
  assert.strictEqual(core.isWebOrigin(undefined), false);
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    reset();
    try { await t.fn(); console.log(`  ok  ${t.name}`); } catch (e) { failed++; console.log(`FAIL  ${t.name}\n      ${e.message}`); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
