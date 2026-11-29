/**
 * notifyNewPoll — push every device when staff create a poll (2026-11-27, as
 * Adopt Me / MM2). Blox keeps polls in Supabase (public.polls, written by the
 * Admin dashboard through Code/Supabase/pollsBackend.js), so instead of a
 * Firestore trigger this runs every 5 minutes: active polls created in the
 * last hour that have not been pushed yet get ONE push each.
 *
 *   topic  value-updates (all devices, guests too, default ON; Settings turns
 *          it off — Code/Helper/valueUpdateAlerts.js)
 *   push   "📊 New poll — vote now!", body = the question, poll picture
 *   tap    data.route 'Feed' (polls sit in the Feed); older builds just open
 *          the app
 *   once   RTDB /poll_push_sent/{pollId} is claimed in a transaction first
 *
 * Deploy: firebase deploy --only functions:notifyNewPoll --project fruiteblocks
 */
const admin = require('firebase-admin');
const functions = require('firebase-functions/v1');
const { sendToAllLanguages } = require('./_broadcastTopics');
const { getSupabaseAdmin } = require('./_supabaseAdmin');

if (!admin.apps.length) admin.initializeApp();

const TOPIC = 'value-updates';
const MAX_BODY = 160;
// The title in each app language (_broadcastTopics.js); the question itself is
// sent as written. MM2's 'es-ES' uses 'es'.
const POLL_TITLE = {
  en: '📊 New poll — vote now!',
  ar: '📊 استطلاع جديد — صوّت الآن!',
  de: '📊 Neue Umfrage – jetzt abstimmen!',
  es: '📊 Nueva encuesta: ¡vota ya!',
  fil: '📊 Bagong poll — bumoto na!',
  fr: '📊 Nouveau sondage — vote maintenant !',
  id: '📊 Polling baru — ayo pilih!',
  ja: '📊 新しい投票 — 今すぐ投票!',
  pt: '📊 Nova enquete — vote já!',
  ru: '📊 Новый опрос — голосуй!',
  vi: '📊 Bình chọn mới — bình chọn ngay!',
};
const pollTitle = (lang) => POLL_TITLE[lang] || POLL_TITLE[String(lang).split('-')[0]];
const WINDOW_MS = 60 * 60 * 1000;

const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** The FCM message for a poll row, or null when nothing should be sent. */
const buildPollMessage = (poll) => {
  if (!poll || poll.active === false) return null;
  const question = clip(poll.question, MAX_BODY);
  if (!question) return null;
  const image = typeof poll.image_url === 'string' && /^https:\/\//.test(poll.image_url) ? poll.image_url : null;
  return {
    topic: TOPIC,
    notification: { title: '📊 New poll — vote now!', body: question, ...(image ? { imageUrl: image } : {}) },
    data: { type: 'poll', pollId: String(poll.id), route: 'Feed', timestamp: Date.now().toString() },
    android: { priority: 'high', notification: { channelId: 'default', sound: 'default', ...(image ? { imageUrl: image } : {}) } },
    apns: {
      payload: { aps: { sound: 'default', 'mutable-content': 1 } },
      ...(image ? { fcmOptions: { imageUrl: image } } : {}),
    },
  };
};

exports.notifyNewPoll = functions
  .runWith({ secrets: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'], memory: '256MB', timeoutSeconds: 60 })
  .pubsub.schedule('every 5 minutes')
  .onRun(async () => {
    const since = new Date(Date.now() - WINDOW_MS).toISOString();
    const { data, error } = await getSupabaseAdmin()
      .from('polls')
      .select('id, question, image_url, active, created_at')
      .eq('active', true)
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .limit(5);
    if (error) { console.error('poll query failed', error.message); return null; }
    for (const poll of data || []) {
      const msg = buildPollMessage(poll);
      if (!msg) continue;
      const claim = await admin.database().ref(`/poll_push_sent/${poll.id}`)
        .transaction((cur) => (cur ? undefined : Date.now()));
      if (!claim.committed) continue;
      try {
        // English to value-updates + each app language's topic.
        const res = await sendToAllLanguages(admin.messaging(), msg, { titleFor: pollTitle });
        console.log('poll push sent', poll.id, `${res.sent} topics`, res.failed.join('; '));
      } catch (e) {
        console.error('poll push failed', poll.id, e.message);
      }
    }
    return null;
  });

exports._test = { buildPollMessage, clip };
