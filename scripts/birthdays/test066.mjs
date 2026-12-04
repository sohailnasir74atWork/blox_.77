// PGlite test (Blox) of supabase/066_birthday_wisher_uid.sql on top of 036–041:
// get_my_birthday's wishes carry the sender uid; everything else unchanged.
//   node scripts/birthdays/test066.mjs
import { PGlite } from '/Volumes/Sohail/cloud functions/ROBLOX/node_modules/@electric-sql/pglite/dist/index.js';
import fs from 'fs';

const ROOT = '/Volumes/Sohail/AI_Projects/RunningApps/Blox_Fruit/supabase/';
const read = (f) => fs.readFileSync(ROOT + f, 'utf8');
const db = new PGlite();
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log('FAIL', msg); } };
const q = async (s, p) => (await db.query(s, p)).rows;
const rpc = async (fn, uid) => {
  await db.query(`select set_config('test.uid', $1, false)`, [uid]);
  return (await q(`select public.${fn}() as r`))[0].r;
};

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create function public.firebase_uid() returns text language sql stable as $$ select nullif(current_setting('test.uid', true), '') $$;
  create table public.user_identity_base (uid text primary key, display_name text, avatar text,
    date_of_birth text, created_at_ms bigint, last_activity_ms bigint);
  create table public.user_blocks (uid text not null, blocked_uid text not null, blocked_at_ms bigint, primary key (uid, blocked_uid));
`);
await db.exec(read('036_birthdays.sql'));
await db.exec(read('037_birthday_list_paged.sql'));
await db.exec(`
  create table public.chat_meta_data (owner_uid text not null, partner_uid text not null, primary key (owner_uid, partner_uid));
  create table public.group_meta_data (user_id text not null, group_id text not null, primary key (user_id, group_id));
`);
await db.exec(read('041_birthday_short_list.sql'));

const t = new Date();
const dob = (age) => `${t.getUTCFullYear() - age}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`;
const add = (uid, name, d) => q(`insert into user_identity_base values ($1,$2,null,$3,0,$4)`, [uid, name, d, Date.now()]);
await add('B', 'Birthday', dob(20));
await add('W1', 'Wisher1', dob(30).replace(/-\d\d$/, '-01'));
await add('W2', 'Wisher2', dob(30).replace(/-\d\d$/, '-02'));
const year = (await q(`select extract(year from public._birthday_near(extract(month from now())::int, extract(day from now())::int, public._birthday_today()))::int as y`))[0]?.y ?? t.getUTCFullYear();
await q(`insert into birthday_wishes (from_uid, to_uid, year, template) values ('W1','B',$1,'hbd'),('W2','B',$1,'party')`, [year]);

const before = await rpc('get_my_birthday', 'B');
ok(before.wishes.length === 2 && before.wishes.every((w) => !('uid' in w)), 'before 066: no uid');

const SQL = read('066_birthday_wisher_uid.sql');
await db.exec(SQL);
await db.exec(SQL); // idempotent

const after = await rpc('get_my_birthday', 'B');
ok(after.wishes.length === 2, 'two wishes');
ok(after.wishes.map((w) => w.uid).sort().join() === 'W1,W2', 'wishes carry the sender uid');
ok(after.wishes.find((w) => w.uid === 'W1')?.name === 'Wisher1', 'name still there');
const strip = (o) => ({ ...o, wishes: o.wishes.map(({ uid, ...r }) => r) });
ok(JSON.stringify(strip(after)) === JSON.stringify(before), 'every other field unchanged');
const home = await rpc('birthday_home', 'B');
ok(home.wishes?.[0]?.uid, 'birthday_home (wraps get_my_birthday) carries uid too');
ok(home.thankPending === 2, 'birthday_home thankPending unchanged');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
