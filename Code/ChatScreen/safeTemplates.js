// Vetted message catalogue for private chat (ported from adoptme-jan7).
//
// This file is the SINGLE SOURCE OF TRUTH for the quick-message drawer AND for
// safe chat (the under-9 mode described in Helper/ageGate.js). The canonical
// English copy lives here, is mirrored into Postgres by
// supabase/062_safe_chat_under_9.sql, and the insert trigger rejects any
// restricted message whose text is not an exact match. Regenerate the SQL seed
// with `node scripts/gen-safe-templates-sql.js --write` after editing this list.
//
// WHY BOTH `en` AND `key`
// A sent message stores the template id in `tpl` and the canonical English in
// `text`. Readers on a current build render t(key) — so a French adult and an
// English child each read the thread in their own language — while older
// builds, push notifications, inbox previews and moderator review all fall
// back to the English `text` that is already there.
//
// IDs ARE PERMANENT. They are written into message rows. Renaming one
// retroactively breaks every message that used it; retire instead of rename.
//
// The 20 trade phrases are the quick messages the drawer has always had; they
// keep their existing i18n keys (chat.private_message_input.quick_N) and the
// exact English from en.json. Everything else is new under chat.safe_chat.*.
// Adopt Me's `trade_server` invite is left out: Blox has no trading server.

export const TEMPLATE_CATEGORIES = ['trade', 'friendly', 'safety'];

const Q = (n, id, en) => ({ id, category: 'trade', en, key: `chat.private_message_input.quick_${n}` });
const T = (id, en, category) => ({ id, category, en, key: `chat.safe_chat.tpl_${id}` });

export const SAFE_TEMPLATES = [
  // ── Trade (the existing quick messages, in their drawer order) ──────
  Q(1, 'interest', 'Interested in your trade!'),
  Q(2, 'negotiate', 'Can we negotiate?'),
  Q(3, 'best_offer', "What's your best offer?"),
  Q(4, 'ready', "I'm ready to trade!"),
  Q(5, 'check_inv', 'Let me check my inventory'),
  Q(6, 'deal_accepted', 'Deal accepted!'),
  Q(7, 'add_more', 'Can you add more?'),
  Q(8, 'meet_hub', 'Meet me at the trading hub'),
  Q(9, 'what_fruits', 'What fruits do you have?'),
  Q(10, 'available', 'Is this still available?'),
  Q(11, 'add_fruits', "I'll add more fruits"),
  Q(12, 'fair_trade', "Fair trade, let's do it!"),
  Q(13, 'change_item', 'Can you change something?'),
  Q(14, 'discuss', "I'm interested, let's discuss"),
  Q(15, 'thanks', 'Thanks for the trade!'),
  Q(16, 'online', 'Are you online?'),
  Q(17, 'when', 'When can you trade?'),
  Q(18, 'have_item', 'I have what you need'),
  Q(19, 'make_deal', "Let's make a deal!"),
  Q(20, 'can_do', 'Can we do this trade?'),

  // ── Friendly / status ───────────────────────────────────────────────
  T('hi', 'Hi!', 'friendly'),
  T('how_are_you', 'How are you?', 'friendly'),
  T('im_good', "I'm good, thanks!", 'friendly'),
  T('yes', 'Yes', 'friendly'),
  T('no', 'No', 'friendly'),
  T('ok', 'OK!', 'friendly'),
  T('thank_you', 'Thank you!', 'friendly'),
  T('youre_welcome', "You're welcome!", 'friendly'),
  T('please_wait', 'One moment please', 'friendly'),
  T('brb', 'Be right back', 'friendly'),
  T('im_back', "I'm back!", 'friendly'),
  T('good_luck', 'Good luck!', 'friendly'),
  T('congrats', 'Congrats!', 'friendly'),
  T('nice_fruits', 'Nice fruits!', 'friendly'),
  T('have_fun', 'Have fun!', 'friendly'),
  T('not_interested', 'Sorry, not interested', 'friendly'),
  T('maybe_later', 'Maybe later', 'friendly'),
  T('gtg', 'Got to go', 'friendly'),
  T('see_you', 'See you later!', 'friendly'),

  // ── Safety ──────────────────────────────────────────────────────────
  // Give a child a one-tap way to shut a conversation down without having to
  // compose the sentence themselves.
  T('keep_trading', "Let's keep this about trading", 'safety'),
  T('no_personal_info', "I don't share personal info", 'safety'),
  T('stop_asking', 'Please stop asking me that', 'safety'),
];

// id → template, for O(1) lookup when rendering a received row.
export const TEMPLATE_BY_ID = SAFE_TEMPLATES.reduce((acc, tpl) => {
  acc[tpl.id] = tpl;
  return acc;
}, Object.create(null));

// canonical English → id, so a phrase sent before `tpl` existed (the drawer
// used to send the sender's translated text; English senders sent exactly
// this) can still be recognised.
export const TEMPLATE_ID_BY_TEXT = SAFE_TEMPLATES.reduce((acc, tpl) => {
  acc[tpl.en] = tpl.id;
  return acc;
}, Object.create(null));

// =====================================================================
// Game ID sharing
// =====================================================================
// The one non-fixed text a restricted chat allows: the sender's Roblox
// username, so a trade can actually happen. Reserved id — NOT in
// SAFE_TEMPLATES, because its `text` is the username rather than fixed copy.
//
// It is never free-typed. The button sends the VERIFIED name saved on the
// sender's own profile (Settings checks it against the real Roblox API, see
// Helper/robloxIdentity.js). The server re-checks it against the mirrored
// user_roblox row (roblox_username + roblox_username_verified) and the
// username shape below, which is what stops a modified client from smuggling
// a sentence through this hole.
export const GAME_ID_TEMPLATE_ID = 'game_id';

// Roblox usernames: 3-20 chars, letters/digits/underscore, alphanumeric at
// both ends, at most one underscore. Written without lookbehind on purpose —
// Hermes does not support it. The migration uses the same regex.
const ROBLOX_USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9_]{1,18}[A-Za-z0-9]$/;

export const normalizeGameId = (raw) => (typeof raw === 'string' ? raw.trim() : '');

export const isValidGameId = (raw) => {
  const value = normalizeGameId(raw);
  if (!ROBLOX_USERNAME_RE.test(value)) return false;
  // Count rather than assert with a lookahead — same reason as above.
  let underscores = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '_') underscores += 1;
  }
  return underscores <= 1;
};

// =====================================================================
// Validation used by both the send path and the render path
// =====================================================================

// True when (tpl, text) is a legal payload for a restricted chat. Mirrors what
// the Postgres trigger enforces — keep the two in step. The trigger addition-
// ally proves a game_id belongs to the sender, which the client cannot.
export const isAllowedSafeMessage = (tpl, text) => {
  if (!tpl) return false;
  if (tpl === GAME_ID_TEMPLATE_ID) return isValidGameId(text);
  const known = TEMPLATE_BY_ID[tpl];
  return !!known && known.en === text;
};

// Text to show for a message row: the template phrase in the READER's
// language when the row is a template, otherwise the stored text. Returns
// { text, tplId } — tplId is non-null when the text is already localised (so
// the 🌐 translate control should not be offered).
export const templateDisplay = (item, t) => {
  const stored = item?.text;
  const tplId = item?.tpl || (typeof stored === 'string' ? TEMPLATE_ID_BY_TEXT[stored.trim()] : null) || null;
  if (tplId === GAME_ID_TEMPLATE_ID) {
    return {
      tplId,
      text: t('chat.safe_chat.game_id_body', { name: stored || '', defaultValue: '🎮 My Roblox name: {{name}}' }),
    };
  }
  const tpl = tplId ? TEMPLATE_BY_ID[tplId] : null;
  if (tpl) return { tplId, text: t(tpl.key, { defaultValue: tpl.en }) };
  return { tplId: null, text: stored };
};
