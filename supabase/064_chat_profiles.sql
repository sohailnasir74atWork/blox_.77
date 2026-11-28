-- 064_chat_profiles.sql — one request for a chat sender's profile (cost).
--
-- Why: every new chat sender cost each viewer FOUR REST requests
-- (user_identity + user_roles + user_cosmetics + user_roblox, ~47K of each
-- per 2 h on 2026-11-27). Each request carries its own headers and log line,
-- so the Nov 2026 egress (442 GB on this project) and log volume scale with
-- the request count, not the few hundred bytes of profile data.
-- chat_profiles(uids) returns the same four rows in ONE request.
--
-- Additive only: nothing existing is renamed or changed, old builds keep
-- using the four tables directly.
--
-- SECURITY INVOKER (the default) on purpose: the caller reads exactly what
-- the four direct table/view reads already let it read — same RLS, same
-- grants — so this exposes nothing new. If a role cannot read one of the
-- tables the call errors and the app falls back to the four direct reads.
--
-- Each column holds the row as jsonb with the same column names the app's
-- from*Row() mappers already read (Code/Supabase/userBackend.js), or null
-- when that table has no row for the uid. Capped at 200 uids per call (the
-- app sends at most 20).

create or replace function public.chat_profiles(p_uids text[])
returns table (uid text, identity jsonb, roles jsonb, cosmetics jsonb, roblox jsonb)
language sql
stable
set search_path = public
as $$
  with u as (
    select distinct x as uid
    from unnest(coalesce(p_uids, '{}'::text[])) as x
    where x is not null and x <> ''
    limit 200
  )
  select
    u.uid,
    (select to_jsonb(i) from (
       select ui.uid, ui.display_name, ui.avatar, ui.is_block, ui.created_at_ms,
              ui.last_activity_ms, ui.online, ui.os, ui.last_game_win_ms
       from public.user_identity ui where ui.uid = u.uid limit 1) i),
    (select to_jsonb(r) from (
       select ur.uid, ur.is_admin, ur.is_cmsr, ur.is_moderator, ur.is_baby_mod,
              ur.is_trusted, ur.is_grinder, ur.is_raider, ur.is_helper,
              ur.custom_title, ur.badge_styles, ur.custom_badges
       from public.user_roles ur where ur.uid = u.uid limit 1) r),
    (select to_jsonb(c) from (
       select uc.uid, uc.top_badge, uc.is_pro, uc.profile_frame, uc.chat_text_color,
              uc.trade_card_bg, uc.profile_banner, uc.chat_bubble_bg,
              uc.card_score, uc.card_showcase
       from public.user_cosmetics uc where uc.uid = u.uid limit 1) c),
    (select to_jsonb(b) from (
       select rb.uid, rb.roblox_username, rb.roblox_user_id, rb.roblox_username_verified
       from public.user_roblox rb where rb.uid = u.uid limit 1) b)
  from u;
$$;

comment on function public.chat_profiles(text[]) is
  'Chat sender profiles in one request (identity, roles, cosmetics, roblox as jsonb). SECURITY INVOKER: same access as reading the four tables directly. 064, 2026-11-28.';

do $$
declare v_role text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      execute format('grant execute on function public.chat_profiles(text[]) to %I', v_role);
    end if;
  end loop;
end $$;
