/**
 * Daily moderator report (owner request 2026-12-03). Report only.
 *
 * stampReportResolution
 *   RTDB /player_feedback/{id}/status onUpdate → /report_resolutions/{id}
 *   { status, by, byName, byRole, at, category, type, createdAt, userId }:
 *   who closed a complaint / ban appeal and when (the inbox stores only
 *   open/done and its rules refuse extra fields). Separate node; the root
 *   rules deny clients. Blox's ban/strike/mute log is already server-written
 *   (banEnforcement.js), so no ban trigger is needed here.
 *
 * Cost: tens of resolutions a day → inside the free tier.
 * Deploy (owner OK first):
 *   firebase deploy --only functions:stampReportResolution --project fruiteblocks
 */

const admin = require('firebase-admin');
const functions = require('firebase-functions/v1');
const { roleFromFlags } = require('./_modReportLog');

if (!admin.apps.length) admin.initializeApp();

const OWNER_EMAILS = new Set([
  'thesolanalabs@gmail.com',
  'sohailnasir74business@gmail.com',
  'sohailnasir74@gmail.com',
]);
const FLAGS = ['owner', 'admin', 'isAdmin', 'isSeniorMod', 'isModerator', 'isBabyMod'];

async function writerInfo(context) {
  if (context.authType === 'ADMIN') return { uid: null, name: null, role: 'system' };
  const uid = context.auth?.uid || null;
  if (!uid) return { uid: null, name: null, role: null };
  const token = context.auth?.token || {};
  const db = admin.database();
  const [flags, name] = await Promise.all([
    Promise.all(FLAGS.map((f) => db.ref(`users/${uid}/${f}`).once('value').then((s) => [f, s.val()]).catch(() => [f, null])))
      .then(Object.fromEntries),
    db.ref(`users/${uid}/displayName`).once('value').then((s) => s.val()).catch(() => null),
  ]);
  const isOwner = flags.owner === true
    || (token.email_verified === true && OWNER_EMAILS.has(String(token.email || '').toLowerCase()));
  return { uid, name: typeof name === 'string' ? name.slice(0, 80) : null, role: roleFromFlags(flags, isOwner) };
}

exports.stampReportResolution = functions
  .runWith({ memory: '128MB', timeoutSeconds: 30 })
  .database.ref('/player_feedback/{id}/status')
  .onUpdate(async (change, context) => {
    try {
      const status = change.after.val();
      if (status === change.before.val()) return null;
      const parsed = Date.parse(context.timestamp);
      const at = Number.isNaN(parsed) ? Date.now() : parsed;
      const actor = await writerInfo(context);
      const report = (await change.after.ref.parent.once('value')).val() || {};
      await admin.database().ref(`report_resolutions/${context.params.id}`).set({
        status: typeof status === 'string' ? status : null,
        by: actor.uid,
        byName: actor.name,
        byRole: actor.role,
        at,
        category: typeof report.category === 'string' ? report.category : null,
        type: typeof report.type === 'string' ? report.type : null,
        createdAt: typeof report.createdAt === 'number' ? report.createdAt : null,
        userId: typeof report.userId === 'string' ? report.userId : null,
      });
    } catch (err) {
      functions.logger.error('[modReportLog] resolution stamp failed', { error: err?.message });
    }
    return null;
  });
