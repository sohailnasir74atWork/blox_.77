-- 067_reject_blocked_sender.sql (2026-12-20)
--
-- Bug (bugs LOG 2026-12-03 + 12-19 report): a player who blocked someone still
-- got that person's private messages and push notifications. The block lived
-- only on the blocker's phone (MMKV) and the server never checked it; the
-- notify-new-private-message webhook pushed every insert.
--
-- Fix: refuse the insert when the recipient has blocked the sender. No row →
-- no webhook → no push. Works for every app version at once.
--
-- Data: public.user_blocks (uid = blocker, blocked_uid = blocked) is kept in
-- step with RTDB /users/{uid}/blocked_users by functions/mirrorUsersToSupabase.
-- Cost: one primary-key lookup per private message insert.
--
-- The error uses errcode 23514 (check_violation), which the app already maps to
-- NOT_ALLOWED → "This message isn't allowed here." The sender is NOT told they
-- were blocked (no retaliation). Staff still go through: owner/admin/mod rows
-- in user_roles are not checked here on purpose — a block is the player's
-- choice; staff use the moderation tools, not DMs.
--
-- Rollback: drop trigger if exists trg_ab_reject_blocked_sender on public.private_messages;

create or replace function public.reject_blocked_sender()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1
      from public.user_blocks b
     where b.uid = new.recipient_id
       and b.blocked_uid = new.sender_id
  ) then
    raise exception 'RECIPIENT_BLOCKED'
      using errcode = 'check_violation',
            hint = 'Message not allowed.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_ab_reject_blocked_sender on public.private_messages;
create trigger trg_ab_reject_blocked_sender
  before insert on public.private_messages
  for each row execute function public.reject_blocked_sender();
