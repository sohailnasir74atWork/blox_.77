// Item search for every picker in the app. The matching itself lives in
// searchCore.js (shared with the website and the alias pipeline); this file
// adds the lists: small built-in Russian and Japanese lists that work offline,
// plus the remote lists from the CDN (searchRemote.js) for the phone's languages.
// Canonical names, ids and trading values never change: aliases only decide
// which items a search shows.
import {useEffect, useState} from 'react';
import * as core from './searchCore';
import {getSearchConfig, initSearchRemote, subscribeSearchConfig, subscribeSearchLists} from './searchRemote';

// Built-in Russian aliases, kept as the offline fallback.
// Whole English names / words -> Russian. Remote lists add to these.
const builtinRu = {
  'frost dragon': ['ледяной дракон', 'морозный дракон', 'фрост дракон'],
  'shadow dragon': ['теневой дракон', 'шадоу дракон'],
  'bat dragon': ['дракон летучая мышь', 'бэт дракон'],
  'ancient dragon': ['древний дракон'],
  'arctic reindeer': ['арктический олень'],
  'snow owl': ['снежная сова'],
  'safari egg': ['яйцо сафари'],
  'jungle egg': ['яйцо джунглей'],
  'royal egg': ['королевское яйцо'],
  'cracked egg': ['треснувшее яйцо'],
  'pet egg': ['яйцо питомца'],
  'icewing': ['ледяное крыло', 'айсвинг'],
  'chroma': ['хрома'],
  'harvester': ['харвестер', 'жнец'],
  'candy': ['конфета', 'кэнди'],
  'sugar': ['сахар', 'шугар'],
  'luger': ['люгер'],
  'icebreaker': ['ледокол', 'айсбрейкер'],
  'elderwood': ['элдервуд'],
  'lightbringer': ['лайтбрингер'],
  'darkbringer': ['даркбрингер'],
  'godly': ['годли'],
  'dragon': ['дракон'], 'unicorn': ['единорог'], 'owl': ['сова'],
  'parrot': ['попугай'], 'giraffe': ['жираф'], 'turtle': ['черепаха'],
  'kangaroo': ['кенгуру'], 'cow': ['корова'], 'dog': ['собака'],
  'cat': ['кот', 'кошка'], 'shark': ['акула'], 'egg': ['яйцо', 'яйца'],
  'phoenix': ['феникс'], 'buddha': ['будда'], 'dough': ['тесто', 'доу'],
  'venom': ['яд', 'веном', 'вэном'], 'leopard': ['леопард'], 'kitsune': ['кицунэ', 'китсуне'],
  'yeti': ['йети'], 'gas': ['газ'], 'light': ['свет'], 'dark': ['тьма'],
  'ice': ['лёд', 'лед'], 'flame': ['пламя'], 'magma': ['магма'],
  'portal': ['портал'], 'rumble': ['грохот'], 'spirit': ['дух'],
};

// Built-in Japanese: katakana names players type (plus a few kanji and pre-rename names).
const jaAliases = {
  'west dragon': ['ウエストドラゴン', 'ウェストドラゴン', '西ドラゴン'],
  'east dragon': ['イーストドラゴン', '東ドラゴン'],
  'dragon': ['ドラゴン', '竜', '龍'], 'kitsune': ['キツネ', '狐'], 'control': ['コントロール'],
  'magnet': ['マグネット', '磁石'], 'yeti': ['イエティ'], 'gas': ['ガス'],
  'tiger': ['タイガー', 'トラ', '虎', 'レオパード', 'ヒョウ'], 'lightning': ['ライトニング', '雷', 'ランブル', 'ゴロゴロ'],
  'venom': ['ヴェノム', 'ベノム'], 'dough': ['ドウ', 'モチ'], 'pain': ['ペイン'], 't-rex': ['ティーレックス', 'ティラノ'],
  'gravity': ['グラビティ', '重力'], 'mammoth': ['マンモス'], 'spirit': ['スピリット'], 'shadow': ['シャドウ', 'シャドー', '影'],
  'portal': ['ポータル'], 'buddha': ['ブッダ', '大仏'], 'blizzard': ['ブリザード'], 'creation': ['クリエイション', 'バリア'],
  'phoenix': ['フェニックス', '不死鳥'], 'sound': ['サウンド'], 'spider': ['スパイダー'], 'love': ['ラブ'],
  'magma': ['マグマ'], 'quake': ['クエイク', 'グラグラ'], 'diamond': ['ダイヤモンド', 'ダイヤ'], 'light': ['ライト', '光'],
  'ghost': ['ゴースト'], 'eagle': ['イーグル', 'ファルコン'], 'rubber': ['ラバー', 'ゴム'], 'ice': ['アイス', '氷'],
  'sand': ['サンド', '砂'], 'dark': ['ダーク', '闇'], 'flame': ['フレイム', '炎'], 'spike': ['スパイク'],
  'smoke': ['スモーク', '煙'], 'bomb': ['ボム', '爆弾'], 'spring': ['スプリング', 'バネ'], 'blade': ['ブレード', 'チョップ'],
  'spin': ['スピン'], 'rocket': ['ロケット'], 'permanent': ['パーマネント', '永久'],
};
// Split into whole-name aliases and single-word aliases for the core format.
const toList = (lang, map) => {
  const n = {};
  const w = {};
  for (const [english, translations] of Object.entries(map)) {
    (english.includes(' ') ? n : w)[english] = translations;
  }
  return {lang, n, w};
};
const BUILTIN = [toList('ru-builtin', builtinRu), toList('ja-builtin', jaAliases)];

let remoteLists = [];
const apply = () => core.setAliasLists([...BUILTIN, ...remoteLists]);
apply();
subscribeSearchLists(lists => {
  remoteLists = lists;
  apply();
});
// Typo-matching numbers come from the CDN config too (config.tune).
core.setTuning(getSearchConfig()?.tune);
subscribeSearchConfig(cfg => core.setTuning(cfg?.tune));
// Not under jest: tests must not reach the CDN.
if (!(typeof process !== 'undefined' && process.env && process.env.JEST_WORKER_ID)) initSearchRemote();

// Hiragana is folded to katakana and full-width letters to ASCII by the core.
// Half-width katakana ("ｱｲｽ", older Japanese keyboards) is not, so only a
// query that has it goes through NFKC (once per keystroke, names never).
const prep = query => {
  const s = String(query == null ? '' : query);
  return /[\uff61-\uff9f]/.test(s) ? s.normalize('NFKC') : s;
};
export const matchesItemName = (name, query, acronym = false) => core.matchesItemName(name, prep(query), acronym);
// Item pickers: also match word initials ("tr" -> T-Rex).
export const isMatch = (name, query) => core.matchesItemName(name, prep(query), true);
export const matchHow = (name, query, acronym = false) => core.matchHow(name, prep(query), {acronym});
export const suggestNames = (query, names, opts) => core.suggestNames(prep(query), names, opts);
export const resolveAlias = (query, names) => core.resolveAlias(prep(query), names);
export const safeTerm = core.safeTerm;
export const getAliasVersion = core.getAliasVersion;

// Re-render a filtered list once remote alias lists arrive (or change).
// Returns a number to put in a useMemo dependency list.
export function useAliasVersion() {
  const [v, setV] = useState(core.getAliasVersion());
  useEffect(() => subscribeSearchLists(() => setV(core.getAliasVersion())), []);
  return v;
}

// Auto-correct: when nothing matches and one item word is clearly meant
// ("lighting" -> Lightning), search with that instead. Returns {q, from, to};
// `to` is null when the query is kept. Off when config fuzzy.auto is false.
export function correctQuery(query, names) {
  const cfg = getSearchConfig() || {};
  const on = cfg.fuzzy?.enabled !== false && cfg.fuzzy?.auto !== false;
  try {
    const r = core.correctQuery(prep(query), names, {enabled: on});
    return r.to ? r : {q: String(query || ''), from: String(query || ''), to: null};
  } catch (_) {
    const q = String(query || '');
    return {q, from: q, to: null};
  }
}

// Calculator: when the selected tab has nothing for the search, show matches
// from every tab (config tabs.fallback, default on).
export const tabFallbackOn = () => getSearchConfig()?.tabs?.fallback !== false;

// Re-render when the CDN config changes (auto-correct / tuning switches).
export function useSearchConfigVersion() {
  const [v, setV] = useState(0);
  useEffect(() => subscribeSearchConfig(() => setV(x => x + 1)), []);
  return v;
}
