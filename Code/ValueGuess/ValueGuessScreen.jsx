/**
 * ValueGuessScreen — Value Guess, the daily mystery fruit (2026-11-27).
 * Rules and scoring: ./valueGuessLogic.js.
 *
 * - Same mystery for everyone each UTC day; 6 tries (Pro: 7), picked from a
 *   searchable list of the catalogue's fruits.
 * - Streak 🔥 in MMKV ('value-guess'); every 7th day adds a chest. A streak
 *   that missed exactly yesterday can be saved once with a video.
 * - Stars + XP when signed in, the same way the other mini games pay
 *   (users/{uid}/dailyStars starBalance + totalStarsEarned, addXP), once a day.
 * - Ads only at natural points: rewarded on tap (+2 tries, 2× stars, save
 *   streak); one interstitial on the result card when the player comes back
 *   to it later the same day (never during play or on the first play). Pro:
 *   no ads, 1 extra try.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, ScrollView, Modal, TextInput, FlatList, Image, Share, ActivityIndicator,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { ref, update, increment } from '@react-native-firebase/database';
import { useGlobalState } from '../GlobelStats';
import { useLocalState } from '../LocalGlobelStats';
import { useThemeColors } from '../Helper/themeColors';
import useIsAdFree from '../Ads/useIsAdFree';
import RewardedAdManager from '../Ads/RewardedAdManager';
import InterstitialAdManager from '../Ads/IntAd';
import { trackGrowthEvent } from '../Helper/growthAnalytics';
import { matchesItemName, useAliasVersion } from '../Helper/itemSearch';
import { bloxOfferImageUrl, bloxFormatValue } from '../Helper/counterOfferBlox';
import { addXP } from '../Engagement/xpUtils';
import { requestCalc, CALC_REQUEST } from '../Homescreen/calcRequests';
import SignInDrawer from '../Firebase/SigninDrawer';
import {
  MAX_TRIES, PRO_EXTRA_TRIES, AD_EXTRA_TRIES, fruitPool, pickMystery, dayKey, puzzleNumber,
  compareGuess, shareText, nextStreak, canSaveStreak, saveStreak, starsFor,
} from './valueGuessLogic';

let storage;
try {
  const { createMMKV } = require('react-native-mmkv');
  storage = createMMKV({ id: 'value-guess' });
} catch (e) {
  const mem = new Map();
  storage = { getString: (k) => mem.get(k), set: (k, v) => mem.set(k, v) };
}
const readJSON = (key, fallback) => {
  try { const raw = storage.getString(key); return raw ? JSON.parse(raw) : fallback; } catch (e) { return fallback; }
};
const writeJSON = (key, v) => { try { storage.set(key, JSON.stringify(v)); } catch (e) { /* storage full / unavailable */ } };

const COLORS = { ok: '#1F9D62', near: '#E8A317', no: '#5B6476' };
const ARROW = { up: ' ↑', down: ' ↓' };

const ValueGuessScreen = () => {
  const { t } = useTranslation();
  const nav = useNavigation();
  const insets = useSafeAreaInsets();
  const c = useThemeColors();
  const { user, appdatabase } = useGlobalState();
  const { localState } = useLocalState();
  const adFree = useIsAdFree();

  const today = dayKey();
  const number = puzzleNumber(today);
  const pool = useMemo(() => {
    try {
      const raw = localState?.data;
      return fruitPool(typeof raw === 'string' ? JSON.parse(raw) : raw);
    } catch (e) { return []; }
  }, [localState?.data]);
  const answer = useMemo(() => pickMystery(pool, today), [pool, today]);
  const byName = useMemo(() => new Map(pool.map((f) => [f.name, f])), [pool]);

  const [game, setGame] = useState(() => {
    const g = readJSON('game', null);
    return g && g.day === today ? g : { day: today, guesses: [], extraTries: 0, done: false, won: false, rewarded: 0, doubled: false, opens: 0, interstitialShown: false };
  });
  const [streak, setStreak] = useState(() => readJSON('streak', { lastDay: null, count: 0, best: 0 }));
  const [picker, setPicker] = useState(false);
  const [query, setQuery] = useState('');
  const [adBusy, setAdBusy] = useState(false);
  const [note, setNote] = useState('');
  const [signin, setSignin] = useState(false);
  const opened = useRef(false);

  const maxTries = MAX_TRIES + (adFree ? PRO_EXTRA_TRIES : 0) + game.extraTries;
  const rows = useMemo(() => (answer ? game.guesses.map((n) => byName.get(n)).filter(Boolean).map((g) => ({ g, r: compareGuess(g, answer) })) : []), [game.guesses, byName, answer]);

  const save = useCallback((next) => { setGame(next); writeJSON('game', next); }, []);

  // Count today's opens; a finished result seen again later today may carry one interstitial.
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    trackGrowthEvent('value_guess_open', { puzzle: number, done: game.done ? 1 : 0 });
    const next = { ...game, opens: (game.opens || 0) + 1 };
    save(next);
    if (next.done && next.opens >= 2 && !next.interstitialShown && !adFree) {
      save({ ...next, interstitialShown: true });
      InterstitialAdManager.showAd(() => {}, undefined, 'value_guess_result');
    }
    try { RewardedAdManager.prepare(); } catch (e) { /* ads not ready */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const payStars = useCallback(async (stars, xp) => {
    if (!user?.id || !appdatabase || stars <= 0) return;
    try {
      await update(ref(appdatabase, `users/${user.id}/dailyStars`), { starBalance: increment(stars), totalStarsEarned: increment(stars) });
      if (xp) addXP(appdatabase, user.id, xp, 'VALUE_GUESS');
    } catch (e) { /* offline: the stars stay unpaid, the game still counts */ }
  }, [user?.id, appdatabase]);

  const finish = useCallback((guesses, won) => {
    const s = nextStreak(streak, today);
    setStreak(s); writeJSON('streak', s);
    const prize = starsFor({ won, tries: guesses.length, streakCount: s.count });
    const next = { ...game, guesses, done: true, won, rewarded: user?.id ? prize.total : 0 };
    save(next);
    if (user?.id) payStars(prize.total, won ? 20 : 5);
    trackGrowthEvent('value_guess_finish', { won: won ? 1 : 0, tries: guesses.length, streak: s.count });
  }, [streak, today, game, user?.id, payStars, save]);

  const guess = useCallback((name) => {
    setPicker(false); setQuery('');
    if (!answer || game.done || game.guesses.includes(name)) return;
    const guesses = [...game.guesses, name];
    trackGrowthEvent('value_guess_guess', { n: guesses.length });
    const won = name === answer.name;
    if (won || guesses.length >= maxTries) finish(guesses, won);
    else save({ ...game, guesses });
  }, [answer, game, maxTries, finish, save]);

  const watch = useCallback((kind, onReward) => {
    if (adBusy) return;
    setAdBusy(true);
    trackGrowthEvent('value_guess_ad', { kind });
    const done = () => setAdBusy(false);
    RewardedAdManager.showWithCallback(
      () => { done(); onReward(); },
      () => { done(); setNote(t('value_guess.ad_skipped')); },
      () => { done(); onReward(); }, // no video available: give it anyway
      `value_guess_${kind}`,
    );
  }, [adBusy, t]);

  const addTries = () => watch('tries', () => save({ ...game, extraTries: game.extraTries + AD_EXTRA_TRIES }));
  const doubleStars = () => {
    if (!user?.id) { setSignin(true); return; }
    watch('double', () => {
      payStars(game.rewarded, 0);
      save({ ...game, doubled: true });
      setNote(t('value_guess.doubled', { n: game.rewarded }));
    });
  };
  const rescueStreak = () => watch('streak', () => {
    const s = saveStreak(streak, today);
    setStreak(s); writeJSON('streak', s);
    setNote(t('value_guess.streak_saved'));
  });

  const share = async () => {
    trackGrowthEvent('value_guess_share', { won: game.won ? 1 : 0 });
    try { await Share.share({ message: shareText({ number, rows: rows.map((x) => x.r), won: game.won, maxTries }) }); } catch (e) { /* dismissed */ }
  };

  const seeValues = () => { requestCalc(CALC_REQUEST.VALUES); nav.navigate('Home', { screen: 'Calculator' }); };

  const aliasVersion = useAliasVersion();
  const options = useMemo(
    () => pool.filter((f) => !game.guesses.includes(f.name) && matchesItemName(f.name, query)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- aliasVersion: re-filter when alias lists arrive
    [aliasVersion, pool, game.guesses, query],
  );
  const triesLeft = maxTries - game.guesses.length;
  const streakNow = streak.lastDay === today || streak.lastDay === dayKey(Date.now() - 864e5) ? streak.count : 0;
  const offerSave = !game.done && canSaveStreak(streak, today);
  const hoursLeft = Math.max(1, Math.ceil((Date.parse(`${today}T00:00:00Z`) + 864e5 - Date.now()) / 36e5));

  const cell = (text, st) => (
    <View style={[s.cell, { backgroundColor: COLORS[st.state] }]}>
      <Text style={s.cellText} numberOfLines={1}>{text}{st.dir ? ARROW[st.dir] : ''}</Text>
    </View>
  );

  return (
    <View style={[s.flex, { backgroundColor: c.bg, paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => nav.goBack()} hitSlop={10} accessibilityLabel={t('value_guess.back')}>
          <Icon name="arrow-back" size={24} color={c.text} />
        </TouchableOpacity>
        <Text style={[s.title, { color: c.text }]} numberOfLines={1}>{t('value_guess.label')} #{number}</Text>
        <Text style={s.flame}>🔥 {streakNow}</Text>
      </View>

      {!answer ? (
        <View style={s.center}><ActivityIndicator color="#7C3AED" /><Text style={[s.muted, { color: c.textSecondary }]}>{t('value_guess.no_data')}</Text></View>
      ) : (
        <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 24 }]}>
          <Text style={[s.muted, { color: c.textSecondary }]}>{t('value_guess.how')}</Text>

          {offerSave && (
            <View style={[s.card, { backgroundColor: c.bgAlt }]}>
              <Text style={[s.cardTitle, { color: c.text }]}>{t('value_guess.save_title', { n: streak.count })}</Text>
              <Text style={[s.muted, { color: c.textSecondary }]}>{t('value_guess.save_body')}</Text>
              {adFree
                ? <TouchableOpacity style={s.btn} onPress={() => { const sv = saveStreak(streak, today); setStreak(sv); writeJSON('streak', sv); }}><Text style={s.btnText}>{t('value_guess.save_free')}</Text></TouchableOpacity>
                : <TouchableOpacity style={s.btn} onPress={rescueStreak} disabled={adBusy}><Text style={s.btnText}>▶ {t('value_guess.save_btn')}</Text></TouchableOpacity>}
            </View>
          )}

          <View style={s.gridHead}>
            {['col_fruit', 'col_rarity', 'col_type', 'col_value', 'col_demand'].map((k, i) => (
              <Text key={k} style={[s.headText, i === 0 && s.nameCol, { color: c.textSecondary }]} numberOfLines={1}>{t(`value_guess.${k}`)}</Text>
            ))}
          </View>
          {rows.map(({ g, r }) => (
            <View key={g.name} style={s.row}>
              <View style={[s.nameCell, s.nameCol, { backgroundColor: c.bgAlt, borderColor: r.correct ? COLORS.ok : c.border }]}>
                <Image source={{ uri: bloxOfferImageUrl(g) }} style={s.icon} resizeMethod="resize" />
                <Text style={[s.nameText, { color: c.text }]} numberOfLines={1}>{g.name}</Text>
              </View>
              {cell(g.rarity, r.rarity)}
              {cell(g.type, r.type)}
              {cell(bloxFormatValue(g.value), r.value)}
              {cell(g.demand == null ? '–' : `${g.demand}/10`, r.demand)}
            </View>
          ))}

          {!game.done && (
            <>
              <Text style={[s.muted, { color: c.textSecondary }]}>{t('value_guess.tries_left', { n: triesLeft })}</Text>
              <TouchableOpacity style={s.btn} onPress={() => setPicker(true)}>
                <Text style={s.btnText}>{t('value_guess.pick')}</Text>
              </TouchableOpacity>
              {triesLeft <= 1 && game.extraTries === 0 && !adFree && (
                <TouchableOpacity style={[s.btn, s.btnSoft, { backgroundColor: c.bgAlt }]} onPress={addTries} disabled={adBusy}>
                  <Text style={[s.btnText, { color: c.text }]}>▶ {t('value_guess.extra', { n: AD_EXTRA_TRIES })}</Text>
                </TouchableOpacity>
              )}
            </>
          )}

          {game.done && (
            <View style={[s.card, { backgroundColor: c.bgAlt }]}>
              <View style={s.answerRow}>
                <Image source={{ uri: bloxOfferImageUrl(answer) }} style={s.bigIcon} resizeMethod="resize" />
                <View style={s.flex}>
                  <Text style={[s.cardTitle, { color: c.text }]}>
                    {game.won ? t('value_guess.solved', { n: game.guesses.length }) : t('value_guess.missed', { name: answer.name })}
                  </Text>
                  <Text style={[s.muted, { color: c.textSecondary }]}>{answer.name} · {bloxFormatValue(answer.value)}</Text>
                </View>
              </View>
              <Text style={s.emoji}>{rows.map((x) => (x.r.correct ? '🟩🟩🟩🟩' : [x.r.rarity, x.r.type, x.r.value, x.r.demand].map((cc) => ({ ok: '🟩', near: '🟨', no: '⬛' }[cc.state])).join(''))).join('\n')}</Text>
              {user?.id
                ? <Text style={[s.stars, { color: c.text }]}>⭐ {t('value_guess.stars_won', { n: game.rewarded })}{streak.count > 0 && streak.count % 7 === 0 ? ` · ${t('value_guess.chest')}` : ''}</Text>
                : <TouchableOpacity onPress={() => setSignin(true)}><Text style={[s.link]}>{t('value_guess.signin_rewards')}</Text></TouchableOpacity>}
              {!game.doubled && !adFree && user?.id && game.rewarded > 0 && (
                <TouchableOpacity style={s.btn} onPress={doubleStars} disabled={adBusy}><Text style={s.btnText}>▶ {t('value_guess.double')}</Text></TouchableOpacity>
              )}
              <View style={s.btnRow}>
                <TouchableOpacity style={[s.btn, s.btnSoft, s.flex, { backgroundColor: c.bg }]} onPress={share}><Text style={[s.btnText, { color: c.text }]}>{t('value_guess.share')}</Text></TouchableOpacity>
                <TouchableOpacity style={[s.btn, s.btnSoft, s.flex, { backgroundColor: c.bg }]} onPress={seeValues}><Text style={[s.btnText, { color: c.text }]}>{t('value_guess.see_values')}</Text></TouchableOpacity>
              </View>
              <Text style={[s.muted, { color: c.textSecondary }]}>{t('value_guess.come_back', { n: hoursLeft })}</Text>
            </View>
          )}
          {!!note && <Text style={[s.muted, { color: c.textSecondary }]}>{note}</Text>}
        </ScrollView>
      )}

      <Modal visible={picker} animationType="slide" onRequestClose={() => setPicker(false)} statusBarTranslucent navigationBarTranslucent>
        <View style={[s.flex, { backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={s.header}>
            <TouchableOpacity onPress={() => setPicker(false)} hitSlop={10}><Icon name="close" size={24} color={c.text} /></TouchableOpacity>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={t('value_guess.search')}
              placeholderTextColor={c.placeholder}
              autoFocus
              style={[s.search, { color: c.text, backgroundColor: c.bgAlt }]}
            />
          </View>
          <FlatList
            data={options}
            keyExtractor={(f) => f.name}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <TouchableOpacity style={[s.option, { borderBottomColor: c.border }]} onPress={() => guess(item.name)}>
                <Image source={{ uri: bloxOfferImageUrl(item) }} style={s.icon} resizeMethod="resize" />
                <Text style={[s.optionText, { color: c.text }]}>{item.name}</Text>
              </TouchableOpacity>
            )}
          />
        </View>
      </Modal>
      <SignInDrawer visible={signin} onClose={() => setSignin(false)} selectedTheme={{ colors: { text: c.text, background: c.bg } }} screen="ValueGuess" message={t('value_guess.signin_rewards')} />
    </View>
  );
};

const s = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  title: { flex: 1, fontSize: 19, fontWeight: '800' },
  flame: { fontSize: 15, fontWeight: '800', color: '#E8A317' },
  body: { paddingHorizontal: 12, gap: 8 },
  muted: { fontSize: 12.5, lineHeight: 17 },
  gridHead: { flexDirection: 'row', gap: 4, marginTop: 4 },
  headText: { flex: 1, fontSize: 10.5, fontWeight: '800', textAlign: 'center', textTransform: 'uppercase', letterSpacing: 0.3 },
  nameCol: { flex: 1.7, textAlign: 'left' },
  row: { flexDirection: 'row', gap: 4 },
  nameCell: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, borderWidth: 1, paddingHorizontal: 4, minHeight: 40 },
  nameText: { flex: 1, fontSize: 11.5, fontWeight: '700' },
  icon: { width: 24, height: 24 },
  bigIcon: { width: 52, height: 52 },
  cell: { flex: 1, minWidth: 0, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, minHeight: 40 },
  cellText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },
  btn: { backgroundColor: '#7C3AED', borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  btnSoft: { borderWidth: 0 },
  btnText: { color: '#fff', fontSize: 14.5, fontWeight: '800' },
  btnRow: { flexDirection: 'row', gap: 8 },
  card: { borderRadius: 16, padding: 14, gap: 10 },
  cardTitle: { fontSize: 16, fontWeight: '800' },
  answerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emoji: { fontSize: 15, lineHeight: 20, letterSpacing: 1 },
  stars: { fontSize: 14, fontWeight: '800' },
  link: { color: '#7C3AED', fontWeight: '800', fontSize: 13.5 },
  search: { flex: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  optionText: { fontSize: 15, fontWeight: '600' },
});

export default ValueGuessScreen;
