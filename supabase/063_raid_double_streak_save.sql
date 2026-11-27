-- 063_raid_double_streak_save.sql — Sea Beast Raid money pieces (2026-11-27, daily games step 2)
--
-- Two rewarded-video choices, both decided by functions/raid (service role):
--   raid_double       "📺 Double this raid's bounty" on the results card: the
--                     round's bounty is paid a second time, once per round
--                     (raid_rounds.doubled_at), only for a valid round of
--                     this player finished in the last 30 minutes.
--   raid_streak_save  "📺 Save your streak" when the player missed exactly one
--                     day: last_raid_day moves to yesterday so today's raid
--                     continues the streak. Once per 7 days (streak_save_day).
--
-- Additive only: two nullable columns, the player json gets streakSaveDay,
-- two new functions. Same rules as 059: service role only.
--
-- Apply:  npx supabase@2.120.0 db query --linked -f supabase/063_raid_double_streak_save.sql
-- Test:   node scripts/raid/test063.mjs   (PGlite, no network; applies 059 first)
begin;

alter table public.raid_rounds  add column if not exists doubled_at timestamptz;
alter table public.raid_players add column if not exists streak_save_day date;

create or replace function public._raid_player_json(p public.raid_players)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'uid', p.uid, 'bounty', p.bounty, 'rank', p.rank, 'streak', p.streak,
    'lastRaidDay', to_char(p.last_raid_day, 'YYYY-MM-DD'),
    'streakRewardDay', to_char(p.streak_reward_day, 'YYYY-MM-DD'),
    'streakSaveDay', to_char(p.streak_save_day, 'YYYY-MM-DD'),
    'frames', to_jsonb(p.frames), 'title', p.title,
    'proUntil', case when p.pro_until is null then 0 else (extract(epoch from p.pro_until) * 1000)::bigint end,
    'proWeekStart', to_char(p.pro_week_start, 'YYYY-MM-DD'), 'proWeekMs', p.pro_week_ms,
    'adUnlockedDay', to_char(p.ad_unlocked_day, 'YYYY-MM-DD'),
    'crateDay', to_char(p.crate_day, 'YYYY-MM-DD'),
    'raidsTotal', p.raids_total, 'bestDmg', p.best_dmg
  );
$$;

-- ---------------------------------------------------------------------
-- raid_double: pay a finished round's bounty again (+ any rank-up PRO the
-- function computed). Returns { player, bonus } or { error }:
--   no_round   not this player's / not finished / not valid / too old
--   doubled    already doubled
-- ---------------------------------------------------------------------
create or replace function public.raid_double(
  p_uid text, p_ticket text, p_max_age_s int,
  p_extra bigint,
  p_pro_until timestamptz, p_pro_week_start date, p_pro_week_ms bigint
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.raid_rounds;
  p public.raid_players;
  v_bonus bigint;
begin
  select * into r from public.raid_rounds where ticket = p_ticket and uid = p_uid for update;
  if not found or r.finished_at is null or r.valid is not true or r.bounty <= 0
     or r.finished_at < now() - make_interval(secs => greatest(60, p_max_age_s)) then
    return jsonb_build_object('error', 'no_round');
  end if;
  if r.doubled_at is not null then
    return jsonb_build_object('error', 'doubled');
  end if;
  v_bonus := r.bounty + greatest(0, coalesce(p_extra, 0));
  update public.raid_rounds set doubled_at = now() where id = r.id;
  update public.raid_players
     set bounty = bounty + v_bonus,
         rank = public._raid_rank(bounty + v_bonus),
         pro_until = coalesce(p_pro_until, pro_until),
         pro_week_start = coalesce(p_pro_week_start, pro_week_start),
         pro_week_ms = coalesce(p_pro_week_ms, pro_week_ms),
         updated_at = now()
   where uid = p_uid
  returning * into p;
  return jsonb_build_object('player', public._raid_player_json(p), 'bonus', v_bonus, 'roundBounty', r.bounty);
end
$$;

-- ---------------------------------------------------------------------
-- raid_streak_save: the player raided on p_today - 2, not yesterday, has a
-- streak of 2+, and has not saved a streak in the last 7 days → last raid
-- day becomes yesterday. Returns { player } or { error: 'not_needed' | 'cooldown' }.
-- ---------------------------------------------------------------------
create or replace function public.raid_streak_save(p_uid text, p_today date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p public.raid_players;
begin
  select * into p from public.raid_players where uid = p_uid for update;
  if not found or p.last_raid_day is distinct from (p_today - 2) or p.streak < 2 then
    return jsonb_build_object('error', 'not_needed');
  end if;
  if p.streak_save_day is not null and p.streak_save_day > p_today - 7 then
    return jsonb_build_object('error', 'cooldown');
  end if;
  update public.raid_players
     set last_raid_day = p_today - 1, streak_save_day = p_today, updated_at = now()
   where uid = p_uid
  returning * into p;
  return jsonb_build_object('player', public._raid_player_json(p));
end
$$;

revoke execute on function public._raid_player_json(public.raid_players) from public, anon, authenticated;
revoke execute on function public.raid_double(text, text, int, bigint, timestamptz, date, bigint) from public, anon, authenticated;
revoke execute on function public.raid_streak_save(text, date) from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
