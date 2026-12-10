/**
 * Scheduled Cloud Function: pre-computes the Top Rated leaderboard (top 50).
 *
 * Runs daily at 00:00 UTC and writes leaderboard_cache/top50, which the app
 * reads as a single document (LeaderboardScreen.jsx / LeaderboardModal.jsx).
 *
 * Source of truth (2026-09): review_verified_summary, kept by
 * reviewIntegrity.js. Only reviews that pass the integrity checks count, so
 * alt accounts, same-phone reviews, self-reviews and deleted-account reviews
 * no longer move anyone up. Traders with a high share of scam reports from
 * genuine accounts are held off the list (reviewSignals.isScamHold); a lower
 * share only puts them on a watch list. Both go to leaderboard_cache/holds
 * for moderators. A moderator can also set leaderboardHold: true on
 * review_verified_summary/{uid}. Since 2026-10-19 a review from someone who
 * never chatted with the trader (noChat) is one of the excluded ones.
 *
 * Until the backfill has populated review_verified_summary, it falls back to
 * user_ratings_summary (the profile rating; server-kept since 2026-10-19).
 *
 * Ranking: most reviews first, average rating breaks ties; average >= 3.7.
 *
 * Inactive filter (owner decision 2026-12-10): of the best CANDIDATE_POOL,
 * players whose Supabase user_identity_base.last_activity_ms (the app's
 * set_last_activity() heartbeat, since 2026-07-05) is older than 30 days, or
 * missing, are left off. This also drops deleted accounts ("Anonymous"). If
 * the lookup fails the filter is skipped, so the board never blanks.
 * Activity is read from BOTH Supabase servers and the newer value wins:
 * SUPABASE_URL (self-hosted since 2026-12-09, where switch builds 4.0.58+ /
 * 9.3+ heartbeat) and SUPABASE_CLOUD_URL (the old cloud project, where older
 * builds still heartbeat; secrets copied from SUPABASE_URL/KEY v1 2026-12-10).
 * Either lookup may fail on its own (e.g. once cloud is shut down); only if
 * both fail is the filter skipped.
 * The top50 document keeps its original shape so every app build renders it.
 */

const functions = require("firebase-functions/v1");
const admin = require('firebase-admin');
const { isScamHold, isScamWatch } = require('./reviewSignals');
const { createClient } = require('@supabase/supabase-js');
const { getSupabaseAdmin } = require('./_supabaseAdmin');
const { INACTIVE_DAYS, dropInactive } = require('./_leaderboardSelect');

if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();
const MIN_RATING_THRESHOLD = 3.7;
const TOP_USERS_LIMIT = 50;
const CANDIDATE_LIMIT = 300;          // top verified counts read per run
const MIN_VERIFIED_DOCS = 1000;       // below this the backfill hasn't run yet
const CANDIDATE_POOL = 200;          // best-ranked users checked for activity
const ACTIVITY_CHUNK = 100;          // uids per Supabase .in() query
const DEFAULT_AVATAR = 'https://bloxfruitscalc.com/wp-content/uploads/2025/display-pic.png';

async function loadCandidates() {
  const verifiedCount = (await db.collection('review_verified_summary').count().get()).data().count;
  if (verifiedCount >= MIN_VERIFIED_DOCS) {
    const snap = await db.collection('review_verified_summary')
      .orderBy('count', 'desc')
      .limit(CANDIDATE_LIMIT)
      .get();
    return {
      source: 'verified',
      users: snap.docs.map((d) => ({ userId: d.id, ...d.data() })),
    };
  }

  // Legacy path: every user_ratings_summary doc, as before.
  const snap = await db.collection('user_ratings_summary').get();
  return {
    source: 'legacy',
    users: snap.docs.map((d) => ({ userId: d.id, ...d.data() })),
  };
}

let _cloudClient = null;
/** Service-role client for the old cloud Supabase, or null when its secrets are absent. */
function getCloudSupabase() {
  if (_cloudClient) return _cloudClient;
  const url = (process.env.SUPABASE_CLOUD_URL || '').trim();
  const key = (process.env.SUPABASE_CLOUD_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) return null;
  _cloudClient = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  return _cloudClient;
}

/** uid -> last_activity_ms from one Supabase server, or null when that lookup fails. */
async function loadLastActivityFrom(label, getClient, uids) {
  try {
    const supabase = getClient();
    if (!supabase) throw new Error('not configured');
    const map = new Map();
    for (let i = 0; i < uids.length; i += ACTIVITY_CHUNK) {
      const chunk = uids.slice(i, i + ACTIVITY_CHUNK);
      const { data, error } = await supabase
        .from('user_identity_base')
        .select('uid, last_activity_ms')
        .in('uid', chunk);
      if (error) throw error;
      (data || []).forEach((r) => map.set(r.uid, r.last_activity_ms));
    }
    return map;
  } catch (error) {
    console.error(`[Leaderboard] ${label} activity lookup failed:`, error?.message || error);
    return null;
  }
}

/** Newest activity per uid across self-hosted + cloud; null only if both fail. */
async function loadLastActivity(uids) {
  const [self, cloud] = await Promise.all([
    loadLastActivityFrom('self-hosted', getSupabaseAdmin, uids),
    loadLastActivityFrom('cloud', getCloudSupabase, uids),
  ]);
  if (!self && !cloud) {
    console.error('[Leaderboard] no activity source answered, not filtering');
    return null;
  }
  const merged = new Map();
  for (const m of [self, cloud]) {
    if (!m) continue;
    m.forEach((v, uid) => {
      const ms = Number(v) || 0;
      if (ms > (merged.get(uid) || 0)) merged.set(uid, ms);
    });
  }
  console.log(`[Leaderboard] activity sources: self-hosted ${self ? 'ok' : 'FAILED'}, cloud ${cloud ? 'ok' : 'FAILED'}`);
  return merged;
}

async function buildLeaderboard() {
  const { source, users } = await loadCandidates();

  const holds = [];
  const watch = [];
  const eligible = [];
  for (const u of users) {
    const ratingCount = u.count || 0;
    const averageRating = u.averageRating || 0;
    if (ratingCount <= 0 || averageRating < MIN_RATING_THRESHOLD) continue;
    if (u.leaderboardHold === true) {
      holds.push({ userId: u.userId, reason: 'manual', ratingCount, scamReports: u.scamReports || 0 });
      continue;
    }
    if (source === 'verified' && isScamHold(u)) {
      holds.push({ userId: u.userId, reason: 'scamReports', ratingCount, scamReports: u.scamReports });
      continue;
    }
    if (source === 'verified' && isScamWatch(u)) {
      watch.push({ userId: u.userId, ratingCount, scamReports: u.scamReports });
    }
    eligible.push({
      userId: u.userId,
      ratingCount,
      averageRating,
      updatedAt: u.updatedAt ? u.updatedAt.toMillis() : Date.now(),
    });
  }

  eligible.sort((a, b) =>
    b.ratingCount !== a.ratingCount ? b.ratingCount - a.ratingCount : b.averageRating - a.averageRating);
  const pool = eligible.slice(0, CANDIDATE_POOL);
  const activity = await loadLastActivity(pool.map((u) => u.userId));
  const { kept, hidden, filtered } = activity
    ? dropInactive(pool, (u) => activity.get(u.userId), Date.now())
    : { kept: pool, hidden: [], filtered: false };
  const topUsers = kept.slice(0, TOP_USERS_LIMIT);
  if (topUsers.length === 0) {
    console.log('[Leaderboard] Nothing left after filtering — leaving the existing cache in place.');
    return { success: false, source, userCount: 0, reason: 'empty-after-filter' };
  }

  // Count only the hidden players who would otherwise rank above the last shown one.
  const lastIdx = pool.indexOf(topUsers[topUsers.length - 1]);
  const hiddenAbove = hidden.filter((h) => pool.indexOf(h) < lastIdx).length;

  const rtdb = admin.database();
  const withDetails = await Promise.all(topUsers.map(async (user, i) => {
    let userData = null;
    try {
      const [name, avatar] = await Promise.all([
        rtdb.ref(`users/${user.userId}/displayName`).once('value'),
        rtdb.ref(`users/${user.userId}/avatar`).once('value'),
      ]);
      userData = { displayName: name.val(), avatar: avatar.val() };
    } catch (error) {
      console.error(`❌ [Leaderboard] Error fetching details for user ${user.userId}:`, error);
    }
    return {
      userId: user.userId,
      ratingCount: user.ratingCount,
      averageRating: user.averageRating,
      displayName: userData?.displayName || 'Anonymous',
      avatar: userData?.avatar || DEFAULT_AVATAR,
      rank: i + 1,
      updatedAt: user.updatedAt,
    };
  }));

  await db.collection('leaderboard_cache').doc('top50').set({
    users: withDetails,
    lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
    version: source === 'verified' ? '2.0-verified' : '1.0',
    minRatingThreshold: MIN_RATING_THRESHOLD,
    totalUsers: withDetails.length,
    inactiveDays: filtered ? INACTIVE_DAYS : null,
    hiddenInactive: hiddenAbove,
  }, { merge: false });

  await db.collection('leaderboard_cache').doc('holds').set({
    users: holds.sort((a, b) => b.ratingCount - a.ratingCount).slice(0, 200),
    watch: watch.sort((a, b) => b.ratingCount - a.ratingCount).slice(0, 200),
    lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
    source,
  }, { merge: false });

  console.log(`✅ [Leaderboard] ${source}: ${withDetails.length} ranked, ${holds.length} held, ${watch.length} on watch; activity filter ${filtered ? 'on' : 'OFF'}, ${hiddenAbove} inactive hidden`);
  withDetails.slice(0, 3).forEach((u, i) => {
    console.log(`   ${i + 1}. ${u.displayName} - ${u.ratingCount} reviews, ${u.averageRating.toFixed(2)} rating`);
  });
  return { success: true, source, userCount: withDetails.length, held: holds.length, hiddenInactive: hiddenAbove, filtered };
}

exports.updateLeaderboardCache = functions
  .runWith({ secrets: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_CLOUD_URL', 'SUPABASE_CLOUD_SERVICE_ROLE_KEY'], memory: '256MB', timeoutSeconds: 120 })
  .pubsub
  .schedule('0 0 * * *') // Run daily at 12:00 AM UTC
  .timeZone('UTC')
  .onRun(async () => {
    try {
      return await buildLeaderboard();
    } catch (error) {
      console.error('❌ [Leaderboard] Error updating leaderboard cache:', error);
      throw error;
    }
  });

exports.buildLeaderboard = buildLeaderboard;
