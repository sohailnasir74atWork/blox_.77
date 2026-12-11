/**
 * TradeAdvisorScreen — "What can I get?" (Blox port 2026-12-11 of the MM2
 * screen of 2026-11-20, mm2values/Code/TradeAdvisor/TradeAdvisorScreen.jsx).
 *
 * The player taps fruits from My Stuff (or searches any fruit), and the
 * screen lists single fruits and two-fruit swaps of about the same value,
 * with a win / fair / loss label and demand. "Add to goals" puts a
 * suggestion in My Stuff ▸ Goals (user_profiles/{uid}.wishlistFruits).
 *
 * All math is on the phone (advisorCore.js) over the catalogue already in
 * localState.data; Normal and Permanent are separate candidates, priced like
 * the calculator (bloxPricing.js). No reads except one getDoc when a goal is
 * saved. Left out from MM2: the value-list toggle (Blox has one list) and
 * "Find players" (MM2's opens Trade Match; Blox has no item-based player
 * search, only name search).
 *
 * Params: { entry, items: [{ name, type: 'p' | 'n' }] }.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Image,
} from 'react-native';
import FontAwesome from 'react-native-vector-icons/FontAwesome6';
import { useRoute } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { doc, getDoc, setDoc, serverTimestamp } from '@react-native-firebase/firestore';
import { useGlobalState } from '../GlobelStats';
import { useLocalState } from '../LocalGlobelStats';
import { useThemeColors } from '../Helper/themeColors';
import config from '../Helper/Environment';
import { isMatch, useAliasVersion } from '../Helper/itemSearch';
import { showSuccessMessage, showErrorMessage } from '../Helper/MessageHelper';
import { trackGrowthEvent } from '../Helper/growthAnalytics';
import { adviseTrade } from './advisorCore';
import { parseCatalog, catalogRows, rowKey, isPermEntry } from './bloxPricing';

const GOLD = '#c48f00'; // the calculator's Permanent colour

const VERDICT = {
  win: { color: '#10B981', key: 'advisor.verdict_win', fallback: 'Win' },
  fair: { color: '#F59E0B', key: 'advisor.verdict_fair', fallback: 'Fair' },
  loss: { color: '#EF4444', key: 'advisor.verdict_loss', fallback: 'Small loss' },
};

// The calculator's formatValue (Code/Homescreen/HomeScreen.jsx), unchanged.
const formatValue = (value) => {
  if (value >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(1)}B`;
  } else if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  } else if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}K`;
  } else {
    return value.toLocaleString();
  }
};
const fmt = (v) => (Number(v) > 0 ? formatValue(Number(v)) : 'N/A');

const formatName = (name) => String(name || '').replace(/^\+/, '').replace(/\s+/g, '-');
const imageFor = (row) => `https://bloxfruitscalc.com/wp-content/uploads/${row.perm ? '2024/08' : '2024/09'}/${formatName(row.name)}_Icon.webp`;

const TradeAdvisorScreen = () => {
  const { user, firestoreDB } = useGlobalState();
  const { localState, updateLocalState } = useLocalState();
  const C = useThemeColors();
  const { t } = useTranslation();
  const permLabel = t('value.permanent_value', { defaultValue: 'Permanent' });

  const rows = useMemo(() => catalogRows(parseCatalog(localState?.data)), [localState?.data]);
  const byKey = useMemo(() => {
    const m = new Map();
    rows.forEach((r) => { if (!m.has(r.key)) m.set(r.key, r); });
    return m;
  }, [rows]);
  const lookup = useCallback((it) => byKey.get(rowKey(it?.name || it?.Name, isPermEntry(it))) || null, [byKey]);

  const candidates = useMemo(() => rows.filter((r) => r.value > 0), [rows]);

  // My Stuff fruits (localState.ownedFruits), each priced from the catalogue.
  const owned = useMemo(() => (Array.isArray(localState?.ownedFruits) ? localState.ownedFruits : [])
    .map((it, i) => {
      const row = lookup(it);
      return row ? { i, ...row } : null;
    })
    .filter(Boolean), [localState?.ownedFruits, lookup]);

  const [picked, setPicked] = useState(() => new Set());
  const [extras, setExtras] = useState([]);

  // Opened from the calculator or a fruit's detail screen with params.items:
  // those start as the offer. Applied once per navigation (params identity),
  // after the catalogue has loaded. A fruit also in My Stuff selects that
  // chip instead of showing twice.
  const route = useRoute();
  const preset = route?.params?.items;
  const [presetDone, setPresetDone] = useState(null);
  useEffect(() => {
    if (!Array.isArray(preset) || !preset.length || presetDone === preset || !rows.length) return;
    const pick = new Set();
    const extra = [];
    preset.map((it) => lookup(it)).filter(Boolean).forEach((row) => {
      const mine = owned.find((o) => o.key === row.key && !pick.has(o.i));
      if (mine) pick.add(mine.i); else extra.push(row);
    });
    setPicked(pick);
    setExtras(extra);
    setPresetDone(preset);
  }, [preset, presetDone, rows.length, lookup, owned]);
  const [query, setQuery] = useState('');
  const [added, setAdded] = useState(() => new Set());

  // A real My Stuff change shifts indices, so the pick starts over (keyed on
  // the fruits, not the array; not on first render, which would undo a preset).
  const ownedSignature = owned.map((o) => o.key).join('|');
  const lastSignature = useRef(null);
  useEffect(() => {
    if (lastSignature.current !== null && lastSignature.current !== ownedSignature) setPicked(new Set());
    lastSignature.current = ownedSignature;
  }, [ownedSignature]);

  const offer = useMemo(() => [
    ...owned.filter((o) => picked.has(o.i)),
    ...extras,
  ], [owned, picked, extras]);

  const result = useMemo(() => adviseTrade(offer, candidates), [offer, candidates]);

  // ── Usage events (GA4), same names as MM2. Counts and labels only, never
  // fruit names. `entry`: home_card | more | calculator | item_sheet.
  const entry = route?.params?.entry || 'unknown';
  const track = useCallback((name, params = {}) => trackGrowthEvent(name, { entry, ...params }), [entry]);
  const stats = useRef({ openedAt: Date.now(), results: 0, goals: 0 });

  useEffect(() => {
    track('advisor_view');
    const s0 = stats.current;
    return () => track('advisor_close', {
      seconds: Math.round((Date.now() - s0.openedAt) / 1000),
      results: s0.results,
      goals: s0.goals,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Once per change of the offer (not per render).
  useEffect(() => {
    if (!result.total) return;
    stats.current.results += 1;
    const found = result.singles.length + result.combos.length;
    track('advisor_result', {
      offer_items: offer.length,
      singles: result.singles.length,
      combos: result.combos.length,
      has_results: found > 0 ? 1 : 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result.total]);

  const aliasVersion = useAliasVersion();
  const searchHits = useMemo(() => {
    const q = query.trim();
    if (q.length < 2) return [];
    return candidates.filter((c) => isMatch(c.name, q)).slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- aliasVersion: re-filter when alias lists arrive
  }, [aliasVersion, query, candidates]);

  const togglePick = (i) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(i)) next.delete(i); else next.add(i);
    return next;
  });

  // My Stuff ▸ Goals entries have the picker's shape: the catalogue item with
  // type 'p' (Permanent), 'gamepass' or 'f'. Reads the saved list first so a
  // goal never overwrites one added elsewhere (one getDoc + one write per tap).
  const addToGoals = useCallback(async (items) => {
    if (!user?.id || !firestoreDB) {
      showErrorMessage(t('advisor.sign_in_goals', { defaultValue: 'Sign in to save goals.' }));
      return;
    }
    const keys = items.map((r) => r.key);
    const goalOf = (r) => {
      const gp = String(r.item?.rarity || '').toLowerCase() === 'gamepass' || r.item?.type === 'Gamepass';
      return { ...r.item, type: r.perm ? 'p' : (gp ? 'gamepass' : 'f') };
    };
    const sameGoal = (a, b) => String(a?.name || '').toLowerCase() === String(b?.name || '').toLowerCase()
      && (a?.type === 'p') === (b?.type === 'p');
    let fresh = [];
    try {
      const ref = doc(firestoreDB, 'user_profiles', user.id);
      const snap = await getDoc(ref);
      const data = snap.exists() ? snap.data() : null;
      const current = Array.isArray(data?.wishlistFruits) ? data.wishlistFruits : [];
      fresh = items.map(goalOf).filter((g) => !current.some((c) => sameGoal(c, g)));
      if (fresh.length) {
        const next = [...current, ...fresh];
        await setDoc(ref, { wishlistFruits: next, updatedAt: serverTimestamp() }, { merge: true });
        updateLocalState('wishlistFruits', next);
      }
    } catch (e) {
      showErrorMessage(t('advisor.goal_failed', { defaultValue: 'Could not save that goal. Try again.' }), e?.message || '');
      return;
    }
    if (fresh.length) {
      stats.current.goals += 1;
      track('advisor_goal_add', { items: fresh.length, kind: items.length > 1 ? 'combo' : 'single' });
    }
    setAdded((prev) => new Set([...prev, ...keys]));
    showSuccessMessage(
      t('advisor.goal_added', { defaultValue: 'Added to My Goals' }),
      t('advisor.goal_added_hint', { defaultValue: 'See it in My Stuff ▸ Goals.' }),
    );
  }, [user?.id, firestoreDB, updateLocalState, t, track]);

  const renderName = (it, color) => (
    <Text key={it.key}>
      <Text style={{ color }}>{it.name}</Text>
      {it.perm ? <Text style={{ color: GOLD }}>{` (${permLabel})`}</Text> : null}
    </Text>
  );

  const renderSuggestion = (s, idx) => {
    const v = VERDICT[s.verdict] || VERDICT.fair;
    const inGoals = s.items.every((it) => added.has(it.key));
    return (
      <View key={`${s.items.map((i) => i.key).join('+')}-${idx}`} style={[$.card, { backgroundColor: C.bgAlt, borderColor: C.border }]}>
        <View style={$.cardTop}>
          <View style={$.imgs}>
            {s.items.map((it) => (
              <Image key={it.key} resizeMethod="resize" resizeMode="contain"
                source={{ uri: imageFor(it) }}
                style={[$.img, it.perm && { backgroundColor: GOLD + '22' }]} />
            ))}
          </View>
          <View style={$.flexText}>
            <Text style={[$.name, { color: C.text }]} numberOfLines={2}>
              {s.items.map((it, k) => (
                <Text key={it.key}>{k > 0 ? ' + ' : ''}{renderName(it, C.text)}</Text>
              ))}
            </Text>
            <Text style={[$.meta, { color: C.textSecondary }]} numberOfLines={1}>
              {fmt(s.value)}
              {Number.isFinite(s.demand) ? ` · ${t('advisor.demand', { value: s.demand, defaultValue: 'Demand {{value}}/10' })}` : ''}
            </Text>
          </View>
          <View style={[$.pill, { backgroundColor: v.color + '22' }]}>
            <Text style={[$.pillText, { color: v.color }]}>{t(v.key, { defaultValue: v.fallback })}</Text>
          </View>
        </View>
        <View style={$.actions}>
          <TouchableOpacity
            onPress={() => addToGoals(s.items)}
            disabled={inGoals}
            style={[$.actBtn, { borderColor: config.colors.primary + '60' }, inGoals && $.dim]}
            activeOpacity={0.7}
          >
            <FontAwesome name={inGoals ? 'check' : 'bullseye'} size={11} color={config.colors.primary} />
            <Text style={[$.actText, { color: config.colors.primary }]}>
              {inGoals ? t('advisor.in_goals', { defaultValue: 'In My Goals' }) : t('advisor.add_goal', { defaultValue: 'Add to goals' })}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const nothingPicked = offer.length === 0;

  return (
    <ScrollView style={[$.flex, { backgroundColor: C.bg }]} contentContainerStyle={$.content} keyboardShouldPersistTaps="handled">
      <Text style={[$.label, { color: C.textSecondary }]}>
        {t('advisor.pick_items', { defaultValue: 'Tap the fruits you would trade' })}
      </Text>
      {owned.length === 0 ? (
        <Text style={[$.hint, { color: C.textSecondary }]}>
          {t('advisor.no_items', { defaultValue: 'Your My Stuff list is empty. Search for a fruit below.' })}
        </Text>
      ) : (
        <View style={$.wrap}>
          {owned.map((o) => {
            const on = picked.has(o.i);
            return (
              <TouchableOpacity key={`own-${o.i}`} onPress={() => togglePick(o.i)}
                style={[$.chip, on ? { backgroundColor: config.colors.primary + '1F', borderColor: config.colors.primary } : { borderColor: C.border }]}
                accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                {on && <FontAwesome name="check" size={10} color={config.colors.primary} />}
                <Text style={[$.chipText, { color: on ? config.colors.primary : C.text }]} numberOfLines={1}>
                  {o.name}{o.perm ? <Text style={{ color: GOLD }}>{` (${permLabel})`}</Text> : null}
                </Text>
                <Text style={[$.chipVal, { color: C.textSecondary }]}>{fmt(o.value)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {extras.length > 0 && (
        <View style={$.wrap}>
          {extras.map((row, i) => (
            <TouchableOpacity key={`x-${i}`} onPress={() => setExtras((prev) => prev.filter((_, k) => k !== i))}
              style={[$.chip, { backgroundColor: config.colors.primary + '1F', borderColor: config.colors.primary }]}>
              <Text style={[$.chipText, { color: config.colors.primary }]} numberOfLines={1}>
                {row.name}{row.perm ? <Text style={{ color: GOLD }}>{` (${permLabel})`}</Text> : null}
              </Text>
              <Text style={[$.chipVal, { color: C.textSecondary }]}>{fmt(row.value)}</Text>
              <FontAwesome name="xmark" size={10} color={config.colors.primary} />
            </TouchableOpacity>
          ))}
        </View>
      )}

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t('advisor.search_placeholder', { defaultValue: 'Add another fruit, e.g. Kitsune' })}
        placeholderTextColor={C.textSecondary}
        style={[$.search, { color: C.text, backgroundColor: C.bgAlt, borderColor: C.border }]}
        autoCorrect={false}
      />
      {searchHits.map((c) => (
        <TouchableOpacity key={`hit-${c.key}`} onPress={() => { track('advisor_search_add'); setExtras((prev) => [...prev, c]); setQuery(''); }}
          style={[$.hit, { borderColor: C.border }]}>
          <Text style={[$.chipText, $.flex, { color: C.text }]} numberOfLines={1}>
            {c.name}{c.perm ? <Text style={{ color: GOLD }}>{` (${permLabel})`}</Text> : null}
          </Text>
          <Text style={[$.chipVal, { color: C.textSecondary }]}>{fmt(c.value)}</Text>
          <FontAwesome name="plus" size={11} color={config.colors.primary} />
        </TouchableOpacity>
      ))}

      <View style={[$.total, { backgroundColor: C.bgAlt, borderColor: C.border }]}>
        <Text style={[$.label, $.noMargin, { color: C.textSecondary }]}>{t('advisor.your_offer', { defaultValue: 'Your offer' })}</Text>
        <Text style={[$.totalVal, { color: C.text }]}>{result.total > 0 ? formatValue(result.total) : '0'}</Text>
      </View>

      {nothingPicked ? (
        <Text style={[$.hint, $.emptyHint, { color: C.textSecondary }]}>
          {t('advisor.empty', { defaultValue: 'Pick at least one fruit to see what you can get.' })}
        </Text>
      ) : (
        <>
          <Text style={[$.section, { color: C.text }]}>{t('advisor.swap_one', { defaultValue: 'Swap for one fruit' })}</Text>
          {result.singles.length
            ? result.singles.map(renderSuggestion)
            : <Text style={[$.hint, { color: C.textSecondary }]}>{t('advisor.none_single', { defaultValue: 'No single fruit is close in value.' })}</Text>}
          <Text style={[$.section, { color: C.text }]}>{t('advisor.swap_two', { defaultValue: 'Or two fruits' })}</Text>
          {result.combos.length
            ? result.combos.map(renderSuggestion)
            : <Text style={[$.hint, { color: C.textSecondary }]}>{t('advisor.none_combo', { defaultValue: 'No two-fruit swap is close in value.' })}</Text>}
          <Text style={[$.note, { color: C.textSecondary }]}>
            {t('advisor.note', { defaultValue: 'Based on the values in this app. Values change, so check both sides before you trade.' })}
          </Text>
        </>
      )}
    </ScrollView>
  );
};

const $ = StyleSheet.create({
  flex: { flex: 1 },
  flexText: { flex: 1, minWidth: 0 },
  content: { padding: 16, paddingBottom: 60 },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 8 },
  noMargin: { marginBottom: 0 },
  hint: { fontSize: 12, lineHeight: 17 },
  emptyHint: { textAlign: 'center', marginTop: 16 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, maxWidth: '100%' },
  chipText: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  chipVal: { fontSize: 11, fontWeight: '600' },
  search: { height: 40, borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, fontSize: 13, marginTop: 4, marginBottom: 4 },
  hit: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  total: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 10 },
  totalVal: { fontSize: 20, fontWeight: '900' },
  section: { fontSize: 14, fontWeight: '800', marginTop: 18, marginBottom: 8 },
  card: { borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 8 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  imgs: { flexDirection: 'row', gap: 2 },
  img: { width: 40, height: 40, borderRadius: 8 },
  name: { fontSize: 13, fontWeight: '700' },
  meta: { fontSize: 11, fontWeight: '500', marginTop: 2 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  pillText: { fontSize: 11, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  actBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  actText: { fontSize: 12, fontWeight: '700' },
  dim: { opacity: 0.6 },
  note: { fontSize: 11, marginTop: 12, lineHeight: 15 },
});

export default TradeAdvisorScreen;
