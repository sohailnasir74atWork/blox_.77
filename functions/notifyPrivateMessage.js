// 2026-09: this is the newer (2026-07-29) notifier body, deployed under the name the
// Supabase webhook already calls (notifyPrivateMessage). Adds active-chat push
// suppression, chat-off doors and image_urls support.
/**
 * notifyNewMessage — HTTPS webhook handler for new private messages.
 *
 * Triggered by a Supabase Database Webhook configured in
 *   Dashboard -> Database -> Webhooks
 *   Table:  public.private_messages
 *   Event:  INSERT
 *   Method: POST
 *   URL:    <this CF's HTTPS URL>
 *   Header: x-webhook-secret = <SUPABASE_WEBHOOK_SECRET>
 *
 * Reads:
 *   - /activeChats/{userId}             RTDB (presence-based push suppression)
 *   - /users/{userId}/fcmToken          RTDB (FCM device token)
 *   - chat_meta_data.muted              Supabase (per-pair mute). MUST be
 *                                       Supabase, not RTDB: after Phase 5
 *                                       new app builds toggle mute on
 *                                       Supabase directly via 007_meta_writable
 *                                       policies, so RTDB no longer reflects
 *                                       new-app mute state.
 *
 * Replaces the old RTDB onCreate trigger at
 *   /chat_meta_data/{userId}/{chatPartnerId}/unreadCount
 * which is going away in Phase 5 because client writes flip from RTDB
 * to Supabase.
 *
 * Required secrets:
 *   firebase functions:secrets:set SUPABASE_WEBHOOK_SECRET
 *
 * Deployment:
 *   firebase deploy --only functions:notifyNewMessage
 */

const admin = require("firebase-admin");
const functions = require("firebase-functions/v1");
const { getSupabaseAdmin } = require("./_supabaseAdmin");
const { langOf } = require("./_pushLang");
const { privateMessageT: T } = require("./_pushTexts");

if (!admin.apps.length) {
  admin.initializeApp();
}

function validateWebhookOrSend(req, res) {
  if (req.method !== 'POST') {
    res.status(405).send('Method Not Allowed');
    return null;
  }
  const expected = (process.env.SUPABASE_WEBHOOK_SECRET || '').trim();
  const got = (req.headers['x-webhook-secret'] || '').trim();
  if (!expected || got !== expected) {
    res.status(401).send('Unauthorized');
    return null;
  }
  const { type, record } = req.body || {};
  if (type !== 'INSERT' || !record) {
    res.status(200).send('Skipped: not an INSERT');
    return null;
  }
  return record;
}

// Cost fix 2026-12-01 (Ops/revenue/LOG.md): this function runs ~150K times a
// day and used to make 6 RTDB reads per DM. 89% of DMs reach a recipient who
// got another DM in the previous 10 minutes, so the values that rarely change
// (push token, chat-off switch, language) are kept per instance for 10 min.
// activeChats is always read fresh; presence only when activeChats says the
// recipient is on this very chat; only the chat-off switch for this message's
// door is read. Stale cost: a chat-off switch takes up to 10 min to apply to
// pushes. A missing token is never cached, and a token that fails is re-read
// fresh before anything is removed (see the catch below).
const SLOW_TTL_MS = 10 * 60 * 1000;
const SLOW_MAX = 20000;
const slowCache = new Map(); // key -> { v, at }

async function cached(key, load, { keep = () => true, now = Date.now() } = {}) {
  const hit = slowCache.get(key);
  if (hit && now - hit.at < SLOW_TTL_MS) return hit.v;
  const v = await load();
  if (keep(v)) {
    slowCache.delete(key);
    slowCache.set(key, { v, at: now });
    if (slowCache.size > SLOW_MAX) slowCache.delete(slowCache.keys().next().value);
  } else {
    slowCache.delete(key);
  }
  return v;
}

const UNREAD_CAP = 3;
const overUnreadCap = (n) => Number(n) > UNREAD_CAP;

const readVal = (path) => admin.database().ref(path).once('value').then((s) => s.val());
const tokenOk = (t) => typeof t === 'string' && t.length > 0;
const isDeadToken = (err) => !!err && (err.code === 'messaging/invalid-registration-token'
  || err.code === 'messaging/registration-token-not-registered');

// Body: the chat text as typed (never translated), else a fixed preview in the
// recipient's language (_pushTexts.js; 'en' = the old English strings).
function previewFor(r, lang = 'en') {
  if (r.text && String(r.text).trim()) return r.text;
  if (r.image_url || (Array.isArray(r.image_urls) && r.image_urls.length > 0)) return T(lang, 'photo');
  if (Array.isArray(r.fruits) && r.fruits.length > 0) {
    return r.fruits.length === 1 ? T(lang, 'onePet') : T(lang, 'manyPets', { count: r.fruits.length });
  }
  if (r.gif) return T(lang, 'sticker'); // 050 sticker column
  return T(lang, 'newMessage');
}

exports.notifyPrivateMessage = functions
  .runWith({
    secrets: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_WEBHOOK_SECRET'],
    memory: '256MB',
    timeoutSeconds: 30,
  })
  .https.onRequest(async (req, res) => {
    const record = validateWebhookOrSend(req, res);
    if (!record) return;

    const senderId = record.sender_id;
    const recipientId = record.recipient_id;
    if (!senderId || !recipientId) {
      res.status(200).send('Skipped: missing sender/recipient');
      return;
    }
    if (senderId === recipientId) {
      res.status(200).send('Skipped: self-message');
      return;
    }
    // Bridge note: during the 2-day cross-version window, OLD-app sends
    // are mirrored to Supabase by mirrorPrivateMessageToSupabase (rtdb_key
    // set on the row). We INTENTIONALLY don't skip those here — instead
    // notifyNewMessageLegacy has been disabled, so this function is the
    // single source of truth for private-message pushes regardless of
    // which app version sent the message. No double-push risk because the
    // legacy CF early-returns.

    try {
      // Parallel: activeChats (fresh), the cached slow values, and the
      // Supabase lookup (muted + receiver_name in one query).
      const supabase = getSupabaseAdmin();
      // Chat-availability switch. Which one applies depends on the door the
      // message came through (`origin` on the row). Old app versions don't set
      // origin — treat those as 'general', the door almost all of them use.
      const isTradeOrigin = String(record.origin || 'general') === 'trade';
      const offField = isTradeOrigin ? 'chatOffTrade' : 'chatOffGeneral';
      const [activeChatId, fcmTokenCached, chatOff, chatMetaResult, lang] = await Promise.all([
        readVal(`/activeChats/${recipientId}`),
        cached(`t|${recipientId}`, () => readVal(`/users/${recipientId}/fcmToken`), { keep: tokenOk }),
        cached(`${offField}|${recipientId}`,
          () => readVal(`/users/${recipientId}/${offField}`).then((v) => v === true).catch(() => false)),
        supabase
          .from('chat_meta_data')
          .select('muted, receiver_name, unread_count')
          .eq('owner_uid', recipientId)
          .eq('partner_uid', senderId)
          .maybeSingle(),
        // Recipient's app language for the fixed wording (never throws → 'en').
        cached(`l|${recipientId}`, () => langOf(recipientId)),
      ]);

      // Active-chat suppression: recipient is viewing this exact chat,
      // they'll see the message inline. Presence is foreground-only (true only
      // while the app is open on screen). activeChats is cleared on screen blur
      // or RTDB disconnect, NOT when the app goes to the background, so on its
      // own it kept suppressing pushes after the user left the app from inside
      // a DM. Presence is only needed (and only read) when activeChats matches.
      if (activeChatId && String(activeChatId) === String(record.chat_id)
          && (await readVal(`/presence/${recipientId}`)) === true) {
        console.log('[notifyPrivateMessage] skip: on this chat (foreground)');
        res.status(200).send('Skipped: recipient on this chat');
        return;
      }
      if (chatMetaResult?.data?.muted === true) {
        console.log('[notifyPrivateMessage] skip: muted');
        res.status(200).send('Skipped: muted');
        return;
      }

      // Unread cap (2026-12-11, same rule as group pushes since 12-03): a
      // player with more than 3 unread messages in this chat has already been
      // told; more pushes only get swiped away. Opening the chat resets
      // unread_count to 0, so the next message pushes again. The row is
      // already read above, so this costs nothing extra.
      if (overUnreadCap(chatMetaResult?.data?.unread_count)) {
        console.log('[notifyPrivateMessage] skip: over the unread cap');
        res.status(200).send('Skipped: over the unread cap');
        return;
      }

      // Recipient has switched this door off — don't disturb them. Note this
      // only suppresses the push; rejecting the message itself happens in the
      // Supabase insert path (see supabase/chat_availability.sql).
      if (chatOff === true) {
        console.log('[notifyPrivateMessage] skip: chat type off');
        res.status(200).send('Skipped: recipient unavailable for this chat type');
        return;
      }

      const fcmToken = fcmTokenCached;
      if (!tokenOk(fcmToken)) {
        console.log('[notifyPrivateMessage] skip: no fcmToken');
        res.status(200).send('Skipped: no fcmToken');
        return;
      }

      const senderName = chatMetaResult?.data?.receiver_name || T(lang, 'titleFallback');
      // One tray notification per conversation (same as group pushes): the
      // Android `tag` / iOS `apns-collapse-id` replace that chat's previous
      // DM notification. Without it every DM stacked its own entry, and past
      // Android's ~50-per-app limit new ones were silently not shown.
      const collapseId = String(record.chat_id || senderId).slice(0, 64);

      const message = (token) => ({
        token,
        notification: {
          title: senderName,
          body: previewFor(record, lang),
        },
        data: {
          type: 'private_message',
          chatId: String(record.chat_id || ''),
          senderId: String(senderId),
          messageId: String(record.id || ''),
          timestamp: record.created_at
            ? String(Date.parse(record.created_at))
            : String(Date.now()),
        },
        android: {
          priority: 'high',
          notification: { sound: 'default', channelId: 'default', tag: `dm_${collapseId}` },
        },
        apns: {
          headers: { 'apns-collapse-id': collapseId },
          payload: { aps: { sound: 'default', badge: 1, 'thread-id': collapseId } },
        },
      });

      try {
        await admin.messaging().send(message(fcmToken));
      } catch (err) {
        if (!isDeadToken(err)) throw err;
        // The token may only be stale in this instance's cache: drop it, read
        // the live one, and retry once if the app has saved a new token.
        slowCache.delete(`t|${recipientId}`);
        const fresh = await readVal(`/users/${recipientId}/fcmToken`);
        if (!tokenOk(fresh) || fresh === fcmToken) {
          // Clean up dead tokens so the CF doesn't retry pointlessly next time.
          if (fresh === fcmToken) {
            try { await admin.database().ref(`/users/${recipientId}/fcmToken`).remove(); } catch {}
          }
          throw err;
        }
        await admin.messaging().send(message(fresh));
        slowCache.set(`t|${recipientId}`, { v: fresh, at: Date.now() });
      }

      console.log('[notifyPrivateMessage] sent');
      res.status(200).send('OK');
    } catch (err) {
      console.error('[notifyNewMessage] error:', err);
      res.status(500).send('Error');
    }
  });

// Exposed for tests (not a deployed function: index.js only picks notifyPrivateMessage).
exports._internals = { previewFor, cached, slowCache, SLOW_TTL_MS, overUnreadCap, UNREAD_CAP };
