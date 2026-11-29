/**
 * notifyBirthdays — the birthday push (supabase/036_birthdays.sql; ported from
 * Adopt Me 2026-10-07).
 *
 * Once a day it claims today's birthdays from Supabase (birthday_push_batch:
 * birthday is today in UTC, account at least 30 days old, not pushed yet this
 * year; claiming marks them, so a retried or crashed run never pushes anyone
 * twice) and sends each player "Happy birthday! Your 15 ⭐ birthday gift is
 * waiting". Every player gets it, whether or not
 * they show their birthday to others: it is a private message to them.
 *
 * In the player's app language (RTDB users/{uid}/lang, read in parallel with
 * the token; none saved → the original English). Tokens come from RTDB
 * users/{uid}/fcmToken; dead tokens are removed. Blox's app has no push-tap
 * routing, so a tap opens the app on Home, where the birthday card offers the
 * gift.
 *
 * 14:00 UTC: morning in the Americas, afternoon in Europe, evening in Asia.
 */

const admin = require('firebase-admin');
const functions = require('firebase-functions/v1');
const { getSupabaseAdmin } = require('./_supabaseAdmin');
const { langOf } = require('./_pushLang');
const { birthdayT: T } = require('./_pushTexts');

const BATCH = 500;
const MAX_BATCHES = 20;   // 10,000 a day is far above the real count (~1 in 365 accounts)

// The push in one language; COPY is the English one ('en' = the old literal).
const copyFor = (lang = 'en') => ({ title: T(lang, 'title'), body: T(lang, 'body') });
const COPY = copyFor('en');

async function sendOne(db, uid) {
  const [tokenSnap, lang] = await Promise.all([
    db.ref(`users/${uid}/fcmToken`).once('value'),
    langOf(uid, db), // never throws → 'en'
  ]);
  const token = tokenSnap.val();
  if (!token || typeof token !== 'string') return false;
  const tag = 'birthday';
  try {
    await admin.messaging().send({
      token,
      notification: copyFor(lang),
      data: { type: 'birthday', route: 'Birthdays' },
      android: { priority: 'high', notification: { channelId: 'default', sound: 'default', tag } },
      apns: { headers: { 'apns-collapse-id': tag }, payload: { aps: { sound: 'default' } } },
    });
    return true;
  } catch (error) {
    if (error.code === 'messaging/invalid-registration-token' ||
        error.code === 'messaging/registration-token-not-registered') {
      await db.ref(`users/${uid}/fcmToken`).remove();
    } else {
      console.error('[notifyBirthdays] push failed:', error.code || error.message);
    }
    return false;
  }
}

async function run(db, supabase) {
  let claimed = 0;
  let sent = 0;
  for (let i = 0; i < MAX_BATCHES; i++) {
    const { data, error } = await supabase.rpc('birthday_push_batch', { p_limit: BATCH });
    if (error) throw new Error(`birthday_push_batch: ${error.message}`);
    const uids = (data || []).map((r) => (typeof r === 'string' ? r : r.birthday_push_batch || r.uid)).filter(Boolean);
    if (!uids.length) break;
    claimed += uids.length;
    const results = await Promise.all(uids.map((uid) => sendOne(db, uid).catch(() => false)));
    sent += results.filter(Boolean).length;
    if (uids.length < BATCH) break;
  }
  console.log(`[notifyBirthdays] claimed ${claimed}, pushed ${sent}`);
  return { claimed, sent };
}

exports.notifyBirthdays = functions
  .runWith({
    secrets: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    memory: '256MB',
    timeoutSeconds: 300,
  })
  .pubsub.schedule('every day 14:00')
  .timeZone('UTC')
  .onRun(() => run(admin.database(), getSupabaseAdmin()));

// Exposed for tests.
exports._internals = { run, COPY, copyFor };
