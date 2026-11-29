/**
 * notifyBirthdayWishes — birthday-wish notifications (supabase/036; ported
 * from Adopt Me 2026-10-07), at most
 * TWO per birthday:
 *   1. the first wish:  "🎂 BunnyQueen wished you a happy birthday!"
 *   2. a summary 8 hours later, only if more wishes came in:
 *                       "🎉 You got 12 birthday wishes!"
 * Every 10 minutes it asks Supabase (birthday_wish_push_batch) which pushes
 * are due; claiming marks them, so a retried run never sends twice. Sent in
 * the player's app language (RTDB users/{uid}/lang, read in parallel with the
 * token; none saved → the original English). Names stay as written.
 *
 * Thank-yous (supabase/041, Adopt Me's 056): when a birthday player taps
 * "Thank everyone", each wisher gets ONE push per day however many players
 * thank them:          "💖 BunnyQueen thanked you for the birthday wish!"
 *                       "💖 BunnyQueen and 3 others thanked you ..."
 * birthday_thanks_push_batch claims them the same way. Without 041 the batch
 * is missing and this part is skipped.
 */

const admin = require('firebase-admin');
const functions = require('firebase-functions/v1');
const { getSupabaseAdmin } = require('./_supabaseAdmin');
const { langOf } = require('./_pushLang');
const { birthdayWishT: T } = require('./_pushTexts');

const BATCH = 500;

// lang 'en' (the default) gives exactly the old English strings.
const COPY = {
  first: (n, lang = 'en') => ({ title: T(lang, 'firstTitle', { name: n }), body: T(lang, 'firstBody') }),
  summary: (c, lang = 'en') => ({ title: T(lang, 'summaryTitle', { count: String(c) }), body: T(lang, 'summaryBody') }),
  thanks: (n, k, lang = 'en') => ({
    title: k > 0 ? T(lang, 'thanksManyTitle', { name: n, others: k }) : T(lang, 'thanksOneTitle', { name: n }),
    body: T(lang, 'thanksBody'),
  }),
};

const cleanName = (n, lang = 'en') => String(n || T(lang, 'someone')).replace(/[\r\n]+/g, ' ').slice(0, 30);

async function sendOne(db, row) {
  const [tokenSnap, lang] = await Promise.all([
    db.ref(`users/${row.uid}/fcmToken`).once('value'),
    langOf(row.uid, db), // never throws → 'en'
  ]);
  const token = tokenSnap.val();
  if (!token || typeof token !== 'string') return false;
  const notification = row.kind === 'first' ? COPY.first(cleanName(row.from_name, lang), lang)
    : row.kind === 'thanks' ? COPY.thanks(cleanName(row.from_name, lang), row.others || 0, lang)
      : COPY.summary(row.wishes, lang);
  const tag = row.kind === 'thanks' ? 'birthday-thanks' : 'birthday-wish';
  try {
    await admin.messaging().send({
      token,
      notification,
      data: { type: row.kind === 'thanks' ? 'birthday_thanks' : 'birthday_wish', route: 'Birthdays' },
      android: { priority: 'high', notification: { channelId: 'default', sound: 'default', tag } },
      apns: { headers: { 'apns-collapse-id': tag }, payload: { aps: { sound: 'default' } } },
    });
    return true;
  } catch (error) {
    if (error.code === 'messaging/invalid-registration-token' ||
        error.code === 'messaging/registration-token-not-registered') {
      await db.ref(`users/${row.uid}/fcmToken`).remove();
    } else {
      console.error('[notifyBirthdayWishes] push failed:', error.code || error.message);
    }
    return false;
  }
}

const isMissingFunction = (error) =>
  !!error && (error.code === 'PGRST202' || /Could not find the function|does not exist/i.test(error.message || ''));

// 041's thank-yous: one row per wisher, { uid, from_name, others }.
async function thanksRows(supabase) {
  const { data, error } = await supabase.rpc('birthday_thanks_push_batch', { p_limit: BATCH });
  if (isMissingFunction(error)) return [];
  if (error) {
    console.error('[notifyBirthdayWishes] birthday_thanks_push_batch:', error.message);
    return [];
  }
  return (data || []).map((r) => ({ ...r, kind: 'thanks' }));
}

async function run(db, supabase) {
  const { data, error } = await supabase.rpc('birthday_wish_push_batch', { p_limit: BATCH });
  if (error) throw new Error(`birthday_wish_push_batch: ${error.message}`);
  const rows = [...(data || []), ...(await thanksRows(supabase))];
  if (!rows.length) return { claimed: 0, sent: 0 };
  const results = await Promise.all(rows.map((r) => sendOne(db, r).catch(() => false)));
  const sent = results.filter(Boolean).length;
  console.log(`[notifyBirthdayWishes] claimed ${rows.length}, pushed ${sent}`);
  return { claimed: rows.length, sent };
}

exports.notifyBirthdayWishes = functions
  .runWith({
    secrets: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    // 128MB ran out (130 MiB) on 2026-10-12 with 242 first-wish pushes due at
    // once after the job was resumed; thank-yous can add up to BATCH more.
    memory: '256MB',
    timeoutSeconds: 120,
  })
  .pubsub.schedule('every 10 minutes')
  .onRun(() => run(admin.database(), getSupabaseAdmin()));

// Exposed for tests.
exports._internals = { run, COPY, cleanName };
