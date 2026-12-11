/**
 * FruitDetailModal.jsx — the item detail screen (2026-12-11).
 *
 * Opened by "View details" (or a tap on the card) in the Values list, browse
 * mode only; in the chat / My Stuff pickers the card keeps its Select buttons.
 *
 * Shows what bloxfruitscalc.com /values/<item> shows: the value with a chart
 * (Normal / Permanent), status and demand, fruit facts (release update + date,
 * Dealer price, awakening, skin / mutation base), about + passives, every move
 * with key, mastery and cooldown, how to get it, awakening, tips, good / bad
 * and questions, in the app language. Data: fruitGuideHelper.js (one small
 * Bunny file per item + one history file; no Firebase / Supabase reads).
 * Items without a guide (gamepasses, …) show the value part only.
 *
 * Same idea as adoptme-jan7 Code/ValuesScreen/ValueHistoryModal.jsx.
 */

import React, { useContext, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  Image,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationContext } from '@react-navigation/native';
import { getThemeColors } from '../Helper/themeColors';
import config from '../Helper/Environment';
import BannerAdComponent from '../Ads/bannerAds';
import ValueHistoryChart from './ValueHistoryChart';
import { loadFruitGuide, loadFruitHistory } from '../Helper/fruitGuideHelper';

const PURPLE = config.colors.primary;
const GOLD = '#e1a900';

const RANGES = [
  { key: '1m', days: 30, label: '1M' },
  { key: '3m', days: 91, label: '3M' },
  { key: 'all', days: null, label: null },
];

// Keep the points on/after the cutoff plus the one just before it, so the line
// starts at the value the range opened with (same as Adopt Me).
const pointsInRange = (points, days) => {
  if (!days || points.length < 2) return points;
  const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const first = points.findIndex((p) => String(p.date) >= cutoff);
  if (first === -1) return points.slice(-2);
  return points.slice(Math.max(0, first - 1));
};

const money = (n) => {
  const v = Number(n);
  return v > 0 ? `$${v.toLocaleString()}` : null;
};

const formatDate = (iso, lng) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  try {
    return new Date(`${iso}T12:00:00Z`).toLocaleDateString(lng, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (e) {
    return iso;
  }
};

const FruitDetailModal = ({ visible, item, imageUrl, isDarkMode, onClose }) => {
  const { t, i18n } = useTranslation();
  const lng = i18n.language || 'en';
  const { width: screenWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const c = getThemeColors(isDarkMode);
  const styles = useMemo(() => getStyles(c, isDarkMode), [c, isDarkMode]);
  // Context, not useNavigation(): no throw if this is ever rendered outside a
  // navigator (the trade-advisor button is just hidden then).
  const navigation = useContext(NavigationContext);

  const [guide, setGuide] = useState(null);
  const [hist, setHist] = useState({ status: 'loading', normal: [], perm: [] });
  const [tab, setTab] = useState('normal');
  const [rangeKey, setRangeKey] = useState('all');
  const [openFaq, setOpenFaq] = useState(0);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!visible || !item) return undefined;
    let alive = true;
    setGuide(null);
    setOpenFaq(0);
    setTab('normal');
    setRangeKey('all');
    setHist({ status: 'loading', normal: [], perm: [] });
    loadFruitGuide(item.name, lng).then((g) => { if (alive) setGuide(g); }).catch(() => {});
    loadFruitHistory(item)
      .then((h) => { if (alive) setHist({ status: h.ok ? 'ok' : 'error', normal: h.normal, perm: h.perm }); })
      .catch(() => { if (alive) setHist({ status: 'error', normal: [], perm: [] }); });
    return () => { alive = false; };
  }, [visible, item, lng, reload]);

  // Permanent tab only while the item has a live permanent value (an old perm
  // history ending in N/A would chart a price nobody can trade at).
  const hasPerm = Number(item?.permValue) > 0;
  const isPerm = tab === 'perm' && hasPerm;
  const accent = isPerm ? GOLD : PURPLE;
  const series = isPerm ? hist.perm : hist.normal;
  const activeRange = RANGES.find((r) => r.key === rangeKey) || RANGES[RANGES.length - 1];
  const rangePoints = useMemo(() => pointsInRange(series, activeRange.days), [series, activeRange]);
  const chartWidth = Math.min(screenWidth, 560) - 24 - 24;

  const facts = useMemo(() => guide?.facts || {}, [guide]);
  const text = guide?.text || null;
  const moves = guide?.moves || [];

  const factRows = useMemo(() => {
    const rows = [];
    const released = formatDate(facts.released, lng);
    if (released) rows.push({ k: t('values.detail.came_out'), v: released });
    if (facts.update) rows.push({ k: t('values.detail.update'), v: facts.updateName ? `${facts.update} · ${facts.updateName}` : String(facts.update) });
    if (guide?.base) rows.push({ k: t(facts.kind === 'mutation' ? 'values.detail.mutation_of' : 'values.detail.skin_of'), v: guide.base });
    if (facts.skin?.rarity) rows.push({ k: t('values.detail.skin_rarity'), v: facts.skin.rarity.charAt(0) + facts.skin.rarity.slice(1).toLowerCase() });
    if (facts.skin?.obtain) rows.push({ k: t('values.detail.skin_from'), v: facts.skin.obtain });
    if (Number(facts.beli) > 0) rows.push({ k: t('values.detail.dealer_price'), v: `${Number(facts.beli).toLocaleString()} Beli` });
    if (Number(facts.robux) > 0) rows.push({ k: t('values.detail.robux_price'), v: `${Number(facts.robux).toLocaleString()} Robux` });
    if (facts.kind === 'fruit' && facts.awakening != null) {
      rows.push({
        k: t('values.detail.awakening'),
        v: facts.awakening
          ? (facts.awakenFragments ? t('values.detail.awakening_frag', { n: Number(facts.awakenFragments).toLocaleString() }) : t('values.detail.yes'))
          : t('values.detail.no'),
      });
    }
    if (facts.formerName) rows.push({ k: t('values.detail.former_name'), v: facts.formerName });
    return rows;
  }, [facts, guide, lng, t]);

  if (!item) return null;

  const statusV = isPerm ? item.permanentStatus : item.physicalStatus;
  const demandV = isPerm ? item.permDemand : item.demand;
  const otherV = isPerm ? money(item.value) : money(item.permValue);
  const na = t('values.value_screen.na');
  // Lighter purple on dark, as the Values "View details" button.
  const advisorInk = isDarkMode && !isPerm ? '#c9c2ff' : accent;

  const renderChart = () => {
    if (hist.status === 'loading') {
      return <View style={styles.stateBox}><ActivityIndicator color={accent} /></View>;
    }
    if (rangePoints.length >= 2) {
      return <ValueHistoryChart points={rangePoints} color={accent} isDarkMode={isDarkMode} width={chartWidth} />;
    }
    const current = money(isPerm ? item.permValue : item.value);
    return (
      <View style={styles.stateBox}>
        {!!current && <Text style={styles.bigValue}>{current}</Text>}
        <Icon name={hist.status === 'error' ? 'cloud-offline-outline' : 'analytics-outline'} size={26} color={c.textMuted} />
        <Text style={styles.stateBody}>
          {t(hist.status === 'error' ? 'values.detail.history_error' : 'values.detail.history_none')}
        </Text>
        {hist.status === 'error' && (
          <TouchableOpacity style={styles.retryBtn} onPress={() => setReload((n) => n + 1)} activeOpacity={0.85}>
            <Text style={styles.retryText}>{t('values.detail.retry')}</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  // Rarity, type, update; once each (a skin can say "Limited" for both).
  const chips = [item.rarity, item.type || facts.type, facts.update ? `Update ${facts.update}` : null]
    .filter(Boolean)
    .filter((ch, i, all) => all.findIndex((x) => String(x).toLowerCase() === String(ch).toLowerCase()) === i);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.page}>
        {/* Purple header, like the Values tab */}
        <View style={[styles.top, { paddingTop: insets.top }]}>
          <View style={styles.topBar}>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={t('values.detail.back')}
            >
              <Icon name="arrow-back" size={24} color="#fff" />
            </TouchableOpacity>
            <Text style={styles.topTitle} numberOfLines={1}>{item.name}</Text>
          </View>
          <View style={styles.hero}>
            {!!imageUrl && (
              <View style={styles.heroImgWrap}>
                <Image resizeMethod="resize" source={{ uri: imageUrl }} style={styles.heroImg} resizeMode="contain" />
              </View>
            )}
            <View style={styles.flex}>
              <Text style={styles.heroName} numberOfLines={2}>{item.name}</Text>
              <View style={styles.chipRow}>
                {chips.map((ch) => (
                  <View key={ch} style={styles.heroChip}><Text style={styles.heroChipText}>{ch}</Text></View>
                ))}
              </View>
              {!!item.bestUsedFor && <Text style={styles.heroSub}>{t('values.detail.best_for', { x: item.bestUsedFor })}</Text>}
            </View>
          </View>
        </View>

        <ScrollView style={styles.flex} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {hasPerm && (
            <View style={styles.tabs}>
              {[{ k: 'normal', label: t('values.detail.normal'), color: PURPLE }, { k: 'perm', label: t('values.detail.permanent'), color: GOLD }].map((x) => {
                const on = tab === x.k;
                return (
                  <TouchableOpacity
                    key={x.k}
                    style={[styles.tabBtn, on && { backgroundColor: x.color, borderColor: x.color }]}
                    onPress={() => setTab(x.k)}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.tabText, on && styles.tabTextOn]}>{x.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Value + chart */}
          <View style={styles.card}>
            {renderChart()}
            {rangePoints.length >= 2 && (
              <View style={styles.rangeRow}>
                {RANGES.map((r) => {
                  const on = r.key === rangeKey;
                  return (
                    <TouchableOpacity
                      key={r.key}
                      style={[styles.rangeBtn, on && { backgroundColor: accent }]}
                      onPress={() => setRangeKey(r.key)}
                      activeOpacity={0.85}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[styles.rangeText, on && styles.rangeTextOn]}>{r.label || t('values.detail.all')}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
            <View style={styles.kvRow}>
              <KV label={t('values.detail.status')} value={statusV || na} styles={styles} />
              <KV label={t('values.detail.demand')} value={demandV || na} styles={styles} />
              <KV label={t(isPerm ? 'values.detail.value' : 'values.detail.perm_value')} value={otherV || na} styles={styles} />
            </View>
            {/* The trade advisor, opened with this fruit (the Normal or
                Permanent tab that is showing) picked (2026-12-11, MM2 port). */}
            {!!navigation && (
              <TouchableOpacity
                style={[styles.advisorBtn, { borderColor: accent + '55', backgroundColor: accent + '14' }]}
                activeOpacity={0.85}
                accessibilityRole="button"
                onPress={() => {
                  onClose?.();
                  navigation.navigate('TradeAdvisor', { entry: 'item_sheet', items: [{ name: item.name, type: isPerm ? 'p' : 'n' }] });
                }}
              >
                <Icon name="sparkles-outline" size={15} color={advisorInk} />
                <Text style={[styles.advisorText, { color: advisorInk }]} numberOfLines={1}>
                  {t('advisor.item_button', { defaultValue: 'What can I get for this?' })}
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {factRows.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{t('values.detail.facts')}</Text>
              {factRows.map((r, i) => (
                <View key={r.k} style={[styles.factRow, i === factRows.length - 1 && styles.factRowLast]}>
                  <Text style={styles.factKey}>{r.k}</Text>
                  <Text style={styles.factVal}>{r.v}</Text>
                </View>
              ))}
            </View>
          )}

          {!!(text && guide?.fb) && <Text style={styles.fbNote}>{t('values.detail.english_note')}</Text>}

          {!!(text?.summary || facts.passives?.length) && (
            <Section title={t('values.detail.about')} styles={styles}>
              {!!text?.summary && <Text style={styles.body}>{text.summary}</Text>}
              {!!facts.passives?.length && (
                <>
                  <Text style={styles.subTitle}>{t('values.detail.passives')}</Text>
                  <View style={styles.chipRow}>
                    {facts.passives.map((p) => (
                      <View key={p} style={styles.passive}><Text style={styles.passiveText}>{p}</Text></View>
                    ))}
                  </View>
                </>
              )}
            </Section>
          )}

          {moves.length > 0 && (
            <Section title={t('values.detail.moves')} styles={styles}>
              {moves.map((m, i) => {
                const meta = [
                  m.mastery ? t('values.detail.mastery', { n: m.mastery }) : null,
                  m.cooldown ? t('values.detail.cooldown', { s: m.cooldown }) : null,
                ].filter(Boolean).join(' · ');
                return (
                  <View key={m.key} style={[styles.move, i === 0 && styles.moveFirst]}>
                    <View style={styles.key}><Text style={styles.keyText}>{m.key}</Text></View>
                    <View style={styles.flex}>
                      <Text style={styles.moveName}>{m.name}</Text>
                      {!!meta && <Text style={styles.moveMeta}>{meta}</Text>}
                      {!!m.text && <Text style={styles.moveText}>{m.text}</Text>}
                    </View>
                  </View>
                );
              })}
            </Section>
          )}

          {!!text?.howToGet && (
            <Section title={t('values.detail.how_to_get')} styles={styles}>
              <Text style={styles.body}>{text.howToGet}</Text>
            </Section>
          )}

          {!!text?.awaken && (
            <Section title={t('values.detail.awaken')} styles={styles}>
              <Text style={styles.body}>{text.awaken}</Text>
            </Section>
          )}

          {!!text?.tips?.length && (
            <Section title={t('values.detail.tips')} styles={styles}>
              {text.tips.map((tip) => (
                <View key={tip} style={styles.tipRow}>
                  <Text style={styles.tipDot}>{'•'}</Text>
                  <Text style={[styles.body, styles.flex]}>{tip}</Text>
                </View>
              ))}
            </Section>
          )}

          {!!(text?.pros?.length || text?.cons?.length) && (
            <Section title={t('values.detail.good_bad')} styles={styles}>
              <View style={styles.pcRow}>
                {!!text.pros?.length && (
                  <View style={[styles.pcBox, styles.pcGood]}>
                    <Text style={[styles.pcTitle, styles.good]}>{`\u{1F44D} ${t('values.detail.good')}`}</Text>
                    {text.pros.map((p) => <Text key={p} style={styles.pcItem}>{`• ${p}`}</Text>)}
                  </View>
                )}
                {!!text.cons?.length && (
                  <View style={[styles.pcBox, styles.pcBad]}>
                    <Text style={[styles.pcTitle, styles.bad]}>{`\u{1F44E} ${t('values.detail.bad')}`}</Text>
                    {text.cons.map((p) => <Text key={p} style={styles.pcItem}>{`• ${p}`}</Text>)}
                  </View>
                )}
              </View>
            </Section>
          )}

          {!!text?.faq?.length && (
            <Section title={t('values.detail.faq')} styles={styles}>
              {text.faq.map((f, i) => {
                const open = openFaq === i;
                return (
                  <TouchableOpacity
                    key={f.q}
                    style={[styles.faqItem, i === 0 && styles.faqFirst]}
                    onPress={() => setOpenFaq(open ? -1 : i)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                  >
                    <View style={styles.faqHead}>
                      <Text style={styles.faqQ}>{f.q}</Text>
                      <Icon name={open ? 'remove' : 'add'} size={18} color={c.textSecondary} />
                    </View>
                    {open && <Text style={styles.faqA}>{f.a}</Text>}
                  </TouchableOpacity>
                );
              })}
            </Section>
          )}

          {!!guide && <Text style={styles.source}>{t('values.detail.source')}</Text>}
        </ScrollView>

        {/* Not ScreenBottomBanner: inside this Modal the tab bar's context still
            says "in tabs", so it would leave out the nav-bar spacer and the
            page would run under the Android buttons. */}
        <BannerAdComponent collapsible />
        <View style={[styles.navSpacer, { height: insets.bottom }]} />
      </View>
    </Modal>
  );
};

const Section = ({ title, styles, children }) => (
  <View style={styles.card}>
    <Text style={styles.cardTitle}>{title}</Text>
    {children}
  </View>
);

const KV = ({ label, value, styles }) => (
  <View style={styles.kv}>
    <Text style={styles.kvLabel} numberOfLines={1}>{label}</Text>
    <Text style={styles.kvValue} numberOfLines={1}>{value}</Text>
  </View>
);

const getStyles = (c, isDark) =>
  StyleSheet.create({
    flex: { flex: 1 },
    page: { flex: 1, backgroundColor: c.bg },
    navSpacer: { backgroundColor: c.bg },
    top: { backgroundColor: PURPLE, paddingBottom: 14 },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10 },
    topTitle: { flex: 1, fontSize: 18, fontWeight: '800', color: '#fff' },
    hero: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14 },
    heroImgWrap: { width: 80, height: 80, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
    heroImg: { width: 70, height: 70 },
    heroName: { fontSize: 21, fontWeight: '800', color: '#fff', marginBottom: 5 },
    heroSub: { fontSize: 12, color: 'rgba(255,255,255,0.9)', marginTop: 1 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginBottom: 3 },
    heroChip: { backgroundColor: 'rgba(255,255,255,0.22)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99 },
    heroChipText: { color: '#fff', fontSize: 11, fontWeight: '800' },
    scrollContent: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 16 },
    tabs: { flexDirection: 'row', gap: 6, marginBottom: 10 },
    tabBtn: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.bgAlt,
      alignItems: 'center',
    },
    tabText: { fontSize: 13, fontWeight: '700', color: c.textSecondary },
    tabTextOn: { color: '#fff' },
    card: {
      backgroundColor: c.cardBg,
      borderWidth: 1,
      borderColor: c.cardBorder,
      borderRadius: 14,
      padding: 12,
      marginBottom: 10,
    },
    cardTitle: { fontSize: 14, fontWeight: '800', color: c.text, marginBottom: 8 },
    subTitle: { fontSize: 12, fontWeight: '800', color: c.textSecondary, marginTop: 10, marginBottom: 6 },
    stateBox: { minHeight: 170, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, gap: 6 },
    bigValue: { fontSize: 26, fontWeight: '800', color: c.text, marginBottom: 6 },
    stateBody: { fontSize: 12, color: c.textSecondary, textAlign: 'center', lineHeight: 17 },
    retryBtn: { marginTop: 8, paddingVertical: 7, paddingHorizontal: 16, borderRadius: 9, backgroundColor: c.bgAlt, borderWidth: 1, borderColor: c.border },
    retryText: { fontSize: 12, fontWeight: '700', color: c.text },
    rangeRow: { flexDirection: 'row', gap: 6, marginTop: 10 },
    rangeBtn: { flex: 1, paddingVertical: 6, borderRadius: 8, backgroundColor: c.bgAlt, alignItems: 'center' },
    rangeText: { fontSize: 12, fontWeight: '700', color: c.textSecondary },
    rangeTextOn: { color: '#fff' },
    kvRow: { flexDirection: 'row', gap: 6, marginTop: 10 },
    advisorBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12, paddingVertical: 11, borderRadius: 12, borderWidth: 1 },
    advisorText: { fontSize: 13, fontWeight: '700' },
    kv: { flex: 1, backgroundColor: isDark ? 'rgba(106,90,205,0.22)' : '#e7e4fb', borderRadius: 9, paddingVertical: 7, paddingHorizontal: 4, alignItems: 'center' },
    kvLabel: { fontSize: 10.5, fontWeight: '700', color: isDark ? '#b9b0f5' : '#554aa8' },
    kvValue: { fontSize: 13, fontWeight: '800', color: c.text, marginTop: 2 },
    factRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 12,
      paddingVertical: 7,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    factRowLast: { borderBottomWidth: 0 },
    factKey: { fontSize: 12.5, color: c.textSecondary },
    factVal: { fontSize: 12.5, fontWeight: '700', color: c.text, flexShrink: 1, textAlign: 'right' },
    fbNote: { fontSize: 11, color: c.textMuted, textAlign: 'center', marginBottom: 8 },
    body: { fontSize: 13, lineHeight: 19, color: c.text },
    passive: { backgroundColor: isDark ? 'rgba(106,90,205,0.22)' : '#e7e4fb', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99 },
    passiveText: { fontSize: 11.5, fontWeight: '700', color: isDark ? '#cfc8ff' : '#554aa8' },
    move: { flexDirection: 'row', gap: 10, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
    moveFirst: { borderTopWidth: 0, paddingTop: 0 },
    key: { width: 40, height: 28, borderRadius: 8, backgroundColor: PURPLE, alignItems: 'center', justifyContent: 'center' },
    keyText: { color: '#fff', fontWeight: '800', fontSize: 11.5 },
    moveName: { fontSize: 13, fontWeight: '800', color: c.text },
    moveMeta: { fontSize: 11, fontWeight: '700', color: isDark ? '#b9b0f5' : PURPLE, marginTop: 1 },
    moveText: { fontSize: 12, lineHeight: 17, color: c.textSecondary, marginTop: 3 },
    tipRow: { flexDirection: 'row', gap: 6, marginBottom: 5 },
    tipDot: { fontSize: 13, lineHeight: 19, color: c.textSecondary },
    pcRow: { flexDirection: 'row', gap: 8 },
    pcBox: { flex: 1, borderRadius: 10, padding: 9 },
    pcGood: { backgroundColor: 'rgba(22,163,74,0.12)' },
    pcBad: { backgroundColor: 'rgba(220,38,38,0.10)' },
    pcTitle: { fontSize: 12.5, fontWeight: '800', marginBottom: 4 },
    good: { color: '#16a34a' },
    bad: { color: '#dc2626' },
    pcItem: { fontSize: 12, lineHeight: 17, color: c.text, marginBottom: 3 },
    faqItem: { paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
    faqFirst: { borderTopWidth: 0, paddingTop: 0 },
    faqHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    faqQ: { flex: 1, fontSize: 13, fontWeight: '700', color: c.text },
    faqA: { fontSize: 12.5, lineHeight: 18, color: c.textSecondary, marginTop: 5 },
    source: { fontSize: 10.5, color: c.textMuted, textAlign: 'center', marginTop: 4 },
  });

export default React.memo(FruitDetailModal);
