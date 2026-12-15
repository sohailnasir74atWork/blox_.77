/**
 * Blox Fruit — Cloud Functions (single deployable codebase, 2026-09).
 *
 * This folder is the ONLY source of truth for what is deployed to `fruiteblocks`.
 * Every module below is the latest version that was live in production (pulled
 * from the deployed source archives on 2026-09-03), so deploying from here is
 * behaviour-preserving for every app build. Retired functions live in
 * docs/cost-audit-2026-09/retired-functions/ for reference only.
 *
 * Deploy (explicit names — never rely on the CLI's "delete missing" prompt):
 *   firebase deploy --only functions:<name>,functions:<name> --project fruiteblocks
 */

// --- Supabase mirror / auth bridge ---------------------------------------
const usersMirror = require('./mirrorUsersToSupabase');
exports.mirrorUsersToSupabase = usersMirror.mirrorUsersToSupabase;
// Round 2 (2026-09): users_private/{uid} email → user_identity_base. Deploy
// EARLY, together with mirrorUsersToSupabase and supabase/029.
exports.mirrorUsersPrivateToSupabase = usersMirror.mirrorUsersPrivateToSupabase;
// Mod badge colours + custom badges: worn_badges/{uid} → user_roles.badge_styles / custom_badges (058).
exports.mirrorWornBadges = require('./mirrorWornBadges').mirrorWornBadges;
// Retired 2026-10-05: mirrorChatMetaToSupabase. The app writes chat_meta_data
// to Supabase via send_private_chat_meta, and the website moved to Supabase too;
// only pre-2026-05 builds still wrote RTDB chat_meta_data, and mirroring those
// created ghost inbox rows and overwrote unread_count / muted.
const roleClaim = require('./setSupabaseRoleClaim');
exports.setSupabaseRoleClaim = roleClaim.setSupabaseRoleClaim;
exports.ensureRoleClaim = roleClaim.ensureRoleClaim;

// --- Push notifications (Supabase webhooks + Firestore triggers) ---------
exports.notifyPrivateMessage = require('./notifyPrivateMessage').notifyPrivateMessage;
exports.notifyGroupNewMessage = require('./notifyGroupNewMessage').notifyGroupNewMessage;
exports.notifyFromTrade = require('./notifyFromTrade').notifyFromTrade;
exports.notifyPostComment = require('./notifyPostComment').notifyPostComment;
exports.notifyTradeAccept = require('./notifyTradeAccept').notifyTradeAccept;

// --- Stock scraper + stock push topics -----------------------------------
exports.checkStockUpdates = require('./checkStockUpdates').checkStockUpdates;
exports.sendStockNotifications = require('./sendStockNotifications').sendStockNotifications;
// backupAndClearCalcData retired 2026-10-08 (scheduler paused the same day):
// it ran at even PKT hours, an hour AFTER each rotation, copied the live stock
// to /previousStock and deleted /calcData, so the Stock screen was empty for
// half of every window. checkStockUpdates already archives /previousStock when
// it commits a rotation. The next deploy will offer to delete it — say yes.
const topics = require('./stockTopics');
exports.syncTopicsOnTokenChange = topics.syncTopicsOnTokenChange;
exports.syncTopicsOnReminderToggle = topics.syncTopicsOnReminderToggle;
exports.syncTopicsOnSelectedReminderToggle = topics.syncTopicsOnSelectedReminderToggle;
exports.syncTopicsOnSelectedFruitsChange = topics.syncTopicsOnSelectedFruitsChange;

// --- Scheduled maintenance -----------------------------------------------
exports.clearPresenceNode = require('./clearPresenceNode').clearPresenceNode;
exports.computeFeedRanking = require('./computeFeedRanking').computeFeedRanking;

// Trade activity per item (2026-11-29): once a day, per-day totals of players
// offering / wanting each fruit in trades_new_upgrade → trade_activity/current.
exports.tradeActivityRefresh = require('./tradeActivity').tradeActivityRefresh;
// Word filter (supabase/049): masks slurs in new feed posts, comments, statuses.
const wordFilter = require('./wordFilterContent');
exports.wordFilterPost = wordFilter.wordFilterPost;
exports.wordFilterComment = wordFilter.wordFilterComment;
exports.wordFilterStatus = wordFilter.wordFilterStatus;
exports.aggregateTradeAnalytics = require('./aggregateTradeAnalytics').aggregateTradeAnalytics;
exports.updateLeaderboardCache = require('./updateLeaderboardCache').updateLeaderboardCache;
const reviewIntegrity = require('./reviewIntegrity');
exports.scoreReviewOnWrite = reviewIntegrity.scoreReviewOnWrite;
exports.voidReviewsOfDeletedUser = reviewIntegrity.voidReviewsOfDeletedUser;
exports.guardRatingSummary = reviewIntegrity.guardRatingSummary;
const staffMirror = require('./staffMirror');
for (const flag of staffMirror.STAFF_FLAGS) exports[`syncStaff_${flag}`] = staffMirror[`syncStaff_${flag}`];
const mods = require('./modRoster');
exports.refreshModProfiles = mods.refreshModProfiles;
exports.seedModRoster = mods.seedModRoster;
// Mod ratings: server-counted tally (skips banned/muted and new accounts).
const modVotes = require('./modVoteTally');
exports.countModVote = modVotes.countModVote;
exports.rebuildModVoteTally = modVotes.rebuildModVoteTally;

// --- Fruit Crash game (2nd-gen scheduled function) ----------------------
exports.fruitCrashController = require('./fruitCrashController').fruitCrashController;

// Intentionally NOT exported (retired 2026-09, see COST_OPTIMIZATION_2026-09.md):
//   syncModRoster, syncModRole_Moderator, syncModRole_BabyMod  → covered by mirrorModsRoster inside mirrorUsersToSupabase
//   syncSubscriptionOnSelectedReminderToggle                    → legacy Firestore `subscriptions`; topics are used
//   notifyNewMessage                                            → same body now deployed as notifyPrivateMessage
//   fetchWorldCupDataNow / fetchWorldCupDataScheduled           → feature not present in app or website
//   rebuildSubscriptionsFromRTDB                                → one-off admin tool, functions.config() (removed API)
//   updateLeaderboardCacheManual, resetFruitCrashRound          → unauthenticated manual endpoints, never deployed

// ── Roles mirror safety net (6-hourly RTDB ⇄ Supabase user_roles diff, 2026-09-04) ──
exports.reconcileRolesMirror = require('./reconcileRolesMirror').reconcileRolesMirror;
exports.expireFeaturedTrades = require('./expireFeaturedTrades').expireFeaturedTrades;

// ── Round 2 PII privacy (2026-09): move emails that old builds still write
// onto users/{uid} and Firestore posts into users_private / off the post.
// Group → privatizeUserPII-email, -decodedEmail, -postEmail. Deploy at CUTOVER:
//   firebase deploy --only functions:privatizeUserPII --project fruiteblocks
exports.privatizeUserPII = require('./privatizeUserPII').privatizeUserPII;
// Server-side ban enforcement: ban by uid, device index, ban evasion,
// deleted-account tombstones, Supabase sender bans. See banEnforcement.js.
const bans = require('./banEnforcement');
exports.modSanction = bans.modSanction;
// Staff evidence screenshots → Bunny, key held server-side. See modEvidenceUpload.js.
exports.modEvidenceUpload = require('./modEvidenceUpload').modEvidenceUpload;
// Every player image upload → Bunny, key held server-side. See uploadImage.js.
exports.uploadImage = require('./uploadImage').uploadImage;
const chatReports = require('./mirrorChatReport');
exports.mirrorChatReport = chatReports.mirrorChatReport;
exports.reconcileReportedChats = chatReports.reconcileReportedChats;
exports.mirrorRestrictedChatReport = chatReports.mirrorRestrictedChatReport;
// Reports about staff move to *_restricted collections that only the staff
// above the target can read (never the target). See reportRouting.js.
const reportRouting = require('./reportRouting');
exports.routeUserReport = reportRouting.routeUserReport;
exports.routeChatReport = reportRouting.routeChatReport;
exports.routeTradeReport = reportRouting.routeTradeReport;
exports.reconcileReportRouting = reportRouting.reconcileReportRouting;
exports.syncEmailBan = bans.syncEmailBan;
exports.indexDeviceAccount = bans.indexDeviceAccount;
exports.indexLegacyDeviceAccount = bans.indexLegacyDeviceAccount;
exports.banCheckOnSignup = bans.banCheckOnSignup;
exports.tombstoneDeletedAccount = bans.tombstoneDeletedAccount;
// 6-hourly safety net: Supabase banned_senders + Firestore banned_uids follow
// RTDB banned_uids (the per-ban mirror writes are best-effort).
exports.reconcileBanMirrors = bans.reconcileBanMirrors;

// Group privacy (supabase/044, 2026-10-19): verified membership → Supabase
// group_members, unbacked self-joins undone, group cap, delete purge, search keys.
const groups = require('./groupMembership');
exports.onGroupWrite = groups.onGroupWrite;
exports.groupSync = groups.groupSync;
// Daily inactive-group cleanup: no message for 7 days (3 if ≤5 members) → deleted (purged
// first, backup in groups_deleted). Dry run until server_config/groupCleanup.apply = true.
exports.cleanupInactiveGroups = groups.cleanupInactiveGroups;

// Old-content cleanup (ported from Adopt Me 2026-10-22): expired statuses,
// trades and posts older than 7 days. Dry run until
// server_config/contentCleanup.apply = true.
const contentCleanup = require('./cleanupOldContent');
exports.cleanupExpiredStatuses = contentCleanup.cleanupExpiredStatuses;
exports.cleanupOldTrades = contentCleanup.cleanupOldTrades;
exports.cleanupOldPosts = contentCleanup.cleanupOldPosts;

// RTDB private_messages rooms idle 30+ days (trade card, lastRead, unread;
// bodies are in Supabase), weekly. Same apply flag as above (2026-10-29).
exports.cleanupIdlePrivateChats = require('./cleanupIdlePrivateChats').cleanupIdlePrivateChats;

// Status feed snapshot (2026-10-22): live statuses as one doc, status_feed/global.
exports.buildStatusFeed = require('./statusFeed').buildStatusFeed;

// Chat translation with a shared 30-day cache (2026-10-22), Firestore translation_cache.
exports.translateMessages = require('./translate').translateMessages;
// Gemini chat translation with the daily limit on the server (2026-11-27). New builds only;
// builds 4.0.33+ keep translateMessages (Google) above.
exports.translateChat = require('./translateChat').translateChat;
// +25 translations per rewarded ad for free players (2026-11-29; capped, see translateChat.js).
exports.unlockTranslations = require('./translateChat').unlockTranslations;

// Birthdays (supabase/036_birthdays.sql; ported from Adopt Me 2026-10-07).
// Deploy the schedulers PAUSED until an app build with Birthdays ships.
exports.notifyBirthdays = require('./notifyBirthdays').notifyBirthdays;
exports.notifyBirthdayWishes = require('./notifyBirthdayWishes').notifyBirthdayWishes;
exports.updateBirthday = require('./updateBirthday').updateBirthday;

// Birthday email through Brevo, once a year on the day, 13+ only, English
// (supabase/038; ported from Adopt Me 2026-10-08). Deploy PAUSED as above.
exports.notifyBirthdayEmails = require('./notifyBirthdayEmails').notifyBirthdayEmails;
// The unsubscribe link in those emails: turns RTDB email_prefs/{uid}.optIn off.
exports.emailUnsubscribe = require('./emailUnsubscribe').emailUnsubscribe;

// ── Sea Beast Raid (2026-10-31; functions/raid/index.js) ───────────────────
// HTTPS + Bearer ID token; Supabase 059 (raid_days / raid_players /
// raid_rounds) through the service role; PRO rewards → RTDB purchases/raid_pro.
// Apply supabase/059_sea_beast_raid.sql BEFORE the first deploy. Deploy BY NAME:
//   firebase deploy --only functions:raidState,functions:raidStart,functions:raidFinish,functions:raidRewarded,functions:raidLeaderboard,functions:raidDouble,functions:raidStreakSave --project fruiteblocks
const raid = require('./raid');
exports.raidState = raid.raidState;
exports.raidStart = raid.raidStart;
exports.raidFinish = raid.raidFinish;
exports.raidRewarded = raid.raidRewarded;
exports.raidDouble = raid.raidDouble;          // 2026-11-27, supabase/063 first
exports.raidStreakSave = raid.raidStreakSave;
exports.raidLeaderboard = raid.raidLeaderboard;

// New-poll push to every device (2026-11-27, as Adopt Me / MM2; polls live in Supabase).
exports.notifyNewPoll = require('./notifyNewPoll').notifyNewPoll;

// Non-secret launch settings → Bunny CDN config/app.json (2026-12-03, Firebase cost cut).
Object.assign(exports, (({ _internals, ...fns }) => fns)(require('./publishAppConfig')));
// Silent "re-read your ban / Pro / staff flags" push on change (2026-12-03, Firebase cost cut).
Object.assign(exports, (({ _internals, ...fns }) => fns)(require('./notifyFlagChange')));
// Daily moderator report (2026-12-03): who closed each complaint / appeal.
exports.stampReportResolution = require('./modReportLog').stampReportResolution;

// Sign in with Roblox (2026-12-14, port of Adopt Me): replaces the bio-code
// check Roblox broke. See functions/robloxOAuth.js.
const robloxOAuth = require('./robloxOAuth');
exports.robloxStart = robloxOAuth.robloxStart;
exports.robloxCallback = robloxOAuth.robloxCallback;
exports.robloxLoginStart = robloxOAuth.robloxLoginStart;
exports.robloxLoginRedeem = robloxOAuth.robloxLoginRedeem;
