// Age gating for safe chat (ported from adoptme-jan7, 2026-11-27).
//
// The date of birth is stored as the string 'YYYY-MM-DD' in
// users_private/{uid}/dateOfBirth (legacy: users/{uid}/dateOfBirth). App.js
// asks for it once (useDobGate → DateOfBirthModal) but it is not strictly
// mandatory, so many accounts have none. The Supabase copy is
// user_identity_base.date_of_birth (mirrorUsersPrivateToSupabase,
// functions/updateBirthday.js).
//
// Accounts under SAFE_CHAT_AGE_THRESHOLD (9) get "safe chat": private threads
// still open normally, but as soon as EITHER participant is under 9 both sides
// may only send vetted templates (ChatScreen/safeTemplates.js) plus their own
// verified Roblox username. No free text, no photos, no counter offers.
//
// Birthdays keep their own, separate under-13 rule (Birthdays/birthdayDate.js
// isUnder13Dob ↔ public.safe_chat_minor_age() = 13). Nothing here changes it.
//
// ── WHERE THE DECISION COMES FROM (differs from Adopt Me) ──────────────────
// Safe chat is switched on SERVER-SIDE (public.safe_chat_config.enabled in
// supabase/062_safe_chat_under_9.sql, default OFF). While it is off, Postgres
// lets every message through and safe_chat_mode() returns null. If this build
// also restricted an under-9 player from their own local DOB (as Adopt Me
// does), the app would lock kids into templates while the server — and every
// other client — still allowed free text, i.e. a restriction nobody decided
// to turn on yet. So here the thread is restricted ONLY when the server's
// safe_chat_mode answer says so; the local DOB is ignored for the decision.
//
// Cost of that choice: a brand-new under-9 account whose DOB has not reached
// Supabase yet sees a normal keyboard for a moment, and its first free-text
// send is rejected by the trigger (the screen then refreshes into safe mode).
// The server trigger is the real gate either way.

export const MINOR_AGE_THRESHOLD = 13; // birthdays only — see above
export const SAFE_CHAT_AGE_THRESHOLD = 9; // = public.safe_chat_age_limit()

const DOB_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

// 'YYYY-MM-DD' → whole years old today, or null when unparseable/absent.
// Calendar-based (not ms/365.25) so a birthday flips exactly on the day,
// matching the server's age() computation in dob_age_years().
export const ageFromDob = (dob) => {
  if (!dob || typeof dob !== 'string') return null;
  const m = DOB_RE.exec(dob.trim());
  if (!m) return null;

  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;

  const now = new Date();
  let age = now.getFullYear() - year;
  const monthDiff = (now.getMonth() + 1) - month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < day)) age -= 1;

  if (age < 0 || age > 120) return null;
  return age;
};

// A DOB we cannot read is NOT treated as a minor (same as the server, where
// dob_age_years() returns NULL and the comparison is false).
export const isMinorDob = (dob, threshold = MINOR_AGE_THRESHOLD) => {
  const age = ageFromDob(dob);
  return age != null && age < threshold;
};

export const isSafeChatDob = (dob) => isMinorDob(dob, SAFE_CHAT_AGE_THRESHOLD);

const MODES = ['both', 'me', 'them'];

// Who forced safe mode on this thread — 'both', 'me', 'them', or null when
// unrestricted. `serverMode` is Supabase safe_chat_mode()'s answer ('both' |
// 'me' | 'them' | null), or undefined when it couldn't be asked. `myDob` is
// accepted for parity with Adopt Me's signature but deliberately NOT used to
// switch safe mode on — see "WHERE THE DECISION COMES FROM" above.
export const resolveSafeChat = (myDob, serverMode) => (MODES.includes(serverMode) ? serverMode : null);
