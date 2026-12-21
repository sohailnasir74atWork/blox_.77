/**
 * Sign in with Roblox — logic (2026-12-14).
 *
 * Roblox stopped returning profile descriptions (~2026-12-09), so the old
 * "put a code in your bio" check can never pass again. Players now prove an
 * account is theirs by logging in on Roblox's own OAuth page.
 *
 *   start(uid)            -> { url }   one-time state + PKCE, 10 minutes
 *   callback(query)       -> { ok, status, name? , reason? }
 *
 * Server-only RTDB nodes (no rule = clients denied):
 *   roblox_oauth/{state}  { uid, verifier, exp }
 *   roblox_links/{robloxUserId}  uid of the app account it is linked to
 *   roblox_login_codes/{code}    { uid, nonceHash, exp }
 * (database.rules.json is built by scripts/test-rules/build-database-rules.js;
 * the root grants nothing, so these stay admin-only.)
 *
 * Only this code sets users/{uid}/robloxUsernameVerified = true; the RTDB
 * rules (ROBLOX_VERIFIED_LOCK) stop clients from raising it.
 *
 * Ported from Adopt Me (adoptme-jan7 6bbf15c). A new player's record has the
 * same fields as Code/Globelhelper.js createNewUser (+ createdAt, as
 * GlobelStats adds); the app writes OS itself on the first sign-in.
 *
 * Everything that touches the outside world goes through `io`, so the tests
 * (functions/test/robloxOAuth.node-test.js) swap it for fakes.
 */
const crypto = require('crypto');

const AUTHORIZE_URL = 'https://apis.roblox.com/oauth/v1/authorize';
const TOKEN_URL = 'https://apis.roblox.com/oauth/v1/token';
const USERINFO_URL = 'https://apis.roblox.com/oauth/v1/userinfo';
const STATE_TTL_MS = 30 * 60 * 1000;
const STATE_RE = /^[A-Za-z0-9_-]{20,128}$/;
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const ROBLOX_ID_RE = /^[0-9]{1,20}$/;
const ROBLOX_NAME_RE = /^[A-Za-z0-9_]{3,20}$/;

class RobloxOAuthError extends Error {
  constructor(reason, status = 400) {
    super(reason);
    this.reason = reason;
    this.status = status;
  }
}

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const io = {
  now: () => Date.now(),
  randomBytes: (n) => crypto.randomBytes(n),
  clientId: () => process.env.ROBLOX_OAUTH_CLIENT_ID || '',
  clientSecret: () => process.env.ROBLOX_OAUTH_CLIENT_SECRET || '',
  redirectUri: () => process.env.ROBLOX_OAUTH_REDIRECT_URI || '',
  // Our websites that may start a sign-in and get the player back (exact origins).
  webOrigins: () => [],
  fetch: (...a) => fetch(...a),
  // RTDB access, replaced in tests.
  get: async (path) => { throw new Error(`io.get not wired: ${path}`); },
  set: async (path) => { throw new Error(`io.set not wired: ${path}`); },
  update: async () => { throw new Error('io.update not wired'); },
  // Firebase Auth, replaced in tests.
  authUserExists: async () => { throw new Error('io.authUserExists not wired'); },
  createAuthUser: async () => { throw new Error('io.createAuthUser not wired'); },
  createCustomToken: async () => { throw new Error('io.createCustomToken not wired'); },
};

const LOGIN_CODE_TTL_MS = 5 * 60 * 1000;
const APP_RETURN_URL = 'bloxvalues://roblox-login';
const DEFAULT_AVATAR = 'https://bloxfruitscalc.com/wp-content/uploads/2025/display-pic.png';
const sha256 = (s) => b64url(crypto.createHash('sha256').update(String(s)).digest());

/**
 * Websites (2026-12-20): a sign-in started on one of our sites names the page
 * to come back to. Only our own site origins (io.webOrigins) or
 * http://localhost:<port> while developing; anything else is refused, so the
 * one-time code can never be sent to someone else's site.
 */
const LOCALHOST_RE = /^http:\/\/localhost:[0-9]{2,5}$/;
const isWebOrigin = (origin) => typeof origin === 'string'
  && (io.webOrigins().includes(origin) || LOCALHOST_RE.test(origin));

function cleanReturnTo(raw) {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string' || raw.length > 300) throw new RobloxOAuthError('bad_return', 400);
  let u;
  try { u = new URL(raw); } catch (_) { throw new RobloxOAuthError('bad_return', 400); }
  if (u.username || u.password || !isWebOrigin(u.origin)) throw new RobloxOAuthError('bad_return', 400);
  u.hash = '';
  return u.toString();
}

/** Where Roblox's redirect should send a website player next (null = app flow). */
function webRedirect(result) {
  if (!result || typeof result.returnTo !== 'string') return null;
  let u;
  try { u = new URL(result.returnTo); } catch (_) { return null; }
  if (!isWebOrigin(u.origin)) return null;
  for (const k of ['code', 'roblox', 'name', 'roblox_error']) u.searchParams.delete(k);
  if (result.ok && result.login) u.searchParams.set('code', result.code);
  else if (result.ok) { u.searchParams.set('roblox', 'linked'); u.searchParams.set('name', result.name); }
  else u.searchParams.set('roblox_error', result.reason || 'generic');
  return u.toString();
}

async function buildAuthorizeUrl(saved) {
  const clientId = io.clientId();
  const redirectUri = io.redirectUri();
  if (!clientId || !redirectUri) throw new RobloxOAuthError('not_configured', 500);

  const state = b64url(io.randomBytes(24));
  const verifier = b64url(io.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  await io.set(`roblox_oauth/${state}`, { ...saved, verifier, exp: io.now() + STATE_TTL_MS });

  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'openid profile',
    response_type: 'code',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `${AUTHORIZE_URL}?${q.toString()}`;
}

/** Link mode: a signed-in player proves which Roblox account is theirs. */
async function start(uid, opts = {}) {
  if (typeof uid !== 'string' || !UID_RE.test(uid)) throw new RobloxOAuthError('sign_in', 401);
  const returnTo = cleanReturnTo(opts && opts.returnTo);
  return { url: await buildAuthorizeUrl(returnTo ? { uid, returnTo } : { uid }) };
}

/**
 * Login mode: "Sign in with Roblox" on the sign-in screen, no app account
 * needed. The app keeps `nonce` (sent only over this HTTPS reply) and must
 * show it again when it redeems the one-time code, so a code caught from the
 * bloxvalues:// link by another app is useless.
 */
async function startLogin(opts = {}) {
  const returnTo = cleanReturnTo(opts && opts.returnTo);
  const nonce = b64url(io.randomBytes(24));
  const saved = { mode: 'login', nonceHash: sha256(nonce) };
  if (returnTo) saved.returnTo = returnTo;
  const url = await buildAuthorizeUrl(saved);
  return { url, nonce };
}

async function exchangeCode(code, verifier) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: io.redirectUri(),
    client_id: io.clientId(),
    client_secret: io.clientSecret(),
    code_verifier: verifier,
  });
  const res = await io.fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) throw new RobloxOAuthError('token_failed', 502);
  const json = await res.json();
  if (!json || typeof json.access_token !== 'string') throw new RobloxOAuthError('token_failed', 502);
  return json.access_token;
}

async function readUserInfo(accessToken) {
  const res = await io.fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new RobloxOAuthError('userinfo_failed', 502);
  const info = await res.json();
  const id = info && info.sub != null ? String(info.sub) : '';
  const name = info && typeof info.preferred_username === 'string' ? info.preferred_username : '';
  if (!ROBLOX_ID_RE.test(id) || !ROBLOX_NAME_RE.test(name)) throw new RobloxOAuthError('userinfo_failed', 502);
  const pic = info && typeof info.picture === 'string' && /^https:\/\/[a-z0-9.-]*rbxcdn\.com\//.test(info.picture) ? info.picture : null;
  return { id, name, picture: pic };
}

/**
 * Handles Roblox's redirect. Never throws: returns what the result page shows.
 * The state is deleted before anything else, so a link works exactly once.
 */
async function callback(query = {}) {
  const ctx = {};
  const result = await handleCallback(query, ctx);
  return ctx.returnTo ? { ...result, returnTo: ctx.returnTo } : result;
}

async function handleCallback(query, ctx) {
  const state = typeof query.state === 'string' ? query.state : '';
  if (!STATE_RE.test(state)) return { ok: false, status: 400, reason: 'bad_request' };

  const saved = await io.get(`roblox_oauth/${state}`);
  if (saved) await io.set(`roblox_oauth/${state}`, null);
  if (saved && typeof saved.returnTo === 'string') ctx.returnTo = saved.returnTo;
  const isLogin = saved && saved.mode === 'login';
  if (!saved || typeof saved.verifier !== 'string' || (isLogin ? typeof saved.nonceHash !== 'string' : typeof saved.uid !== 'string')) {
    return { ok: false, status: 400, reason: 'expired' };
  }
  if (!(Number(saved.exp) > io.now())) return { ok: false, status: 400, reason: 'expired' };

  if (query.error) return { ok: false, status: 200, reason: 'cancelled' };
  const code = typeof query.code === 'string' ? query.code : '';
  if (!code || code.length > 2048) return { ok: false, status: 400, reason: 'bad_request' };

  try {
    const token = await exchangeCode(code, saved.verifier);
    const roblox = await readUserInfo(token);
    if (isLogin) return await finishLogin(roblox, saved.nonceHash);
    const { id, name } = roblox;
    const uid = saved.uid;

    // The app account must still exist; never create a record here.
    const exists = await io.get(`users/${uid}/displayName`);
    if (exists == null) return { ok: false, status: 400, reason: 'no_account' };

    // One Roblox account verifies one app account: the newest login wins,
    // because that player just proved they own it.
    const previous = await io.get(`roblox_links/${id}`);
    const now = io.now();
    const updates = {
      [`roblox_links/${id}`]: uid,
      [`users/${uid}/robloxUsername`]: name,
      [`users/${uid}/robloxUserId`]: id,
      [`users/${uid}/robloxUsernameVerified`]: true,
      [`users/${uid}/robloxVerifiedAt`]: now,
      [`users/${uid}/robloxVerifyMethod`]: 'oauth',
    };
    if (typeof previous === 'string' && previous !== uid && UID_RE.test(previous)) {
      const prevId = await io.get(`users/${previous}/robloxUserId`);
      if (prevId != null && String(prevId) === id) {
        updates[`users/${previous}/robloxUsernameVerified`] = false;
      }
    }
    await io.update(updates);
    return { ok: true, status: 200, name };
  } catch (e) {
    const reason = e instanceof RobloxOAuthError ? e.reason : 'generic';
    return { ok: false, status: 502, reason };
  }
}

// Which app account a Roblox login opens. Linked before → that account
// (whatever it first signed up with). Never linked → a new account, created
// here with the full starting record so the app treats it as existing and
// never overwrites the verified fields.
async function finishLogin({ id, name, picture }, nonceHash) {
  const now = io.now();
  let uid = await io.get(`roblox_links/${id}`);
  const usable = typeof uid === 'string' && UID_RE.test(uid)
    && (await io.get(`users/${uid}/displayName`)) != null
    && (await io.authUserExists(uid));
  const updates = {};
  if (usable) {
    Object.assign(updates, {
      [`users/${uid}/robloxUsername`]: name,
      [`users/${uid}/robloxUserId`]: id,
      [`users/${uid}/robloxUsernameVerified`]: true,
      [`users/${uid}/robloxVerifiedAt`]: now,
      [`users/${uid}/robloxVerifyMethod`]: 'oauth',
    });
  } else {
    uid = await io.createAuthUser({ displayName: name, photoURL: picture || undefined });
    if (typeof uid !== 'string' || !UID_RE.test(uid)) throw new RobloxOAuthError('create_failed', 502);
    updates[`users/${uid}`] = {
      id: uid,
      displayName: name,
      avatar: picture || DEFAULT_AVATAR,
      isBlock: false,
      fcmToken: null,
      lastactivity: null,
      online: false,
      isPro: false,
      createdAt: now,
      robloxUsername: name,
      robloxUserId: id,
      robloxUsernameVerified: true,
      robloxVerifiedAt: now,
      robloxVerifyMethod: 'oauth',
      signupMethod: 'roblox',
    };
  }
  updates[`roblox_links/${id}`] = uid;
  const code = b64url(io.randomBytes(24));
  updates[`roblox_login_codes/${code}`] = { uid, nonceHash, exp: now + LOGIN_CODE_TTL_MS };
  await io.update(updates);
  return { ok: true, status: 200, name, login: true, code, isNew: !usable };
}

/** The app swaps the one-time code (+ its nonce) for a Firebase sign-in token. */
async function redeemLogin(body = {}) {
  const code = typeof body.code === 'string' ? body.code : '';
  const nonce = typeof body.nonce === 'string' ? body.nonce : '';
  if (!STATE_RE.test(code) || !nonce || nonce.length > 200) throw new RobloxOAuthError('bad_request', 400);
  const saved = await io.get(`roblox_login_codes/${code}`);
  if (saved) await io.set(`roblox_login_codes/${code}`, null);
  if (!saved || !(Number(saved.exp) > io.now()) || saved.nonceHash !== sha256(nonce)) {
    throw new RobloxOAuthError('expired', 400);
  }
  return { token: await io.createCustomToken(saved.uid) };
}

const PAGE_TEXT = {
  ok: (name) => ({ title: 'Roblox account linked ✓', body: `You're verified as @${name}. You can go back to the app now.` }),
  login: (name) => ({ title: `Hi @${name}! ✓`, body: 'Opening the app… If nothing happens, tap the button below.' }),
  cancelled: () => ({ title: 'Not linked', body: 'You cancelled on Roblox. Go back to the app to try again.' }),
  expired: () => ({ title: 'Link expired', body: 'This link is old or was already used. Go back to the app and try again.' }),
  no_account: () => ({ title: 'Account not found', body: 'Go back to the app and try again.' }),
  fallback: () => ({ title: 'Something went wrong', body: 'Roblox did not answer in time. Go back to the app and try again in a minute.' }),
};

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function renderPage(result) {
  const pick = result.ok
    ? (result.login ? PAGE_TEXT.login(result.name) : PAGE_TEXT.ok(result.name))
    : (PAGE_TEXT[result.reason] || PAGE_TEXT.fallback)();
  const color = result.ok ? '#16a34a' : '#d97706';
  const back = result.ok && result.login ? `${APP_RETURN_URL}?code=${encodeURIComponent(result.code)}` : null;
  const refresh = back ? `<meta http-equiv="refresh" content="0;url=${escapeHtml(back)}">` : '';
  const button = back ? `<a class="btn" href="${escapeHtml(back)}">Open the app</a>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${refresh}<title>${escapeHtml(pick.title)}</title>
<style>body{margin:0;font-family:-apple-system,system-ui,sans-serif;background:#0f172a;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center}
.card{max-width:360px;margin:24px;padding:28px;border-radius:18px;background:#1e293b;text-align:center}
h1{font-size:22px;margin:0 0 10px;color:${color}}p{font-size:16px;line-height:1.5;margin:0}
.btn{display:inline-block;margin-top:20px;padding:14px 26px;border-radius:14px;background:#6A5ACD;color:#fff;font-weight:700;text-decoration:none}</style></head>
<body><div class="card"><h1>${escapeHtml(pick.title)}</h1><p>${escapeHtml(pick.body)}</p>${button}</div></body></html>`;
}

module.exports = { io, start, startLogin, callback, redeemLogin, renderPage, webRedirect, isWebOrigin, RobloxOAuthError, STATE_TTL_MS, LOGIN_CODE_TTL_MS };
