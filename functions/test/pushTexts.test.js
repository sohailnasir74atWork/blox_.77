/**
 * _pushTexts.js + the per-player push builders that use it.
 * No emulator, no network. From functions/:
 *   node --test test/pushTexts.test.js
 */
const test = require('node:test');
const assert = require('node:assert');

const { LANGS } = require('../_broadcastTopics');
const { TABLES } = require('../_pushTexts');

const placeholders = (s) => new Set([...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]));

// The English strings the senders used before 2026-11-29, copied from the old
// code. lang 'en' must give exactly these.
const OLD_EN = {
  PRIVATE_MESSAGE: {
    titleFallback: 'New Message',
    photo: '📷 Photo',
    onePet: '🐾 Sent a pet',
    manyPets: '🐾 Sent {count} pets',
    sticker: '✨ Sent a sticker',
    newMessage: 'New message',
  },
  GROUP_MESSAGE: {
    someone: 'Someone',
    groupChat: 'Group Chat',
    photo: '📷 Photo',
    pets: '🐾 Sent {count} pet(s)',
    sticker: '✨ Sent a sticker',
    newMessage: 'New message',
  },
  TRADE_MATCH: {
    buyTitle: 'Items Available to Buy!',
    sellTitle: 'Someone Needs Your Items!',
    buyBody: '🔥 Wow! {items} matched and available for buy now! Check trades.',
    sellBody: '🔥 Wow! {items} matched and available for sell now! Check trades.',
  },
  TRADE_ACCEPT: {
    acceptedTitle: '🤝 Trade Accepted!',
    pingTitle: '📢 Trade Ping!',
    acceptedBody: '{name} accepted your trade!',
    pingBody: '{name} wants to trade with you!',
    someone: 'Someone',
  },
  POST_COMMENT: {
    creatorTitle: 'New Comment on Your Post',
    otherTitle: 'New Comment on Post',
    creatorBody: '{name} commented on your post: "{post}"',
    otherBody: '{name} also commented on "{post}"',
    aPost: 'a post',
    someone: 'Someone',
  },
  BIRTHDAY: {
    title: 'Happy birthday! 🎂',
    body: 'Your birthday gift is waiting: 15 ⭐ stars. Open the app to claim it today!',
  },
  BIRTHDAY_WISH: {
    firstTitle: '🎂 {name} wished you a happy birthday!',
    firstBody: 'Tap to see your birthday wishes.',
    summaryTitle: '🎉 You got {count} birthday wishes!',
    summaryBody: 'See who celebrated you today.',
    thanksManyTitle: '💖 {name} and {others} others thanked you for your birthday wishes!',
    thanksOneTitle: '💖 {name} thanked you for the birthday wish!',
    thanksBody: 'Your wish made their day.',
    someone: 'Someone',
  },
};

test('every key has a non-empty string in every app language', () => {
  for (const [table, rows] of Object.entries(TABLES)) {
    for (const [key, row] of Object.entries(rows)) {
      for (const lang of LANGS) {
        assert.ok(typeof row[lang] === 'string' && row[lang].trim(), `${table}.${key} missing ${lang}`);
      }
      const extra = Object.keys(row).filter((l) => !LANGS.includes(l));
      assert.deepStrictEqual(extra, [], `${table}.${key} has unknown languages`);
    }
  }
});

test('English rows equal the old literals (and nothing extra)', () => {
  assert.deepStrictEqual(Object.keys(TABLES).sort(), Object.keys(OLD_EN).sort());
  for (const [table, rows] of Object.entries(TABLES)) {
    assert.deepStrictEqual(Object.keys(rows).sort(), Object.keys(OLD_EN[table]).sort(), `${table} keys`);
    for (const [key, row] of Object.entries(rows)) {
      assert.strictEqual(row.en, OLD_EN[table][key], `${table}.${key}.en changed`);
    }
  }
});

test('every translation has exactly the placeholders the English has', () => {
  for (const [table, rows] of Object.entries(TABLES)) {
    for (const [key, row] of Object.entries(rows)) {
      const want = [...placeholders(row.en)].sort();
      for (const lang of LANGS) {
        assert.deepStrictEqual([...placeholders(row[lang])].sort(), want, `${table}.${key}.${lang} placeholders`);
      }
    }
  }
});

test('emojis in the English are kept in every translation', () => {
  const emojis = (s) => [...String(s).matchAll(/\p{Extended_Pictographic}/gu)].map((m) => m[0]).sort();
  for (const [table, rows] of Object.entries(TABLES)) {
    for (const [key, row] of Object.entries(rows)) {
      for (const lang of LANGS) {
        assert.deepStrictEqual(emojis(row[lang]), emojis(row.en), `${table}.${key}.${lang} emojis`);
      }
    }
  }
});

// --- builders ---------------------------------------------------------------

test('private message preview: English unchanged, user text never translated', () => {
  const { previewFor } = require('../notifyPrivateMessage')._internals;
  // Old English outputs
  assert.strictEqual(previewFor({ text: 'hi {name}' }), 'hi {name}');
  assert.strictEqual(previewFor({ image_urls: ['a'] }), '📷 Photo');
  assert.strictEqual(previewFor({ fruits: [1] }), '🐾 Sent a pet');
  assert.strictEqual(previewFor({ fruits: [1, 2, 3] }), '🐾 Sent 3 pets');
  assert.strictEqual(previewFor({ gif: 'x' }), '✨ Sent a sticker');
  assert.strictEqual(previewFor({}), 'New message');
  assert.strictEqual(previewFor({}, 'en'), 'New message');
  // Other languages
  assert.strictEqual(previewFor({ text: 'hola amigo' }, 'de'), 'hola amigo');
  assert.strictEqual(previewFor({ gif: 'x' }, 'de'), '✨ Hat einen Sticker gesendet');
  assert.strictEqual(previewFor({ fruits: [1, 2] }, 'ja'), '🐾 フルーツを2個送信しました');
  assert.strictEqual(previewFor({}, 'xx'), 'New message', 'unknown language → English');
});

test('trade match push: English byte-identical, item names untouched', () => {
  const { buildTradeMatchNotification: b } = require('../notifyFromTrade')._internals;
  const names = 'Leopard, Dough';
  const oldEn = (t) => ({
    title: t === 'buy' ? 'Items Available to Buy!' : 'Someone Needs Your Items!',
    body: `🔥 Wow! ${names} matched and available for ${t === 'buy' ? 'buy' : 'sell'} now! Check trades.`,
  });
  assert.deepStrictEqual(b('buy', names), oldEn('buy'));
  assert.deepStrictEqual(b('sale', names, 'en'), oldEn('sale'));
  const ru = b('buy', names, 'ru');
  assert.strictEqual(ru.title, 'Предметы доступны для покупки!');
  assert.ok(ru.body.includes(names));
  // A $-pattern in an item name is not interpreted by String.replace
  assert.ok(b('buy', 'Kitsune $& $1', 'de').body.includes('Kitsune $& $1'));
});

test('trade accept / ping: title localized, client ping body lead-in swapped, rest kept', () => {
  const { buildTradeNotification: b } = require('../notifyTradeAccept')._internals;
  const msg = 'Ali wants to trade with you! (Leopard → Dragon)';
  assert.deepStrictEqual(b({ type: 'trade_ping', message: msg, fromName: 'Ali' }), { title: '📢 Trade Ping!', body: msg });
  assert.deepStrictEqual(b({ type: 'trade_ping', message: msg, fromName: 'Ali' }, 'en'), { title: '📢 Trade Ping!', body: msg });
  assert.deepStrictEqual(b({ type: 'trade_ping', message: msg, fromName: 'Ali' }, 'es'),
    { title: '📢 ¡Aviso de intercambio!', body: '¡Ali quiere intercambiar contigo! (Leopard → Dragon)' });
  // An unknown message shape is sent as the app wrote it.
  assert.strictEqual(b({ type: 'trade_ping', message: 'custom text', fromName: 'Ali' }, 'es').body, 'custom text');
  // No message → server fallback (old English for 'en').
  assert.deepStrictEqual(b({ type: 'trade_accepted' }), { title: '🤝 Trade Accepted!', body: 'Someone accepted your trade!' });
  assert.deepStrictEqual(b({ type: 'trade_ping', fromName: 'Bo' }), { title: '📢 Trade Ping!', body: 'Bo wants to trade with you!' });
  assert.strictEqual(b({ type: 'trade_accepted', fromName: 'Bo' }, 'fr').body, 'Bo a accepté votre échange !');
});

test('post comment push: English unchanged, post text untouched', () => {
  const { buildCommentNotification: b } = require('../notifyPostComment')._internals;
  const long = 'x'.repeat(60);
  assert.deepStrictEqual(b({ isCreator: true, commenterName: 'Sam', description: long }),
    { title: 'New Comment on Your Post', body: `Sam commented on your post: "${'x'.repeat(50)}..."` });
  assert.deepStrictEqual(b({ isCreator: false, commenterName: '', description: '' }),
    { title: 'New Comment on Post', body: 'Someone also commented on "a post"' });
  assert.deepStrictEqual(b({ isCreator: false, commenterName: 'Sam', description: 'My base' }, 'de'),
    { title: 'Neuer Kommentar zu einem Beitrag', body: 'Sam hat auch „My base“ kommentiert' });
});

test('birthday pushes: English unchanged, other languages filled', () => {
  const bd = require('../notifyBirthdays')._internals;
  assert.deepStrictEqual(bd.COPY, { title: 'Happy birthday! 🎂', body: 'Your birthday gift is waiting: 15 ⭐ stars. Open the app to claim it today!' });
  assert.deepStrictEqual(bd.copyFor('en'), bd.COPY);
  assert.strictEqual(bd.copyFor('pt').title, 'Feliz aniversário! 🎂');

  const { COPY, cleanName } = require('../notifyBirthdayWishes')._internals;
  const n = 'BunnyQueen';
  assert.deepStrictEqual(COPY.first(n), { title: `🎂 ${n} wished you a happy birthday!`, body: 'Tap to see your birthday wishes.' });
  assert.deepStrictEqual(COPY.summary(12), { title: '🎉 You got 12 birthday wishes!', body: 'See who celebrated you today.' });
  assert.strictEqual(COPY.summary(undefined).title, '🎉 You got undefined birthday wishes!', 'same as the old template literal');
  assert.deepStrictEqual(COPY.thanks(n, 3), { title: `💖 ${n} and 3 others thanked you for your birthday wishes!`, body: 'Your wish made their day.' });
  assert.deepStrictEqual(COPY.thanks(n, 0), { title: `💖 ${n} thanked you for the birthday wish!`, body: 'Your wish made their day.' });
  assert.strictEqual(cleanName(''), 'Someone');
  assert.strictEqual(cleanName('', 'vi'), 'Ai đó');
  assert.strictEqual(COPY.first(n, 'id').title, `🎂 ${n} mengucapkan selamat ulang tahun untukmu!`);
});

test('group push: English for everyone, no language reads, token cached', async () => {
  const { handleGroupPush } = require('../notifyGroupNewMessage')._internal;
  const G = 'g1', S = 'sender', A = 'memberA', B = 'memberB';
  const store = { users: { [A]: { fcmToken: 'tokA', lang: 'de' }, [B]: { fcmToken: 'tokB' } } };
  const reads = [];
  const get = (p) => p.split('/').filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), store);
  const rtdb = { ref: (p) => ({ once: async () => { reads.push(p); return { val: () => get(p) ?? null }; } }) };
  const firestore = { doc: () => ({
    get: async () => ({ exists: true, data: () => ({ memberIds: [S, A, B], lastActivityAt: Date.now() }) }),
    update: async () => {},
  }) };
  const supabase = { from: () => {
    const b = { select: () => b, eq: () => b, in: () => b, then: (res, rej) => Promise.resolve({ data: [], error: null }).then(res, rej) };
    return b;
  } };
  const sent = [];
  const messaging = { sendEach: async (m) => { sent.push(...m); return { responses: m.map(() => ({ success: true })) }; } };
  const cache = new Map();
  const deps = { firestore, rtdb, supabase, messaging, now: Date.now(), cache };

  assert.strictEqual(await handleGroupPush({ group_id: G, sender_id: S, gif: 'x', id: 'm1' }, deps), 'OK: 2 sent');
  const by = Object.fromEntries(sent.map((m) => [m.token, m.notification]));
  // Group pushes are English-only (owner 2026-11-29), even for a German player.
  assert.deepStrictEqual(by.tokB, { title: 'Someone • Group Chat', body: '✨ Sent a sticker' });
  assert.deepStrictEqual(by.tokA, { title: 'Someone • Group Chat', body: '✨ Sent a sticker' });
  assert.strictEqual(reads.filter((p) => p.endsWith('/lang')).length, 0, 'no language reads');

  const tokenReads = reads.filter((p) => p.endsWith('/fcmToken')).length;
  sent.length = 0;
  await handleGroupPush({ group_id: G, sender_id: S, sender_name: 'Sam', text: 'hey', id: 'm2' }, deps);
  assert.strictEqual(reads.filter((p) => p.endsWith('/fcmToken')).length, tokenReads, 'token cached');
  assert.ok(sent.every((m) => m.notification.title === 'Sam • Group Chat'));
  assert.ok(sent.every((m) => m.notification.body === 'hey'), 'chat text never translated');
});
