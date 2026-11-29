const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');

if (!admin.apps.length) admin.initializeApp();

const {
  aggregateDay, combineDays, dayKey, dayStart, DAY_MS, WINDOW_DAYS,
} = require('./tradeActivityLogic');

/**
 * tradeActivityRefresh — Blox "This week in trade ads" (2026-11-29, features
 * LOG "Trade activity per item"; same feature as MM2 / Adopt Me, cheaper
 * design because Blox has ~27,000 ads a week — see tradeActivityLogic.js).
 *
 * SCHEDULED once a day at 00:20 UTC:
 *   1. For each of the last 6 finished UTC days with no `trade_activity_days/{day}`
 *      document yet, read that day's ads from `trades_new_upgrade` (only
 *      userId / timestamp / item lists) and write the day's totals. Normally
 *      that is just yesterday (~4k reads). The first run backfills 6 days
 *      (~24k reads, once). Day 7 is never backfilled: trades older than 7 days
 *      are being deleted (cleanupOldContent), so it could be half empty.
 *   2. Read the last 14 day documents (14 reads) and write `trade_activity/current`
 *      — the one document the app reads (~5 KB), at most once every 3 days per device,
 *      only when someone opens a calculator slot.
 *   3. Delete day documents older than 21 days.
 *
 * Only userId and item names/types are used — trades are written by the
 * client, so their values / verdicts are never trusted here.
 *
 * Firestore rules: trade_activity and trade_activity_days are read-only for
 * clients (`allow write: if false`); the Admin SDK writes them.
 *
 * Deployment (name the function; never a bare --only functions):
 *   firebase deploy --only functions:tradeActivityRefresh --project fruiteblocks
 *   firebase deploy --only firestore:rules --project fruiteblocks
 */

const BACKFILL_DAYS = WINDOW_DAYS - 1;
const KEEP_DAYS = 21;

exports.tradeActivityRefresh = functions
  .runWith({ timeoutSeconds: 300, memory: '512MB' })
  .pubsub.schedule('20 0 * * *')
  .timeZone('UTC')
  .onRun(async () => {
    const db = admin.firestore();
    const daysCol = db.collection('trade_activity_days');
    const now = Date.now();
    const today = dayStart(now);

    // 1. count finished days that have no document yet
    let read = 0;
    for (let i = 1; i <= BACKFILL_DAYS; i++) {
      const start = today - i * DAY_MS;
      const ref = daysCol.doc(dayKey(start));
      if ((await ref.get()).exists) continue;
      const snap = await db.collection('trades_new_upgrade')
        .where('timestamp', '>=', admin.firestore.Timestamp.fromMillis(start))
        .where('timestamp', '<', admin.firestore.Timestamp.fromMillis(start + DAY_MS))
        .select('userId', 'timestamp', 'hasItems', 'wantsItems')
        .get();
      read += snap.size;
      const day = aggregateDay(snap.docs.map((d) => d.data()));
      await ref.set({ ...day, day: dayKey(start), countedAt: admin.firestore.FieldValue.serverTimestamp() });
    }

    // 2. the current document from the last 14 day documents
    const refs = [];
    for (let i = 1; i <= 2 * WINDOW_DAYS; i++) refs.push(daysCol.doc(dayKey(today - i * DAY_MS)));
    const days = {};
    for (const d of await db.getAll(...refs)) if (d.exists) days[d.id] = d.data();
    const doc = combineDays(days, now);
    await db.collection('trade_activity').doc('current').set({
      ...doc,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAtMs: now,
    });

    // 3. drop day documents nobody needs any more
    const old = await daysCol.where('day', '<', dayKey(today - KEEP_DAYS * DAY_MS)).select().get();
    await Promise.all(old.docs.map((d) => d.ref.delete()));

    console.log(`tradeActivityRefresh: ${read} ads read, ${doc.daysCounted} days in the week, ${Object.keys(doc.items).length} items, ${old.size} old days deleted`);
    return null;
  });
