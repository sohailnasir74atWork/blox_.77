// Group message body backend — Supabase-native.
//
// Replaces the RTDB /group_messages/{groupId}/messages/{key} subtree
// with a flat Postgres table. Same shape as private_messages /
// public chat: idempotent sends via client_msg_id, soft-delete with
// audit trail, realtime INSERT/UPDATE/DELETE filtered by group_id.
//
// Schema: supabase/010_group_messages.sql
//
// Notification CF: this module does NOT send pushes. Configure a
// Database Webhook in Supabase (dashboard → Database → Webhooks) on
// INSERT of public.group_messages that POSTs to the rewritten
// notifyGroupNewMessage Cloud Function HTTPS endpoint. The CF reads
// the group's memberIds from Firestore + each member's mute flag from
// chat_meta_data (per-user) — see HANDOFF.md.
//
// API surface mirrors what GroupChatScreen.jsx + GroupMessageList
// already consume (id + senderId + sender + avatar + text + imageUrl
// + fruits + replyTo + timestamp + isPro + roblox_username_verified +
// hasRecentGameWin + isCreator).

import { supabase } from './client';
import { openResilientChannel } from './resilientChannel';
import { uuidv4 } from './uuid';
import { reportChatMessage } from './messageReports';
import {
  stickersSupported, markStickersUnsupported, isMissingStickerRpc,
  stickersUnavailableError, withoutGifColumn, selectWithGifFallback,
} from './stickerSupport';

const PAGE_SIZE_DEFAULT = 25;

// Explicit column list for reads — avoids select('*') egress on every page
// of group history. Must list exactly the columns fromGroupMessageRow() reads.
const GROUP_MSG_COLS =
  'id, client_msg_id, group_id, sender_id, sender_name, sender_avatar, text, image_url, gif, fruits, reply_to, is_pro, roblox_username_verified, has_recent_game_win, last_game_win_at, is_creator, os, deleted, created_at';
// Before 050 there is no `gif` column (see stickerSupport.js).
const GROUP_MSG_COLS_NO_GIF = withoutGifColumn(GROUP_MSG_COLS);
const groupMsgCols = (withGif) => (withGif ? GROUP_MSG_COLS : GROUP_MSG_COLS_NO_GIF);

// =====================================================================
// Row mapper
// =====================================================================
// DB columns (snake_case) → camelCase shape the UI consumes today.
// Field names match what GroupChatScreen.jsx wrote to RTDB so
// GroupMessageList works without changes.
export function fromGroupMessageRow(row) {
  if (!row) return null;
  const ts = row.created_at ? new Date(row.created_at).getTime() : Date.now();
  return {
    id: row.id,
    clientMsgId: row.client_msg_id ?? null,
    groupId: row.group_id,
    senderId: row.sender_id,
    sender: row.sender_name ?? null,
    avatar: row.sender_avatar ?? null,
    text: row.text ?? null,
    imageUrl: row.image_url ?? null,
    gif: row.gif ?? null,    // sticker URL (050)
    fruits: Array.isArray(row.fruits) ? row.fruits : [],
    replyTo: row.reply_to ?? null,
    isPro: !!row.is_pro,
    robloxUsernameVerified: !!row.roblox_username_verified,
    hasRecentGameWin: !!row.has_recent_game_win,
    lastGameWinAt: row.last_game_win_at ?? null,
    isCreator: !!row.is_creator,
    OS: row.os ?? null,
    deleted: !!row.deleted,
    timestamp: ts,           // ms epoch — UI sort key
    // Raw Postgres timestamptz (microsecond precision). `timestamp` above
    // truncates to ms, which is fine for sorting but loses the sub-ms digits
    // the keyset cursors compare against — two messages in the same
    // millisecond would round to an identical cursor and one of them would
    // be skipped by the `created_at.lt/gt` filter. Cursors use this field.
    createdAt: row.created_at ?? null,
  };
}

function toInsertPayload({
  groupId, clientMsgId, senderId, m,
}) {
  return {
    group_id: groupId,
    client_msg_id: clientMsgId ?? null,
    sender_id: senderId,
    text: m.text ?? null,
    image_url: m.imageUrl ?? null,
    fruits: m.fruits ?? [],
    reply_to: m.replyTo ?? null,
    sender_name: m.sender ?? null,
    sender_avatar: m.avatar ?? null,
    is_pro: !!m.isPro,
    roblox_username_verified: !!m.robloxUsernameVerified,
    has_recent_game_win: !!m.hasRecentGameWin,
    last_game_win_at: m.lastGameWinAt ?? null,
    is_creator: !!m.isCreator,
    os: m.OS ?? null,
  };
}

export function newClientMsgId() {
  return uuidv4();
}

// =====================================================================
// Reads
// =====================================================================

// Initial / paginated load. `before` is a cursor: { createdAt, id }
// returned by the previous page's last (oldest) row.
export async function loadGroupMessages(groupId, { limit = PAGE_SIZE_DEFAULT, before = null } = {}) {
  if (!groupId) return [];
  const { data, error } = await selectWithGifFallback('group_messages', (withGif) => {
    let q = supabase
      .from('group_messages')
      .select(groupMsgCols(withGif))
      .eq('group_id', groupId)
      .eq('deleted', false)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit);

    if (before?.createdAt) {
      q = q.or(
        `created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})`,
      );
    }
    return q;
  });
  if (error) {
    console.warn('[groupMessagesBackend] loadGroupMessages error:', error.message);
    return [];
  }
  return (data || []).map(fromGroupMessageRow);
}

// Everything from `fromCreatedAt` (inclusive) up to the `before` cursor, so
// jumping to an older pinned message can fill the gap in one read instead of
// paging 10 at a time. Capped: past `limit` the caller gives up on the jump.
// Newest-first, same contract as loadGroupMessages.
export async function loadGroupMessagesBetween(groupId, { fromCreatedAt, before = null, limit = 300 } = {}) {
  if (!groupId || !fromCreatedAt) return [];
  const { data, error } = await selectWithGifFallback('group_messages', (withGif) => {
    let q = supabase
      .from('group_messages')
      .select(groupMsgCols(withGif))
      .eq('group_id', groupId)
      .eq('deleted', false)
      .gte('created_at', fromCreatedAt)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit);
    if (before?.createdAt) {
      q = q.or(
        `created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})`,
      );
    }
    return q;
  });
  if (error) {
    console.warn('[groupMessagesBackend] loadGroupMessagesBetween error:', error.message);
    return [];
  }
  return (data || []).map(fromGroupMessageRow);
}

// Catch-up fetch — everything NEWER than `after` ({ createdAt, id }).
//
// The realtime channel is only open while the chat screen is focused and the
// app is foregrounded. Anything posted outside that window never arrives as
// an INSERT event, so on refocus/resume we have to pull the gap explicitly or
// those messages stay missing until a manual refresh.
//
// Returns newest-first (same contract as loadGroupMessages) plus a `gapped`
// flag: when more than `limit` messages were missed, the rows we got are the
// newest ones and are NOT contiguous with what the caller still holds, so
// stitching them in would leave a hole. The caller reloads from scratch
// instead.
export async function loadGroupMessagesSince(groupId, after, { limit = 50 } = {}) {
  if (!groupId || !after?.createdAt) return { rows: [], gapped: false };

  const { data, error } = await selectWithGifFallback('group_messages', (withGif) => supabase
    .from('group_messages')
    .select(groupMsgCols(withGif))
    .eq('group_id', groupId)
    .eq('deleted', false)
    .or(
      `created_at.gt.${after.createdAt},and(created_at.eq.${after.createdAt},id.gt.${after.id})`,
    )
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit + 1)); // +1 probe row tells us whether we truncated

  if (error) {
    console.warn('[groupMessagesBackend] loadGroupMessagesSince error:', error.message);
    return { rows: [], gapped: false };
  }

  const raw = data || [];
  const gapped = raw.length > limit;
  return { rows: raw.slice(0, limit).map(fromGroupMessageRow), gapped };
}

// =====================================================================
// Realtime
// =====================================================================

// Subscribe to INSERT / UPDATE / DELETE for a group. Topic is
// per-call random so two screens subscribing to the same group don't
// collide on supabase-js's channel cache.
export function subscribeToGroupMessages(groupId, { onInsert, onUpdate, onDelete, onStatus } = {}) {
  if (!groupId) return () => {};

  let cancelled = false;
  const topic = () => `group:${groupId}:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  // Rejoins by itself when Realtime drops the subscription (resilientChannel.js).
  const close = openResilientChannel({ topic, label: 'groupMessages', onStatus, bind: (ch) => ch
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'group_messages', filter: `group_id=eq.${groupId}` },
      (payload) => { if (!cancelled) onInsert?.(fromGroupMessageRow(payload.new)); },
    )
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'group_messages', filter: `group_id=eq.${groupId}` },
      (payload) => { if (!cancelled) onUpdate?.(fromGroupMessageRow(payload.new)); },
    )
    .on(
      'postgres_changes',
      { event: 'DELETE', schema: 'public', table: 'group_messages', filter: `group_id=eq.${groupId}` },
      (payload) => {
        if (cancelled) return;
        const id = payload.old?.id;
        if (id) onDelete?.(id);
      },
    ) });

  return () => {
    cancelled = true;
    close();
  };
}

// =====================================================================
// Writes
// =====================================================================

// Send a message via SECURITY DEFINER RPC (012_send_group_message.sql).
// Replaces the prior direct .insert() — which hit `42501 RLS` for any
// member without a populated group_meta_data row (is_group_member()
// gate). The RPC self-validates that the caller is the sender and
// stamps sender_id from firebase_uid(). Idempotent: ON CONFLICT DO
// NOTHING + a fallback select via UNIQUE(group_id, client_msg_id) so
// retries return the existing row.
export async function sendGroupMessage({
  groupId, senderId, message, clientMsgId = null,
}) {
  if (!groupId || !senderId || !message) {
    throw new Error('sendGroupMessage: groupId + senderId + message required');
  }

  const cmid = clientMsgId ?? newClientMsgId();

  // Stickers go through send_group_sticker (050), which checks the URL and
  // then calls send_group_message, so every send rule there still applies.
  // Before 050 the rpc is missing: the send fails as not allowed and the
  // sticker button hides (stickerSupport.js).
  if (message.gif) {
    if (!stickersSupported('group_messages')) throw stickersUnavailableError();
    const { data, error } = await supabase.rpc('send_group_sticker', {
      p_group_id: groupId,
      p_client_msg_id: cmid,
      p_gif: message.gif,
      p_reply_to: message.replyTo ?? null,
      p_sender_name: message.sender ?? null,
      p_sender_avatar: message.avatar ?? null,
      p_is_pro: !!message.isPro,
      p_roblox_username_verified: !!message.robloxUsernameVerified,
      p_has_recent_game_win: !!message.hasRecentGameWin,
      p_last_game_win_at: message.lastGameWinAt ?? null,
      p_is_creator: !!message.isCreator,
      p_os: message.OS ?? null,
    });
    if (isMissingStickerRpc(error)) {
      markStickersUnsupported('group_messages');
      throw stickersUnavailableError();
    }
    if (error) throw error;
    return fromGroupMessageRow(data);
  }

  const { data, error } = await supabase.rpc('send_group_message', {
    p_group_id: groupId,
    p_client_msg_id: cmid,
    p_text: message.text ?? null,
    p_image_url: message.imageUrl ?? null,
    p_fruits: message.fruits ?? [],
    p_reply_to: message.replyTo ?? null,
    p_sender_name: message.sender ?? null,
    p_sender_avatar: message.avatar ?? null,
    p_is_pro: !!message.isPro,
    p_roblox_username_verified: !!message.robloxUsernameVerified,
    p_has_recent_game_win: !!message.hasRecentGameWin,
    p_last_game_win_at: message.lastGameWinAt ?? null,
    p_is_creator: !!message.isCreator,
    p_os: message.OS ?? null,
  });

  if (error) throw error;
  return fromGroupMessageRow(data);
}

// supabase/044 rpcs. Until 044 is applied they don't exist and we fall back
// to the old direct UPDATE (which only ever worked for the sender or staff).
const rpcMissing = (error) => {
  const code = error?.code || '';
  if (code === 'PGRST202' || code === '42883') return true;
  return (error?.message || '').toLowerCase().includes('could not find the function');
};

// Soft-delete a single message: the sender, the group's creator or Senior
// Mod+ (delete_group_message, supabase/044). Realtime UPDATE with
// deleted=true notifies all members; UI removes the row.
export async function softDeleteGroupMessage(messageId, deletedBy = null) {
  if (!messageId) return;
  const { error: rpcError } = await supabase.rpc('delete_group_message', { p_message_id: messageId });
  if (!rpcError) return;
  if (!rpcMissing(rpcError)) throw rpcError;
  const { error } = await supabase
    .from('group_messages')
    .update({
      deleted: true,
      deleted_at: new Date().toISOString(),
      deleted_by: deletedBy,
    })
    .eq('id', messageId);
  if (error) throw error;
}

// Soft-delete the last N (≤ 500) live messages from a sender in a group: the
// group's creator or Senior Mod+ (delete_group_messages_by_sender, 044).
export async function softDeleteGroupMessagesBySender(groupId, senderId, {
  limit = 60, deletedBy = null,
} = {}) {
  if (!groupId || !senderId) return { count: 0 };

  const { data: n, error: rpcError } = await supabase.rpc('delete_group_messages_by_sender', {
    p_group_id: groupId,
    p_sender_id: senderId,
    p_limit: limit,
  });
  if (!rpcError) return { count: n || 0 };
  if (!rpcMissing(rpcError)) throw rpcError;

  const { data, error: selectErr } = await supabase
    .from('group_messages')
    .select('id')
    .eq('group_id', groupId)
    .eq('sender_id', senderId)
    .eq('deleted', false)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (selectErr) throw selectErr;
  if (!data?.length) return { count: 0 };

  const ids = data.map((r) => r.id);
  const { error: updateErr } = await supabase
    .from('group_messages')
    .update({
      deleted: true,
      deleted_at: new Date().toISOString(),
      deleted_by: deletedBy,
    })
    .in('id', ids);
  if (updateErr) throw updateErr;
  return { count: ids.length };
}

// Deleting a whole group: the server does it (functions/groupMembership.js →
// supabase/044 purge_group_chat) when the Firestore group doc is deleted. The
// old client-side softDeleteAllInGroup (select every id, then .in('id', ids))
// failed past 1,000 rows and for non-staff owners.

// Report a group message through the report_message rpc (supabase/034).
// Returns { action: 'reported' | 'deleted', count }.
export async function reportGroupMessage(messageId, reporterId = null, reason = null) {
  if (!messageId) throw new Error('reportGroupMessage: messageId required');
  return reportChatMessage('group_messages', messageId, { reporterId, reason });
}
