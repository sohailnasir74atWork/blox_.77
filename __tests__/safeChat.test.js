import fs from 'fs';
import path from 'path';
import {
  ageFromDob, isMinorDob, isSafeChatDob, resolveSafeChat,
  MINOR_AGE_THRESHOLD, SAFE_CHAT_AGE_THRESHOLD,
} from '../Code/Helper/ageGate';
import {
  SAFE_TEMPLATES,
  TEMPLATE_BY_ID,
  TEMPLATE_ID_BY_TEXT,
  TEMPLATE_CATEGORIES,
  GAME_ID_TEMPLATE_ID,
  isValidGameId,
  isAllowedSafeMessage,
  templateDisplay,
} from '../Code/ChatScreen/safeTemplates';
import { isUnder13Dob } from '../Code/Birthdays/birthdayDate';

const LOCALES = ['ar', 'de', 'en', 'es', 'fil', 'fr', 'id', 'ja', 'pt', 'ru', 'vi'];
const TR_DIR = path.join(__dirname, '../Code/Translation');
const locale = (l) => JSON.parse(fs.readFileSync(path.join(TR_DIR, `${l}.json`), 'utf8'));
const lookup = (obj, key) => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

// Fixed "today" so a birthday-boundary test doesn't start failing next year.
const NOW = new Date('2026-11-27T12:00:00Z');
beforeAll(() => { jest.useFakeTimers().setSystemTime(NOW); });
afterAll(() => { jest.useRealTimers(); });

const dobForAge = (years, offsetDays = 0) => {
  const d = new Date(NOW);
  d.setFullYear(d.getFullYear() - years);
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
};

describe('ageFromDob', () => {
  test('counts whole years and flips exactly on the birthday', () => {
    expect(ageFromDob(dobForAge(20))).toBe(20);
    expect(ageFromDob(dobForAge(9, 1))).toBe(8);   // 9th birthday is tomorrow
    expect(ageFromDob(dobForAge(9, 0))).toBe(9);   // 9th birthday is today
  });

  test('returns null rather than throwing on junk or a future date', () => {
    ['', null, undefined, 'not-a-date', '20260916', '2026/09/16', {}, 42, '2030-01-01']
      .forEach((bad) => expect(ageFromDob(bad)).toBeNull());
  });
});

describe('safe chat is under 9; birthdays stay under 13', () => {
  test('age boundary 8 / 9', () => {
    expect(SAFE_CHAT_AGE_THRESHOLD).toBe(9);
    expect(isSafeChatDob(dobForAge(8))).toBe(true);
    expect(isSafeChatDob(dobForAge(9, 1))).toBe(true);
    expect(isSafeChatDob(dobForAge(9))).toBe(false);
    expect(isSafeChatDob(dobForAge(12))).toBe(false);
    expect(isSafeChatDob(null)).toBe(false);
  });

  test('birthday helpers keep 13', () => {
    expect(MINOR_AGE_THRESHOLD).toBe(13);
    expect(isMinorDob(dobForAge(10))).toBe(true);
    expect(isUnder13Dob(dobForAge(10))).toBe(true);
    expect(isUnder13Dob(dobForAge(13))).toBe(false);
  });
});

describe('resolveSafeChat — the server decides (switch starts OFF)', () => {
  test('an under-9 viewer is NOT restricted by their own DOB alone', () => {
    expect(resolveSafeChat(dobForAge(7), undefined)).toBeNull();
    expect(resolveSafeChat(dobForAge(7), null)).toBeNull();
  });

  test('passes the server answer through', () => {
    ['both', 'me', 'them'].forEach((m) => expect(resolveSafeChat(dobForAge(30), m)).toBe(m));
  });

  test('anything else is unrestricted', () => {
    ['', 'yes', 1, {}].forEach((m) => expect(resolveSafeChat(null, m)).toBeNull());
  });
});

describe('template catalogue', () => {
  test('ids and canonical texts are unique, ids fit the DB check', () => {
    const ids = new Set(SAFE_TEMPLATES.map((t) => t.id));
    const texts = new Set(SAFE_TEMPLATES.map((t) => t.en));
    expect(ids.size).toBe(SAFE_TEMPLATES.length);
    expect(texts.size).toBe(SAFE_TEMPLATES.length);
    SAFE_TEMPLATES.forEach((t) => {
      expect(t.id).toMatch(/^[a-z0-9_]{1,40}$/);
      expect(TEMPLATE_CATEGORIES).toContain(t.category);
    });
  });

  test('keeps all 20 existing quick messages with their exact English', () => {
    const en = locale('en');
    for (let n = 1; n <= 20; n += 1) {
      const key = `chat.private_message_input.quick_${n}`;
      const tpl = SAFE_TEMPLATES.find((t) => t.key === key);
      expect(tpl).toBeDefined();
      expect(tpl.en).toBe(lookup(en, key));
    }
  });

  test('canonical English equals en.json for every template', () => {
    const en = locale('en');
    SAFE_TEMPLATES.forEach((t) => expect(lookup(en, t.key)).toBe(t.en));
  });

  test.each(LOCALES)('every template and safe-chat string exists in %s', (l) => {
    const json = locale(l);
    const missing = SAFE_TEMPLATES.filter((t) => typeof lookup(json, t.key) !== 'string' || !lookup(json, t.key).trim())
      .map((t) => t.key);
    ['title', 'notice', 'blocked', 'no_images', 'bad_game_id', 'bad_item', 'placeholder',
      'section_trade', 'section_friendly', 'section_safety', 'game_id_body', 'share_game_id',
      'share_game_id_empty', 'game_id_missing_title', 'game_id_missing_body']
      .forEach((k) => { if (typeof lookup(json, `chat.safe_chat.${k}`) !== 'string') missing.push(k); });
    if (typeof lookup(json, 'counter_offer.safe_chat_blocked') !== 'string') missing.push('counter_offer.safe_chat_blocked');
    expect(missing).toEqual([]);
    ['game_id_body', 'share_game_id'].forEach((k) => expect(lookup(json, `chat.safe_chat.${k}`)).toContain('{{name}}'));
  });

  test('no id collides with the reserved game-ID id; no trade_server', () => {
    expect(TEMPLATE_BY_ID[GAME_ID_TEMPLATE_ID]).toBeUndefined();
    expect(TEMPLATE_BY_ID.trade_server).toBeUndefined();
  });

  test('lookups round-trip', () => {
    SAFE_TEMPLATES.forEach((t) => {
      expect(TEMPLATE_BY_ID[t.id]).toBe(t);
      expect(TEMPLATE_ID_BY_TEXT[t.en]).toBe(t.id);
    });
  });

  test('the migration seed matches the catalogue', () => {
    const sql = fs.readFileSync(path.join(__dirname, '../supabase/062_safe_chat_under_9.sql'), 'utf8');
    const seed = sql.slice(sql.indexOf('SEED BEGIN'), sql.indexOf('SEED END'));
    SAFE_TEMPLATES.forEach((t) => {
      expect(seed).toContain(`('${t.id}', '${t.en.replace(/'/g, "''")}', '${t.category}')`);
    });
    expect((seed.match(/^ {2}\('/gm) || []).length).toBe(SAFE_TEMPLATES.length);
  });
});

describe('isValidGameId', () => {
  test('accepts real Roblox username shapes', () => {
    ['Builderman', 'a_b', 'Player123', 'x1_y', 'abc', 'A'.repeat(20), ' Padded1 ']
      .forEach((u) => expect(isValidGameId(u)).toBe(true));
  });

  test('rejects anything that could carry a sentence or contact detail', () => {
    ['ab', 'A'.repeat(21), '_lead', 'trail_', 'a__b', 'a_b_c', 'hi there', 'add.me', 'a-b', 'a@b',
      'http://x.co', '', null, undefined, 42]
      .forEach((u) => expect(isValidGameId(u)).toBe(false));
  });
});

describe('isAllowedSafeMessage', () => {
  const tpl = SAFE_TEMPLATES[0];

  test('accepts a template whose text matches its id', () => {
    expect(isAllowedSafeMessage(tpl.id, tpl.en)).toBe(true);
    expect(isAllowedSafeMessage('nice_fruits', 'Nice fruits!')).toBe(true);
  });

  test('rejects free text, unknown ids and missing ids', () => {
    expect(isAllowedSafeMessage(tpl.id, 'what is your address')).toBe(false);
    expect(isAllowedSafeMessage('no_such_template', 'anything')).toBe(false);
    expect(isAllowedSafeMessage(null, tpl.en)).toBe(false);
    expect(isAllowedSafeMessage('', tpl.en)).toBe(false);
  });

  test('accepts a valid game ID and rejects a smuggled one', () => {
    expect(isAllowedSafeMessage(GAME_ID_TEMPLATE_ID, 'Builderman')).toBe(true);
    expect(isAllowedSafeMessage(GAME_ID_TEMPLATE_ID, 'call me on 5551234')).toBe(false);
  });
});

describe('templateDisplay (reader-language rendering)', () => {
  const t = (key, opts = {}) => `T(${key})${opts.name ? `:${opts.name}` : ''}`;

  test('tpl row renders the key', () => {
    expect(templateDisplay({ tpl: 'hi', text: 'Hi!' }, t)).toEqual({ tplId: 'hi', text: 'T(chat.safe_chat.tpl_hi)' });
  });

  test('pre-tpl row is matched by canonical English', () => {
    expect(templateDisplay({ text: 'Deal accepted!' }, t).tplId).toBe('deal_accepted');
  });

  test('game id row', () => {
    expect(templateDisplay({ tpl: 'game_id', text: 'Builderman' }, t))
      .toEqual({ tplId: 'game_id', text: 'T(chat.safe_chat.game_id_body):Builderman' });
  });

  test('free text and unknown tpl render as stored, with no tplId', () => {
    expect(templateDisplay({ text: 'hello there' }, t)).toEqual({ tplId: null, text: 'hello there' });
    expect(templateDisplay({ tpl: 'retired_id', text: 'old' }, t)).toEqual({ tplId: null, text: 'old' });
  });
});
