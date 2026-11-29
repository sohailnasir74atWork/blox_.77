/**
 * _pushTexts — the fixed wording of Blox Fruits' per-player pushes, in every
 * app language (2026-11-29). One makeT table per notification type; the
 * sender picks the player's language with langOf/langsOf (_pushLang.js).
 *
 * Rules for this file:
 *  - every key has every language in LANGS (test/pushTexts.test.js checks);
 *  - the `en` rows are the exact strings the senders used before, so a player
 *    with no saved language (older app builds) gets byte-for-byte the same push;
 *  - only fixed wording lives here. Names, message text, group names, post
 *    text and fruit/item names are passed in as {placeholders} untranslated.
 *
 * Note: the English chat previews say "pet" (copied from Adopt Me); the other
 * languages say "fruit", the word the app itself uses in those languages.
 */
const { makeT } = require('./_pushLang');

// Shared rows -------------------------------------------------------------
const SOMEONE = {
  en: 'Someone', ar: 'شخص ما', de: 'Jemand', es: 'Alguien', fil: 'Isang tao', fr: 'Quelqu’un',
  id: 'Seseorang', ja: '誰か', pt: 'Alguém', ru: 'Кто-то', vi: 'Ai đó',
};
const PHOTO = {
  en: '📷 Photo', ar: '📷 صورة', de: '📷 Foto', es: '📷 Foto', fil: '📷 Larawan', fr: '📷 Photo',
  id: '📷 Foto', ja: '📷 写真', pt: '📷 Foto', ru: '📷 Фото', vi: '📷 Ảnh',
};
const STICKER = {
  en: '✨ Sent a sticker', ar: '✨ أرسل ملصقًا', de: '✨ Hat einen Sticker gesendet', es: '✨ Envió un sticker',
  fil: '✨ Nagpadala ng sticker', fr: '✨ A envoyé un sticker', id: '✨ Mengirim stiker', ja: '✨ スタンプを送信しました',
  pt: '✨ Enviou uma figurinha', ru: '✨ Отправил(а) стикер', vi: '✨ Đã gửi một nhãn dán',
};
const NEW_MESSAGE = {
  en: 'New message', ar: 'رسالة جديدة', de: 'Neue Nachricht', es: 'Nuevo mensaje', fil: 'Bagong mensahe',
  fr: 'Nouveau message', id: 'Pesan baru', ja: '新しいメッセージ', pt: 'Nova mensagem', ru: 'Новое сообщение',
  vi: 'Tin nhắn mới',
};

// notifyPrivateMessage ----------------------------------------------------
const PRIVATE_MESSAGE = {
  titleFallback: {
    en: 'New Message', ar: 'رسالة جديدة', de: 'Neue Nachricht', es: 'Nuevo mensaje', fil: 'Bagong Mensahe',
    fr: 'Nouveau message', id: 'Pesan Baru', ja: '新しいメッセージ', pt: 'Nova mensagem', ru: 'Новое сообщение',
    vi: 'Tin nhắn mới',
  },
  photo: PHOTO,
  onePet: {
    en: '🐾 Sent a pet', ar: '🐾 أرسل فاكهة', de: '🐾 Hat eine Frucht gesendet', es: '🐾 Envió una fruta',
    fil: '🐾 Nagpadala ng fruit', fr: '🐾 A envoyé un fruit', id: '🐾 Mengirim buah', ja: '🐾 フルーツを送信しました',
    pt: '🐾 Enviou uma fruta', ru: '🐾 Отправил(а) фрукт', vi: '🐾 Đã gửi một trái',
  },
  manyPets: {
    en: '🐾 Sent {count} pets', ar: '🐾 أرسل {count} من الفواكه', de: '🐾 Hat {count} Früchte gesendet',
    es: '🐾 Envió {count} frutas', fil: '🐾 Nagpadala ng {count} fruits', fr: '🐾 A envoyé {count} fruits',
    id: '🐾 Mengirim {count} buah', ja: '🐾 フルーツを{count}個送信しました', pt: '🐾 Enviou {count} frutas',
    ru: '🐾 Отправил(а) фрукты: {count}', vi: '🐾 Đã gửi {count} trái',
  },
  sticker: STICKER,
  newMessage: NEW_MESSAGE,
};

// notifyGroupNewMessage ---------------------------------------------------
const GROUP_MESSAGE = {
  someone: SOMEONE,
  groupChat: {
    en: 'Group Chat', ar: 'دردشة جماعية', de: 'Gruppenchat', es: 'Chat grupal', fil: 'Group Chat',
    fr: 'Discussion de groupe', id: 'Obrolan Grup', ja: 'グループチャット', pt: 'Chat em grupo', ru: 'Групповой чат',
    vi: 'Trò chuyện nhóm',
  },
  photo: PHOTO,
  pets: {
    en: '🐾 Sent {count} pet(s)', ar: '🐾 أرسل {count} من الفواكه', de: '🐾 Hat {count} Frucht/Früchte gesendet',
    es: '🐾 Envió {count} fruta(s)', fil: '🐾 Nagpadala ng {count} fruit', fr: '🐾 A envoyé {count} fruit(s)',
    id: '🐾 Mengirim {count} buah', ja: '🐾 フルーツを{count}個送信しました', pt: '🐾 Enviou {count} fruta(s)',
    ru: '🐾 Отправил(а) фрукты: {count}', vi: '🐾 Đã gửi {count} trái',
  },
  sticker: STICKER,
  newMessage: NEW_MESSAGE,
};

// notifyFromTrade (trade notifier match) -----------------------------------
const TRADE_MATCH = {
  buyTitle: {
    en: 'Items Available to Buy!', ar: 'عناصر متاحة للشراء!', de: 'Items zum Kaufen verfügbar!',
    es: '¡Ítems disponibles para comprar!', fil: 'May items na pwedeng bilhin!', fr: 'Objets disponibles à l’achat !',
    id: 'Item tersedia untuk dibeli!', ja: '購入できるアイテムがあります！', pt: 'Itens disponíveis para comprar!',
    ru: 'Предметы доступны для покупки!', vi: 'Có vật phẩm để mua!',
  },
  sellTitle: {
    en: 'Someone Needs Your Items!', ar: 'أحدهم يحتاج عناصرك!', de: 'Jemand braucht deine Items!',
    es: '¡Alguien necesita tus ítems!', fil: 'May nangangailangan ng items mo!', fr: 'Quelqu’un a besoin de vos objets !',
    id: 'Seseorang butuh item kamu!', ja: 'あなたのアイテムを探している人がいます！', pt: 'Alguém precisa dos seus itens!',
    ru: 'Кому-то нужны твои предметы!', vi: 'Có người cần vật phẩm của bạn!',
  },
  buyBody: {
    en: '🔥 Wow! {items} matched and available for buy now! Check trades.',
    ar: '🔥 رائع! تطابق: {items}، متاح للشراء الآن! تفقّد التداولات.',
    de: '🔥 Wow! Treffer: {items} – jetzt zum Kaufen verfügbar! Schau bei den Trades vorbei.',
    es: '🔥 ¡Wow! Coincidencia: {items}, disponible para comprar ahora. ¡Revisa los intercambios!',
    fil: '🔥 Wow! May match: {items}, pwede nang bilhin ngayon! Tingnan ang trades.',
    fr: '🔥 Waouh ! Correspondance : {items}, disponible à l’achat maintenant ! Consultez les échanges.',
    id: '🔥 Wow! Cocok: {items}, tersedia untuk dibeli sekarang! Cek trade.',
    ja: '🔥 マッチしました！{items} が今すぐ購入できます。トレードをチェック！',
    pt: '🔥 Uau! Combinação: {items}, disponível para comprar agora! Confira as trocas.',
    ru: '🔥 Вау! Совпадение: {items} — уже можно купить! Загляни в трейды.',
    vi: '🔥 Wow! Khớp: {items}, có thể mua ngay! Xem giao dịch nhé.',
  },
  sellBody: {
    en: '🔥 Wow! {items} matched and available for sell now! Check trades.',
    ar: '🔥 رائع! تطابق: {items}، يمكنك بيعه الآن! تفقّد التداولات.',
    de: '🔥 Wow! Treffer: {items} – jetzt zum Verkaufen gefragt! Schau bei den Trades vorbei.',
    es: '🔥 ¡Wow! Coincidencia: {items}, puedes venderlo ahora. ¡Revisa los intercambios!',
    fil: '🔥 Wow! May match: {items}, pwede mo nang ibenta ngayon! Tingnan ang trades.',
    fr: '🔥 Waouh ! Correspondance : {items}, vous pouvez le vendre maintenant ! Consultez les échanges.',
    id: '🔥 Wow! Cocok: {items}, bisa kamu jual sekarang! Cek trade.',
    ja: '🔥 マッチしました！{items} を今すぐ売れます。トレードをチェック！',
    pt: '🔥 Uau! Combinação: {items}, você pode vender agora! Confira as trocas.',
    ru: '🔥 Вау! Совпадение: {items} — можно продать прямо сейчас! Загляни в трейды.',
    vi: '🔥 Wow! Khớp: {items}, bạn có thể bán ngay! Xem giao dịch nhé.',
  },
};

// notifyTradeAccept (trade accepted / trade ping) -----------------------------
const TRADE_ACCEPT = {
  acceptedTitle: {
    en: '🤝 Trade Accepted!', ar: '🤝 تم قبول التداول!', de: '🤝 Trade angenommen!', es: '🤝 ¡Intercambio aceptado!',
    fil: '🤝 Tinanggap ang trade!', fr: '🤝 Échange accepté !', id: '🤝 Trade diterima!', ja: '🤝 トレードが承認されました！',
    pt: '🤝 Troca aceita!', ru: '🤝 Трейд принят!', vi: '🤝 Giao dịch đã được chấp nhận!',
  },
  pingTitle: {
    en: '📢 Trade Ping!', ar: '📢 تنبيه تداول!', de: '📢 Trade-Anfrage!', es: '📢 ¡Aviso de intercambio!',
    fil: '📢 Trade Ping!', fr: '📢 Demande d’échange !', id: '📢 Ping trade!', ja: '📢 トレードの呼びかけ！',
    pt: '📢 Chamado para troca!', ru: '📢 Запрос на трейд!', vi: '📢 Lời mời giao dịch!',
  },
  acceptedBody: {
    en: '{name} accepted your trade!', ar: 'قبل {name} تداولك!', de: '{name} hat deinen Trade angenommen!',
    es: '¡{name} aceptó tu intercambio!', fil: 'Tinanggap ni {name} ang trade mo!', fr: '{name} a accepté votre échange !',
    id: '{name} menerima trade kamu!', ja: '{name} があなたのトレードを承認しました！', pt: '{name} aceitou sua troca!',
    ru: '{name} принял(а) твой трейд!', vi: '{name} đã chấp nhận giao dịch của bạn!',
  },
  // Also the start of the client-composed ping body (Code/Trades/tradeHelpers.js
  // pingTrader): `${myName} wants to trade with you! ${tradeSummary}`.
  pingBody: {
    en: '{name} wants to trade with you!', ar: '{name} يريد التداول معك!', de: '{name} möchte mit dir traden!',
    es: '¡{name} quiere intercambiar contigo!', fil: 'Gusto ni {name} na makipag-trade sa iyo!',
    fr: '{name} veut échanger avec vous !', id: '{name} ingin trade dengan kamu!',
    ja: '{name} があなたとトレードしたがっています！', pt: '{name} quer trocar com você!',
    ru: '{name} хочет поторговать с тобой!', vi: '{name} muốn giao dịch với bạn!',
  },
  someone: SOMEONE,
};

// notifyPostComment -----------------------------------------------------------
const POST_COMMENT = {
  creatorTitle: {
    en: 'New Comment on Your Post', ar: 'تعليق جديد على منشورك', de: 'Neuer Kommentar zu deinem Beitrag',
    es: 'Nuevo comentario en tu publicación', fil: 'Bagong comment sa post mo', fr: 'Nouveau commentaire sur votre publication',
    id: 'Komentar baru di postinganmu', ja: 'あなたの投稿に新しいコメント', pt: 'Novo comentário na sua publicação',
    ru: 'Новый комментарий к твоему посту', vi: 'Bình luận mới trên bài đăng của bạn',
  },
  otherTitle: {
    en: 'New Comment on Post', ar: 'تعليق جديد على منشور', de: 'Neuer Kommentar zu einem Beitrag',
    es: 'Nuevo comentario en una publicación', fil: 'Bagong comment sa post', fr: 'Nouveau commentaire sur une publication',
    id: 'Komentar baru di postingan', ja: '投稿に新しいコメント', pt: 'Novo comentário em uma publicação',
    ru: 'Новый комментарий к посту', vi: 'Bình luận mới trên bài đăng',
  },
  creatorBody: {
    en: '{name} commented on your post: "{post}"', ar: 'علّق {name} على منشورك: "{post}"',
    de: '{name} hat deinen Beitrag kommentiert: „{post}“', es: '{name} comentó tu publicación: "{post}"',
    fil: 'Nag-comment si {name} sa post mo: "{post}"', fr: '{name} a commenté votre publication : « {post} »',
    id: '{name} mengomentari postinganmu: "{post}"', ja: '{name} があなたの投稿にコメントしました：「{post}」',
    pt: '{name} comentou na sua publicação: "{post}"', ru: '{name} прокомментировал(а) твой пост: «{post}»',
    vi: '{name} đã bình luận bài đăng của bạn: "{post}"',
  },
  otherBody: {
    en: '{name} also commented on "{post}"', ar: 'علّق {name} أيضًا على "{post}"', de: '{name} hat auch „{post}“ kommentiert',
    es: '{name} también comentó en "{post}"', fil: 'Nag-comment din si {name} sa "{post}"', fr: '{name} a aussi commenté « {post} »',
    id: '{name} juga mengomentari "{post}"', ja: '{name} も「{post}」にコメントしました', pt: '{name} também comentou em "{post}"',
    ru: '{name} тоже прокомментировал(а) «{post}»', vi: '{name} cũng đã bình luận về "{post}"',
  },
  // Stands in for the post text when the post has no description.
  aPost: {
    en: 'a post', ar: 'منشور', de: 'ein Beitrag', es: 'una publicación', fil: 'isang post', fr: 'une publication',
    id: 'sebuah postingan', ja: '投稿', pt: 'uma publicação', ru: 'пост', vi: 'một bài đăng',
  },
  someone: SOMEONE,
};

// notifyBirthdays ---------------------------------------------------------------
const BIRTHDAY = {
  title: {
    en: 'Happy birthday! 🎂', ar: 'عيد ميلاد سعيد! 🎂', de: 'Alles Gute zum Geburtstag! 🎂', es: '¡Feliz cumpleaños! 🎂',
    fil: 'Maligayang kaarawan! 🎂', fr: 'Joyeux anniversaire ! 🎂', id: 'Selamat ulang tahun! 🎂',
    ja: 'お誕生日おめでとう！🎂', pt: 'Feliz aniversário! 🎂', ru: 'С днём рождения! 🎂', vi: 'Chúc mừng sinh nhật! 🎂',
  },
  body: {
    en: 'Your birthday gift is waiting: 15 ⭐ stars. Open the app to claim it today!',
    ar: 'هديّة عيد ميلادك بانتظارك: 15 ⭐ نجمة. افتح التطبيق واستلمها اليوم!',
    de: 'Dein Geburtstagsgeschenk wartet: 15 ⭐ Sterne. Öffne die App und hol es dir noch heute!',
    es: 'Tu regalo de cumpleaños te espera: 15 ⭐ estrellas. ¡Abre la app y reclámalo hoy!',
    fil: 'Naghihintay ang birthday gift mo: 15 ⭐ stars. Buksan ang app at i-claim ito ngayon!',
    fr: 'Votre cadeau d’anniversaire vous attend : 15 ⭐ étoiles. Ouvrez l’app pour le récupérer aujourd’hui !',
    id: 'Hadiah ulang tahunmu menunggu: 15 ⭐ bintang. Buka aplikasinya dan klaim hari ini!',
    ja: '誕生日プレゼントが届いています：15 ⭐ スター。今日中にアプリを開いて受け取ろう！',
    pt: 'Seu presente de aniversário está esperando: 15 ⭐ estrelas. Abra o app e resgate hoje!',
    ru: 'Тебя ждёт подарок на день рождения: 15 ⭐ звёзд. Открой приложение и забери его сегодня!',
    vi: 'Quà sinh nhật đang chờ bạn: 15 ⭐ sao. Mở ứng dụng để nhận ngay hôm nay!',
  },
};

// notifyBirthdayWishes ------------------------------------------------------------
const BIRTHDAY_WISH = {
  firstTitle: {
    en: '🎂 {name} wished you a happy birthday!', ar: '🎂 تمنّى لك {name} عيد ميلاد سعيدًا!',
    de: '🎂 {name} hat dir alles Gute zum Geburtstag gewünscht!', es: '🎂 ¡{name} te deseó feliz cumpleaños!',
    fil: '🎂 Binati ka ni {name} ng happy birthday!', fr: '🎂 {name} vous a souhaité un joyeux anniversaire !',
    id: '🎂 {name} mengucapkan selamat ulang tahun untukmu!', ja: '🎂 {name} から誕生日のお祝いが届きました！',
    pt: '🎂 {name} te desejou feliz aniversário!', ru: '🎂 {name} поздравил(а) тебя с днём рождения!',
    vi: '🎂 {name} đã chúc mừng sinh nhật bạn!',
  },
  firstBody: {
    en: 'Tap to see your birthday wishes.', ar: 'اضغط لرؤية تهاني عيد ميلادك.', de: 'Tippe, um deine Geburtstagswünsche zu sehen.',
    es: 'Toca para ver tus felicitaciones.', fil: 'I-tap para makita ang mga birthday wish mo.',
    fr: 'Touchez pour voir vos vœux d’anniversaire.', id: 'Ketuk untuk melihat ucapan ulang tahunmu.',
    ja: 'タップしてお祝いメッセージを見よう。', pt: 'Toque para ver suas mensagens de aniversário.',
    ru: 'Нажми, чтобы посмотреть поздравления.', vi: 'Chạm để xem lời chúc sinh nhật của bạn.',
  },
  summaryTitle: {
    en: '🎉 You got {count} birthday wishes!', ar: '🎉 تلقّيت {count} من تهاني عيد الميلاد!',
    de: '🎉 Du hast {count} Geburtstagswünsche bekommen!', es: '🎉 ¡Recibiste {count} felicitaciones de cumpleaños!',
    fil: '🎉 Nakatanggap ka ng {count} birthday wishes!', fr: '🎉 Vous avez reçu {count} vœux d’anniversaire !',
    id: '🎉 Kamu dapat {count} ucapan ulang tahun!', ja: '🎉 誕生日のお祝いが{count}件届きました！',
    pt: '🎉 Você recebeu {count} mensagens de aniversário!', ru: '🎉 Поздравлений с днём рождения: {count}!',
    vi: '🎉 Bạn nhận được {count} lời chúc sinh nhật!',
  },
  summaryBody: {
    en: 'See who celebrated you today.', ar: 'شاهد من احتفل بك اليوم.', de: 'Sieh nach, wer heute an dich gedacht hat.',
    es: 'Mira quién te felicitó hoy.', fil: 'Tingnan kung sino ang bumati sa iyo ngayon.',
    fr: 'Découvrez qui vous a fêté aujourd’hui.', id: 'Lihat siapa saja yang merayakanmu hari ini.',
    ja: '今日お祝いしてくれた人を見てみよう。', pt: 'Veja quem comemorou com você hoje.',
    ru: 'Посмотри, кто поздравил тебя сегодня.', vi: 'Xem ai đã chúc mừng bạn hôm nay.',
  },
  thanksManyTitle: {
    en: '💖 {name} and {others} others thanked you for your birthday wishes!',
    ar: '💖 شكرك {name} و{others} آخرون على تهانيك بعيد الميلاد!',
    de: '💖 {name} und {others} weitere haben sich für deine Geburtstagswünsche bedankt!',
    es: '💖 ¡{name} y {others} más te agradecieron tus felicitaciones!',
    fil: '💖 Nagpasalamat sina {name} at {others} iba pa sa birthday wishes mo!',
    fr: '💖 {name} et {others} autres vous ont remercié pour vos vœux d’anniversaire !',
    id: '💖 {name} dan {others} lainnya berterima kasih atas ucapan ulang tahunmu!',
    ja: '💖 {name} ほか{others}人から、誕生日のお祝いへのお礼が届きました！',
    pt: '💖 {name} e mais {others} agradeceram suas mensagens de aniversário!',
    ru: '💖 {name} и ещё {others} поблагодарили тебя за поздравления!',
    vi: '💖 {name} và {others} người khác đã cảm ơn lời chúc sinh nhật của bạn!',
  },
  thanksOneTitle: {
    en: '💖 {name} thanked you for the birthday wish!', ar: '💖 شكرك {name} على تهنئة عيد الميلاد!',
    de: '💖 {name} hat sich für deinen Geburtstagswunsch bedankt!', es: '💖 ¡{name} te agradeció la felicitación!',
    fil: '💖 Nagpasalamat si {name} sa birthday wish mo!', fr: '💖 {name} vous a remercié pour vos vœux d’anniversaire !',
    id: '💖 {name} berterima kasih atas ucapan ulang tahunmu!', ja: '💖 {name} から誕生日のお祝いへのお礼が届きました！',
    pt: '💖 {name} agradeceu sua mensagem de aniversário!', ru: '💖 {name} поблагодарил(а) тебя за поздравление!',
    vi: '💖 {name} đã cảm ơn lời chúc sinh nhật của bạn!',
  },
  thanksBody: {
    en: 'Your wish made their day.', ar: 'تهنئتك أسعدت يومهم.', de: 'Dein Wunsch hat ihren Tag verschönert.',
    es: 'Tu felicitación les alegró el día.', fil: 'Napasaya ng wish mo ang araw nila.',
    fr: 'Vos vœux ont illuminé leur journée.', id: 'Ucapanmu bikin hari mereka menyenangkan.',
    ja: 'あなたのお祝いが相手の一日を明るくしました。', pt: 'Sua mensagem alegrou o dia deles.',
    ru: 'Твоё поздравление подняло им настроение.', vi: 'Lời chúc của bạn đã làm họ vui cả ngày.',
  },
  someone: SOMEONE,
};

const TABLES = {
  PRIVATE_MESSAGE, GROUP_MESSAGE, TRADE_MATCH, TRADE_ACCEPT, POST_COMMENT, BIRTHDAY, BIRTHDAY_WISH,
};

module.exports = {
  TABLES,
  privateMessageT: makeT(PRIVATE_MESSAGE),
  groupMessageT: makeT(GROUP_MESSAGE),
  tradeMatchT: makeT(TRADE_MATCH),
  tradeAcceptT: makeT(TRADE_ACCEPT),
  postCommentT: makeT(POST_COMMENT),
  birthdayT: makeT(BIRTHDAY),
  birthdayWishT: makeT(BIRTHDAY_WISH),
};
