// =====================================================================
// PASTE THIS ENTIRE FILE INTO YOUR index.js. After pasting, deploy:
//
//   firebase deploy --only functions:notifyPrivateMessage,functions:notifyGroupNewMessage
//
// Required Firebase secrets (set once on that deployment):
//   firebase functions:secrets:set SUPABASE_URL
//   firebase functions:secrets:set SUPABASE_SERVICE_ROLE_KEY
//   firebase functions:secrets:set SUPABASE_WEBHOOK_SECRET
//
// Two webhooks needed in Supabase Dashboard → Database → Webhooks:
//
//   Private message webhook
//     Name:    notify-new-private-message
//     Table:   public.private_messages
//     Event:   INSERT
//     Method:  POST
//     URL:     <your CF URL for notifyPrivateMessage>
//     Header:  x-webhook-secret = <same value as Firebase secret>
//
//   Group message webhook
//     Name:    notify-new-group-message
//     Table:   public.group_messages
//     Event:   INSERT
//     Method:  POST
//     URL:     <your CF URL for notifyGroupNewMessage>
//     Header:  x-webhook-secret = <same value as Firebase secret>
//
// Uses Firebase Functions v1 API (matches your existing mirror CFs).
// If your existing index.js already has these requires + admin init,
// skip those lines on paste — keep only one copy.
// =====================================================================

const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');
const { createClient } = require('@supabase/supabase-js');
const { supabaseFetch } = require('./_supabaseFetch');
const { groupMessageT: T } = require('./_pushTexts');

if (!admin.apps.length) admin.initializeApp();


// --- Supabase client (lazy + cached) ---------------------------------
let _supabase = null;
function getSupabase() {
  if (_supabase) return _supabase;
  _supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      // 5 s limit per call, one retry for reads (bugs LOG 2026-12-17).
      global: { fetch: supabaseFetch },
    },
  );
  return _supabase;
}

// --- Webhook auth + INSERT-only guard --------------------------------
// Returns the record on accept, or null if the caller should stop
// (response already sent).
function validateWebhookOr401(req, res) {
  if (req.method !== 'POST') {
    res.status(405).send('Method Not Allowed');
    return null;
  }
  const providedSecret = req.headers['x-webhook-secret'];
  if (!providedSecret || providedSecret !== process.env.SUPABASE_WEBHOOK_SECRET) {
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

// --- Body preview text -----------------------------------------------
// The chat text as typed (never translated), else a fixed preview in the
// recipient's language (_pushTexts.js; 'en' = the old English strings).
function previewFor(r, lang = 'en') {
  if (r.text && String(r.text).trim()) return r.text;
  if (r.image_url) return T(lang, 'photo');
  if (Array.isArray(r.fruits) && r.fruits.length > 0) return T(lang, 'pets', { count: r.fruits.length });
  if (r.gif) return T(lang, 'sticker'); // 050 sticker column
  return T(lang, 'newMessage');
}

const RUN_OPTIONS = {
  secrets: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_WEBHOOK_SECRET'],
  memory: '256MB',
};


// =====================================================================
// notifyPrivateMessage — private 1-on-1 push
// (renamed from notifyNewMessage to avoid trigger-type conflict with
// the existing RTDB-triggered function of the same name)
// =====================================================================
exports.notifyPrivateMessage = functions
  .runWith({ ...RUN_OPTIONS, timeoutSeconds: 30 })
  .https.onRequest(async (req, res) => {
    const record = validateWebhookOr401(req, res);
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

    try {
      const supabase = getSupabase();

      // Parallel: mute + sender name (Supabase) AND active-chat check + fcmToken (RTDB).
      // Active-chat skip: if the recipient is currently viewing this exact
      // chat, suppress the push — they'll see the message inline. The
      // client maintains /activeChats/{userId} = chatId via setActiveChat()
      // on focus and clears it via onDisconnect / blur.
      const [chatRowResult, activeChatSnap, tokenSnap] = await Promise.all([
        supabase
          .from('chat_meta_data')
          .select('muted, receiver_name')
          .eq('owner_uid', recipientId)
          .eq('partner_uid', senderId)
          .maybeSingle(),
        admin.database().ref(`/activeChats/${recipientId}`).once('value'),
        admin.database().ref(`/users/${recipientId}/fcmToken`).once('value'),
      ]);
      const chatRow = chatRowResult?.data;

      if (chatRow?.muted === true) {
        res.status(200).send('Skipped: muted');
        return;
      }

      const activeChatId = activeChatSnap.val();
      if (activeChatId && String(activeChatId) === String(record.chat_id)) {
        res.status(200).send('Skipped: recipient on this chat');
        return;
      }

      const fcmToken = tokenSnap.val();
      if (!fcmToken || typeof fcmToken !== 'string') {
        res.status(200).send('Skipped: no fcmToken');
        return;
      }

      const senderName = chatRow?.receiver_name || 'Someone';

      await admin.messaging().send({
        token: fcmToken,
        notification: {
          title: senderName,
          body: previewFor(record),
        },
        data: {
          type: 'private_message',
          chatId: String(record.chat_id || ''),
          senderId: String(senderId),
          messageId: String(record.id || ''),
        },
        android: {
          priority: 'high',
          notification: { sound: 'default', channelId: 'messages' },
        },
        apns: {
          payload: { aps: { sound: 'default' } },
        },
      });

      res.status(200).send('OK');
    } catch (err) {
      console.error('[notifyNewMessage] error:', err);
      res.status(500).send('Error');
    }
  });


// =====================================================================
// notifyGroupNewMessage — group fan-out push
//
// Per message (2026-10-19, group lag): one Firestore read (memberIds), one
// group_members + one group_meta_data query and the activeGroupChats node,
// then fcmTokens from a per-instance cache, so a busy group re-reads none.
// Every message pushes (so the last one in a burst always arrives), and the
// Android `tag` / iOS `apns-collapse-id` replace the group's previous
// notification in the tray instead of stacking a pile of them.
// =====================================================================
const TOKEN_TTL_MS = 10 * 60 * 1000;
const TOKEN_CACHE_MAX = 5000;
const ACTIVITY_WRITE_EVERY_MS = 60 * 60 * 1000;
// Fewer group pushes (owner 2026-12-03, same rule as MM2 and Adopt Me): a
// member gets pushes for a group only while at most UNREAD_PUSH_CAP messages
// wait unread there (group_meta_data.unread_count; opening the chat zeroes
// it), so roughly the first three, then quiet until they open the group. A
// reply to a member's own message always reaches that member (mute still wins).
const UNREAD_PUSH_CAP = 3;
const _tokenCache = new Map(); // uid → { token | null, at }
// Group pushes stay English for everyone (owner 2026-11-29): reading every
// member's language slowed group pushes (Adopt Me 0.55 s → 1.1 s). Group pushes
// are mostly the sender's own words; private chats, trades and other pushes
// keep each player's language.
const GROUP_PUSH_LANG = 'en';

// fcmTokens for `uids`, cached per instance for TOKEN_TTL_MS.
async function tokensFor(uids, { rtdb, now, cache }) {
  const out = new Map();
  const miss = [];
  for (const uid of uids) {
    const c = cache.get(uid);
    if (c && now - c.at < TOKEN_TTL_MS) {
      if (c.token) out.set(uid, c.token);
    } else {
      miss.push(uid);
    }
  }
  if (cache.size + miss.length > TOKEN_CACHE_MAX) cache.clear();
  const snaps = await Promise.all(
    miss.map((uid) => rtdb.ref(`/users/${uid}/fcmToken`).once('value').catch(() => null)),
  );
  miss.forEach((uid, i) => {
    const v = snaps[i]?.val?.();
    const token = typeof v === 'string' && v ? v : null;
    cache.set(uid, { token, at: now });
    if (token) out.set(uid, token);
  });
  return out;
}

async function handleGroupPush(record, deps) {
  const { firestore, rtdb, supabase, messaging, now = Date.now(), cache = _tokenCache } = deps;
  const groupId = record.group_id;
  const senderId = record.sender_id;
  const senderName = record.sender_name; // fallback is per language below
  if (!groupId || !senderId) return 'Skipped: missing group/sender';

  const groupSnap = await firestore.doc(`groups/${groupId}`).get();
  if (!groupSnap.exists) return 'Skipped: group not found';
  const group = groupSnap.data() || {};

  // A message makes the group active again: cleanupInactiveGroups deletes
  // groups quiet for 15 days and the app counts down from lastActivityAt.
  // At most one write an hour per group.
  if (!(Number(group.lastActivityAt) > now - ACTIVITY_WRITE_EVERY_MS)) {
    try {
      await firestore.doc(`groups/${groupId}`).update({ lastActivityAt: now });
    } catch (e) {
      console.warn(`lastActivityAt ${groupId}: ${e.message}`);
    }
  }

  let memberIds = [...new Set((group.memberIds || []).filter((id) => id && id !== senderId))];
  if (memberIds.length === 0) return 'Skipped: no other members';

  // Parallel: verified members (supabase/044), mute flags + group name, and
  // who's on this group's chat screen right now (they see it inline).
  const replyToId = record.reply_to && typeof record.reply_to === 'object' ? record.reply_to.id : null;
  const [verifiedResult, metaResult, activeGroupSnap, replyResult] = await Promise.all([
    supabase.from('group_members').select('user_id, role').eq('group_id', groupId),
    supabase.from('group_meta_data').select('user_id, muted, group_name, unread_count').eq('group_id', groupId).in('user_id', memberIds),
    rtdb.ref(`/activeGroupChats/${groupId}`).once('value'),
    // Only for replies: who wrote the message being answered.
    replyToId
      ? Promise.resolve(supabase.from('group_messages').select('sender_id').eq('id', String(replyToId))).catch(() => null)
      : Promise.resolve(null),
  ]);
  const repliedToUid = replyResult?.data?.[0]?.sender_id || null;

  // Only server-verified members get the push, so an account that added
  // itself to memberIds sees no preview. Groups not synced yet (no creator
  // row) keep the memberIds list.
  const verifiedRows = verifiedResult?.data || [];
  if (verifiedRows.some((r) => r.role === 'creator')) {
    const verified = new Set(verifiedRows.map((r) => r.user_id));
    memberIds = memberIds.filter((id) => verified.has(id));
    if (memberIds.length === 0) return 'Skipped: no other verified members';
  }

  const mutedSet = new Set();
  const cappedSet = new Set();
  let groupName = null; // fallback is per language below
  for (const r of metaResult?.data || []) {
    if (r.muted) mutedSet.add(r.user_id);
    if ((Number(r.unread_count) || 0) > UNREAD_PUSH_CAP && r.user_id !== repliedToUid) cappedSet.add(r.user_id);
    if (r.group_name) groupName = r.group_name;
  }
  const activeMap = activeGroupSnap?.val?.() || {};
  const wanted = memberIds.filter((id) => !mutedSet.has(id) && !cappedSet.has(id) && activeMap[id] !== true);
  if (wanted.length === 0) return 'Skipped: all muted, active in chat or over the unread cap';

  const tokens = await tokensFor(wanted, { rtdb, now, cache });
  const lang = GROUP_PUSH_LANG;
  const text = {
    title: `${senderName || T(lang, 'someone')} • ${groupName || T(lang, 'groupChat')}`,
    body: previewFor(record, lang),
  };
  const collapseId = String(groupId).slice(0, 64);
  const sendTo = wanted.filter((uid) => tokens.has(uid));
  const messages = sendTo.map((uid) => {
    return {
      token: tokens.get(uid),
      notification: { ...text },
      data: {
        type: 'group_message',
        groupId: String(groupId),
        senderId: String(senderId),
        messageId: String(record.id || ''),
      },
      android: {
        priority: 'high',
        notification: { sound: 'default', channelId: 'messages', tag: `group_${collapseId}` },
      },
      apns: {
        headers: { 'apns-collapse-id': collapseId },
        payload: { aps: { sound: 'default', 'thread-id': collapseId } },
      },
    };
  });

  for (let i = 0; i < messages.length; i += 500) {
    const res = await messaging.sendEach(messages.slice(i, i + 500));
    (res?.responses || []).forEach((r, j) => {
      const code = r?.error?.code || '';
      if (!r?.success && /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(code)) {
        cache.delete(sendTo[i + j]); // re-read that token next time
      }
    });
  }

  if (sendTo.length === 0) return 'Skipped: no fcm tokens';
  return `OK: ${sendTo.length} sent`;
}

exports.notifyGroupNewMessage = functions
  .runWith({ ...RUN_OPTIONS, timeoutSeconds: 60 })
  .https.onRequest(async (req, res) => {
    const record = validateWebhookOr401(req, res);
    if (!record) return;
    try {
      const db = admin.database();
      const result = await handleGroupPush(record, {
        firestore: admin.firestore(),
        rtdb: { ref: (p) => db.ref(p) },
        supabase: getSupabase(),
        messaging: admin.messaging(),
        now: Date.now(),
      });
      res.status(200).send(result);
    } catch (err) {
      console.error('[notifyGroupNewMessage] error:', err);
      res.status(500).send('Error');
    }
  });

exports._internal = { handleGroupPush, tokensFor, previewFor };
