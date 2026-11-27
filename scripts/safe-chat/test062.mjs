// PGlite test of supabase/062_safe_chat_under_9.sql on stubs of the live
// tables it reads (private_messages 009/025/050, user_identity_base,
// user_roblox, user_roles) and the live dob_age_years (036) / 034 helpers.
//   node scripts/safe-chat/test062.mjs
import { PGlite } from '/Volumes/Sohail/cloud functions/ROBLOX/node_modules/@electric-sql/pglite/dist/index.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SQL062 = fs.readFileSync(path.join(ROOT, 'supabase/062_safe_chat_under_9.sql'), 'utf8');

const db = new PGlite();
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.log('FAIL', msg); } };
const q = async (s, p) => (await db.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0];
const as = async (uid) => db.query(`select set_config('test.uid', $1, false)`, [uid || '']);
const err = async (fn) => { try { await fn(); return null; } catch (e) { return e.message; } };

// What the live database already has.
await db.exec(`
  create role anon; create role authenticated;
  create function public.firebase_uid() returns text language sql stable
    as $$ select nullif(current_setting('test.uid', true), '') $$;
  create function public._chat_end_user_uid() returns text language sql stable
    as $$ select nullif(current_setting('test.uid', true), '') $$;
  create function public.safe_chat_minor_age() returns integer language sql immutable as $$ select 13 $$;
  create or replace function public.dob_age_years(p_dob text) returns integer language plpgsql stable
  set search_path to 'public' as $function$
  declare v_date date;
  begin
    if p_dob is null or p_dob !~ '^\\d{4}-\\d{1,2}-\\d{1,2}$' then return null; end if;
    begin v_date := p_dob::date; exception when others then return null; end;
    if v_date > current_date then return null; end if;
    return extract(year from age(current_date, v_date))::int;
  end; $function$;
  create table public.user_identity_base (uid text primary key, date_of_birth text);
  create table public.user_roblox (uid text primary key, roblox_username text, roblox_user_id text,
    roblox_username_verified boolean);
  create table public.user_roles (uid text primary key, is_admin boolean, is_moderator boolean,
    is_baby_mod boolean, is_cmsr boolean);
  create table public.private_messages (
    id uuid primary key default gen_random_uuid(), client_msg_id uuid, chat_id text not null,
    sender_id text not null, recipient_id text not null, text text, image_url text,
    fruits jsonb not null default '[]', reply_to jsonb, os text, deleted boolean not null default false,
    deleted_at timestamptz, deleted_by text, created_at timestamptz not null default now(),
    origin text, report_count integer not null default 0, gif text);
`);

const dob = (years, days = 0) => {
  const d = new Date(); d.setFullYear(d.getFullYear() - years); d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};
await db.query(`insert into user_identity_base values
  ('kid', $1), ('kid2', $2), ('nine', $3), ('adult', $4), ('nodob', null), ('mod', $4), ('baby', $4), ('cmsr', $4), ('admin', $4)`,
  [dob(8), dob(7), dob(9), dob(30)]);
await db.exec(`insert into user_roblox values
  ('kid', 'Kid_Player1', '1', true), ('adult', 'GrownUp', '2', true),
  ('nine', 'NotVerified', '3', false), ('kid2', 'call me 5551234', '4', true);
  insert into user_roles values ('mod', false, true, false, false), ('baby', false, true, true, false),
  ('cmsr', false, false, false, true), ('admin', true, false, false, false);`);

await db.exec(SQL062);
await db.exec(SQL062); // idempotent

const send = async (sender, recipient, cols = {}) => {
  await as(sender);
  const c = { text: null, tpl: null, image_url: null, fruits: '[]', reply_to: null, gif: null, ...cols };
  const r = await one(`insert into private_messages (chat_id, sender_id, recipient_id, text, tpl, image_url, fruits, reply_to, gif)
    values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9) returning id, reply_to`,
  [[sender, recipient].sort().join('_'), sender, recipient, c.text, c.tpl, c.image_url, c.fruits, c.reply_to, c.gif]);
  return r;
};
const sendErr = (s, r, c) => err(() => send(s, r, c));

// --- shape + defaults ---
ok((await one(`select enabled from safe_chat_config`)).enabled === false, 'switch defaults OFF');
ok(Number((await one(`select count(*) n from safe_chat_templates`)).n) === 42, '42 templates seeded');
ok((await one(`select safe_chat_minor_age() a`)).a === 13, 'birthday age untouched (13)');
ok((await one(`select safe_chat_age_limit() a`)).a === 9, 'safe chat age 9');

// --- switch OFF: everything through, mode null ---
ok(await sendErr('adult', 'kid', { text: 'free text to a kid' }) === null, 'OFF: free text allowed');
ok(await sendErr('adult', 'kid', { image_url: 'https://x/y.png' }) === null, 'OFF: image allowed');
ok(await sendErr('adult', 'kid', { fruits: '{"kind":"trade_offer","id":"x"}' }) === null, 'OFF: offer allowed');
await as('kid');
ok((await one(`select safe_chat_mode('adult') m`)).m === null, 'OFF: mode null');

// --- switch ON ---
await db.exec(`update safe_chat_config set enabled = true where id = 1`);
await as('kid');
ok((await one(`select safe_chat_mode('adult') m`)).m === 'me', 'mode me');
ok((await one(`select safe_chat_mode('kid2') m`)).m === 'both', 'mode both');
await as('adult');
ok((await one(`select safe_chat_mode('kid') m`)).m === 'them', 'mode them');
ok((await one(`select safe_chat_mode('nine') m`)).m === null, '9-year-old not restricted');
ok((await one(`select safe_chat_mode('nodob') m`)).m === null, 'no DOB not restricted');
await as('');
ok((await one(`select safe_chat_mode('kid') m`)).m === null, 'signed out → null');

// adults / 9+ unaffected
ok(await sendErr('adult', 'nine', { text: 'hello friend' }) === null, 'adult↔9yo free text ok');
ok(await sendErr('adult', 'nodob', { text: 'hello friend' }) === null, 'adult↔no-dob free text ok');

// templates
ok(await sendErr('adult', 'kid', { text: 'Hi!', tpl: 'hi' }) === null, 'template accepted');
ok(await sendErr('kid', 'adult', { text: 'What fruits do you have?', tpl: 'what_fruits' }) === null, 'kid template accepted');
ok(/SAFE_CHAT_TEMPLATE_REQUIRED/.test(await sendErr('adult', 'kid', { text: 'Hi!' })), 'text without tpl rejected');
ok(/SAFE_CHAT_TEMPLATE_REQUIRED/.test(await sendErr('kid', 'adult', { text: 'whats ur snap' })), 'kid free text rejected');
ok(/SAFE_CHAT_BAD_TEMPLATE/.test(await sendErr('adult', 'kid', { text: 'my address is', tpl: 'hi' })), 'wrong text for tpl');
ok(/SAFE_CHAT_BAD_TEMPLATE/.test(await sendErr('adult', 'kid', { text: 'x', tpl: 'nope' })), 'unknown tpl');
ok(/private_messages_tpl_check/.test(await sendErr('adult', 'adult', { text: 'x', tpl: 'Bad Id!' })), 'tpl shape check');

// game id
ok(await sendErr('kid', 'adult', { text: 'Kid_Player1', tpl: 'game_id' }) === null, 'own verified game id ok');
ok(/SAFE_CHAT_BAD_GAME_ID/.test(await sendErr('kid', 'adult', { text: 'GrownUp', tpl: 'game_id' })), 'someone else\'s name rejected');
ok(/SAFE_CHAT_BAD_GAME_ID/.test(await sendErr('nine', 'kid', { text: 'NotVerified', tpl: 'game_id' })), 'unverified name rejected');
ok(/SAFE_CHAT_BAD_GAME_ID/.test(await sendErr('kid2', 'kid', { text: 'call me 5551234', tpl: 'game_id' })), 'sentence saved as name rejected');
ok(/SAFE_CHAT_BAD_GAME_ID/.test(await sendErr('adult2', 'kid', { text: 'Anything', tpl: 'game_id' })), 'no roblox row rejected');

// images, offers, items, stickers
ok(/SAFE_CHAT_NO_IMAGES/.test(await sendErr('adult', 'kid', { image_url: 'https://x/y.png' })), 'image rejected');
ok(/SAFE_CHAT_NO_OFFERS/.test(await sendErr('adult', 'kid', { fruits: '{"kind":"trade_offer","id":"x"}' })), 'counter offer rejected');
ok(/SAFE_CHAT_NO_OFFERS/.test(await sendErr('adult', 'kid', { fruits: '{"kind":"trade_offer_status"}' })), 'offer status rejected');
ok(/SAFE_CHAT_BAD_ITEM/.test(await sendErr('adult', 'kid', { fruits: '"str"' })), 'scalar fruits rejected');
const fr = (...names) => JSON.stringify(names.map((name) => ({ name, value: 1, type: 'n', id: 'x' })));
ok(await sendErr('adult', 'kid', { fruits: fr('T-Rex', '+1 Fruit Storage', 'Doghouse (Frame Break)', 'Meme-Meme', '2x Boss Drops', 'Galaxy Empyrean Kitsune') }) === null, 'catalogue names ok');
ok(/SAFE_CHAT_BAD_ITEM/.test(await sendErr('adult', 'kid', { fruits: fr('add me @insta') })), '@ in name rejected');
ok(/SAFE_CHAT_BAD_ITEM/.test(await sendErr('adult', 'kid', { fruits: fr('call 5551234') })), 'phone in name rejected');
ok(/SAFE_CHAT_BAD_ITEM/.test(await sendErr('adult', 'kid', { fruits: fr('evil.com/x?y') })), 'url in name rejected');
ok(/SAFE_CHAT_TOO_MANY_ITEMS/.test(await sendErr('adult', 'kid', { fruits: fr(...Array(19).fill('Dragon')) })), '>18 rejected');
ok(await sendErr('adult', 'kid', { gif: 'https://blox-api.b-cdn.net/stickers/fruits/dragon.webp' }) === null, 'sticker allowed');

// reply quote
let r = await send('adult', 'kid', { text: 'OK!', tpl: 'ok', reply_to: '{"id":"1","text":"meet me at school"}' });
ok(r.reply_to && r.reply_to.text === undefined && r.reply_to.id === '1', 'free-text quote stripped');
r = await send('adult', 'kid', { text: 'OK!', tpl: 'ok', reply_to: '{"id":"1","text":"Hi!"}' });
ok(r.reply_to.text === 'Hi!', 'template quote kept');
r = await send('adult', 'kid', { text: 'OK!', tpl: 'ok', reply_to: '{"id":"1","text":"Kid_Player1"}' });
ok(r.reply_to.text === 'Kid_Player1', 'game id quote kept');

// staff
ok(await sendErr('mod', 'kid', { text: 'Your post was removed' }) === null, 'moderator exempt');
ok(await sendErr('admin', 'kid', { text: 'Admin note' }) === null, 'admin exempt');
ok(/SAFE_CHAT_TEMPLATE_REQUIRED/.test(await sendErr('baby', 'kid', { text: 'hello' })), 'baby mod not exempt');
ok(/SAFE_CHAT_TEMPLATE_REQUIRED/.test(await sendErr('cmsr', 'kid', { text: 'hello' })), 'CMSR not exempt');
ok(/SAFE_CHAT_TEMPLATE_REQUIRED/.test(await sendErr('kid', 'mod', { text: 'hello' })), 'kid → mod still restricted');

// service role (no end user)
await as('');
ok(await err(() => db.query(`insert into private_messages (chat_id, sender_id, recipient_id, text) values ('a_kid','adult','kid','system note')`)) === null, 'service role bypass');

// edit path: template → free text
r = await send('adult', 'kid', { text: 'Hi!', tpl: 'hi' });
await as('adult');
ok(/SAFE_CHAT_TEMPLATE_REQUIRED/.test(await err(() => db.query(`update private_messages set text = 'free', tpl = null where id = $1`, [r.id]))), 'edit to free text rejected');
ok(/SAFE_CHAT_BAD_TEMPLATE/.test(await err(() => db.query(`update private_messages set text = 'free' where id = $1`, [r.id]))), 'edit text keeping tpl rejected');
ok(await err(() => db.query(`update private_messages set deleted = true, report_count = 1 where id = $1`, [r.id])) === null, 'delete/report update ok');

// switch back OFF
await db.exec(`update safe_chat_config set enabled = false where id = 1`);
ok(await sendErr('kid', 'adult', { text: 'free again' }) === null, 'OFF again: free text ok');

// grants
const g = async (fn) => (await one(`select has_function_privilege('authenticated', $1, 'execute') g`, [fn])).g;
ok(await g('public.safe_chat_mode(text)') === true, 'authenticated can call safe_chat_mode');
ok(await g('public.safe_chat_required(text,text)') === false, 'safe_chat_required locked');
ok(await g('public.safe_chat_enabled()') === false, 'safe_chat_enabled locked');
ok(await g('public.safe_chat_staff_exempt(text)') === false, 'staff_exempt locked');
ok((await one(`select has_table_privilege('authenticated', 'public.safe_chat_config', 'select') g`)).g === false, 'config not readable');

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
