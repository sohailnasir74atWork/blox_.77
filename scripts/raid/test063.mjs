// PGlite test of supabase/063_raid_double_streak_save.sql on top of 059 (no network).
//   node scripts/raid/test063.mjs
import { PGlite } from '/Volumes/Sohail/cloud functions/ROBLOX/node_modules/@electric-sql/pglite/dist/index.js';
import fs from 'fs';

const read = (f) => fs.readFileSync(new URL(`../../supabase/${f}`, import.meta.url), 'utf8');
const db = new PGlite();
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.log('FAIL', msg); } };
const q = async (s, p) => (await db.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0];
const rpc = async (fn, args = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(',');
  return (await one(`select public.${fn}(${ph}) as r`, args)).r;
};

await db.exec(`
  create role anon; create role authenticated;
  create table public.user_identity_base (uid text primary key, display_name text, avatar text);
`);
await db.exec(read('059_sea_beast_raid.sql'));
await db.exec(read('063_raid_double_streak_save.sql'));
await db.exec(read('063_raid_double_streak_save.sql')); // idempotent
ok(true, 'migration applied twice');

const DAY = '2026-11-27';
await rpc('raid_state', ['A', DAY, 'seabeast', 2500000000]);
await rpc('raid_round_open', ['A', DAY, 'seabeast', 't1', JSON.stringify({ fruit: 'rumble', sword: 'cdk', style: 'ec' }), 4]);
let c = await rpc('raid_commit', ['A', 't1', 900000, 900000, true, 50, 8, 20, 1, 60, 950000, 'gold', 0, 'rookie', 1, DAY, null, null, null, null]);
ok(c.player.bounty === 950000 && c.player.streakSaveDay === null, 'commit + json has streakSaveDay ' + JSON.stringify(c.player));

// double: someone else's ticket / unknown ticket → no_round
ok((await rpc('raid_double', ['B', 't1', 1800, 0, null, null, null])).error === 'no_round', 'other uid cannot double');
ok((await rpc('raid_double', ['A', 'nope', 1800, 0, null, null, null])).error === 'no_round', 'unknown ticket');
// pays once, rank recomputed (950K + 950K = 1.9M → pirate)
let d = await rpc('raid_double', ['A', 't1', 1800, 0, null, null, null]);
ok(d.bonus === 950000 && d.player.bounty === 1900000 && d.player.rank === 'pirate', 'double pays the round bounty ' + JSON.stringify(d));
ok((await rpc('raid_double', ['A', 't1', 1800, 0, null, null, null])).error === 'doubled', 'second double refused');
// extra (rank-up bounty for paid Pro) + pro fields persist
await rpc('raid_round_open', ['A', DAY, 'seabeast', 't2', '{}', 4]);
await rpc('raid_commit', ['A', 't2', 100, 100, true, 1, 0, 1, 0, 60, 1000, 'wood', 0, null, null, null, null, null, null, null]);
const pu = new Date(Date.now() + 3600e3).toISOString();
d = await rpc('raid_double', ['A', 't2', 1800, 500, pu, DAY, 3600000]);
ok(d.bonus === 1500 && d.player.bounty === 1900000 + 1000 + 1500 && d.player.proWeekMs === 3600000 && Math.abs(d.player.proUntil - Date.parse(pu)) < 1000, 'extra + pro persisted ' + JSON.stringify(d.player));
// invalid round / zero bounty / too old
await rpc('raid_round_open', ['A', DAY, 'seabeast', 't3', '{}', 4]);
await rpc('raid_commit', ['A', 't3', 0, 99, false, 0, 0, 0, 0, 0, 0, null, 0, null, null, null, null, null, null, null]);
ok((await rpc('raid_double', ['A', 't3', 1800, 0, null, null, null])).error === 'no_round', 'invalid round cannot double');
await rpc('raid_round_open', ['A', DAY, 'seabeast', 't4', '{}', 4]);
await rpc('raid_commit', ['A', 't4', 100, 100, true, 1, 0, 1, 0, 60, 2000, 'wood', 0, null, null, null, null, null, null, null]);
await db.query(`update public.raid_rounds set finished_at = now() - interval '2 hours' where ticket = 't4'`);
ok((await rpc('raid_double', ['A', 't4', 1800, 0, null, null, null])).error === 'no_round', 'old round cannot double');
// open (unfinished) round cannot double
await rpc('raid_round_open', ['A', DAY, 'seabeast', 't5', '{}', 9]);
ok((await rpc('raid_double', ['A', 't5', 1800, 0, null, null, null])).error === 'no_round', 'open round cannot double');

// streak save
await db.query(`update public.raid_players set last_raid_day = '2026-11-25', streak = 4, streak_save_day = null where uid = 'A'`);
ok((await rpc('raid_streak_save', ['A', '2026-11-28'])).error === 'not_needed', 'two missed days: too late');
ok((await rpc('raid_streak_save', ['A', '2026-11-26'])).error === 'not_needed', 'raided yesterday: not needed');
let s = await rpc('raid_streak_save', ['A', '2026-11-27']);
ok(s.player && s.player.lastRaidDay === '2026-11-26' && s.player.streak === 4 && s.player.streakSaveDay === '2026-11-27', 'saved ' + JSON.stringify(s));
ok((await rpc('raid_streak_save', ['A', '2026-11-27'])).error === 'not_needed', 'already saved today');
await db.query(`update public.raid_players set last_raid_day = '2026-11-28' where uid = 'A'`);
ok((await rpc('raid_streak_save', ['A', '2026-11-30'])).error === 'cooldown', 'once per 7 days');
await db.query(`update public.raid_players set last_raid_day = '2026-12-02' where uid = 'A'`);
ok(!!(await rpc('raid_streak_save', ['A', '2026-12-04'])).player, 'after 7 days it works again');
await db.query(`update public.raid_players set last_raid_day = '2026-12-10', streak = 1, streak_save_day = null where uid = 'A'`);
ok((await rpc('raid_streak_save', ['A', '2026-12-12'])).error === 'not_needed', 'a 1-day streak is not worth saving');
ok((await rpc('raid_streak_save', ['Z', '2026-12-12'])).error === 'not_needed', 'unknown player');

// grants
const g = await q(`select has_function_privilege('anon', 'public.raid_double(text, text, int, bigint, timestamptz, date, bigint)', 'execute') as a,
                          has_function_privilege('authenticated', 'public.raid_streak_save(text, date)', 'execute') as b`);
ok(g[0].a === false && g[0].b === false, 'service role only ' + JSON.stringify(g[0]));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
