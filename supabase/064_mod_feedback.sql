-- =====================================================================
-- 064 — Fair mod feedback (Blox Fruits, jaimyhmanefvrijvjzxl), 2026-11-28
--
-- Replaces the public thumbs up/down and "% positive" on the Moderators
-- screen (RTDB mod_votes_*, functions/modVoteTally.js). Spec:
-- Ops/features/mod-feedback-spec-2026-11-28.md. Port of Adopt Me's
-- 063_mod_feedback.sql (notes, flags, disputes, admin queue) plus the
-- owner's 2026-11-28 change: the public side is positive only and
-- admin-approved; all criticism is private to admins.
--
-- What players can do about a MOD or JMD:
--   thank     one tap, once per player per mod per 30 days. Public count.
--   public    a thank-you note: 1-3 POSITIVE tags + optional 10-200 chars.
--             Every new or edited note waits for an admin ('held') before
--             anyone sees it. Shown as "Anonymous player". One per player
--             per mod (writing again edits it and re-queues it), one per
--             phone per mod.
--   private   1-5 stars + optional tags + optional comment (<= 500). Only
--             admins read it. One per player per mod per 30 days (sending
--             again inside the window replaces it).
--
-- Fairness marks (admins only):
--   appeal    this mod muted / struck / banned the writer in the last 30
--             days (mod_actions). Still allowed, still private, left out of
--             the mod's monthly summary.
--   blanket   the writer sent private feedback about 4+ mods within 24 h.
--             Also left out of the summary.
--
-- The mod sees only "★4.6 from 7 players · top: Kind, Fair" for this
-- calendar month, and only once 5+ ratings that are neither appeal nor
-- blanket exist. Never a comment, never who wrote it.
--
-- Guards (all here; the phone only calls these functions): signed in,
-- account 7+ days old (user_identity_base.created_at_ms), not banned or
-- muted (banned_senders, plus the latest ban/unban in mod_actions), not
-- about yourself (uid, or a phone the mod used here), target is a MOD/JMD
-- right now (user_roles is_moderator / is_baby_mod — the Supabase mirror of
-- the RTDB mods/ roster modVoteTally.js checks).
--
-- Cost: no realtime, no Firebase. The Moderators screen makes one call
-- (mod_feedback_summary) from a small per-mod stats row, cached 10 min on
-- the phone. A mod's page reads 20 notes. Everything else is on tap.
--
-- Safe to run more than once. Nothing reads the RTDB mod_votes_* paths
-- from here; old builds keep using them.
-- =====================================================================

create table if not exists public.mod_feedback (
  id              bigserial primary key,
  mod_uid         text not null,
  author_uid      text not null,
  author_device   text,
  kind            text not null check (kind in ('public', 'private')),
  tags            text[] not null default '{}',
  body            text not null default '' check (length(body) <= 600),
  stars           smallint check (stars is null or stars between 1 and 5),
  appeal          boolean not null default false,  -- this mod sanctioned the writer in the last 30 d
  blanket         boolean not null default false,  -- writer rated 4+ mods within 24 h
  status          text not null,
  hold_reason     text check (hold_reason is null or hold_reason in ('review', 'sanctioned', 'flags')),
  flag_count      int  not null default 0,          -- flags since the last admin review that count
  dispute_reason  text check (dispute_reason is null or length(dispute_reason) <= 300),
  disputed_at     timestamptz,
  needs_review    boolean not null default false,   -- in the admin queue
  reviewed_by     text,
  reviewed_at     timestamptz,
  review_note     text check (review_note is null or length(review_note) <= 300),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((kind = 'public'  and status in ('visible', 'held', 'removed') and stars is null)
      or (kind = 'private' and status in ('open', 'closed') and stars is not null))
);
-- One public note per player per mod (writing again edits it).
create unique index if not exists mod_feedback_one_public
  on public.mod_feedback (author_uid, mod_uid) where kind = 'public';
create index if not exists mod_feedback_mod_visible
  on public.mod_feedback (mod_uid, id desc) where kind = 'public' and status = 'visible';
create index if not exists mod_feedback_author
  on public.mod_feedback (author_uid, created_at desc);
create index if not exists mod_feedback_author_private
  on public.mod_feedback (author_uid, mod_uid, created_at desc) where kind = 'private';
create index if not exists mod_feedback_device
  on public.mod_feedback (mod_uid, author_device) where kind = 'public';
create index if not exists mod_feedback_queue
  on public.mod_feedback (id desc) where needs_review;
create index if not exists mod_feedback_mod_private
  on public.mod_feedback (mod_uid, updated_at desc) where kind = 'private';

create table if not exists public.mod_feedback_flags (
  feedback_id  bigint not null references public.mod_feedback (id) on delete cascade,
  uid          text not null,
  reason       text not null check (reason in ('untrue', 'abusive', 'personal', 'spam')),
  counts       boolean not null,                    -- false: staff or admin flag
  created_at   timestamptz not null default now(),
  primary key (feedback_id, uid)
);
create index if not exists mod_feedback_flags_uid on public.mod_feedback_flags (uid, created_at desc);

-- One row per thank. One per player per mod per 30 days (checked in
-- mod_feedback_thank). Kept: the public count is all-time.
create table if not exists public.mod_feedback_thanks (
  id             bigserial primary key,
  mod_uid        text not null,
  author_uid     text not null,
  author_device  text,
  created_at     timestamptz not null default now()
);
create index if not exists mod_feedback_thanks_author
  on public.mod_feedback_thanks (author_uid, mod_uid, created_at desc);
create index if not exists mod_feedback_thanks_mod
  on public.mod_feedback_thanks (mod_uid, created_at desc);

-- Read model for the Moderators screen: approved public notes per mod, how
-- often each tag was picked, and all-time thanks. Written only by the
-- trigger below and mod_feedback_thank.
create table if not exists public.mod_feedback_stats (
  mod_uid     text primary key,
  notes       int not null default 0,
  tags        jsonb not null default '{}'::jsonb,
  thanks      int not null default 0,
  updated_at  timestamptz not null default now()
);

alter table public.mod_feedback        enable row level security;
alter table public.mod_feedback_flags  enable row level security;
alter table public.mod_feedback_thanks enable row level security;
alter table public.mod_feedback_stats  enable row level security;
revoke all on table public.mod_feedback        from anon, authenticated;
revoke all on table public.mod_feedback_flags  from anon, authenticated;
revoke all on table public.mod_feedback_thanks from anon, authenticated;
revoke all on table public.mod_feedback_stats  from anon, authenticated;
revoke all on sequence public.mod_feedback_id_seq        from anon, authenticated;
revoke all on sequence public.mod_feedback_thanks_id_seq from anon, authenticated;

-- ---------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------

-- Kept in step with PUBLIC_TAGS / PRIVATE_TAGS / LIMITS in
-- Code/Helper/modFeedback.js (__tests__/modFeedback.test.js checks).
create or replace function public._mfb_rules()
returns jsonb language sql immutable as $$
  select '{
    "publicTags":  ["kind", "fair", "clear", "helpful", "fast"],
    "privateTags": ["fair", "kind", "clear", "too_strict", "rude", "abuse", "unfair"],
    "publicMin": 10, "publicMax": 200, "privateMax": 500,
    "maxTags": 3, "minDays": 7, "windowDays": 30, "revengeDays": 30, "holdFlags": 3,
    "publicPerDay": 5, "privatePerDay": 10, "flagsPerDay": 20,
    "blanketMods": 4, "blanketHours": 24, "summaryMin": 5
  }'::jsonb;
$$;

create or replace function public._mfb_int(p_key text)
returns int language sql immutable as $$
  select (public._mfb_rules() ->> p_key)::int;
$$;

-- A current MOD or JMD (the roster). Senior Mods are MODs with is_cmsr.
create or replace function public._mfb_is_staff(p_uid text)
returns boolean language sql stable set search_path = public as $$
  select exists (select 1 from public.user_roles
                  where uid = p_uid and (is_moderator or is_baby_mod));
$$;

-- Admin: user_roles.is_admin, or an owner email with a verified claim
-- (same list and rule as is_mod_staff() in 047). coalesce: a token with no
-- email claim makes the `in` NULL, and `if not NULL` would let it through.
create or replace function public._mfb_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    exists (select 1 from public.user_roles where uid = public.firebase_uid() and is_admin = true)
    or (coalesce((c ->> 'email_verified')::boolean, false)
        and lower(c ->> 'email') in (
          'thesolanalabs@gmail.com',
          'sohailnasir74business@gmail.com',
          'sohailnasir74@gmail.com')),
    false)
  from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb as c) s;
$$;

create or replace function public._mfb_valid_device(p text)
returns boolean language sql immutable as $$
  select p is not null and length(p) between 6 and 128 and p !~ '\s';
$$;

create or replace function public._mfb_account_days(p_uid text)
returns int language sql stable set search_path = public as $$
  select case
    when not exists (select 1 from public.user_identity_base where uid = p_uid) then 0
    else coalesce(
      floor((extract(epoch from now()) * 1000
             - (select created_at_ms from public.user_identity_base where uid = p_uid)) / 86400000)::int,
      9999)
  end;
$$;

-- The account's email as mod_actions stores it (decoded + lowercased).
create or replace function public._mfb_email(p_uid text)
returns text language sql stable set search_path = public as $$
  select lower(coalesce(decoded_email, email)) from public.user_identity_base where uid = p_uid;
$$;

-- 'banned' | 'muted' | null. banned_senders (030/033) holds bans and mutes
-- (banned_until null = permanent; legacy rows with no type are mutes iff
-- the reason starts "Muted for", like 034's _sender_ban_kind). The latest
-- ban / strike / unban in mod_actions catches an email ban the mirror missed.
create or replace function public._mfb_restricted(p_uid text)
returns text language sql stable set search_path = public as $$
  select coalesce(
    (select case when coalesce(b.type, case when coalesce(b.reason, '') ~* '^muted for' then 'mute' else 'ban' end) = 'mute'
                 then 'muted' else 'banned' end
       from public.banned_senders b
      where b.uid = p_uid and (b.banned_until is null or b.banned_until > now())
      order by (coalesce(b.type, '') = 'mute')
      limit 1),
    (select 'banned'
       from (select a.action, a.is_permanent, a.banned_until_ms
               from public.mod_actions a
              where a.action in ('strike', 'ban', 'unban')
                and (a.target_uid = p_uid or a.target_email = public._mfb_email(p_uid))
              order by a.created_at desc
              limit 1) l
      where l.action <> 'unban'
        and (l.is_permanent or coalesce(l.banned_until_ms, 0) > extract(epoch from now()) * 1000)));
$$;

-- This mod's latest mute / strike / ban on this player in the last p_days,
-- or null. mod_actions keys some bans by email only.
create or replace function public._mfb_sanction(p_mod text, p_author text, p_days int)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('action', a.action, 'reason', a.reason, 'at', a.created_at)
    from public.mod_actions a
   where a.actor_uid = p_mod
     and a.action in ('mute', 'strike', 'ban')
     and a.created_at >= now() - make_interval(days => p_days)
     and (a.target_uid = p_author or a.target_email = public._mfb_email(p_author))
   order by a.created_at desc
   limit 1;
$$;

-- TRUE when the text hits the chat word filter (049/052). False when the
-- filter isn't installed, so the file also runs on a bare database.
create or replace function public._mfb_bad_words(p_text text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_re    text;
  v_allow text;
  v_hit   boolean;
begin
  if p_text is null or p_text = '' then return false; end if;
  if to_regclass('public.word_filter_state') is null
     or to_regprocedure('public._word_filter_hits(text,text,text)') is null then
    return false;
  end if;
  execute 'select coalesce(chat_re, slur_re), allow_re from public.word_filter_state where id = 1'
     into v_re, v_allow;
  if v_re is null then return false; end if;
  execute 'select public._word_filter_hits($1, $2, $3)' into v_hit using p_text, v_re, v_allow;
  return coalesce(v_hit, false);
end
$$;

-- The checks every write shares. Null when the caller may go ahead,
-- otherwise {ok: false, reason, ...}.
create or replace function public._mfb_check(p_uid text, p_mod text, p_device text)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  v_restricted text;
begin
  if not public._mfb_valid_device(p_device) then
    return jsonb_build_object('ok', false, 'reason', 'device');
  end if;
  -- Yourself, or a phone the mod used here before.
  if p_mod = p_uid
     or exists (select 1 from public.mod_feedback where author_uid = p_mod and author_device = p_device)
     or exists (select 1 from public.mod_feedback_thanks where author_uid = p_mod and author_device = p_device) then
    return jsonb_build_object('ok', false, 'reason', 'self');
  end if;
  if not public._mfb_is_staff(p_mod) then
    return jsonb_build_object('ok', false, 'reason', 'not_staff');
  end if;
  if public._mfb_account_days(p_uid) < public._mfb_int('minDays') then
    return jsonb_build_object('ok', false, 'reason', 'too_new', 'days', public._mfb_int('minDays'));
  end if;
  v_restricted := public._mfb_restricted(p_uid);
  if v_restricted is not null then
    return jsonb_build_object('ok', false, 'reason', v_restricted);
  end if;
  return null;
end
$$;

-- This calendar month's private ratings of one mod, without appeal and
-- blanket ones. {enough: false} below summaryMin, so a mod can't work out
-- who rated them from a tiny count.
create or replace function public._mfb_month(p_mod text)
returns jsonb language sql stable set search_path = public as $$
  with r as (
    select stars, tags from public.mod_feedback
     where mod_uid = p_mod and kind = 'private' and not appeal and not blanket
       and updated_at >= date_trunc('month', now())
  )
  select case
    when (select count(*) from r) < public._mfb_int('summaryMin')
      then jsonb_build_object('enough', false)
    else jsonb_build_object(
      'enough', true,
      'count', (select count(*) from r),
      'avg', (select round(avg(stars)::numeric, 1) from r),
      'top', coalesce((select jsonb_agg(tag order by n desc, tag) from (
                select tag, count(*) as n from r, unnest(r.tags) as tag
                 group by tag order by n desc, tag limit 2) t), '[]'::jsonb))
  end;
$$;

create or replace function public._mfb_restat(p_mod text)
returns void language sql volatile set search_path = public as $$
  insert into public.mod_feedback_stats (mod_uid, notes, tags, updated_at)
  select p_mod,
         (select count(*) from public.mod_feedback
           where mod_uid = p_mod and kind = 'public' and status = 'visible'),
         coalesce((select jsonb_object_agg(tag, n) from (
                     select unnest(tags) as tag, count(*) as n
                       from public.mod_feedback
                      where mod_uid = p_mod and kind = 'public' and status = 'visible'
                      group by 1) t), '{}'::jsonb),
         now()
  on conflict (mod_uid) do update
     set notes = excluded.notes, tags = excluded.tags, updated_at = excluded.updated_at;
$$;

create or replace function public._mfb_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.kind = 'public' then perform public._mfb_restat(old.mod_uid); end if;
    return null;
  end if;
  if new.kind <> 'public' then return null; end if;
  -- Flags, disputes and review stamps don't change what the screen shows.
  if tg_op = 'UPDATE' and old.status = new.status and old.tags = new.tags then
    return null;
  end if;
  perform public._mfb_restat(new.mod_uid);
  return null;
end
$$;

drop trigger if exists mod_feedback_restat on public.mod_feedback;
create trigger mod_feedback_restat
  after insert or update or delete on public.mod_feedback
  for each row execute function public._mfb_after_change();

revoke all on function public._mfb_rules()                     from public, anon, authenticated;
revoke all on function public._mfb_int(text)                   from public, anon, authenticated;
revoke all on function public._mfb_is_staff(text)              from public, anon, authenticated;
revoke all on function public._mfb_is_admin()                  from public, anon, authenticated;
revoke all on function public._mfb_valid_device(text)          from public, anon, authenticated;
revoke all on function public._mfb_account_days(text)          from public, anon, authenticated;
revoke all on function public._mfb_email(text)                 from public, anon, authenticated;
revoke all on function public._mfb_restricted(text)            from public, anon, authenticated;
revoke all on function public._mfb_sanction(text, text, int)   from public, anon, authenticated;
revoke all on function public._mfb_bad_words(text)             from public, anon, authenticated;
revoke all on function public._mfb_check(text, text, text)     from public, anon, authenticated;
revoke all on function public._mfb_month(text)                 from public, anon, authenticated;
revoke all on function public._mfb_restat(text)                from public, anon, authenticated;
revoke all on function public._mfb_after_change()              from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Players
-- ---------------------------------------------------------------------

-- Moderators screen, one call:
--   mods     { modUid: { notes, thanks, tags: { tag: count } } }
--   thanked  mods the caller thanked in the last 30 days
--   self     the caller's own monthly summary, when the caller is a MOD/JMD
create or replace function public.mod_feedback_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid text := public.firebase_uid();
begin
  return jsonb_build_object(
    'mods', coalesce((select jsonb_object_agg(mod_uid,
                        jsonb_build_object('notes', notes, 'thanks', thanks, 'tags', tags))
                        from public.mod_feedback_stats
                       where notes > 0 or thanks > 0), '{}'::jsonb),
    'thanked', case when v_uid is null then '[]'::jsonb else coalesce((
                 select jsonb_agg(distinct mod_uid) from public.mod_feedback_thanks
                  where author_uid = v_uid
                    and created_at > now() - make_interval(days => public._mfb_int('windowDays'))), '[]'::jsonb) end,
    'self', case when v_uid is not null and public._mfb_is_staff(v_uid) then public._mfb_month(v_uid) end
  );
end
$$;

-- One mod's page: up to 20 approved public notes (newest first), the
-- thanks and tag counts, and what the caller already sent about this mod.
-- The mod reading their own page gets their monthly summary instead.
create or replace function public.mod_feedback_list(p_mod text, p_before bigint default null, p_limit int default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid     text := public.firebase_uid();
  v_self    boolean := v_uid is not null and v_uid = p_mod;
  v_limit   int := least(greatest(coalesce(p_limit, 20), 1), 20);
  v_window  interval := make_interval(days => public._mfb_int('windowDays'));
  v_items   jsonb;
  v_count   int;
  v_last    bigint;
  v_mine    jsonb;
  v_private jsonb;
  v_thanked timestamptz;
  v_stats   jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id,
           'tags', to_jsonb(f.tags),
           'body', f.body,
           'at', f.created_at,
           'mine', v_uid is not null and f.author_uid = v_uid,
           'flagged', v_uid is not null and exists (
              select 1 from public.mod_feedback_flags g where g.feedback_id = f.id and g.uid = v_uid),
           'disputed', v_self and f.disputed_at is not null
         ) order by f.id desc), '[]'::jsonb),
         count(*),
         min(f.id)
    into v_items, v_count, v_last
    from (select * from public.mod_feedback
           where mod_uid = p_mod and kind = 'public' and status = 'visible'
             and (p_before is null or id < p_before)
           order by id desc
           limit v_limit) f;

  if v_uid is not null and not v_self and p_before is null then
    select jsonb_build_object('id', id, 'tags', to_jsonb(tags), 'body', body, 'status', status, 'at', created_at)
      into v_mine
      from public.mod_feedback
     where author_uid = v_uid and mod_uid = p_mod and kind = 'public';

    select jsonb_build_object('id', id, 'stars', stars, 'tags', to_jsonb(tags), 'body', body,
                              'at', updated_at, 'appeal', appeal)
      into v_private
      from public.mod_feedback
     where author_uid = v_uid and mod_uid = p_mod and kind = 'private'
       and created_at > now() - v_window
     order by created_at desc
     limit 1;

    select max(created_at) into v_thanked
      from public.mod_feedback_thanks
     where author_uid = v_uid and mod_uid = p_mod and created_at > now() - v_window;
  end if;

  select jsonb_build_object('notes', notes, 'thanks', thanks, 'tags', tags) into v_stats
    from public.mod_feedback_stats where mod_uid = p_mod;

  return jsonb_build_object(
    'items', v_items,
    'next', case when v_count = v_limit then v_last end,
    'stats', coalesce(v_stats, '{"notes": 0, "thanks": 0, "tags": {}}'::jsonb),
    'isSelf', v_self,
    'mine', v_mine,
    'myPrivate', v_private,
    'thankedAt', v_thanked,
    -- Shown on the private form: "This mod acted on your account recently".
    'actedOnMe', v_uid is not null and not v_self and p_before is null
                 and public._mfb_sanction(p_mod, v_uid, public._mfb_int('revengeDays')) is not null,
    'month', case when v_self and p_before is null then public._mfb_month(p_mod) end
  );
end
$$;

-- One thank per player per mod per 30 days. {ok, thanks} or
-- {ok: true, already: true} or {ok: false, reason}.
create or replace function public.mod_feedback_thank(p_mod text, p_device text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid    text := public.firebase_uid();
  v_err    jsonb;
  v_thanks int;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  v_err := public._mfb_check(v_uid, p_mod, p_device);
  if v_err is not null then return v_err; end if;

  -- Two taps at once: the second waits here and then sees the first.
  perform pg_advisory_xact_lock(hashtext('mfb_thank:' || v_uid || ':' || p_mod));
  if exists (select 1 from public.mod_feedback_thanks
              where author_uid = v_uid and mod_uid = p_mod
                and created_at > now() - make_interval(days => public._mfb_int('windowDays'))) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  insert into public.mod_feedback_thanks (mod_uid, author_uid, author_device)
  values (p_mod, v_uid, p_device);
  insert into public.mod_feedback_stats (mod_uid, thanks) values (p_mod, 1)
  on conflict (mod_uid) do update
     set thanks = public.mod_feedback_stats.thanks + 1, updated_at = now()
  returning thanks into v_thanks;
  return jsonb_build_object('ok', true, 'thanks', v_thanks);
end
$$;

-- Write (or edit) a public thank-you note, or send private feedback.
--   public:  p_tags 1-3 positive tags, p_body '' or 10-200 chars. Always
--            waits for an admin ('held').
--   private: p_stars 1-5, p_tags 0-3, p_body 0-500 chars. Replaces the
--            caller's private feedback about this mod from the last 30 days.
-- Returns {ok, status, ...} or {ok: false, reason}.
create or replace function public.mod_feedback_submit(
  p_mod text, p_kind text, p_tags text[], p_body text, p_device text, p_stars int default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid     text := public.firebase_uid();
  v_rules   jsonb := public._mfb_rules();
  v_window  interval := make_interval(days => public._mfb_int('windowDays'));
  v_tags    text[];
  v_body    text;
  v_err     jsonb;
  v_old     public.mod_feedback;
  v_appeal  boolean;
  v_review  boolean;
  v_hold    text;
  v_blanket boolean;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('public', 'private') then
    return jsonb_build_object('ok', false, 'reason', 'bad_kind');
  end if;

  v_tags := array(select distinct t from unnest(coalesce(p_tags, '{}'::text[])) t where t is not null order by t);
  v_body := regexp_replace(btrim(coalesce(p_body, '')), '\n{3,}', E'\n\n', 'g');

  if p_kind = 'public' then
    if cardinality(v_tags) not between 1 and public._mfb_int('maxTags')
       or exists (select 1 from unnest(v_tags) t where not (v_rules -> 'publicTags') ? t) then
      return jsonb_build_object('ok', false, 'reason', 'bad_tags');
    end if;
    if length(v_body) > 0 and length(v_body) < public._mfb_int('publicMin') then
      return jsonb_build_object('ok', false, 'reason', 'too_short', 'min', public._mfb_int('publicMin'));
    end if;
    if length(v_body) > public._mfb_int('publicMax') then
      return jsonb_build_object('ok', false, 'reason', 'too_long', 'max', public._mfb_int('publicMax'));
    end if;
    if public._mfb_bad_words(v_body) then
      return jsonb_build_object('ok', false, 'reason', 'words');
    end if;
  else
    if p_stars is null or p_stars not between 1 and 5 then
      return jsonb_build_object('ok', false, 'reason', 'bad_stars');
    end if;
    if cardinality(v_tags) > public._mfb_int('maxTags')
       or exists (select 1 from unnest(v_tags) t where not (v_rules -> 'privateTags') ? t) then
      return jsonb_build_object('ok', false, 'reason', 'bad_tags');
    end if;
    if length(v_body) > public._mfb_int('privateMax') then
      return jsonb_build_object('ok', false, 'reason', 'too_long', 'max', public._mfb_int('privateMax'));
    end if;
  end if;

  v_err := public._mfb_check(v_uid, p_mod, p_device);
  if v_err is not null then return v_err; end if;

  v_appeal := public._mfb_sanction(p_mod, v_uid, public._mfb_int('revengeDays')) is not null;
  perform pg_advisory_xact_lock(hashtext('mfb_submit:' || v_uid || ':' || p_mod || ':' || p_kind));

  -- ── Private feedback ────────────────────────────────────────────────
  if p_kind = 'private' then
    -- Into the admin queue when there is something to read or act on;
    -- a plain 4-5 star rating only counts toward the numbers.
    v_review := p_stars <= 3 or v_body <> '' or v_appeal
                or v_tags && array['too_strict', 'rude', 'abuse', 'unfair'];

    select * into v_old from public.mod_feedback
     where author_uid = v_uid and mod_uid = p_mod and kind = 'private'
       and created_at > now() - v_window
     order by created_at desc
     limit 1
     for update;

    if found then
      update public.mod_feedback
         set stars = p_stars, tags = v_tags, body = v_body, author_device = p_device,
             appeal = v_appeal, updated_at = now(),
             status = case when v_review then 'open' else 'closed' end,
             needs_review = v_review,
             reviewed_by = null, reviewed_at = null, review_note = null
       where id = v_old.id;
    else
      if (select count(*) from public.mod_feedback
           where author_uid = v_uid and kind = 'private'
             and created_at > now() - interval '1 day') >= public._mfb_int('privatePerDay') then
        return jsonb_build_object('ok', false, 'reason', 'limit');
      end if;
      insert into public.mod_feedback (mod_uid, author_uid, author_device, kind, tags, body, stars,
                                       appeal, status, needs_review)
      values (p_mod, v_uid, p_device, 'private', v_tags, v_body, p_stars,
              v_appeal, case when v_review then 'open' else 'closed' end, v_review);
    end if;

    -- Blanket: private feedback about blanketMods+ mods inside blanketHours.
    -- Marks every one of them, and the mark sticks.
    v_blanket := (select count(distinct mod_uid) from public.mod_feedback
                   where author_uid = v_uid and kind = 'private'
                     and updated_at > now() - make_interval(hours => public._mfb_int('blanketHours')))
                 >= public._mfb_int('blanketMods');
    if v_blanket then
      update public.mod_feedback set blanket = true
       where author_uid = v_uid and kind = 'private' and not blanket
         and updated_at > now() - make_interval(hours => public._mfb_int('blanketHours'));
    end if;
    return jsonb_build_object('ok', true, 'status', case when v_review then 'open' else 'closed' end,
                              'edited', v_old.id is not null, 'appeal', v_appeal);
  end if;

  -- ── Public note: new, or an edit of the one this player already wrote ─
  v_hold := case when v_appeal then 'sanctioned' else 'review' end;

  select * into v_old from public.mod_feedback
   where author_uid = v_uid and mod_uid = p_mod and kind = 'public'
   for update;

  if found then
    if v_old.status = 'removed' then
      return jsonb_build_object('ok', false, 'reason', 'removed');
    end if;
    if v_old.tags = v_tags and v_old.body = v_body then
      return jsonb_build_object('ok', true, 'status', v_old.status, 'edited', true, 'unchanged', true);
    end if;
    update public.mod_feedback
       set tags = v_tags, body = v_body, author_device = p_device, updated_at = now(),
           status = 'held',
           hold_reason = case when v_old.hold_reason = 'flags' and v_old.status = 'held' then 'flags' else v_hold end,
           needs_review = true,
           reviewed_by = null, reviewed_at = null, review_note = null
     where id = v_old.id;
    return jsonb_build_object('ok', true, 'status', 'held', 'edited', true);
  end if;

  if exists (select 1 from public.mod_feedback
              where mod_uid = p_mod and kind = 'public'
                and author_device = p_device and author_uid <> v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'device_used');
  end if;
  if (select count(*) from public.mod_feedback
       where author_uid = v_uid and kind = 'public'
         and created_at > now() - interval '1 day') >= public._mfb_int('publicPerDay') then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;

  insert into public.mod_feedback (mod_uid, author_uid, author_device, kind, tags, body,
                                   status, hold_reason, needs_review)
  values (p_mod, v_uid, p_device, 'public', v_tags, v_body, 'held', v_hold, true);
  return jsonb_build_object('ok', true, 'status', 'held');
end
$$;

-- Flag an approved public note (any player), or dispute it (the mod it is
-- about). A dispute needs a reason and leaves the note up until an admin
-- decides.
create or replace function public.mod_feedback_flag(p_id bigint, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid        text := public.firebase_uid();
  f            public.mod_feedback;
  v_reason     text := btrim(coalesce(p_reason, ''));
  v_counts     boolean;
  v_restricted text;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;

  select * into f from public.mod_feedback
   where id = p_id and kind = 'public' and status = 'visible'
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if f.author_uid = v_uid then
    return jsonb_build_object('ok', false, 'reason', 'own');
  end if;

  if f.mod_uid = v_uid then
    if length(v_reason) not between 5 and 300 then
      return jsonb_build_object('ok', false, 'reason', 'bad_reason');
    end if;
    update public.mod_feedback
       set dispute_reason = v_reason, disputed_at = now(), needs_review = true
     where id = f.id;
    return jsonb_build_object('ok', true, 'disputed', true);
  end if;

  if v_reason not in ('untrue', 'abusive', 'personal', 'spam') then
    return jsonb_build_object('ok', false, 'reason', 'bad_reason');
  end if;
  if public._mfb_account_days(v_uid) < public._mfb_int('minDays') then
    return jsonb_build_object('ok', false, 'reason', 'too_new', 'days', public._mfb_int('minDays'));
  end if;
  v_restricted := public._mfb_restricted(v_uid);
  if v_restricted is not null then
    return jsonb_build_object('ok', false, 'reason', v_restricted);
  end if;
  if (select count(*) from public.mod_feedback_flags
       where uid = v_uid and created_at > now() - interval '1 day') >= public._mfb_int('flagsPerDay') then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;

  v_counts := not (public._mfb_is_staff(v_uid) or public._mfb_is_admin());
  insert into public.mod_feedback_flags (feedback_id, uid, reason, counts)
  values (f.id, v_uid, v_reason, v_counts)
  on conflict (feedback_id, uid) do nothing;
  if not found then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  update public.mod_feedback
     set needs_review = true,
         flag_count   = flag_count + case when v_counts then 1 else 0 end,
         status       = case when v_counts and flag_count + 1 >= public._mfb_int('holdFlags')
                             then 'held' else status end,
         hold_reason  = case when v_counts and flag_count + 1 >= public._mfb_int('holdFlags')
                             then 'flags' else hold_reason end
   where id = f.id;
  return jsonb_build_object('ok', true);
end
$$;

-- ---------------------------------------------------------------------
-- Admins (Admin Dashboard → Staff → Mod feedback)
-- ---------------------------------------------------------------------

-- Queue sizes plus one row per sitting MOD/JMD. This is the private
-- scorecard; players and mods never see these numbers.
create or replace function public.mod_feedback_admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_mods jsonb;
begin
  if not public._mfb_is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_to_json(m)::jsonb
           order by m."openReports" desc, m.held desc, lower(coalesce(m.name, m.uid))), '[]'::jsonb)
    into v_mods
    from (
      select r.uid,
             i.display_name as name,
             case when r.is_cmsr then 'srmod' when r.is_moderator then 'mod' else 'jmd' end as role,
             coalesce(s.notes, 0) as notes,
             coalesce(s.tags, '{}'::jsonb) as tags,
             coalesce(s.thanks, 0) as thanks,
             (select count(*) from public.mod_feedback_thanks t
               where t.mod_uid = r.uid and t.created_at > now() - interval '30 days') as "thanks30",
             (select count(*) from public.mod_feedback f
               where f.mod_uid = r.uid and f.kind = 'public' and f.status = 'held') as held,
             (select count(*) from public.mod_feedback f
               where f.mod_uid = r.uid and f.kind = 'private' and f.status = 'open') as "openReports",
             p.n as "private30",
             p.fair_n as "rated30",
             p.fair_avg as "avg30",
             p.appeals as "appeals30",
             p.blankets as "blanket30",
             coalesce((select jsonb_object_agg(tag, n) from (
                 select tag, count(*) as n
                   from public.mod_feedback f, unnest(f.tags) as tag
                  where f.mod_uid = r.uid and f.kind = 'private'
                    and f.updated_at > now() - interval '30 days'
                  group by tag) x), '{}'::jsonb) as "privateTags30",
             (select count(*) from public.mod_feedback_flags g
                join public.mod_feedback f on f.id = g.feedback_id
               where f.mod_uid = r.uid and g.created_at > now() - interval '30 days') as "flags30",
             (select count(*) from public.mod_feedback f
               where f.mod_uid = r.uid and f.kind = 'public' and f.disputed_at is not null
                 and f.needs_review) as disputes,
             public._mfb_month(r.uid) as month
        from public.user_roles r
        left join public.user_identity_base i on i.uid = r.uid
        left join public.mod_feedback_stats s on s.mod_uid = r.uid
        cross join lateral (
          select count(*) as n,
                 count(*) filter (where not f.appeal and not f.blanket) as fair_n,
                 round(avg(f.stars) filter (where not f.appeal and not f.blanket)::numeric, 1) as fair_avg,
                 count(*) filter (where f.appeal) as appeals,
                 count(*) filter (where f.blanket) as blankets
            from public.mod_feedback f
           where f.mod_uid = r.uid and f.kind = 'private'
             and f.updated_at > now() - interval '30 days') p
       where (r.is_moderator or r.is_baby_mod) and not r.is_admin
    ) m;

  return jsonb_build_object(
    'reports', (select count(*) from public.mod_feedback where needs_review and kind = 'private'),
    'review',  (select count(*) from public.mod_feedback where needs_review and kind = 'public'),
    'mods', v_mods
  );
end
$$;

-- p_view: 'reports' (private feedback to read), 'review' (public notes
-- waiting for approval, flagged or disputed), 'done' (handled by an
-- admin), 'all' (everything, newest first; use with p_mod). p_mod narrows
-- any view to one mod.
create or replace function public.mod_feedback_admin_queue(
  p_view text, p_mod text default null, p_before bigint default null, p_limit int default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_items jsonb;
  v_count int;
  v_last  bigint;
begin
  if not public._mfb_is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_view is null or p_view not in ('reports', 'review', 'done', 'all') then
    raise exception 'bad view' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', f.id,
           'kind', f.kind,
           'modUid', f.mod_uid,
           'modName', mi.display_name,
           'authorUid', f.author_uid,
           'authorName', ai.display_name,
           'tags', to_jsonb(f.tags),
           'body', f.body,
           'stars', f.stars,
           'status', f.status,
           'holdReason', f.hold_reason,
           'appeal', f.appeal,
           -- Public items: the writer sent blanket private feedback around then.
           'blanket', f.blanket or (f.kind = 'public' and exists (
              select 1 from public.mod_feedback b
               where b.author_uid = f.author_uid and b.kind = 'private' and b.blanket
                 and b.updated_at between f.updated_at - interval '24 hours'
                                      and f.updated_at + interval '24 hours')),
           'flags', (select coalesce(jsonb_object_agg(reason, n), '{}'::jsonb) from (
                       select g.reason, count(*) as n from public.mod_feedback_flags g
                        where g.feedback_id = f.id group by g.reason) x),
           'staffFlags', (select count(*) from public.mod_feedback_flags g
                           where g.feedback_id = f.id and not g.counts),
           'dispute', case when f.disputed_at is not null
                           then jsonb_build_object('reason', f.dispute_reason, 'at', f.disputed_at) end,
           'sanction', public._mfb_sanction(f.mod_uid, f.author_uid, public._mfb_int('revengeDays')),
           'needsReview', f.needs_review,
           'at', f.created_at,
           'editedAt', case when f.updated_at > f.created_at + interval '1 minute' then f.updated_at end,
           'reviewedBy', f.reviewed_by,
           'reviewedAt', f.reviewed_at,
           'reviewNote', f.review_note
         ) order by f.id desc), '[]'::jsonb),
         count(*),
         min(f.id)
    into v_items, v_count, v_last
    from (select * from public.mod_feedback q
           where (p_mod is null or q.mod_uid = p_mod)
             and (p_before is null or q.id < p_before)
             and case p_view
                   when 'reports' then q.needs_review and q.kind = 'private'
                   when 'review'  then q.needs_review and q.kind = 'public'
                   when 'done'    then q.reviewed_at is not null and not q.needs_review
                   else true
                 end
           order by q.id desc
           limit v_limit) f
    left join public.user_identity_base mi on mi.uid = f.mod_uid
    left join public.user_identity_base ai on ai.uid = f.author_uid;

  return jsonb_build_object('items', v_items, 'next', case when v_count = v_limit then v_last end);
end
$$;

-- 'approve' puts a public note up (or keeps it) and clears its flags;
-- 'remove' takes it down for good (the writer can't post another about that
-- mod); 'close' files private feedback. p_note is kept for the record.
create or replace function public.mod_feedback_admin_act(p_id bigint, p_action text, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  f public.mod_feedback;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  if not public._mfb_is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;

  select * into f from public.mod_feedback where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if f.kind = 'public' and p_action = 'approve' then
    update public.mod_feedback
       set status = 'visible', hold_reason = null, flag_count = 0, needs_review = false,
           reviewed_by = public.firebase_uid(), reviewed_at = now(), review_note = v_note
     where id = f.id;
  elsif f.kind = 'public' and p_action = 'remove' then
    update public.mod_feedback
       set status = 'removed', needs_review = false,
           reviewed_by = public.firebase_uid(), reviewed_at = now(), review_note = v_note
     where id = f.id;
  elsif f.kind = 'private' and p_action = 'close' then
    update public.mod_feedback
       set status = 'closed', needs_review = false,
           reviewed_by = public.firebase_uid(), reviewed_at = now(), review_note = v_note
     where id = f.id;
  else
    return jsonb_build_object('ok', false, 'reason', 'bad_action');
  end if;
  return jsonb_build_object('ok', true);
end
$$;

revoke all on function public.mod_feedback_summary()                                     from public;
revoke all on function public.mod_feedback_list(text, bigint, int)                       from public;
-- Supabase grants new functions to anon by default; writes and admin calls
-- need a signed-in player (they also check inside).
revoke all on function public.mod_feedback_thank(text, text)                             from public, anon;
revoke all on function public.mod_feedback_submit(text, text, text[], text, text, int)   from public, anon;
revoke all on function public.mod_feedback_flag(bigint, text)                            from public, anon;
revoke all on function public.mod_feedback_admin_overview()                              from public, anon;
revoke all on function public.mod_feedback_admin_queue(text, text, bigint, int)          from public, anon;
revoke all on function public.mod_feedback_admin_act(bigint, text, text)                 from public, anon;

grant execute on function public.mod_feedback_summary()                                   to anon, authenticated;
grant execute on function public.mod_feedback_list(text, bigint, int)                     to anon, authenticated;
grant execute on function public.mod_feedback_thank(text, text)                           to authenticated;
grant execute on function public.mod_feedback_submit(text, text, text[], text, text, int) to authenticated;
grant execute on function public.mod_feedback_flag(bigint, text)                          to authenticated;
grant execute on function public.mod_feedback_admin_overview()                            to authenticated;
grant execute on function public.mod_feedback_admin_queue(text, text, bigint, int)        to authenticated;
grant execute on function public.mod_feedback_admin_act(bigint, text, text)               to authenticated;

-- Handled private feedback and removed notes are kept 180 days, then
-- deleted (their flags go with them). pg_cron is installed on this
-- project now (031 predates it).
select cron.schedule(
  'mod-feedback-retention',
  '47 4 * * *',
  $$ delete from public.mod_feedback
      where status in ('closed', 'removed')
        and coalesce(reviewed_at, updated_at) < now() - interval '180 days'; $$
)
where not exists (select 1 from cron.job where jobname = 'mod-feedback-retention');
