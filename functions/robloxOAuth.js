/**
 * robloxOAuth.js — Sign in with Roblox endpoints (2026-12-14). Logic in
 * _robloxOAuthCore.js; this file only wires Firebase.
 *
 *   robloxStart     POST, Authorization: Bearer <Firebase ID token>
 *                   200 { url } (open it in the browser) | 401/500 { error }
 *   robloxLoginStart   POST, no auth ("Sign in with Roblox" on the sign-in
 *                   screen) → 200 { url, nonce }
 *   robloxLoginRedeem  POST { code, nonce } → 200 { token } (Firebase custom
 *                   token; the app calls signInWithCustomToken)
 *   robloxCallback  GET, Roblox redirects here with ?code&state (or ?error)
 *                   answers with a small HTML page; the app re-reads the
 *                   user record when it comes back to the front.
 *
 * Roblox OAuth app "Solana Labs" (client 4070592274804680308). Its redirect
 * URL list must contain exactly REDIRECT_URI below.
 * Secrets (Secret Manager, this project): ROBLOX_OAUTH_CLIENT_ID,
 * ROBLOX_OAUTH_CLIENT_SECRET.
 *
 * Deploy by name only (owner OK first):
 *   firebase deploy --only functions:robloxStart,functions:robloxCallback,functions:robloxLoginStart,functions:robloxLoginRedeem --project fruiteblocks
 */
const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');
const core = require('./_robloxOAuthCore');

if (!admin.apps.length) admin.initializeApp();

const REDIRECT_URI = 'https://us-central1-fruiteblocks.cloudfunctions.net/robloxCallback';
const SECRETS = ['ROBLOX_OAUTH_CLIENT_ID', 'ROBLOX_OAUTH_CLIENT_SECRET'];
// Our website(s) that may use Sign in with Roblox (2026-12-20). They send
// { returnTo } and get the player back there; the app sends nothing.
const WEB_ORIGINS = ['https://bloxfruitscalc.com', 'https://www.bloxfruitscalc.com'];

const db = () => admin.database();
core.io.redirectUri = () => REDIRECT_URI;
core.io.webOrigins = () => WEB_ORIGINS;
core.io.get = async (path) => (await db().ref(path).get()).val();
core.io.set = (path, value) => db().ref(path).set(value);
core.io.update = (updates) => db().ref().update(updates);
core.io.authUserExists = (uid) => admin.auth().getUser(uid).then(() => true, () => false);
core.io.createAuthUser = (props) => admin.auth().createUser(props).then((u) => u.uid);
core.io.createCustomToken = (uid) => admin.auth().createCustomToken(uid, { provider: 'roblox' });

const opts = { memory: '256MB', timeoutSeconds: 30, secrets: SECRETS };

// Browsers on our sites call the POST endpoints directly. Answers the
// preflight; returns true when the request was only that.
function cors(req, res) {
  const origin = req.headers.origin;
  if (core.isWebOrigin(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.set('Access-Control-Allow-Methods', 'POST');
    res.set('Access-Control-Max-Age', '3600');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return true;
  }
  return false;
}

const bodyOf = (req) => (req.body && typeof req.body === 'object' ? req.body : {});

exports.robloxStart = functions.runWith(opts).https.onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'generic' });
    return;
  }
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  let uid = null;
  if (m) {
    try {
      uid = (await admin.auth().verifyIdToken(m[1])).uid;
    } catch (_) {
      uid = null;
    }
  }
  if (!uid) {
    res.status(401).json({ error: 'sign_in' });
    return;
  }
  try {
    res.status(200).json(await core.start(uid, { returnTo: bodyOf(req).returnTo }));
  } catch (e) {
    const status = e instanceof core.RobloxOAuthError ? e.status : 500;
    if (status >= 500) console.error('[robloxStart]', e && e.message);
    res.status(status).json({ error: e instanceof core.RobloxOAuthError ? e.reason : 'generic' });
  }
});

exports.robloxCallback = functions.runWith(opts).https.onRequest(async (req, res) => {
  if (req.method !== 'GET') {
    res.status(405).send('');
    return;
  }
  const result = await core.callback(req.query || {});
  if (!result.ok && result.status >= 500) console.error('[robloxCallback]', result.reason);
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  const back = core.webRedirect(result);
  if (back) {
    res.redirect(302, back);
    return;
  }
  res.status(result.status).type('html').send(core.renderPage(result));
});

const sendError = (res, e, tag) => {
  const status = e instanceof core.RobloxOAuthError ? e.status : 500;
  if (status >= 500) console.error(tag, e && e.message);
  res.status(status).json({ error: e instanceof core.RobloxOAuthError ? e.reason : 'generic' });
};

exports.robloxLoginStart = functions.runWith(opts).https.onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'generic' });
    return;
  }
  try {
    res.status(200).json(await core.startLogin({ returnTo: bodyOf(req).returnTo }));
  } catch (e) {
    sendError(res, e, '[robloxLoginStart]');
  }
});

exports.robloxLoginRedeem = functions.runWith({ memory: '256MB', timeoutSeconds: 30 }).https.onRequest(async (req, res) => {
  if (cors(req, res)) return;
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'generic' });
    return;
  }
  try {
    res.status(200).json(await core.redeemLogin(req.body && typeof req.body === 'object' ? req.body : {}));
  } catch (e) {
    sendError(res, e, '[robloxLoginRedeem]');
  }
});
