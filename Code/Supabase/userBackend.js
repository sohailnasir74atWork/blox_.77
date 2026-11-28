// User profile backend — Supabase mirror of the RTDB /users/{uid}
// subtree split across 8 tables (user_identity, user_roblox, user_roles,
// user_cosmetics, user_notifications, user_settings, user_badges,
// user_blocks). See supabase/003_users_split.sql.
//
// READ-ONLY from the client. RTDB stays the source of truth for /users —
// the app keeps writing to /users/{uid} as today, mirrorUsersToSupabase
// (Cloud Function) tails those writes and upserts here. This module
// only provides reads, so flipping a caller from RTDB→Supabase is a
// one-line transport change without touching any write paths or the
// existing CFs that depend on /users.
//
// Convention: snake_case on the wire, camelCase shape returned to
// callers (matches what existing UI code already consumes from RTDB).
//
// Returns null on miss/error so callers can fall back to RTDB per-uid
// — same failure-mode contract as the legacy profileCache lookups.
//
// Fields deliberately NOT here (still on RTDB):
//   * fcmToken, isTokenInvalid (notification CF dependency)
//   * coins, rewardPoints, xp, dailyStars, purchases (economy)
//   * cosmetics inventory / shop (write-heavy)
//   * checkin (small)
//   * selectedFruits (game state)

import { supabase } from './client';

// Explicit column lists per table — one per from*Row() mapper below. Selecting
// only the columns the mapper reads (instead of select('*')) trims egress on
// these hot, batched profile-hydration reads (online list, leaderboard, chat
// headers). Keep in sync with the mappers when a column is added.
// No email: nothing on the client used it, and since supabase/029 the
// user_identity view returns it only to the owner and staff.
const IDENTITY_COLS = 'uid, display_name, avatar, is_block, created_at_ms, last_activity_ms, online, os, last_game_win_ms';
// is_helper + custom_title come from supabase/045_helper_role.sql. Before it
// is applied PostgREST rejects the whole select (42703), so the roles reads
// fall back to the older list for the rest of the session (rolesColsFor).
// badge_styles + custom_badges come from supabase/058_worn_badges.sql (mod
// badge colours + custom badges); same fallback one step earlier.
const ROLES_COLS = 'uid, is_admin, is_cmsr, is_moderator, is_baby_mod, is_trusted, is_grinder, is_raider, is_helper, custom_title, badge_styles, custom_badges';
const ROLES_COLS_PRE_058 = 'uid, is_admin, is_cmsr, is_moderator, is_baby_mod, is_trusted, is_grinder, is_raider, is_helper, custom_title';
const ROLES_COLS_PRE_045 = 'uid, is_admin, is_cmsr, is_moderator, is_baby_mod, is_trusted, is_grinder, is_raider';
let rolesCols = ROLES_COLS;
// Called with a failed roles select: the column list to retry with, or null.
const rolesColsFor = (error) => {
  if (error?.code !== '42703') return null;
  const msg = error?.message || '';
  if (rolesCols === ROLES_COLS && /badge_styles|custom_badges/.test(msg)) {
    console.warn('[userBackend] supabase/058 not applied: roles without badge_styles/custom_badges');
    rolesCols = ROLES_COLS_PRE_058;
    return rolesCols;
  }
  if (rolesCols !== ROLES_COLS_PRE_045 && /is_helper|custom_title/.test(msg)) {
    console.warn('[userBackend] supabase/045 not applied: roles without is_helper/custom_title');
    rolesCols = ROLES_COLS_PRE_045;
    return rolesCols;
  }
  return null;
};
// card_score + card_showcase come from supabase/057_fruit_cards.sql (Fruit
// Cards on the profile drawer). Same fallback as the roles list: before 057
// is applied the whole select would fail (42703), so the cosmetics reads drop
// the two columns for the rest of the session (cosmeticsColsFor).
const COSMETICS_COLS = 'uid, top_badge, is_pro, profile_frame, chat_text_color, trade_card_bg, profile_banner, chat_bubble_bg, card_score, card_showcase';
const COSMETICS_COLS_PRE_057 = 'uid, top_badge, is_pro, profile_frame, chat_text_color, trade_card_bg, profile_banner, chat_bubble_bg';
let cosmeticsCols = COSMETICS_COLS;
// Called with a failed cosmetics select: the column list to retry with, or null.
const cosmeticsColsFor = (error) => {
  const missing057 = cosmeticsCols !== COSMETICS_COLS_PRE_057 && error?.code === '42703' &&
    /card_score|card_showcase/.test(error?.message || '');
  if (!missing057) return null;
  console.warn('[userBackend] supabase/057 not applied: cosmetics without card_score/card_showcase');
  cosmeticsCols = COSMETICS_COLS_PRE_057;
  return cosmeticsCols;
};
const ROBLOX_COLS = 'uid, roblox_username, roblox_user_id, roblox_username_verified';
const SETTINGS_COLS = 'uid, is_reminder_enabled, is_selected_reminder_enabled';
const NOTIFICATIONS_COLS = 'uid, is_token_invalid, mute_trade_notifs, notification_settings';

// =================================================================
// WAVE 1 — identity (display name, avatar, basic profile)
// =================================================================

export function fromIdentityRow(row) {
  if (!row) return null;
  return {
    uid: row.uid,
    displayName: row.display_name ?? null,
    avatar: row.avatar ?? null,
    isBlock: !!row.is_block,
    createdAt: row.created_at_ms ?? null,
    lastactivity: row.last_activity_ms ?? null,    // matches RTDB key
    online: !!row.online,
    OS: row.os ?? null,
    // Mirrored from RTDB users/{uid}/lastGameWinAt (2026-09). Older rows have
    // null here; callers treat null as "no recent win" — same as an absent
    // RTDB leaf.
    lastGameWinAt: typeof row.last_game_win_ms === 'number' ? row.last_game_win_ms : null,
  };
}

export async function getIdentity(uid) {
  if (!uid) return null;
  const { data, error } = await supabase
    .from('user_identity')
    .select(IDENTITY_COLS)
    .eq('uid', uid)
    .maybeSingle();
  if (error) {
    if (error.code !== 'PGRST116') {
      console.warn('[userBackend] getIdentity error:', error.message);
    }
    return null;
  }
  return fromIdentityRow(data);
}

// -----------------------------------------------------------------
// Write-side helper: advance the caller's last_activity_ms heartbeat.
// Bypasses the RTDB → mirrorUsersToSupabase round-trip (which fired a
// Cloud Function invocation per heartbeat even though no other mirror
// cared). Backed by set_last_activity() in supabase/016_user_last_activity.sql
// — server-side clock is authoritative so client clock skew can't
// back-date the timestamp.
//
// Fire-and-forget from the caller's perspective. Returns the ms-epoch
// written, or 0 on failure / no auth.
// -----------------------------------------------------------------
export async function setLastActivity() {
  const { data, error } = await supabase.rpc('set_last_activity');
  if (error) {
    console.warn('[userBackend] setLastActivity error:', error.message);
    return 0;
  }
  return Number(data) || 0;
}

export async function getIdentityBatch(uids) {
  return _batchByUid('user_identity', uids, fromIdentityRow, IDENTITY_COLS);
}


// =================================================================
// WAVE 2 — roles + cosmetics
// =================================================================

export function fromRolesRow(row) {
  if (!row) return null;
  return {
    uid: row.uid,
    isAdmin: !!row.is_admin,
    // Senior Mod (one rank below Admin) reuses the pre-scaffolded is_cmsr
    // column so no Supabase schema migration is needed. RTDB
    // users/{uid}/isSeniorMod stays the source of truth; the mirror CF
    // writes it here as is_cmsr.
    isSeniorMod: !!row.is_cmsr,
    isModerator: !!row.is_moderator,
    isBabyMod: !!row.is_baby_mod,
    isTrusted: !!row.is_trusted,
    isGrinder: !!row.is_grinder,
    isRaider: !!row.is_raider,
    // Cosmetic Helper badge and the staff-given custom title (045).
    isHelper: !!row.is_helper,
    customTitle: typeof row.custom_title === 'string' && row.custom_title ? row.custom_title : null,
    // Mod badge colours + custom badges (058, mirrored from RTDB worn_badges by
    // functions/mirrorWornBadges.js). undefined = column not selected / not
    // there yet, so profileCache reads the RTDB leaf instead.
    badgeStyles: row.badge_styles === undefined ? undefined : (row.badge_styles || null),
    customBadges: row.custom_badges === undefined ? undefined : (row.custom_badges || null),
  };
}

export function fromCosmeticsRow(row) {
  if (!row) return null;
  return {
    uid: row.uid,
    topBadge: row.top_badge ?? null,
    isPro: !!row.is_pro,
    // Active shop items mirrored as jsonb from RTDB users/{uid}/shop/activeItems
    // (same object shape, incl. expiresAt). null = none / not mirrored yet.
    activeItems: {
      profileFrame: row.profile_frame ?? null,
      chatTextColor: row.chat_text_color ?? null,
      tradeCardBg: row.trade_card_bg ?? null,
      profileBanner: row.profile_banner ?? null,
      chatBubbleBg: row.chat_bubble_bg ?? null,
    },
    // Fruit Cards (057): collector score and up to 3 showcased cards, drawn on
    // the profile drawer (Code/FruitCards/ProfileShowcase.jsx).
    cardScore: Number(row.card_score) || 0,
    cardShowcase: Array.isArray(row.card_showcase) ? row.card_showcase : [],
  };
}

export async function getRoles(uid) {
  if (!uid) return null;
  const select = (cols) => supabase.from('user_roles').select(cols).eq('uid', uid).maybeSingle();
  let { data, error } = await select(rolesCols);
  const retryCols = error ? rolesColsFor(error) : null;
  if (retryCols) ({ data, error } = await select(retryCols));
  if (error) {
    if (error.code !== 'PGRST116') console.warn('[userBackend] getRoles error:', error.message);
    return null;
  }
  return fromRolesRow(data);
}

export async function getCosmetics(uid) {
  if (!uid) return null;
  const select = (cols) => supabase.from('user_cosmetics').select(cols).eq('uid', uid).maybeSingle();
  let { data, error } = await select(cosmeticsCols);
  const retryCols = error ? cosmeticsColsFor(error) : null;
  if (retryCols) ({ data, error } = await select(retryCols));
  if (error) {
    if (error.code !== 'PGRST116') console.warn('[userBackend] getCosmetics error:', error.message);
    return null;
  }
  return fromCosmeticsRow(data);
}

export async function getRolesBatch(uids) {
  return _batchByUid('user_roles', uids, fromRolesRow, rolesCols, rolesColsFor);
}

// Fetch users where `roleField` is true, joined with displayName/avatar
// from user_identity. Used by the Leaderboard tag tabs (Trusted / Grinder /
// Raider / Helper).
//
// `roleField` must be one of: is_trusted, is_grinder, is_raider, is_helper.
// Returns [] on error (caller treats that the same as empty roster).
export async function getUsersByRole(roleField, limit = 100) {
  const allowed = new Set(['is_trusted', 'is_grinder', 'is_raider', 'is_helper']);
  if (!allowed.has(roleField)) return [];

  const { data, error } = await supabase
    .from('user_roles')
    .select('uid, updated_at')
    .eq(roleField, true)
    .order('updated_at', { ascending: false })
    .limit(limit);
  if (error) {
    console.warn(`[userBackend] getUsersByRole(${roleField}) error:`, error.message);
    return [];
  }
  const uids = (data || []).map(r => r.uid).filter(Boolean);
  if (uids.length === 0) return [];

  const identities = await getIdentityBatch(uids);
  return uids
    .map(uid => {
      const ident = identities.get(uid);
      return {
        userId: uid,
        displayName: ident?.displayName || 'Unknown',
        avatar: ident?.avatar || null,
      };
    })
    .filter(u => u.displayName !== 'Unknown' || u.avatar);
}

export async function getCosmeticsBatch(uids) {
  return _batchByUid('user_cosmetics', uids, fromCosmeticsRow, cosmeticsCols, cosmeticsColsFor);
}


// =================================================================
// WAVE 2b — roblox (public-read; chat headers, online list, drawer)
// =================================================================

export function fromRobloxRow(row) {
  if (!row) return null;
  return {
    uid: row.uid,
    robloxUsername: row.roblox_username ?? null,
    robloxUserId: row.roblox_user_id ?? null,
    robloxUsernameVerified: !!row.roblox_username_verified,
  };
}

export async function getRoblox(uid) {
  if (!uid) return null;
  const { data, error } = await supabase
    .from('user_roblox')
    .select(ROBLOX_COLS)
    .eq('uid', uid)
    .maybeSingle();
  if (error) {
    if (error.code !== 'PGRST116') console.warn('[userBackend] getRoblox error:', error.message);
    return null;
  }
  return fromRobloxRow(data);
}

export async function getRobloxBatch(uids) {
  return _batchByUid('user_roblox', uids, fromRobloxRow, ROBLOX_COLS);
}

// -----------------------------------------------------------------
// Chat sender profiles in ONE request (supabase/064_chat_profiles.sql).
//
// profileCache used to read identity + roles + cosmetics + roblox as four
// separate requests per sender (or per batch). Each request carries its own
// headers and server log line, which is what the Supabase egress and log
// volume scale with (Nov 2026: ~47K of each per 2 h). chat_profiles returns
// the same four rows, mapped by the same from*Row() mappers.
//
// Returns Map uid -> { identity, roles, cosmetics, roblox } (each null when
// that table has no row), or null when the function is unavailable or the
// call failed — callers then use the four direct reads as before.
// -----------------------------------------------------------------
let chatProfilesUnavailable = false;

export async function getChatProfilesBatch(uids) {
  if (chatProfilesUnavailable) return null;
  const dedup = [...new Set((Array.isArray(uids) ? uids : []).filter(Boolean))].slice(0, 200);
  const result = new Map();
  if (dedup.length === 0) return result;
  const { data, error } = await supabase.rpc('chat_profiles', { p_uids: dedup });
  if (error) {
    // Function not deployed (PostgREST PGRST202 / Postgres 42883): stop trying
    // for this session. Anything else may be transient: just fall back once.
    if (error.code === 'PGRST202' || error.code === '42883') chatProfilesUnavailable = true;
    console.warn('[userBackend] chat_profiles failed:', error.message);
    return null;
  }
  for (const row of data || []) {
    if (!row?.uid) continue;
    result.set(row.uid, {
      identity: fromIdentityRow(row.identity),
      roles: fromRolesRow(row.roles),
      cosmetics: fromCosmeticsRow(row.cosmetics),
      roblox: fromRobloxRow(row.roblox),
    });
  }
  return result;
}


// =================================================================
// WAVE 3 — settings + notifications (owner-only)
//
// No batch flavour: nobody else can read these (RLS owner-only),
// and we never need to look them up for other users.
// =================================================================

export function fromSettingsRow(row) {
  if (!row) return null;
  return {
    uid: row.uid,
    isReminderEnabled: !!row.is_reminder_enabled,
    isSelectedReminderEnabled: !!row.is_selected_reminder_enabled,
  };
}

export function fromNotificationsRow(row) {
  if (!row) return null;
  return {
    uid: row.uid,
    isTokenInvalid: !!row.is_token_invalid,
    muteTradeNotifs: !!row.mute_trade_notifs,
    notificationSettings: row.notification_settings ?? null,
  };
}

export async function getSettings(uid) {
  if (!uid) return null;
  const { data, error } = await supabase
    .from('user_settings')
    .select(SETTINGS_COLS)
    .eq('uid', uid)
    .maybeSingle();
  if (error) {
    if (error.code !== 'PGRST116') console.warn('[userBackend] getSettings error:', error.message);
    return null;
  }
  return fromSettingsRow(data);
}

export async function getNotifications(uid) {
  if (!uid) return null;
  const { data, error } = await supabase
    .from('user_notifications')
    .select(NOTIFICATIONS_COLS)
    .eq('uid', uid)
    .maybeSingle();
  if (error) {
    if (error.code !== 'PGRST116') console.warn('[userBackend] getNotifications error:', error.message);
    return null;
  }
  return fromNotificationsRow(data);
}


// =================================================================
// WAVE 4 — blocks + badges (relational tables — multi-row per uid)
//
// user_blocks  is owner-only RLS (only the blocker reads their own list).
// user_badges  is public-read (chat / drawer renders other users' badges).
// =================================================================

// Returns Set<blockedUid> for the given uid. Empty Set on miss.
// Returns null on error so callers can fall back to RTDB.
export async function getBlocks(uid) {
  if (!uid) return new Set();
  const { data, error } = await supabase
    .from('user_blocks')
    .select('blocked_uid')
    .eq('uid', uid);
  if (error) {
    console.warn('[userBackend] getBlocks error:', error.message);
    return null;
  }
  const out = new Set();
  for (const row of data || []) {
    if (row?.blocked_uid) out.add(row.blocked_uid);
  }
  return out;
}

// Returns Map<badgeId, { earnedAtMs, metadata }> for the given uid.
// Empty Map on miss; null on error.
export async function getBadges(uid) {
  if (!uid) return new Map();
  const { data, error } = await supabase
    .from('user_badges')
    .select('badge_id, earned_at_ms, metadata')
    .eq('uid', uid);
  if (error) {
    console.warn('[userBackend] getBadges error:', error.message);
    return null;
  }
  const out = new Map();
  for (const row of data || []) {
    if (!row?.badge_id) continue;
    out.set(row.badge_id, {
      earnedAtMs: row.earned_at_ms ?? null,
      metadata: row.metadata ?? null,
    });
  }
  return out;
}

// Batch: Map<uid, Map<badgeId, {...}>>. Used by leaderboard / drawer
// when showing badges for a list of users in one round-trip.
export async function getBadgesBatch(uids) {
  const result = new Map();
  if (!Array.isArray(uids) || uids.length === 0) return result;

  const dedup = [...new Set(uids.filter(Boolean))];
  if (dedup.length === 0) return result;

  const CHUNK = 200;
  for (let i = 0; i < dedup.length; i += CHUNK) {
    const slice = dedup.slice(i, i + CHUNK);
    const { data, error } = await supabase
      .from('user_badges')
      .select('uid, badge_id, earned_at_ms, metadata')
      .in('uid', slice);
    if (error) {
      console.warn('[userBackend] getBadgesBatch chunk failed:', error.message);
      continue;
    }
    for (const row of data || []) {
      if (!row?.uid || !row?.badge_id) continue;
      let inner = result.get(row.uid);
      if (!inner) {
        inner = new Map();
        result.set(row.uid, inner);
      }
      inner.set(row.badge_id, {
        earnedAtMs: row.earned_at_ms ?? null,
        metadata: row.metadata ?? null,
      });
    }
  }
  return result;
}


// =================================================================
// Internal helper — generic batch-by-uid reader.
// All migrated single-row tables share the (uid PK, multi-row IN(...))
// shape, so we factor the chunk-and-merge logic out instead of
// duplicating it per table.
// =================================================================
// `retryColsFor(error)` (optional): a column list to retry a failed chunk
// with, or null (used by the roles reads before supabase/045 is applied).
async function _batchByUid(table, uids, mapRow, cols = '*', retryColsFor = null) {
  const result = new Map();
  if (!Array.isArray(uids) || uids.length === 0) return result;

  const dedup = [...new Set(uids.filter(Boolean))];
  if (dedup.length === 0) return result;

  // Supabase URL length caps us around ~500 ids per .in() (URL-encoded).
  // Chunk to be safe.
  const CHUNK = 200;
  for (let i = 0; i < dedup.length; i += CHUNK) {
    const slice = dedup.slice(i, i + CHUNK);
    let { data, error } = await supabase
      .from(table)
      .select(cols)
      .in('uid', slice);
    const retryCols = error && retryColsFor ? retryColsFor(error) : null;
    if (retryCols) {
      cols = retryCols;
      ({ data, error } = await supabase.from(table).select(cols).in('uid', slice));
    }
    if (error) {
      console.warn(`[userBackend] _batchByUid(${table}) chunk failed:`, error.message);
      continue; // partial result is fine — caller falls back per-uid
    }
    for (const row of data || []) {
      const mapped = mapRow(row);
      if (mapped) result.set(mapped.uid, mapped);
    }
  }
  return result;
}

// -----------------------------------------------------------------
// Safe-chat mode for a private thread with `partnerUid`: 'both' | 'me' |
// 'them' | null, worked out server-side from both participants' dates of
// birth (public.safe_chat_mode, supabase/062_safe_chat_under_9.sql). The
// partner's DOB is private, so this is how the chat screen learns whether
// either side is under 9 — and all it learns. Always null while the server
// switch (safe_chat_config.enabled) is off.
//
// Returns undefined when the call fails (062 not applied yet, offline) so
// the caller can tell "unknown" from "unrestricted".
// -----------------------------------------------------------------
export async function getSafeChatMode(partnerUid) {
  if (!partnerUid) return undefined;
  const { data, error } = await supabase.rpc('safe_chat_mode', { p_partner: partnerUid });
  if (error) {
    console.warn('[userBackend] getSafeChatMode error:', error.message);
    return undefined;
  }
  return data === 'both' || data === 'me' || data === 'them' ? data : null;
}
