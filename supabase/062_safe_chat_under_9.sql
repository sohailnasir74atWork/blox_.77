-- =====================================================================
-- 062_safe_chat_under_9.sql (2026-11-27) — NOT APPLIED YET
--
-- SAFE CHAT for players UNDER 9 in private messages. Ported from adoptme-jan7
-- (028_safe_chat_minors.sql + 031 safe_chat_mode + 063_safe_chat_under_9.sql)
-- with an ON/OFF switch that starts OFF.
--
-- THE RULE (only while the switch is ON)
-- A private thread where EITHER participant is under 9 opens normally, but
-- both sides may then send only:
--   * a phrase from the vetted catalogue (Code/ChatScreen/safeTemplates.js,
--     mirrored into public.safe_chat_templates below),
--   * the sender's own VERIFIED Roblox username (tpl = 'game_id'),
--   * fruits from the picker (names checked by shape), stickers, and replies.
-- No free text, no photos, no counter offers / offer status replies.
-- Admins and full moderators (not baby mods) are exempt as senders.
--
-- THE SWITCH
-- public.safe_chat_config (one row, enabled boolean, default false).
--   * OFF: enforce_safe_chat() returns at its first line and safe_chat_mode()
--     returns NULL, so old builds, new builds and the website (blox-web, which
--     sends free text with os = 'web') all behave exactly as before.
--   * Turn ON  (service role / SQL editor):
--       update public.safe_chat_config set enabled = true,  updated_at = now() where id = 1;
--   * Turn OFF:
--       update public.safe_chat_config set enabled = false, updated_at = now() where id = 1;
--   Clients cannot read or write the table (RLS on, no policies, grants
--   revoked). The app learns the result only through safe_chat_mode().
--
-- AGES
-- user_identity_base.date_of_birth (text 'YYYY-MM-DD'), via the existing
-- dob_age_years() (036). Unknown / unparseable DOB = not a minor. Only about
-- a quarter of identity rows have a DOB at all (DOB modal asks once, not
-- mandatory), so this protects only children who entered one.
-- safe_chat_minor_age() (036, = 13) is the BIRTHDAY age and is NOT touched;
-- safe chat gets its own safe_chat_age_limit() = 9.
--
-- DIFFERENCES FROM ADOPT ME 028
--   * Switch (above). Service-role / no-JWT writes are let through, like the
--     other chat triggers here (_chat_end_user_uid() from 034).
--   * Blox has image_url only (no image_urls).
--   * fruits holding an OBJECT is a counter offer or an offer status reply
--     (CounterOffer/counterOffer.js, Helper/counterOfferBlox.js) → rejected.
--   * Fruit-name charset adds ( ) + for 'Doghouse (Frame Break)' and
--     '+1 Fruit Storage' (checked against blox-api data.json, 93 items).
--   * game_id must equal the sender's user_roblox.roblox_username AND have
--     roblox_username_verified = true AND look like a Roblox username. Users
--     can write their own users/{uid}/robloxUsername* leaves in RTDB, so the
--     shape check is what really bounds this channel to one 3-20 char word.
--   * Also fires on UPDATE of the content columns: guard_private_message_edit
--     (055) lets a sender edit their own message, which would otherwise turn a
--     template into free text after the fact.
--   * Stickers (gif) are allowed: enforce_chat_sticker (050) already limits
--     them to our own sticker folders.
--   * No trade_server template (Blox has no trading server).
--
-- LOCKING
-- One transaction. The FIRST statement takes private_messages' lock (ADD
-- COLUMN), before anything touches safe_chat_config / safe_chat_templates.
-- Live inserts lock private_messages first and only then read those tables
-- (inside the trigger), so both sides take the locks in the same order and
-- cannot deadlock — the failure Adopt Me hit (40P01) came from the opposite
-- order. lock_timeout makes the migration give up rather than queue app
-- traffic behind it. ADD COLUMN without a default is metadata-only; the CHECK
-- is NOT VALID so the 4M-row table is not scanned under the lock.
--
-- ORDER WITH THE APP
-- Either order works. The app omits `tpl` from inserts unless it is set and
-- drops it from reads/inserts if the column is missing (privateMessagesBackend).
--
-- Apply:  npx -y supabase@2.120.0 db query --linked -f supabase/062_safe_chat_under_9.sql
-- Then (optional, off-peak; ShareUpdateExclusive, does not block writes):
--         alter table public.private_messages validate constraint private_messages_tpl_check;
-- Seed:   node scripts/gen-safe-templates-sql.js --write   (after editing the catalogue)
-- Test:   node scripts/safe-chat/test062.mjs                (PGlite)
-- =====================================================================

begin;
set local lock_timeout = '5s';

do $$ begin
  if to_regprocedure('public.dob_age_years(text)') is null then
    raise exception '062 needs 036_birthdays.sql first (dob_age_years missing)';
  end if;
  if to_regprocedure('public._chat_end_user_uid()') is null then
    raise exception '062 needs 034_chat_moderation_enforcement.sql first (_chat_end_user_uid missing)';
  end if;
  if to_regclass('public.user_identity_base') is null then
    raise exception '062 needs user_identity_base (private identity split)';
  end if;
end $$;


-- ---------------------------------------------------------------------
-- 1. Column + shape constraint (takes the private_messages lock first)
-- ---------------------------------------------------------------------
alter table public.private_messages
  add column if not exists tpl text;

do $$ begin
  if not exists (select 1 from pg_constraint
                  where conname = 'private_messages_tpl_check'
                    and conrelid = 'public.private_messages'::regclass) then
    alter table public.private_messages
      add constraint private_messages_tpl_check
      check (tpl is null or tpl ~ '^[a-z0-9_]{1,40}$') not valid;
  end if;
end $$;

comment on column public.private_messages.tpl is
  'Vetted template id (safe_chat_templates.id) or ''game_id''; NULL for free text. 062.';


-- ---------------------------------------------------------------------
-- 2. The switch
-- ---------------------------------------------------------------------
create table if not exists public.safe_chat_config (
  id         integer primary key default 1 check (id = 1),
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Never overwrite an existing row: re-running this file must not flip it.
insert into public.safe_chat_config (id, enabled) values (1, false)
on conflict (id) do nothing;

alter table public.safe_chat_config enable row level security;  -- no policies: no client access

create or replace function public.safe_chat_enabled()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select c.enabled from public.safe_chat_config c where c.id = 1), false);
$$;


-- ---------------------------------------------------------------------
-- 3. Catalogue (canonical English, mirrored from safeTemplates.js)
-- ---------------------------------------------------------------------
create table if not exists public.safe_chat_templates (
  id       text primary key,
  text_en  text not null unique,
  category text not null
);

alter table public.safe_chat_templates enable row level security;
drop policy if exists safe_chat_templates_read on public.safe_chat_templates;
create policy safe_chat_templates_read
  on public.safe_chat_templates for select
  using (true);

-- >>> SEED BEGIN (generated by scripts/gen-safe-templates-sql.js) <<<
insert into public.safe_chat_templates (id, text_en, category) values
  ('interest', 'Interested in your trade!', 'trade'),
  ('negotiate', 'Can we negotiate?', 'trade'),
  ('best_offer', 'What''s your best offer?', 'trade'),
  ('ready', 'I''m ready to trade!', 'trade'),
  ('check_inv', 'Let me check my inventory', 'trade'),
  ('deal_accepted', 'Deal accepted!', 'trade'),
  ('add_more', 'Can you add more?', 'trade'),
  ('meet_hub', 'Meet me at the trading hub', 'trade'),
  ('what_fruits', 'What fruits do you have?', 'trade'),
  ('available', 'Is this still available?', 'trade'),
  ('add_fruits', 'I''ll add more fruits', 'trade'),
  ('fair_trade', 'Fair trade, let''s do it!', 'trade'),
  ('change_item', 'Can you change something?', 'trade'),
  ('discuss', 'I''m interested, let''s discuss', 'trade'),
  ('thanks', 'Thanks for the trade!', 'trade'),
  ('online', 'Are you online?', 'trade'),
  ('when', 'When can you trade?', 'trade'),
  ('have_item', 'I have what you need', 'trade'),
  ('make_deal', 'Let''s make a deal!', 'trade'),
  ('can_do', 'Can we do this trade?', 'trade'),
  ('hi', 'Hi!', 'friendly'),
  ('how_are_you', 'How are you?', 'friendly'),
  ('im_good', 'I''m good, thanks!', 'friendly'),
  ('yes', 'Yes', 'friendly'),
  ('no', 'No', 'friendly'),
  ('ok', 'OK!', 'friendly'),
  ('thank_you', 'Thank you!', 'friendly'),
  ('youre_welcome', 'You''re welcome!', 'friendly'),
  ('please_wait', 'One moment please', 'friendly'),
  ('brb', 'Be right back', 'friendly'),
  ('im_back', 'I''m back!', 'friendly'),
  ('good_luck', 'Good luck!', 'friendly'),
  ('congrats', 'Congrats!', 'friendly'),
  ('nice_fruits', 'Nice fruits!', 'friendly'),
  ('have_fun', 'Have fun!', 'friendly'),
  ('not_interested', 'Sorry, not interested', 'friendly'),
  ('maybe_later', 'Maybe later', 'friendly'),
  ('gtg', 'Got to go', 'friendly'),
  ('see_you', 'See you later!', 'friendly'),
  ('keep_trading', 'Let''s keep this about trading', 'safety'),
  ('no_personal_info', 'I don''t share personal info', 'safety'),
  ('stop_asking', 'Please stop asking me that', 'safety')
on conflict (id) do update
  set text_en  = excluded.text_en,
      category = excluded.category;

-- Anything no longer in the catalogue stops being sendable. Existing
-- messages that used it are untouched — this table only gates new inserts.
delete from public.safe_chat_templates
 where id not in ('interest', 'negotiate', 'best_offer', 'ready', 'check_inv', 'deal_accepted', 'add_more', 'meet_hub', 'what_fruits', 'available', 'add_fruits', 'fair_trade', 'change_item', 'discuss', 'thanks', 'online', 'when', 'have_item', 'make_deal', 'can_do', 'hi', 'how_are_you', 'im_good', 'yes', 'no', 'ok', 'thank_you', 'youre_welcome', 'please_wait', 'brb', 'im_back', 'good_luck', 'congrats', 'nice_fruits', 'have_fun', 'not_interested', 'maybe_later', 'gtg', 'see_you', 'keep_trading', 'no_personal_info', 'stop_asking');
-- >>> SEED END <<<


-- ---------------------------------------------------------------------
-- 4. Ages, thread mode, staff exemption
-- ---------------------------------------------------------------------
-- Safe-chat age. = SAFE_CHAT_AGE_THRESHOLD in Code/Helper/ageGate.js.
create or replace function public.safe_chat_age_limit()
returns integer
language sql
immutable
as $$ select 9 $$;

-- Is either participant under the safe-chat age? (Ignores the switch; the
-- trigger and safe_chat_mode check that themselves.)
create or replace function public.safe_chat_required(p_uid_a text, p_uid_b text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select bool_or(public.dob_age_years(i.date_of_birth) < public.safe_chat_age_limit())
       from public.user_identity_base i
      where i.uid in (p_uid_a, p_uid_b)),
    false);
$$;

-- The caller's thread with p_partner: 'both' | 'me' | 'them' | NULL.
-- NULL when the switch is off, when not signed in, or when unrestricted.
-- Reveals only what the chat screen will show anyway, never a DOB.
create or replace function public.safe_chat_mode(p_partner text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  with a as (
    select
      public.safe_chat_enabled() as on_,
      public.firebase_uid()      as me,
      coalesce((select public.dob_age_years(b.date_of_birth) < public.safe_chat_age_limit()
                  from public.user_identity_base b
                 where b.uid = public.firebase_uid()), false) as me_minor,
      coalesce((select public.dob_age_years(b.date_of_birth) < public.safe_chat_age_limit()
                  from public.user_identity_base b
                 where b.uid = p_partner), false)             as them_minor
  )
  select case
           when not on_                 then null
           when me is null              then null
           when me_minor and them_minor then 'both'
           when me_minor                then 'me'
           when them_minor              then 'them'
         end
    from a;
$$;

-- Admins and full moderators can still send ordinary text INTO a safe thread
-- (support / enforcement messages). Baby mods are not exempt, and neither is
-- CMSR (open question). Keyed on the SENDER, so the minor is still restricted.
-- Mirrors canBypassSafeChat in PrivateChat.jsx.
create or replace function public.safe_chat_staff_exempt(p_uid text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select coalesce(r.is_admin, false)
            or (coalesce(r.is_moderator, false) and not coalesce(r.is_baby_mod, false))
       from public.user_roles r
      where r.uid = p_uid),
    false);
$$;


-- ---------------------------------------------------------------------
-- 5. The gate
-- ---------------------------------------------------------------------
create or replace function public.enforce_safe_chat()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_text       text;
  v_canonical  text;
  v_game_id    text;
  v_verified   boolean;
begin
  if not public.safe_chat_enabled() then
    return new;
  end if;

  -- Report / delete updates do not touch content.
  if tg_op = 'UPDATE'
     and new.text      is not distinct from old.text
     and new.tpl       is not distinct from old.tpl
     and new.image_url is not distinct from old.image_url
     and new.fruits    is not distinct from old.fruits
     and new.reply_to  is not distinct from old.reply_to then
    return new;
  end if;

  if public._chat_end_user_uid() is null then
    return new;                                    -- service role / cron / editor
  end if;

  if not public.safe_chat_required(new.sender_id, new.recipient_id) then
    return new;
  end if;

  if public.safe_chat_staff_exempt(new.sender_id) then
    return new;
  end if;

  -- No photos.
  if coalesce(btrim(new.image_url), '') <> '' then
    raise exception 'SAFE_CHAT_NO_IMAGES'
      using errcode = 'check_violation',
            hint = 'Photos cannot be sent in this chat.';
  end if;

  -- fruits must be a plain array. An object is a counter offer or an offer
  -- status reply, whose names and text are not vetted.
  if new.fruits is not null and jsonb_typeof(new.fruits) <> 'array' then
    if jsonb_typeof(new.fruits) = 'object' then
      raise exception 'SAFE_CHAT_NO_OFFERS'
        using errcode = 'check_violation',
              hint = 'Counter offers cannot be sent in this chat.';
    end if;
    raise exception 'SAFE_CHAT_BAD_ITEM'
      using errcode = 'check_violation',
            hint = 'Attached items must come from the in-app fruit list.';
  end if;

  v_text := btrim(coalesce(new.text, ''));

  if v_text <> '' then
    if new.tpl is null then
      raise exception 'SAFE_CHAT_TEMPLATE_REQUIRED'
        using errcode = 'check_violation',
              hint = 'Only ready-made messages are allowed in this chat.';
    end if;

    if new.tpl = 'game_id' then
      select btrim(coalesce(r.roblox_username, '')), coalesce(r.roblox_username_verified, false)
        into v_game_id, v_verified
        from public.user_roblox r
       where r.uid = new.sender_id;

      if coalesce(v_game_id, '') = ''
         or not coalesce(v_verified, false)
         or v_game_id <> v_text
         or v_text !~ '^[A-Za-z0-9][A-Za-z0-9_]{1,18}[A-Za-z0-9]$'
         or length(v_text) - length(replace(v_text, '_', '')) > 1 then
        raise exception 'SAFE_CHAT_BAD_GAME_ID'
          using errcode = 'check_violation',
                hint = 'A game ID must be the verified Roblox username on your own profile.';
      end if;
    else
      select t.text_en into v_canonical
        from public.safe_chat_templates t
       where t.id = new.tpl;

      if v_canonical is null or v_canonical <> v_text then
        raise exception 'SAFE_CHAT_BAD_TEMPLATE'
          using errcode = 'check_violation',
                hint = 'Message text must match the template it claims to be.';
      end if;
    end if;
  end if;

  -- Attached fruits render their `name` (PrivateMessageList: name || Name),
  -- so that field is a text channel too. Every catalogue name is letters,
  -- digits, spaces and ' . ( ) + - and at most 23 characters; anything else
  -- did not come from the picker. The digit cap rules out phone numbers.
  -- RESIDUAL RISK, ACCEPTED: a modified client can still put ~48 chars of
  -- plain words in a name; closing that needs the live catalogue in Postgres.
  if jsonb_array_length(new.fruits) > 18 then
    raise exception 'SAFE_CHAT_TOO_MANY_ITEMS'
      using errcode = 'check_violation',
            hint = 'Too many items attached.';
  end if;

  if exists (
    select 1
      from jsonb_array_elements(new.fruits) as f
     where coalesce(f->>'name', f->>'Name', '') !~ '^[[:alnum:] ''.()+-]{1,48}$'
        or (length(coalesce(f->>'name', f->>'Name', ''))
            - length(regexp_replace(coalesce(f->>'name', f->>'Name', ''), '[0-9]', '', 'g'))) > 4
  ) then
    raise exception 'SAFE_CHAT_BAD_ITEM'
      using errcode = 'check_violation',
            hint = 'Attached items must come from the in-app fruit list.';
  end if;

  -- A quoted reply carries a copy of the original's text. Drop the quote when
  -- it is not a template or either participant's own Roblox name, rather than
  -- rejecting the message.
  if new.reply_to is not null
     and jsonb_typeof(new.reply_to) = 'object'
     and coalesce(new.reply_to->>'text', '') <> ''
     and not exists (
       select 1 from public.safe_chat_templates t
        where t.text_en = btrim(new.reply_to->>'text'))
     and not exists (
       select 1 from public.user_roblox r
        where r.uid in (new.sender_id, new.recipient_id)
          and coalesce(r.roblox_username, '') <> ''
          and btrim(r.roblox_username) = btrim(new.reply_to->>'text')) then
    new.reply_to := new.reply_to - 'text';
  end if;

  return new;
end;
$$;

-- Fires after every other BEFORE trigger (alphabetical), so a ban, link,
-- word, sticker or unavailable-chat rejection still wins.
drop trigger if exists trg_zz_enforce_safe_chat on public.private_messages;
create trigger trg_zz_enforce_safe_chat
  before insert or update of text, tpl, image_url, fruits, reply_to
  on public.private_messages
  for each row execute function public.enforce_safe_chat();


-- ---------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------
-- SECURITY DEFINER helpers that read other people's ages / roles / the
-- switch: no client role may call them directly. The trigger still reaches
-- them (it runs as the definer). Roles are revoked only if they exist, so the
-- file also runs on a plain Postgres (PGlite test).
do $$
declare
  v_role text;
  v_fn   text;
begin
  foreach v_fn in array array[
    'public.safe_chat_enabled()',
    'public.safe_chat_required(text, text)',
    'public.safe_chat_staff_exempt(text)',
    'public.enforce_safe_chat()',
    'public.safe_chat_mode(text)'
  ] loop
    execute format('revoke all on function %s from public', v_fn);
    foreach v_role in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = v_role) then
        execute format('revoke all on function %s from %I', v_fn, v_role);
      end if;
    end loop;
  end loop;

  foreach v_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      execute format('revoke all on table public.safe_chat_config from %I', v_role);
      execute format('revoke insert, update, delete, truncate on table public.safe_chat_templates from %I', v_role);
    end if;
  end loop;

  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.safe_chat_mode(text) to authenticated;
  end if;
end
$$;

commit;


-- =====================================================================
-- VERIFY (read-only)
--   select enabled from public.safe_chat_config;                       -- false
--   select count(*) from public.safe_chat_templates;                   -- 42
--   select tgname from pg_trigger where tgname = 'trg_zz_enforce_safe_chat';
--   select has_function_privilege('authenticated', 'public.safe_chat_mode(text)', 'execute');      -- true
--   select has_function_privilege('authenticated', 'public.safe_chat_required(text,text)', 'execute'); -- false
--   select public.safe_chat_minor_age();                               -- still 13 (birthdays)
--
-- UNDO — one transaction; trigger first so enforcement stops immediately.
-- (Quickest undo is just the switch: update public.safe_chat_config set enabled = false where id = 1;)
--   begin;
--   set local lock_timeout = '5s';
--   drop trigger if exists trg_zz_enforce_safe_chat on public.private_messages;
--   drop function if exists public.enforce_safe_chat();
--   drop function if exists public.safe_chat_mode(text);
--   drop function if exists public.safe_chat_required(text, text);
--   drop function if exists public.safe_chat_staff_exempt(text);
--   drop function if exists public.safe_chat_age_limit();
--   drop function if exists public.safe_chat_enabled();
--   drop table if exists public.safe_chat_config;
--   commit;
--   -- private_messages.tpl (+ private_messages_tpl_check) and
--   -- safe_chat_templates can stay: inert without the trigger, and dropping
--   -- tpl loses per-reader localisation of quick messages. To drop anyway:
--   --   alter table public.private_messages drop constraint if exists private_messages_tpl_check;
--   --   alter table public.private_messages drop column if exists tpl;
--   --   drop table if exists public.safe_chat_templates;
--   -- Do NOT drop dob_age_years() or safe_chat_minor_age(): birthdays (036+) use them.
-- =====================================================================
