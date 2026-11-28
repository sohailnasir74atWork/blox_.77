// PGlite test of supabase/064_mod_feedback.sql (no network).
//
//   node scripts/mod-feedback/test064.mjs
//
// Stubs what Blox's live database provides (firebase_uid, user_roles,
// user_identity_base, mod_actions, banned_senders, the word filter, cron),
// then walks every path: thanks, approval-gated notes, private star
// feedback, the appeal and blanket marks, the monthly summary, guards,
// flags, disputes and the admin views.
import { PGlite } from '/Volumes/Sohail/cloud functions/ROBLOX/node_modules/@electric-sql/pglite/dist/index.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SQL = fs.readFileSync(path.join(ROOT, 'supabase', '064_mod_feedback.sql'), 'utf8');

const db = new PGlite();
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.log('FAIL', msg); } };
const q = async (s, p) => (await db.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0];
const as = async (uid, claims = null) => {
  await db.query(`select set_config('test.uid', $1, false)`, [uid || '']);
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims ? JSON.stringify(claims) : '']);
};
const rpc = async (fn, args = [], uid = 'P1', claims = null) => {
  await as(uid, claims);
  const ph = args.map((_, i) => `$${i + 1}`).join(',');
  return (await one(`select public.${fn}(${ph}) as r`, args)).r;
};
const rpcErr = async (fn, args = [], uid = 'P1') => {
  try { await rpc(fn, args, uid); return null; } catch (e) { return e.message; }
};
const dev = (uid) => `dev-${uid}`;
const note = (uid, mod, tags, body = '', device = dev(uid)) =>
  rpc('mod_feedback_submit', [mod, 'public', tags, body, device, null], uid);
const rate = (uid, mod, stars, tags = [], body = '', device = dev(uid)) =>
  rpc('mod_feedback_submit', [mod, 'private', tags, body, device, stars], uid);
const thank = (uid, mod, device = dev(uid)) => rpc('mod_feedback_thank', [mod, device], uid);
const GOOD = 'Always calm and explains the rules before muting anyone.';

// ── stubs ──────────────────────────────────────────────────────────────
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create function public.firebase_uid() returns text language sql stable as $$ select nullif(current_setting('test.uid', true), '') $$;
  create schema cron; create table cron.job (jobname text);
  create function cron.schedule(n text, s text, c text) returns int language sql as $$ insert into cron.job values (n); select 1 $$;
  create table public.user_identity_base (uid text primary key, display_name text, avatar text, email text,
    decoded_email text, created_at_ms bigint);
  create table public.mod_actions (id uuid primary key default gen_random_uuid(), target_uid text, target_email text,
    action text, reason text, banned_until_ms bigint, is_permanent boolean not null default false,
    actor_uid text, created_at timestamptz not null default now());
  create table public.user_roles (uid text primary key, is_admin boolean not null default false,
    is_moderator boolean not null default false, is_baby_mod boolean not null default false,
    is_trusted boolean not null default false, is_cmsr boolean not null default false);
  create table public.banned_senders (uid text primary key, banned_until timestamptz, reason text, source text,
    updated_at timestamptz not null default now(), type text);
  create table public.word_filter_state (id int primary key, slur_re text, chat_re text, allow_re text);
  insert into public.word_filter_state values (1, 'badword', 'badword|meanie', null);
  create function public._word_filter_hits(p_text text, p_re text, p_allow text) returns boolean
    language sql immutable as $$ select p_re is not null and lower(p_text) ~ p_re $$;
`);
await db.exec(SQL);
await db.exec(SQL); // idempotent
ok((await one(`select count(*)::int n from cron.job where jobname = 'mod-feedback-retention'`)).n === 1, 'retention job scheduled once');

// ── people ─────────────────────────────────────────────────────────────
const OLD = Date.now() - 400 * 86400000;
const people = [
  ['ADM', 'Admin', OLD], ['M1', 'Mod One', OLD], ['M2', 'Mod Two', OLD], ['J1', 'Junior One', OLD],
  ['M3', 'Mod 3', OLD], ['M4', 'Mod 4', OLD], ['M5', 'Mod 5', OLD], ['M6', 'Mod 6', OLD], ['SR', 'Senior', OLD],
  ['NEW', 'Newbie', Date.now() - 2 * 86400000], ['BAN', 'Banned', OLD], ['MUT', 'Muted', OLD], ['EB', 'Email banned', OLD],
];
for (let i = 1; i <= 12; i++) people.push([`P${i}`, `Player ${i}`, OLD]);
for (const [uid, name, at] of people) {
  await q(`insert into user_identity_base (uid, display_name, email, created_at_ms) values ($1, $2, $3, $4)`,
    [uid, name, `${uid.toLowerCase()}@x.com`, at]);
}
await q(`insert into user_roles (uid, is_admin) values ('ADM', true)`);
await q(`insert into user_roles (uid, is_moderator) values ('M1', true), ('M2', true), ('M3', true), ('M4', true), ('M5', true), ('M6', true)`);
await q(`insert into user_roles (uid, is_moderator, is_cmsr) values ('SR', true, true)`);
await q(`insert into user_roles (uid, is_baby_mod) values ('J1', true)`);
await q(`insert into banned_senders (uid, banned_until, reason, type) values
          ('BAN', null, 'scam', 'ban'),
          ('MUT', now() + interval '1 hour', 'Muted for spam', null),
          ('P12', now() - interval '1 day', 'old', 'ban')`);
await q(`insert into mod_actions (action, target_email, actor_uid, is_permanent) values ('ban', 'eb@x.com', 'M2', true)`);
// M1 muted P5 ten days ago (appeal window) and struck P6 forty days ago (outside it).
await q(`insert into mod_actions (action, reason, target_email, actor_uid, created_at) values
          ('mute', 'spam in trade chat', 'p5@x.com', 'M1', now() - interval '10 days'),
          ('strike', 'old', 'p6@x.com', 'M1', now() - interval '40 days')`);

// ── reading before anything exists ─────────────────────────────────────
let sum = await rpc('mod_feedback_summary', [], null);
ok(JSON.stringify(sum.mods) === '{}' && sum.thanked.length === 0 && sum.self === null, 'summary empty, anon can read');
let page = await rpc('mod_feedback_list', ['M1', null, 20], null);
ok(page.items.length === 0 && page.mine === null && page.next === null && page.stats.notes === 0 && page.stats.thanks === 0, 'empty list for anon');
ok(page.actedOnMe === false && page.month === null && page.myPrivate === null && page.thankedAt === null, 'anon: nothing personal');

// ── thanks ─────────────────────────────────────────────────────────────
let r = await thank('P1', 'M1');
ok(r.ok && r.thanks === 1, 'P1 thanks M1');
r = await thank('P1', 'M1');
ok(r.ok && r.already, 'second thank inside 30 days does nothing');
ok((await one(`select thanks from mod_feedback_stats where mod_uid = 'M1'`)).thanks === 1, 'counted once');
ok((await thank('P2', 'M1')).thanks === 2, 'P2 thanks M1');
ok((await thank('M1', 'M1')).reason === 'self', "can't thank yourself");
ok((await thank('P3', 'P4')).reason === 'not_staff', 'players are not on the list');
ok((await thank('P3', 'ADM')).reason === 'not_staff', 'admins are not on the list');
ok((await thank('NEW', 'M1')).reason === 'too_new', 'new accounts wait 7 days');
ok((await thank('BAN', 'M1')).reason === 'banned', 'banned players cannot thank');
ok((await thank('MUT', 'M1')).reason === 'muted', 'muted players cannot thank (legacy "Muted for" row)');
ok((await thank('EB', 'M1')).reason === 'banned', 'email ban in mod_actions counts');
ok((await thank('P12', 'M1')).ok, 'an expired ban does not');
ok((await thank('P3', 'M1', 'x')).reason === 'device', 'bad device id');
ok((await rpcErr('mod_feedback_thank', ['M1', 'dev-anon'], null)) === 'sign in required', 'anon cannot thank');
await q(`update mod_feedback_thanks set created_at = now() - interval '31 days' where author_uid = 'P1'`);
ok((await thank('P1', 'M1')).thanks === 4, 'after 30 days P1 can thank again (all-time count)');
sum = await rpc('mod_feedback_summary', [], 'P1');
ok(sum.mods.M1.thanks === 4 && sum.mods.M1.notes === 0 && sum.thanked.includes('M1'), 'summary shows thanks and what P1 thanked');
ok((await rpc('mod_feedback_summary', [], 'P9')).thanked.length === 0, 'P9 thanked nobody');
page = await rpc('mod_feedback_list', ['M1', null, 20], 'P1');
ok(page.thankedAt && page.stats.thanks === 4, 'mod page shows P1 already thanked');

// ── public thank-you notes: always wait for an admin ───────────────────
r = await note('P1', 'M1', ['kind', 'fair', 'kind'], `  ${GOOD}  `);
ok(r.ok && r.status === 'held', 'P1 note waits for an admin');
let row = await one(`select * from mod_feedback where author_uid = 'P1' and mod_uid = 'M1'`);
ok(row.body === GOOD && row.tags.length === 2 && row.hold_reason === 'review' && row.needs_review, 'trimmed, tags deduped, queued');
ok((await rpc('mod_feedback_summary', [], 'P2')).mods.M1.notes === 0, 'not counted before approval');
page = await rpc('mod_feedback_list', ['M1', null, 20], 'P2');
ok(page.items.length === 0, 'not listed before approval');
page = await rpc('mod_feedback_list', ['M1', null, 20], 'P1');
ok(page.mine?.status === 'held', 'writer sees it is waiting');
ok((await note('P2', 'M1', ['helpful'])).status === 'held', 'tags alone, no text, is fine');

// input checks
ok((await rpc('mod_feedback_submit', ['M1', 'shout', ['kind'], GOOD, dev('P3'), null], 'P3')).reason === 'bad_kind', 'bad kind');
ok((await note('P3', 'M1', [], GOOD)).reason === 'bad_tags', 'no tags');
ok((await note('P3', 'M1', ['kind', 'fair', 'clear', 'fast'], GOOD)).reason === 'bad_tags', '4 tags');
ok((await note('P3', 'M1', ['too_strict'], GOOD)).reason === 'bad_tags', 'old "could improve" tag refused');
ok((await note('P3', 'M1', ['rude'], GOOD)).reason === 'bad_tags', 'private tag on a public note refused');
ok((await note('P3', 'M1', ['kind'], 'nice')).reason === 'too_short', 'too short');
ok((await note('P3', 'M1', ['kind'], 'x'.repeat(201))).reason === 'too_long', 'too long (200)');
ok((await note('P3', 'M1', ['kind'], 'what a BADWORD person')).reason === 'words', 'word filter on the server');
ok((await note('M1', 'M1', ['kind'], GOOD)).reason === 'self', 'not about yourself');
await rpc('mod_feedback_thank', ['M2', dev('M1')], 'M1'); // M1 uses its phone here
ok((await note('P3', 'M1', ['kind'], GOOD, dev('M1'))).reason === 'self', "not from a phone the mod used");
ok((await note('NEW', 'M1', ['kind'], GOOD)).reason === 'too_new', 'new accounts wait');
ok((await note('BAN', 'M1', ['kind'], GOOD)).reason === 'banned', 'banned cannot write');
ok((await note('P4', 'M1', ['fair'], GOOD, dev('P1'))).reason === 'device_used', "an alt on P1's phone can't add a second note");
ok((await note('P4', 'J1', ['fair'], GOOD, dev('P1'))).ok, 'same phone, different mod is fine');

// approve, then edit re-queues
let qd = await rpc('mod_feedback_admin_queue', ['review', null, null, 20], 'ADM');
const p1note = qd.items.find((i) => i.authorUid === 'P1' && i.modUid === 'M1');
ok(p1note && p1note.authorName === 'Player 1' && p1note.holdReason === 'review', 'admin sees the waiting note and who wrote it');
ok((await rpc('mod_feedback_admin_act', [p1note.id, 'approve', null], 'ADM')).ok, 'approve');
sum = await rpc('mod_feedback_summary', [], 'P2');
ok(sum.mods.M1.notes === 1 && sum.mods.M1.tags.kind === 1 && sum.mods.M1.tags.fair === 1, 'approved note counts with its tags');
page = await rpc('mod_feedback_list', ['M1', null, 20], 'P2');
ok(page.items.length === 1 && page.items[0].mine === false && !('authorUid' in page.items[0]) && !('author_uid' in page.items[0]), 'listed without the author');
r = await note('P1', 'M1', ['kind', 'fair'], GOOD);
ok(r.ok && r.unchanged, 'saving the same note changes nothing');
ok((await rpc('mod_feedback_summary', [], 'P2')).mods.M1.notes === 1, 'still up');
r = await note('P1', 'M1', ['helpful'], 'Helped me report a scammer really fast.');
ok(r.ok && r.edited && r.status === 'held', 'an edit goes back to the queue');
ok((await rpc('mod_feedback_summary', [], 'P2')).mods.M1.notes === 0, 'and leaves the public count until approved');
await rpc('mod_feedback_admin_act', [p1note.id, 'approve', null], 'ADM');
sum = await rpc('mod_feedback_summary', [], 'P2');
ok(sum.mods.M1.notes === 1 && sum.mods.M1.tags.helpful === 1 && !sum.mods.M1.tags.kind, 'stats follow the approved edit');

// sanctioned writer
r = await note('P5', 'M1', ['fair'], 'He was fair even when he muted me.');
row = await one(`select * from mod_feedback where author_uid = 'P5' and kind = 'public'`);
ok(r.status === 'held' && row.hold_reason === 'sanctioned', 'note from a player M1 muted is marked sanctioned');

// daily limit
for (const m of ['M2', 'M3', 'M4', 'M5', 'J1']) ok((await note('P7', m, ['kind'], GOOD)).ok, `P7 note about ${m}`);
ok((await note('P7', 'M6', ['kind'], GOOD)).reason === 'limit', '5 new notes a day');
ok((await note('P7', 'M2', ['fair'], GOOD)).ok, 'edits are not limited');

// ── private star feedback ──────────────────────────────────────────────
ok((await rate('P2', 'M1', null)).reason === 'bad_stars', 'stars needed');
ok((await rate('P2', 'M1', 6)).reason === 'bad_stars', 'stars 1-5');
ok((await rate('P2', 'M1', 4, ['helpful'])).reason === 'bad_tags', 'public-only tag refused on private');
ok((await rate('P2', 'M1', 4, ['fair', 'kind', 'clear', 'rude'])).reason === 'bad_tags', 'max 3 tags');
ok((await rate('P2', 'M1', 4, [], 'x'.repeat(501))).reason === 'too_long', 'comment <= 500');
ok((await rate('BAN', 'M1', 1)).reason === 'banned', 'banned cannot rate');
r = await rate('P2', 'M1', 5, ['fair', 'kind']);
ok(r.ok && r.status === 'closed' && !r.appeal, 'a plain 5-star rating is counted, not queued');
r = await rate('P2', 'M1', 2, ['too_strict'], 'Muted my friend for one caps message.');
row = await one(`select * from mod_feedback where author_uid = 'P2' and mod_uid = 'M1' and kind = 'private'`);
ok(r.ok && r.edited && r.status === 'open' && row.stars === 2 && row.needs_review, 'sending again inside 30 days replaces it, criticism queued');
ok((await one(`select count(*)::int n from mod_feedback where author_uid = 'P2' and mod_uid = 'M1' and kind = 'private'`)).n === 1, 'still one');
page = await rpc('mod_feedback_list', ['M1', null, 20], 'P2');
ok(page.myPrivate?.stars === 2 && page.myPrivate.body.startsWith('Muted'), 'writer can see and edit their own private feedback');
await q(`update mod_feedback set created_at = now() - interval '31 days', updated_at = now() - interval '31 days' where author_uid = 'P2' and kind = 'private'`);
ok((await rate('P2', 'M1', 4)).edited === false, 'after 30 days a new one starts');
ok((await rpc('mod_feedback_list', ['M1', null, 20], 'P1')).items.every((i) => !i.body.startsWith('Muted')), 'private never reaches the list');

// appeal
page = await rpc('mod_feedback_list', ['M1', null, 20], 'P5');
ok(page.actedOnMe === true, 'P5 is told M1 acted on them');
ok((await rpc('mod_feedback_list', ['M1', null, 20], 'P6')).actedOnMe === false, 'a strike 40 days ago is outside the window');
r = await rate('P5', 'M1', 1, ['unfair'], 'I was not spamming.');
ok(r.ok && r.appeal && r.status === 'open', 'P5 can still send it, tagged appeal');

// blanket: P8 rates 4 mods within a day
for (const m of ['M2', 'M3', 'M4']) await rate('P8', m, 1);
ok((await one(`select count(*)::int n from mod_feedback where author_uid = 'P8' and blanket`)).n === 0, '3 mods: not blanket');
await rate('P8', 'M5', 1);
ok((await one(`select count(*)::int n from mod_feedback where author_uid = 'P8' and blanket`)).n === 4, '4th mod in 24 h marks all 4 blanket');
await rate('P9', 'M2', 5); await rate('P9', 'M3', 5);
await q(`update mod_feedback set updated_at = now() - interval '25 hours' where author_uid = 'P9'`);
await rate('P9', 'M4', 5); await rate('P9', 'M5', 5);
ok((await one(`select count(*)::int n from mod_feedback where author_uid = 'P9' and blanket`)).n === 0, '4 mods over more than 24 h: not blanket');

// private daily limit (10)
let limitHit = null;
for (let i = 0; i < 12 && !limitHit; i++) {
  const mods = ['M2', 'M3', 'M4', 'M5', 'M6', 'J1', 'SR'];
  if (i >= mods.length) {
    await q(`insert into user_roles (uid, is_moderator) values ($1, true) on conflict do nothing`, [`MX${i}`]);
    await q(`insert into user_identity_base (uid, display_name, created_at_ms) values ($1, $1, $2) on conflict do nothing`, [`MX${i}`, OLD]);
  }
  const res = await rate('P10', i < mods.length ? mods[i] : `MX${i}`, 5);
  if (!res.ok) limitHit = { i, reason: res.reason };
}
ok(limitHit?.i === 10 && limitHit.reason === 'limit', `10 private feedbacks a day (${JSON.stringify(limitHit)})`);

// ── monthly summary for the mod ────────────────────────────────────────
// M1 so far this month: P2 (4) and P5 (1, appeal) = 1 fair one.
page = await rpc('mod_feedback_list', ['M1', null, 20], 'M1');
ok(page.isSelf && page.month?.enough === false && page.myPrivate === null && page.mine === null, 'not enough yet; no personal fields for self');
ok(JSON.stringify(page.month) === '{"enough":false}', 'no count leaks below the minimum');
for (const [u, s, tags] of [['P3', 5, ['kind']], ['P4', 4, ['kind', 'fair']], ['P6', 5, ['fair', 'clear']], ['P7', 5, ['fair']]]) {
  ok((await rate(u, 'M1', s, tags)).ok, `${u} rates M1 ${s}`);
}
page = await rpc('mod_feedback_list', ['M1', null, 20], 'M1');
ok(page.month?.enough === true && page.month.count === 5, `5 fair ratings (${JSON.stringify(page.month)})`);
ok(Number(page.month.avg) === 4.6, 'avg 4.6 (4,5,5,4,5), appeal left out');
ok(JSON.stringify(page.month.top) === '["fair","kind"]', `top tags (${JSON.stringify(page.month.top)})`);
ok(!JSON.stringify(page.month).includes('P'), 'no writer in the summary');
sum = await rpc('mod_feedback_summary', [], 'M1');
ok(sum.self?.enough === true && Number(sum.self.avg) === 4.6, 'summary carries the mod\'s own month');
ok((await rpc('mod_feedback_summary', [], 'P1')).self === null, 'players get no self summary');
ok((await rpc('mod_feedback_list', ['M1', null, 20], 'P1')).month === null, 'players never see the month');
// blanket ratings stay out
await rate('P8', 'M1', 1);
ok((await rpc('mod_feedback_list', ['M1', null, 20], 'M1')).month.count === 5, 'blanket rating not counted');

// ── flags and disputes (approved notes only) ───────────────────────────
const p2note = (await one(`select id from mod_feedback where author_uid = 'P2' and mod_uid = 'M1' and kind = 'public'`)).id;
await rpc('mod_feedback_admin_act', [p2note, 'approve', null], 'ADM');
const p1id = p1note.id;
ok((await rpc('mod_feedback_flag', [p1id, 'untrue'], 'P1')).reason === 'own', "can't flag your own note");
ok((await rpc('mod_feedback_flag', [p1id, 'boring'], 'P3')).reason === 'bad_reason', 'flag reason checked');
ok((await rpc('mod_feedback_flag', [p1id, 'untrue'], 'NEW')).reason === 'too_new', 'new accounts cannot flag');
ok((await rpc('mod_feedback_flag', [p1id, 'untrue'], 'MUT')).reason === 'muted', 'muted cannot flag');
ok((await rpc('mod_feedback_flag', [p1id, 'untrue'], 'P3')).ok, 'P3 flags');
ok((await rpc('mod_feedback_flag', [p1id, 'untrue'], 'P3')).already, 'second flag ignored');
ok((await rpc('mod_feedback_flag', [p1id, 'spam'], 'M2')).ok, 'staff can flag');
row = await one(`select * from mod_feedback where id = $1`, [p1id]);
ok(row.flag_count === 1 && row.status === 'visible' && row.needs_review, 'staff flag does not count, note queued');
await rpc('mod_feedback_flag', [p1id, 'abusive'], 'P4');
await rpc('mod_feedback_flag', [p1id, 'personal'], 'P6');
row = await one(`select * from mod_feedback where id = $1`, [p1id]);
ok(row.status === 'held' && row.hold_reason === 'flags', '3 player flags hold it');
ok((await rpc('mod_feedback_flag', [p1id, 'untrue'], 'P9')).reason === 'not_found', "held notes can't be flagged");
ok((await rpc('mod_feedback_flag', [p2note, 'nah'], 'M1')).reason === 'bad_reason', 'dispute needs a reason');
r = await rpc('mod_feedback_flag', [p2note, 'This was not me, check the mod log please.'], 'M1');
ok(r.ok && r.disputed, 'mod disputes');
page = await rpc('mod_feedback_list', ['M1', null, 20], 'M1');
ok(page.items.find((i) => i.id === p2note)?.disputed === true, 'mod sees the dispute');
ok((await rpc('mod_feedback_list', ['M1', null, 20], 'P3')).items.every((i) => i.disputed === false), 'players never see disputes');

// ── admin ──────────────────────────────────────────────────────────────
ok((await rpcErr('mod_feedback_admin_overview', [], 'M1')) === 'admins only', 'mods cannot open the admin view');
ok((await rpcErr('mod_feedback_admin_queue', ['reports', null, null, 20], 'P1')) === 'admins only', 'players cannot read private feedback');
ok((await rpcErr('mod_feedback_admin_act', [p1id, 'remove', null], 'M1')) === 'admins only', 'mods cannot remove notes');
ok((await rpcErr('mod_feedback_admin_queue', ['everything', null, null, 20], 'ADM')) === 'bad view', 'bad view');
let err = null;
try { await rpc('mod_feedback_admin_overview', [], 'P11', { email: 'thesolanalabs@gmail.com' }); } catch (e) { err = e.message; }
ok(err === 'admins only', 'owner email without email_verified is refused');
ok((await rpc('mod_feedback_admin_overview', [], 'P11', { email: 'thesolanalabs@gmail.com', email_verified: true })).mods.length > 0, 'verified owner email is an admin');

let ov = await rpc('mod_feedback_admin_overview', [], 'ADM');
const m1 = ov.mods.find((m) => m.uid === 'M1');
ok(m1 && m1.name === 'Mod One' && m1.role === 'mod' && m1.thanks === 4 && m1.thanks30 === 3, `M1 thanks (${m1?.thanks}/${m1?.thanks30})`);
ok(m1.private30 === 7 && m1.rated30 === 5 && Number(m1.avg30) === 4.6 && m1.appeals30 === 1 && m1.blanket30 === 1,
  `M1 private numbers ${JSON.stringify({ n: m1.private30, r: m1.rated30, a: m1.avg30, ap: m1.appeals30, b: m1.blanket30 })}`);
ok(m1.privateTags30.fair === 3 && m1.privateTags30.unfair === 1, 'private tag counts');
ok(m1.flags30 === 4 && m1.disputes === 1 && m1.held >= 2, `flags, disputes, held (${m1.flags30}/${m1.disputes}/${m1.held})`);
ok(m1.month.enough === true, 'admin sees the month too');
ok(ov.mods.find((m) => m.uid === 'SR')?.role === 'srmod' && ov.mods.find((m) => m.uid === 'J1')?.role === 'jmd'
   && !ov.mods.some((m) => m.uid === 'ADM'), 'roles: srmod, jmd; admin not listed');

qd = await rpc('mod_feedback_admin_queue', ['reports', 'M1', null, 20], 'ADM');
const appealItem = qd.items.find((i) => i.authorUid === 'P5');
ok(appealItem?.appeal === true && appealItem.sanction?.action === 'mute' && appealItem.stars === 1, 'appeal mark and the mute behind it');
const blanketItem = qd.items.find((i) => i.authorUid === 'P8');
ok(blanketItem?.blanket === true, 'blanket mark');
ok(!qd.items.some((i) => i.authorUid === 'P3'), 'plain 5-star ratings are not in the reports queue');
qd = await rpc('mod_feedback_admin_queue', ['all', 'M1', null, 50], 'ADM');
ok(qd.items.some((i) => i.authorUid === 'P3' && i.kind === 'private' && i.status === 'closed'), "but they are in the mod's full list");
qd = await rpc('mod_feedback_admin_queue', ['review', null, null, 50], 'ADM');
ok(qd.items.some((i) => i.authorUid === 'P5' && i.holdReason === 'sanctioned' && i.appeal === false && i.sanction), 'sanctioned public note in review');
ok(qd.items.some((i) => i.id === p2note && i.dispute), 'disputed note in review');
const p8pub = await note('P8', 'M6', ['kind']);
qd = await rpc('mod_feedback_admin_queue', ['review', 'M6', null, 20], 'ADM');
ok(p8pub.ok && qd.items[0]?.blanket === true, 'a public note from a blanket writer carries the mark');

// paging
qd = await rpc('mod_feedback_admin_queue', ['all', null, null, 2], 'ADM');
ok(qd.items.length === 2 && qd.next === qd.items[1].id, 'page 1');
const qd2 = await rpc('mod_feedback_admin_queue', ['all', null, qd.next, 2], 'ADM');
ok(qd2.items.length === 2 && qd2.items[0].id < qd.next, 'page 2 continues');

// decisions
ok((await rpc('mod_feedback_admin_act', [p1id, 'close', null], 'ADM')).reason === 'bad_action', "public notes can't be 'closed'");
ok((await rpc('mod_feedback_admin_act', [p1id, 'remove', 'Not true'], 'ADM')).ok, 'remove');
ok((await note('P1', 'M1', ['kind'], GOOD)).reason === 'removed', 'removed note cannot be rewritten');
ok((await rpc('mod_feedback_list', ['M1', null, 20], 'P1')).mine?.status === 'removed', 'writer sees it was removed');
ok((await rpc('mod_feedback_admin_act', [appealItem.id, 'remove', null], 'ADM')).reason === 'bad_action', "private can't be 'removed'");
ok((await rpc('mod_feedback_admin_act', [appealItem.id, 'close', 'Mute was right'], 'ADM')).ok, 'close private feedback');
qd = await rpc('mod_feedback_admin_queue', ['done', null, null, 20], 'ADM');
ok(qd.items.some((i) => i.id === appealItem.id && i.reviewedBy === 'ADM' && i.reviewNote === 'Mute was right'), 'done view');
ov = await rpc('mod_feedback_admin_overview', [], 'ADM');
ok(ov.reports >= 1 && ov.review >= 1, `queue sizes (${ov.reports}, ${ov.review})`);

// ── stats always match the notes ───────────────────────────────────────
const truth = await q(`select mod_uid, count(*)::int n from mod_feedback where kind = 'public' and status = 'visible' group by 1`);
const stats = await q(`select mod_uid, notes from mod_feedback_stats`);
ok(stats.every((s) => s.notes === (truth.find((t) => t.mod_uid === s.mod_uid)?.n || 0)), 'stats table matches the notes');
const thanksTruth = await q(`select mod_uid, count(*)::int n from mod_feedback_thanks group by 1`);
ok(thanksTruth.length > 0 &&
   (await q(`select s.mod_uid from mod_feedback_stats s left join (select mod_uid, count(*)::int n from mod_feedback_thanks group by 1) t using (mod_uid) where s.thanks <> coalesce(t.n, 0)`)).length === 0,
   'thanks counts match the thanks rows');

// ── list paging (approve P7's notes about J1 and P4's) ─────────────────
for (const row2 of await q(`select id from mod_feedback where mod_uid = 'J1' and kind = 'public'`)) {
  await rpc('mod_feedback_admin_act', [row2.id, 'approve', null], 'ADM');
}
await note('P11', 'J1', ['fast']);
await rpc('mod_feedback_admin_act', [(await one(`select id from mod_feedback where author_uid = 'P11'`)).id, 'approve', null], 'ADM');
page = await rpc('mod_feedback_list', ['J1', null, 2], 'P2');
ok(page.items.length === 2 && page.next, 'J1 page 1');
const page2 = await rpc('mod_feedback_list', ['J1', page.next, 2], 'P2');
ok(page2.items.length === 1 && page2.next === null && page2.mine === null, 'page 2 ends, personal fields only on page 1');
ok((await rpc('mod_feedback_list', ['J1', null, 500], 'P2')).items.length === 3, 'limit is capped at 20');

// ── retention ──────────────────────────────────────────────────────────
await q(`update mod_feedback set reviewed_at = now() - interval '181 days' where id = $1`, [p1id]);
await q(`delete from public.mod_feedback where status in ('closed', 'removed') and coalesce(reviewed_at, updated_at) < now() - interval '180 days'`);
ok((await one(`select count(*)::int n from mod_feedback where id = $1`, [p1id])).n === 0, 'old removed note purged');
ok((await one(`select count(*)::int n from mod_feedback_flags where feedback_id = $1`, [p1id])).n === 0, 'its flags went with it');

// ── nothing is reachable without the functions ────────────────────────
await db.exec(`set role authenticated`);
let denied = 0;
for (const t of ['mod_feedback', 'mod_feedback_flags', 'mod_feedback_stats', 'mod_feedback_thanks']) {
  try { await q(`select * from public.${t}`); } catch (e) { denied++; }
}
await db.exec(`reset role`);
ok(denied === 4, 'tables are closed to direct reads');
const anonFns = await q(`select proname from pg_proc where proname like 'mod_feedback_%' and has_function_privilege('anon', oid, 'execute') order by 1`);
ok(JSON.stringify(anonFns.map((x) => x.proname)) === '["mod_feedback_list","mod_feedback_summary"]', `anon can only read (${anonFns.map((x) => x.proname)})`);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
