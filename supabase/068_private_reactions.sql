-- 068_private_reactions.sql (2026-12-20) — emoji reactions in private chats (copy of Adopt Me 073)
--
-- Player suggestion (Adopt Me ×7, also MM2 / Blox): react to a DM like in
-- group chat. Same five emojis (❤️🔥😍💀🎯), one per player per message.
--
-- Storage: a jsonb `reactions` column on the message row, { "<uid>": "🔥" },
-- null when empty. The chat screen already listens to UPDATEs on this table
-- (subscribeToPrivateMessages, filtered by chat_id), so a reaction reaches the
-- other player with no new listener or query.
--
-- Blox: the update guards (034 guard_chat_message_update, 055
-- guard_private_message_edit) let only the sender change a DM. Like
-- report_message() and 044's trusted functions, this function sets the
-- transaction-local blox.report_rpc flag around its own UPDATE, which changes
-- only the reactions column. No guard is changed.
--
-- Writes go through set_private_reaction() only: it checks the caller is one
-- of the two players, the emoji is one of the five, and changes only the
-- caller's own key. The notify webhook fires on INSERT only, so reactions send
-- no push.
--
-- Cost: one small UPDATE per tap on our own server; ~$0.
-- Additive and safe for old app versions (they never select the column).
-- Rollback: drop function if exists public.set_private_reaction(uuid, text);
--           alter table public.private_messages drop column if exists reactions;

set lock_timeout = '5s';

alter table public.private_messages add column if not exists reactions jsonb;

create or replace function public.set_private_reaction(p_message_id uuid, p_emoji text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    text := public.firebase_uid();
  v_sender text;
  v_recip  text;
  v_del    boolean;
  v_cur    jsonb;
  v_next   jsonb;
begin
  if v_uid is null then
    raise exception 'NOT_SIGNED_IN' using errcode = '28000';
  end if;
  if p_emoji is not null and p_emoji not in ('❤️', '🔥', '😍', '💀', '🎯') then
    raise exception 'BAD_EMOJI' using errcode = 'check_violation';
  end if;

  select sender_id, recipient_id, deleted, reactions
    into v_sender, v_recip, v_del, v_cur
    from public.private_messages
   where id = p_message_id
   for update;
  if not found or coalesce(v_del, false) then
    raise exception 'NOT_FOUND' using errcode = 'no_data_found';
  end if;
  if v_uid is distinct from v_sender and v_uid is distinct from v_recip then
    raise exception 'NOT_ALLOWED' using errcode = 'check_violation';
  end if;

  v_cur := coalesce(v_cur, '{}'::jsonb);
  if p_emoji is null then
    v_next := v_cur - v_uid;
  else
    v_next := v_cur || jsonb_build_object(v_uid, p_emoji);
  end if;
  if v_next = '{}'::jsonb then
    v_next := null;
  end if;
  if v_next is distinct from nullif(v_cur, '{}'::jsonb) then
    perform set_config('blox.report_rpc', 'on', true);
    update public.private_messages set reactions = v_next where id = p_message_id;
    perform set_config('blox.report_rpc', '', true);
  end if;
  return coalesce(v_next, '{}'::jsonb);
end;
$$;

revoke all on function public.set_private_reaction(uuid, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.set_private_reaction(uuid, text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.set_private_reaction(uuid, text) to authenticated;
  end if;
end $$;

reset lock_timeout;
