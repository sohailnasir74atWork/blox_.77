/**
 * modFeedback.js — Fair feedback about MODs and JMDs (2026-11-28).
 *
 * Replaces the thumbs up/down and "% positive" on the Moderators screen
 * (RTDB mod_votes_*, which older builds still write). Players can:
 *   - thank a mod (one tap, once per mod per 30 days)
 *   - leave a public thank-you note: positive tags + optional text. An admin
 *     approves every note before anyone sees it; it shows as "Anonymous player".
 *   - send private feedback (1-5 stars, tags, comment) only admins read.
 * A mod sees only their own monthly average, and only once 5+ fair ratings
 * exist. Admins handle everything in Admin Dashboard → Staff → Mod feedback.
 *
 * Server: supabase/065_mod_feedback.sql decides every rule. This file only
 * calls the RPCs and caches the Moderators screen summary (10 min).
 */

import { supabase } from '../Supabase/client';

let storage;
try {
  const { createMMKV } = require('react-native-mmkv');
  storage = createMMKV({ id: 'mod_feedback' });
} catch (e) {
  const mem = new Map();
  storage = {
    getString: (k) => mem.get(k),
    set: (k, v) => mem.set(k, v),
    remove: (k) => mem.delete(k),
  };
}

// Kept in step with _mfb_rules() in 065_mod_feedback.sql
// (__tests__/modFeedback.test.js checks).
export const PUBLIC_TAGS = [
  { key: 'kind', emoji: '💛' },
  { key: 'fair', emoji: '⚖️' },
  { key: 'clear', emoji: '📘' },
  { key: 'helpful', emoji: '🤝' },
  { key: 'fast', emoji: '⚡' },
];
export const PRIVATE_TAGS = [
  { key: 'fair', emoji: '⚖️', positive: true },
  { key: 'kind', emoji: '💛', positive: true },
  { key: 'clear', emoji: '📘', positive: true },
  { key: 'too_strict', emoji: '🧊', positive: false },
  { key: 'rude', emoji: '😠', positive: false },
  { key: 'abuse', emoji: '🚫', positive: false },
  { key: 'unfair', emoji: '⛔', positive: false },
];
export const FLAG_REASONS = ['untrue', 'abusive', 'personal', 'spam'];
export const LIMITS = {
  publicMin: 10, publicMax: 200, privateMax: 500, maxTags: 3, windowDays: 30,
  disputeMin: 5, disputeMax: 300,
};

const SUMMARY_TTL_MS = 10 * 60 * 1000;
const summaryKey = (uid) => `summary:${uid || 'anon'}`;
const EMPTY_SUMMARY = { mods: {}, thanked: [], self: null };

const PUBLIC_BY_KEY = Object.fromEntries(PUBLIC_TAGS.map((x) => [x.key, x]));
const PRIVATE_BY_KEY = Object.fromEntries(PRIVATE_TAGS.map((x) => [x.key, x]));
export const tagEmoji = (key) => PUBLIC_BY_KEY[key]?.emoji || PRIVATE_BY_KEY[key]?.emoji || '🏷️';

/** i18n labels. Public tags are compliments; private tags are short words. */
export const tagLabel = (t, key) => t(`mod_feedback.tag_${key}`);
export const privateTagLabel = (t, key) => t(`mod_feedback.ptag_${key}`);
export const flagLabel = (t, key) => t(`mod_feedback.flag_${key}`);

/** The `n` most-picked public tags in a mod's tag counts, biggest first. */
export const topCompliments = (tags, n = 2) =>
  PUBLIC_TAGS
    .filter((x) => tags?.[x.key] > 0)
    .map((x) => ({ ...x, count: tags[x.key] }))
    .sort((a, b) => b.count - a.count)
    .slice(0, n);

/**
 * "Your feedback this month: ★4.6 from 7 players · top: Kind, Fair", or
 * "Not enough feedback yet this month". `month` comes from the server.
 */
export const monthText = (t, month) => {
  if (!month?.enough) return t('mod_feedback.month_not_enough');
  const top = (month.top || []).map((k) => privateTagLabel(t, k)).join(', ');
  const base = t('mod_feedback.month_summary', { avg: Number(month.avg).toFixed(1), count: month.count });
  return top ? `${base} · ${t('mod_feedback.month_top', { tags: top })}` : base;
};

const deviceId = async () => {
  try {
    const { getDeviceFingerprint } = require('./deviceFingerprint');
    return (await getDeviceFingerprint()) || null;
  } catch (e) {
    return null;
  }
};

const readCache = (uid) => {
  try {
    const raw = storage.getString(summaryKey(uid));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
};
const writeCache = (uid, data, at = Date.now()) => {
  try { storage.set(summaryKey(uid), JSON.stringify({ at, data })); } catch (e) { /* ignore */ }
};

// ── Reads ─────────────────────────────────────────────────────────────────

/**
 * { mods: { modUid: { notes, thanks, tags } }, thanked: [modUid], self }
 * for the Moderators screen. One call, cached 10 min per account; never
 * throws (an old copy or an empty summary on failure).
 */
export const getSummary = async ({ uid = null, force = false } = {}) => {
  const cached = readCache(uid);
  if (!force && cached && Date.now() - cached.at < SUMMARY_TTL_MS) return cached.data;
  try {
    const { data, error } = await supabase.rpc('mod_feedback_summary');
    if (error) throw error;
    const out = {
      mods: data?.mods && typeof data.mods === 'object' ? data.mods : {},
      thanked: Array.isArray(data?.thanked) ? data.thanked : [],
      self: data?.self || null,
    };
    writeCache(uid, out);
    return out;
  } catch (e) {
    return cached?.data || EMPTY_SUMMARY;
  }
};

/** A mod's page: { items, stats, isSelf, mine, myPrivate, thankedAt, actedOnMe, month }. Throws on network errors. */
export const listNotes = async (modUid) => {
  const { data, error } = await supabase.rpc('mod_feedback_list', { p_mod: modUid, p_before: null, p_limit: 20 });
  if (error) throw error;
  return data || { items: [], stats: { notes: 0, thanks: 0, tags: {} }, isSelf: false, mine: null, myPrivate: null };
};

// ── Actions. Each returns {ok, reason?, ...}; throws on network errors. ────

/** Thank a mod. Keeps the cached summary in step so the card updates at once. */
export const thankMod = async (modUid, uid = null) => {
  const device = await deviceId();
  if (!device) return { ok: false, reason: 'device' };
  const { data, error } = await supabase.rpc('mod_feedback_thank', { p_mod: modUid, p_device: device });
  if (error) throw error;
  if (data?.ok) {
    const cached = readCache(uid);
    if (cached?.data) {
      const d = cached.data;
      const thanked = d.thanked.includes(modUid) ? d.thanked : [...d.thanked, modUid];
      const mods = { ...d.mods };
      if (!data.already && Number.isFinite(data.thanks)) {
        mods[modUid] = { notes: 0, tags: {}, ...(mods[modUid] || {}), thanks: data.thanks };
      }
      writeCache(uid, { ...d, thanked, mods }, cached.at);
    }
  }
  return data || { ok: false, reason: 'unknown' };
};

/** Public thank-you note (positive tags + optional text). Always waits for an admin. */
export const submitNote = async (modUid, tags, body) => {
  const device = await deviceId();
  if (!device) return { ok: false, reason: 'device' };
  const { data, error } = await supabase.rpc('mod_feedback_submit', {
    p_mod: modUid,
    p_kind: 'public',
    p_tags: tags,
    p_body: String(body || '').slice(0, LIMITS.publicMax),
    p_device: device,
    p_stars: null,
  });
  if (error) throw error;
  return data || { ok: false, reason: 'unknown' };
};

/** Private feedback for admins: 1-5 stars, optional tags and comment. */
export const submitPrivate = async (modUid, stars, tags, body) => {
  const device = await deviceId();
  if (!device) return { ok: false, reason: 'device' };
  const { data, error } = await supabase.rpc('mod_feedback_submit', {
    p_mod: modUid,
    p_kind: 'private',
    p_tags: tags,
    p_body: String(body || '').slice(0, LIMITS.privateMax),
    p_device: device,
    p_stars: stars,
  });
  if (error) throw error;
  return data || { ok: false, reason: 'unknown' };
};

/** A player reports a note; the mod it is about disputes it (free-text reason). */
export const flagNote = async (id, reason) => {
  const { data, error } = await supabase.rpc('mod_feedback_flag', { p_id: id, p_reason: reason });
  if (error) throw error;
  return data || { ok: false, reason: 'unknown' };
};

// Admin only (the server checks; these just call).
export const adminOverview = async () => {
  const { data, error } = await supabase.rpc('mod_feedback_admin_overview');
  if (error) throw error;
  return data || { reports: 0, review: 0, mods: [] };
};

export const adminQueue = async (view, { mod = null, before = null } = {}) => {
  const { data, error } = await supabase.rpc('mod_feedback_admin_queue', {
    p_view: view, p_mod: mod, p_before: before, p_limit: 20,
  });
  if (error) throw error;
  return data || { items: [], next: null };
};

/** action: 'approve' | 'remove' (public notes) or 'close' (private feedback). */
export const adminAct = async (id, action, note = null) => {
  const { data, error } = await supabase.rpc('mod_feedback_admin_act', {
    p_id: id, p_action: action, p_note: note,
  });
  if (error) throw error;
  return data || { ok: false, reason: 'unknown' };
};

/** What to tell the player when the server says no. */
export const reasonText = (t, res) => {
  switch (res?.reason) {
    case 'too_short': return t('mod_feedback.err_too_short', { count: res.min ?? LIMITS.publicMin });
    case 'too_long': return t('mod_feedback.err_too_long', { count: res.max ?? LIMITS.publicMax });
    case 'bad_tags': return t('mod_feedback.err_tags');
    case 'bad_stars': return t('mod_feedback.err_stars');
    case 'words': return t('mod_feedback.err_words');
    case 'device': return t('mod_feedback.err_device');
    case 'self': return t('mod_feedback.err_self');
    case 'not_staff': return t('mod_feedback.err_not_staff');
    case 'too_new': return t('mod_feedback.err_too_new', { count: res.days ?? 7 });
    case 'banned': return t('mod_feedback.err_banned');
    case 'muted': return t('mod_feedback.err_muted');
    case 'device_used': return t('mod_feedback.err_device_used');
    case 'limit': return t('mod_feedback.err_limit');
    case 'removed': return t('mod_feedback.err_removed');
    case 'own': return t('mod_feedback.err_own');
    case 'not_found': return t('mod_feedback.err_not_found');
    case 'bad_reason': return t('mod_feedback.err_reason', { count: LIMITS.disputeMin });
    default: return t('mod_feedback.err_generic');
  }
};
