/**
 * AnalyticsScreen — "Market" (rebuilt 2026-11-27, as Adopt Me's Market,
 * adoptme-jan7 125f220). The old 5-tab screen doubled every count (VM = 2),
 * showed trade-volume % on small counts as "movers", made predictions, and
 * repeated the demand lists.
 *
 * One scroll, short cards, real numbers only (rules in marketData.js):
 *   trades this week + fair share · last value update (up / down, dated) ·
 *   asked for in trades (20+) · most traded · hard / easy to find.
 * Same data as before: analytics-blox.b-cdn.net and blox-api.b-cdn.net/diff.json.
 * Pro keeps the same lock spots (paywall triggers): value changes past the
 * first 10 (analytics_all_movers; first 10 free since 2026-12-21), full demand list (analytics_full_demand), full
 * supply list (analytics_full_supply), demand/supply list
 * (analytics_demand_supply); plus "Check any fruit" (analytics_search).
 *
 * 2026-12-03 (features LOG "Value push opens what changed"): a tapped
 * "values updated" push opens this screen (params fromPush, pushAt). On top,
 * the player's own fruits that changed (MyValueChangesCard); from a push the
 * diff is fetched past every cache and the values reloaded, once per tap.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, RefreshControl,
  TextInput, ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { useNavigation, useRoute } from '@react-navigation/native';
import { createMMKV } from 'react-native-mmkv';
import { useGlobalState } from '../GlobelStats';
import { useLocalState } from '../LocalGlobelStats';
import { getThemeColors } from '../Helper/themeColors';
import ScreenBottomBanner from '../Ads/ScreenBottomBanner';
import SubscriptionScreen from '../SettingScreen/OfferWall';
import { trackGrowthEvent } from '../Helper/growthAnalytics';
import { isMatch } from '../Helper/itemSearch';
import { bloxOfferImageUrl, bloxFormatValue } from '../Helper/counterOfferBlox';
import {
  FREE_ROWS, FREE_VALUE_ROWS, FREE_CHANGE_ROWS, MIN_TRADES, fairPct, askedInTrades, hardToFind, easyToFind,
  mostTraded, valueUpdate, fruitMarket,
} from './marketData';
import { fetchValueChangesText } from '../Helper/analyticsDataHelper';
import MyValueChangesCard from '../ValuesScreen/MyValueChangesCard';

const cache = createMMKV({ id: 'analytics-cache' });

const ANALYTICS_CDN_URL = 'https://analytics-blox.b-cdn.net';
const VALUE_CHANGES_CDN_URL = 'https://blox-api.b-cdn.net/diff.json';
const ANALYTICS_CACHE_MS = 3 * 60 * 60 * 1000;
const CHANGES_CACHE_MS = 60 * 60 * 1000;
const UP = '#16A34A';
const DOWN = '#EF4444';
const ACCENT = '#4F46E5';

const readCache = (key, maxAge) => {
  try {
    const raw = cache.getString(key);
    const ts = Number(cache.getString(`${key}_time`) || 0);
    if (!raw) return null;
    return { data: JSON.parse(raw), fresh: Date.now() - ts < maxAge };
  } catch (e) { return null; }
};
const writeCache = (key, data) => {
  try { cache.set(key, JSON.stringify(data)); cache.set(`${key}_time`, String(Date.now())); } catch (e) { /* full */ }
};

const fetchJson = async (url, key, maxAge, force) => {
  const cached = readCache(key, maxAge);
  if (cached?.fresh && !force) return cached.data;
  try {
    const res = await fetch(`${url}?cb=${Date.now()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    writeCache(key, data);
    return data;
  } catch (e) {
    return cached?.data || null;
  }
};

const parseCatalog = (raw) => {
  try {
    if (!raw) return [];
    const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const list = Array.isArray(p) ? p : (p && typeof p === 'object' ? Object.values(p) : []);
    return list.filter((i) => i?.name);
  } catch (e) { return []; }
};

const imageOf = (x) => (x?.image && /^https?:/.test(x.image) ? x.image : bloxOfferImageUrl(x));

const Row = ({ item, right, rightColor, s, permLabel }) => (
  <View style={s.row}>
    <Image source={{ uri: imageOf(item) }} style={s.rowImg} resizeMode="contain" />
    <Text style={s.rowName} numberOfLines={1}>
      {item.name}{item.type === 'p' || item.perm ? <Text style={s.perm}>{`  ${permLabel}`}</Text> : null}
    </Text>
    <Text style={[s.rowRight, rightColor && { color: rightColor }]} numberOfLines={1}>{right}</Text>
  </View>
);

const Segment = ({ options, value, onChange, s }) => (
  <View style={s.seg}>
    {options.map((o) => (
      <TouchableOpacity key={o.key} style={[s.segBtn, value === o.key && s.segOn]} onPress={() => onChange(o.key)} activeOpacity={0.8}>
        <Text style={[s.segText, value === o.key && s.segTextOn]} numberOfLines={1}>{o.label}</Text>
      </TouchableOpacity>
    ))}
  </View>
);

const MoreButton = ({ label, locked, onPress, s }) => (
  <TouchableOpacity style={s.more} onPress={onPress} activeOpacity={0.8}>
    <Text style={s.moreText}>{label}</Text>
    {locked ? <View style={s.proPill}><Text style={s.proText}>PRO</Text></View> : <Icon name="chevron-down" size={14} color={s.moreText.color} />}
  </TouchableOpacity>
);

const AnalyticsScreen = () => {
  // App.js renders <AnalyticsScreen /> without props.
  const navigation = useNavigation();
  const route = useRoute();
  const { theme, single_offer_wall, fetchStockData } = useGlobalState();
  const { localState } = useLocalState();
  const { t } = useTranslation();
  const isDark = theme === 'dark';
  const c = getThemeColors(isDark);
  const s = useMemo(() => makeStyles(c, isDark), [c, isDark]);
  const isPro = !!localState.isPro;

  const [analytics, setAnalytics] = useState(() => readCache('analytics', ANALYTICS_CACHE_MS)?.data || null);
  const [diff, setDiff] = useState(() => readCache('value_changes', CHANGES_CACHE_MS)?.data || null);
  const [loading, setLoading] = useState(!analytics);
  const [refreshing, setRefreshing] = useState(false);
  const [valTab, setValTab] = useState('up');
  const [findTab, setFindTab] = useState('hard');
  const [open, setOpen] = useState({}); // Pro: expanded lists
  const [offer, setOffer] = useState({ visible: false, trigger: null });
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(null); // Check any fruit result
  const pushAt = route?.params?.fromPush ? route?.params?.pushAt || 1 : 0;
  const [diffText, setDiffText] = useState(undefined); // the own-items card's copy; undefined = not loaded

  const catalog = useMemo(() => parseCatalog(localState.data), [localState.data]);

  const load = useCallback(async (force = false) => {
    const [a, d] = await Promise.all([
      fetchJson(ANALYTICS_CDN_URL, 'analytics', ANALYTICS_CACHE_MS, force),
      fetchJson(VALUE_CHANGES_CDN_URL, 'value_changes', CHANGES_CACHE_MS, force),
    ]);
    if (a) setAnalytics(a);
    if (d) setDiff(d);
  }, []);

  useEffect(() => { navigation?.setOptions?.({ title: t('trending.market', { defaultValue: 'Market' }) }); }, [navigation, t]);

  useEffect(() => {
    let live = true;
    load().finally(() => { if (live) setLoading(false); });
    trackGrowthEvent('market_open', { pro: isPro ? 1 : 0 });
    return () => { live = false; };
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  // A value push (pushAt changes on every tap): the diff past every cache
  // (the card and the "Last value update" card both use it) and the values
  // checked once, so the screen never shows the copy from before the update.
  useEffect(() => {
    let live = true;
    if (pushAt) {
      // Not refresh=true: Blox re-reads values after 6 min anyway (data.json
      // is max-age=0, so the phone revalidates), and a forced run also
      // re-reads the stock settings.
      fetchStockData?.();
      trackGrowthEvent('market_open_push', {});
    }
    fetchValueChangesText(pushAt ? { fresh: true } : { maxAgeMs: 15 * 60 * 1000 }).then((text) => {
      if (!live) return;
      setDiffText(text || null);
      if (pushAt && text) {
        try {
          const d = JSON.parse(text);
          writeCache('value_changes', d);
          setDiff(d);
        } catch (e) { /* keep the copy on screen */ }
      }
    });
    return () => { live = false; };
  }, [pushAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const onRefresh = async () => {
    setRefreshing(true);
    const [, text] = await Promise.all([load(true), fetchValueChangesText({ maxAgeMs: 0 })]);
    if (text) setDiffText(text);
    setRefreshing(false);
  };

  const lockOr = (trigger, key) => {
    if (isPro) { setOpen((o) => ({ ...o, [key]: !o[key] })); return; }
    trackGrowthEvent('market_lock_tap', { spot: trigger });
    setOffer({ visible: true, trigger });
  };

  // Value-change list (owner 2026-12-21): 3 rows, then "See all" opens the
  // first 10 for everyone; the rows past 10 are Pro (paywall spot `spot`).
  const changeRows = (rows, key) =>
    rows.slice(0, !open[key] ? FREE_VALUE_ROWS : isPro ? rows.length : FREE_CHANGE_ROWS);
  const changeMore = (len, key, spot, label) => {
    if (len <= FREE_VALUE_ROWS) return null;
    if (!open[key]) {
      return (
        <MoreButton s={s} locked={false} label={label} onPress={() => {
          trackGrowthEvent('market_changes_expand', { spot, pro: isPro ? 1 : 0 });
          setOpen((o) => ({ ...o, [key]: true }));
        }} />
      );
    }
    return (
      <>
        {!isPro && len > FREE_CHANGE_ROWS && (
          <MoreButton s={s} locked label={label} onPress={() => lockOr(spot, key)} />
        )}
        <MoreButton s={s} locked={false} label={t('market.show_less', { defaultValue: 'Show less' })}
          onPress={() => setOpen((o) => ({ ...o, [key]: false }))} />
      </>
    );
  };

  // ── Check any fruit (Pro) ──
  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return catalog.filter((i) => isMatch(i.name, q)).slice(0, 6);
  }, [query, catalog]);
  const pickFruit = (item) => {
    setQuery('');
    setPicked({ item: { name: item.name }, market: fruitMarket(analytics, diff, item.name) });
    trackGrowthEvent('market_item_check', {});
  };

  const ago = useMemo(() => {
    const ts = analytics?.updatedAt || (analytics?.computedAt ? Date.parse(analytics.computedAt) : 0);
    if (!ts) return '';
    const h = Math.max(0, Math.round((Date.now() - ts) / 3600000));
    return h < 1 ? t('market.updated_now', { defaultValue: 'Updated just now' })
      : h < 48 ? t('market.updated_hours', { defaultValue: 'Updated {{n}} h ago', n: h })
        : t('market.updated_days', { defaultValue: 'Updated {{n}} days ago', n: Math.round(h / 24) });
  }, [analytics, t]);

  const upd = useMemo(() => valueUpdate(diff), [diff]);
  // The player's lists, as on the Values screen (ValueScreen.jsx myOwnedItems).
  const myOwned = useMemo(() => [
    ...(Array.isArray(localState.ownedFruits) ? localState.ownedFruits : []),
    ...(Array.isArray(localState.profileOwnedFruits) ? localState.profileOwnedFruits : []),
  ], [localState.ownedFruits, localState.profileOwnedFruits]);
  const myWishlist = Array.isArray(localState.wishlistFruits) ? localState.wishlistFruits : null;
  const asked = useMemo(() => askedInTrades(analytics), [analytics]);
  const traded = useMemo(() => mostTraded(analytics), [analytics]);
  const hard = useMemo(() => hardToFind(analytics), [analytics]);
  const easy = useMemo(() => easyToFind(analytics), [analytics]);
  const vals = valTab === 'up' ? upd.up : upd.down;
  const fair = fairPct(analytics?.statusDistribution);
  const find = findTab === 'hard' ? hard : easy;
  const permLabel = t('market.perm', { defaultValue: 'Perm' });

  const updDate = upd.days == null ? '' : upd.days === 0
    ? t('market.update_today', { defaultValue: 'Today' })
    : t('market.update_days', { defaultValue: '{{n}} days ago', n: upd.days });

  if (loading && !analytics) {
    return <View style={[s.screen, s.center]}><ActivityIndicator size="large" color={ACCENT} /></View>;
  }

  return (
    <View style={s.screen}>
      <ScrollView contentContainerStyle={s.pad} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        {/* The player's own fruits in the last update (nothing when none moved) */}
        {diffText !== undefined && (
          <MyValueChangesCard owned={myOwned} wishlist={myWishlist} isDarkMode={isDark} diffText={diffText} dismissible={false} />
        )}
        {!analytics ? (
          <View style={s.card}><Text style={s.sub}>{t('market.no_data', { defaultValue: 'Market data could not load. Pull down to try again.' })}</Text></View>
        ) : (
          <>
            {!!ago && <Text style={s.updated}>{ago}</Text>}

            {/* Stats: real counts only */}
            <View style={s.stats}>
              <View style={s.stat}><Text style={s.statNum}>{(analytics.tradeVolume?.thisWeek || 0).toLocaleString()}</Text><Text style={s.statLbl}>{t('market.trades_week', { defaultValue: 'Trades this week' })}</Text></View>
              <View style={s.stat}><Text style={s.statNum}>{(analytics.tradeVolume?.last24h || 0).toLocaleString()}</Text><Text style={s.statLbl}>{t('trending.trades_24h', { defaultValue: 'Trades (24h)' })}</Text></View>
              {fair != null && <View style={s.stat}><Text style={s.statNum}>{fair}%</Text><Text style={s.statLbl}>{t('market.fair_share', { defaultValue: 'Fair trades' })}</Text></View>}
            </View>

            {/* Check any fruit (Pro) */}
            {isPro ? (
              <View style={s.search}>
                <Icon name="search" size={16} color={c.textMuted} />
                <TextInput style={s.searchInput} placeholder={t('market.check_fruit', { defaultValue: 'Check any fruit' })} placeholderTextColor={c.placeholder} value={query} onChangeText={setQuery} autoCorrect={false} />
              </View>
            ) : (
              <TouchableOpacity style={s.search} onPress={() => lockOr('analytics_search', 'search')} activeOpacity={0.8}>
                <Icon name="search" size={16} color={c.textMuted} />
                <Text style={[s.searchInput, { color: c.placeholder }]}>{t('market.check_fruit', { defaultValue: 'Check any fruit' })}</Text>
                <View style={s.proPill}><Text style={s.proText}>PRO</Text></View>
              </TouchableOpacity>
            )}
            {suggestions.length > 0 && (
              <View style={s.card}>
                {suggestions.map((i) => (
                  <TouchableOpacity key={String(i.id || i.name)} onPress={() => pickFruit(i)}>
                    <Row item={{ name: i.name }} right="" s={s} permLabel={permLabel} />
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {picked && (
              <View style={s.card}>
                <View style={s.cardHead}>
                  <Text style={s.cardTitle} numberOfLines={1}>{picked.item.name}</Text>
                  <TouchableOpacity onPress={() => setPicked(null)} hitSlop={8}><Icon name="close" size={18} color={c.textMuted} /></TouchableOpacity>
                </View>
                <Text style={[s.big, picked.market.change && { color: picked.market.change.pct >= 0 ? UP : DOWN }]}>
                  {picked.market.change
                    ? t(picked.market.change.pct >= 0 ? 'market.fruit_value_up' : 'market.fruit_value_down', {
                      defaultValue: picked.market.change.pct >= 0 ? 'Value went up {{pct}}% in the last update' : 'Value went down {{pct}}% in the last update',
                      pct: Math.abs(picked.market.change.pct),
                    })
                    : t('market.fruit_value_same', { defaultValue: 'Value did not change in the last update' })}
                </Text>
                <Text style={s.sub}>{t('market.fruit_counts', { defaultValue: 'This week: asked for in {{asked}} trades, offered in {{offered}}, traded {{traded}} times.', ...picked.market })}</Text>
              </View>
            )}

            {/* Last value update (diff.json) */}
            <View style={s.card}>
              <View style={s.cardHead}>
                <Text style={s.cardTitle}>{t('market.value_update', { defaultValue: 'Last value update' })}</Text>
                {!!updDate && <Text style={[s.cardTag, upd.stale && { color: DOWN }]}>{updDate}</Text>}
              </View>
              {upd.stale && <Text style={s.sub}>{t('market.update_old', { defaultValue: 'No value changes since then. Values are still current.' })}</Text>}
              <Segment s={s} value={valTab} onChange={setValTab} options={[
                { key: 'up', label: `${t('market.went_up', { defaultValue: 'Went up' })} (${upd.up.length})` },
                { key: 'down', label: `${t('market.went_down', { defaultValue: 'Went down' })} (${upd.down.length})` },
              ]} />
              {vals.length === 0 ? (
                <Text style={s.sub}>{t('market.no_changes', { defaultValue: 'No changes this side in the last update.' })}</Text>
              ) : changeRows(vals, 'values').map((x) => (
                <Row key={`${x.name}${x.perm ? 'p' : ''}`} item={x} s={s} permLabel={permLabel}
                  right={`${bloxFormatValue(x.from)} → ${bloxFormatValue(x.to)}  ${x.pct > 0 ? '▲' : '▼'}${Math.abs(x.pct)}%`}
                  rightColor={x.pct > 0 ? UP : DOWN} />
              ))}
              {changeMore(vals.length, 'values', 'analytics_all_movers',
                t('market.see_all_changes', { defaultValue: 'See all {{n}} changes', n: upd.up.length + upd.down.length }))}
            </View>

            {/* Asked for in trades (20+) */}
            {asked.length > 0 && (
              <View style={s.card}>
                <View style={s.cardHead}><Text style={s.cardTitle}>{t('market.asked', { defaultValue: 'Most asked for' })}</Text><Text style={s.cardTag}>{t('market.this_week', { defaultValue: 'This week' })}</Text></View>
                <Text style={s.sub}>{t('market.asked_sub', { defaultValue: 'Fruits players want most in their trade posts ({{n}}+ posts).', n: MIN_TRADES })}</Text>
                {(open.asked ? asked : asked.slice(0, FREE_ROWS)).map((x) => (
                  <Row key={x.name} item={x} s={s} permLabel={permLabel} right={t('market.trades_n', { defaultValue: '{{n}} trades', n: x.count })} />
                ))}
                {asked.length > FREE_ROWS && (
                  <MoreButton s={s} locked={!isPro} onPress={() => lockOr('analytics_full_demand', 'asked')} label={open.asked ? t('market.show_less', { defaultValue: 'Show less' }) : t('market.see_full', { defaultValue: 'See the full list' })} />
                )}
              </View>
            )}

            {/* Most traded */}
            {traded.length > 0 && (
              <View style={s.card}>
                <View style={s.cardHead}><Text style={s.cardTitle}>{t('market.most_traded', { defaultValue: 'Most traded' })}</Text><Text style={s.cardTag}>{t('market.this_week', { defaultValue: 'This week' })}</Text></View>
                {traded.slice(0, FREE_ROWS).map((x) => (
                  <Row key={x.name} item={x} s={s} permLabel={permLabel} right={t('market.trades_n', { defaultValue: '{{n}} trades', n: x.count })} />
                ))}
              </View>
            )}

            {/* Hard / easy to find */}
            {(hard.length > 0 || easy.length > 0) && (
              <View style={s.card}>
                <View style={s.cardHead}><Text style={s.cardTitle}>{t('market.find_title', { defaultValue: 'Hard or easy to find' })}</Text><Text style={s.cardTag}>{t('market.this_week', { defaultValue: 'This week' })}</Text></View>
                <Segment s={s} value={findTab} onChange={setFindTab} options={[
                  { key: 'hard', label: t('market.hard', { defaultValue: 'Hard to find' }) },
                  { key: 'easy', label: t('market.easy', { defaultValue: 'Easy to find' }) },
                ]} />
                {(open[findTab] ? find.slice(0, 30) : find.slice(0, FREE_VALUE_ROWS)).map((x) => (
                  <Row key={x.name} item={x} s={s} permLabel={permLabel}
                    right={findTab === 'hard'
                      ? t('market.want_offer', { defaultValue: '{{want}} want · {{offer}} offer', want: x.want, offer: x.offer })
                      : t('market.offered_n', { defaultValue: 'Offered {{n}} times', n: x.count })} />
                ))}
                {find.length > FREE_VALUE_ROWS && (
                  <MoreButton s={s} locked={!isPro}
                    onPress={() => lockOr(findTab === 'hard' ? 'analytics_demand_supply' : 'analytics_full_supply', findTab)}
                    label={open[findTab] ? t('market.show_less', { defaultValue: 'Show less' }) : t('market.see_full', { defaultValue: 'See the full list' })} />
                )}
              </View>
            )}

            <Text style={s.foot}>{t('market.footer', { defaultValue: 'Based on {{n}} trades posted in the app this week. Counts are real, not estimates.', n: (analytics.tradeVolume?.thisWeek || 0).toLocaleString() })}</Text>
          </>
        )}
      </ScrollView>

      <ScreenBottomBanner background={c.bg} collapsible />
      <SubscriptionScreen
        trigger={offer.trigger}
        visible={offer.visible}
        onClose={() => setOffer({ visible: false, trigger: null })}
        track="Analytics"
        showoffer={!single_offer_wall}
        oneWallOnly={single_offer_wall}
      />
    </View>
  );
};

const makeStyles = (c, isDark) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  updated: { fontSize: 11, color: c.textSecondary, textAlign: 'right' },
  pad: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 40, gap: 10 },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, minWidth: 0, borderRadius: 14, padding: 10, backgroundColor: isDark ? c.bgAlt : '#fff' },
  statNum: { fontSize: 18, fontWeight: '800', color: c.text },
  statLbl: { fontSize: 11, color: c.textSecondary, marginTop: 2 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingHorizontal: 12, height: 44, borderWidth: 1, borderColor: c.border, backgroundColor: isDark ? c.bgAlt : '#fff' },
  searchInput: { flex: 1, fontSize: 14, color: c.text },
  proPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: '#F59E0B' },
  proText: { color: '#fff', fontSize: 10, fontWeight: '900' },
  card: { borderRadius: 16, padding: 12, backgroundColor: isDark ? c.bgAlt : '#fff' },
  cardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 2 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: c.text, flexShrink: 1 },
  cardTag: { fontSize: 11, color: c.textSecondary },
  sub: { fontSize: 12, color: c.textSecondary, marginBottom: 6, lineHeight: 17 },
  big: { fontSize: 15, fontWeight: '800', color: c.text, marginVertical: 4 },
  seg: { flexDirection: 'row', borderRadius: 10, padding: 3, marginVertical: 6, backgroundColor: isDark ? c.bgElevated : '#F1F5F9' },
  segBtn: { flex: 1, borderRadius: 8, paddingVertical: 7, alignItems: 'center' },
  segOn: { backgroundColor: isDark ? c.bgAlt : '#fff' },
  segText: { fontSize: 13, fontWeight: '700', color: c.textSecondary },
  segTextOn: { color: c.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
  rowImg: { width: 34, height: 34, borderRadius: 8 },
  rowName: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '600', color: c.text },
  perm: { fontSize: 11, fontWeight: '800', color: '#c48f00' },
  rowRight: { fontSize: 12.5, fontWeight: '700', color: c.textSecondary, flexShrink: 0, maxWidth: '58%' },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: c.border },
  moreText: { fontSize: 13, fontWeight: '700', color: c.textSecondary },
  foot: { fontSize: 11, color: c.textSecondary, textAlign: 'center', marginTop: 4, paddingHorizontal: 16 },
});

export default AnalyticsScreen;
