/**
 * MoreHubScreen.jsx — the card hub (Values ▸ More). Ported from Adopt Me's
 * More tab (adoptme-jan7/Code/More/MoreHubScreen.jsx, 2026-10-07). In Blox it
 * replaces the old top tabs (Code/ValuesScreen/TopTabs.js): the Values tile
 * opens the values list straight away, and its header's More button opens
 * this hub (owner decision, 2026-10-07).
 *
 * Since 2026-10-08 it is also the More bottom tab (it replaced the Stock tab),
 * so Stock leads with the first full-width card (it is why most players open
 * the app), then Codes; the rest share a two-column grid. Icons come from
 * scripts/more-hub/make-icons.mjs. `showBack` is false when the hub is the
 * tab's first screen.
 *
 * 2026-11-27 (as Adopt Me, owner's "Option A" even icon grid): under the two
 * hero cards, three groups of 3-per-row icon tiles — Tools, Community (the
 * Leaderboard / Friends / Mods / Cosmetics quick actions and Invite moved
 * here from Home) and Staff. Market (was hidden behind isNoman) is a tool.
 */

import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Image, Share, Platform } from 'react-native';
import SignInDrawer from '../Firebase/SigninDrawer';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { useGlobalState } from '../GlobelStats';
import { getThemeColors } from '../Helper/themeColors';
import { useHaptic } from '../Helper/HepticFeedBack';
import config from '../Helper/Environment';
import ThemeHeader from '../Design/componenets/ThemeHeader';
import ScreenBottomBanner from '../Ads/ScreenBottomBanner';

export const MORE_ICONS = {
  more: require('../../assets/more-hub/more.png'),
  stock: require('../../assets/more-hub/stock.png'),
  codes: require('../../assets/more-hub/codes.png'),
  tierlist: require('../../assets/more-hub/tierlist.png'),
  wallpaper: require('../../assets/more-hub/wallpaper.png'),
  scammer: require('../../assets/more-hub/scammer.png'),
  news: require('../../assets/more-hub/news.png'),
  analytics: require('../../assets/more-hub/analytics.png'),
  birthdays: require('../../assets/more-hub/birthdays.png'),
  reports: require('../../assets/more-hub/reports.png'),
  admin: require('../../assets/more-hub/admin.png'),
  dashboard: require('../../assets/more-hub/dashboard.png'),
  leaderboard: require('../../assets/home-actions/leaderboard.png'),
  friends: require('../../assets/home-actions/friends.png'),
  mods: require('../../assets/home-actions/mods.png'),
  cosmetics: require('../../assets/home-actions/cosmetics.png'),
  invite: require('../../assets/home-cards/gift.png'),
};

const COLUMNS = 3;
const rowsOf = (items) => {
  const rows = [];
  for (let i = 0; i < items.length; i += COLUMNS) rows.push(items.slice(i, i + COLUMNS));
  return rows;
};

// A full-width gradient card. `tone` picks the palette (styles.hero_<tone>).
const HeroCard = ({ tone, title, sub, button, icon, onPress }) => (
  <TouchableOpacity style={[styles.hero, styles[`hero_${tone}`]]} onPress={onPress} activeOpacity={0.88}>
    <View style={styles.heroGlow} />
    <View style={styles.flex1}>
      <Text style={styles.heroTitle}>{title}</Text>
      <Text style={styles.heroSub} numberOfLines={2}>{sub}</Text>
      <View style={styles.heroBtn}>
        <Text style={[styles.heroBtnText, styles[`heroInk_${tone}`]]}>{button}</Text>
        <Icon name="arrow-forward" size={13} color={HERO_INK[tone]} />
      </View>
    </View>
    <Image resizeMethod="resize" source={icon} style={styles.heroIcon} resizeMode="contain" />
  </TouchableOpacity>
);

const HERO_INK = { stock: '#6D28D9', codes: '#B45309' };

const MoreHubScreen = ({ navigation, showBack = true }) => {
  const { t } = useTranslation();
  const { theme, isAdmin, isSeniorMod, isModerator, isUserBlocked } = useGlobalState();
  const isStaff = !!(isAdmin || isSeniorMod || isModerator);
  const { triggerHapticFeedback } = useHaptic();
  const isDarkMode = theme === 'dark';
  const c = getThemeColors(isDarkMode);

  const { user } = useGlobalState();
  const [signinMessage, setSigninMessage] = useState('');
  const signedIn = (fn, msg) => () => (user?.id ? fn() : setSigninMessage(msg));

  const invite = async () => {
    triggerHapticFeedback('impactLight');
    const link = Platform.OS === 'ios' ? config.IOsShareLink : config.andriodShareLink;
    try { await Share.share({ message: t('home_tab.share_message', { defaultValue: `Check out Blox Fruit Values Calculator! ${link}`, link }) }); } catch (_) { /* dismissed */ }
  };

  // Most-used first (GA4 monthly users, 30 Oct – 26 Nov 2026).
  const groups = useMemo(() => {
    const tools = [
      // Tier list (2026-12-15): "tier list" is a top search in every country.
      { key: 'tierlist', label: t('tier_list.title'), screen: 'MoreTierList' },
      { key: 'analytics', label: t('trending.market', { defaultValue: 'Market' }), screen: 'Analytics' },
      { key: 'scammer', label: t('more_hub.scammer_title'), screen: 'MoreScammers' },
      { key: 'wallpaper', label: t('more_hub.wallpaper_title'), screen: 'MoreWallpapers' },
      { key: 'news', label: t('more_hub.news_title'), screen: 'MoreNews' },
      { key: 'reports', label: t('reports.title'), screen: 'MoreReport' },
    ];
    const community = [
      { key: 'birthdays', label: t('birthdays.title'), screen: 'Birthdays' },
      { key: 'leaderboard', label: t('home_tab.action_leaderboard', { defaultValue: 'Leaderboard' }), screen: 'LeaderboardStack' },
      { key: 'cosmetics', label: t('home_tab.action_cosmetics', { defaultValue: 'My Cosmetics' }), onPress: signedIn(() => open('CosmeticsScreen'), t('home_tab.signin_cosmetics', { defaultValue: 'Sign in to access cosmetics' })) },
      { key: 'mods', label: t('home_tab.action_mods', { defaultValue: 'Mods' }), screen: 'ModsScreen' },
      { key: 'friends', label: t('home_tab.action_friends', { defaultValue: 'Friends' }), onPress: signedIn(() => open('SocialDashboardScreen'), t('home_tab.signin_friends', { defaultValue: 'Sign in to see friends' })) },
      { key: 'invite', label: t('more_hub.invite', { defaultValue: 'Invite friends' }), onPress: invite },
    ];
    // Staff-only tiles (Mod, Senior Mod, Admin), left in English like the rest
    // of the staff tools. The Admin Dashboard moved here from the public chat
    // header (2026-10-22); like that button it is hidden while banned.
    const staff = [];
    if (isStaff && !isUserBlocked) staff.push({ key: 'dashboard', label: 'Admin Dashboard', screen: 'MoreAdminDashboard' });
    // Complaints & ideas inbox: Senior Mods and Admins only (owner, 2026-10-22).
    if (isAdmin || isSeniorMod) staff.push({ key: 'admin', label: 'Reports inbox', screen: 'MoreAdmin' });
    return { tools, community, staff };
  }, [t, isStaff, isAdmin, isSeniorMod, isUserBlocked, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (screen) => {
    triggerHapticFeedback('impactLight');
    navigation.navigate(screen);
  };

  const tileBg = isDarkMode ? c.cardBg : '#FFFFFF';
  const grid = (items) => rowsOf(items).map((row) => (
    <View key={row[0].key} style={styles.gridRow}>
      {row.map((item) => (
        <TouchableOpacity
          key={item.key}
          style={[styles.tile, { backgroundColor: tileBg, borderColor: c.cardBorder }]}
          onPress={item.onPress || (() => open(item.screen))}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={item.label}
        >
          <Image resizeMethod="resize" source={MORE_ICONS[item.key]} style={styles.tileIcon} resizeMode="contain" />
          <Text style={[styles.tileLabel, { color: c.text }]} numberOfLines={2}>{item.label}</Text>
        </TouchableOpacity>
      ))}
      {Array.from({ length: COLUMNS - row.length }, (_, i) => <View key={`pad${i}`} style={styles.tileSpacer} />)}
    </View>
  ));

  return (
    <View style={[styles.flex1, { backgroundColor: c.bg }]}>
      <ThemeHeader title={t('more_hub.title')} showBack={showBack} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* "What can I get?" trade advisor (2026-12-11, port of MM2's first
            More card). Slim, so Stock still leads on the first screen. */}
        <TouchableOpacity
          style={[styles.advisor, isDarkMode ? styles.advisorDark : styles.advisorLight]}
          onPress={() => { triggerHapticFeedback('impactLight'); navigation.navigate('TradeAdvisor', { entry: 'more' }); }}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <View style={styles.advisorIcon}><Icon name="sparkles" size={18} color="#fff" /></View>
          <View style={styles.flexText}>
            <Text style={[styles.advisorTitle, { color: c.text }]} numberOfLines={1}>{t('advisor.title', { defaultValue: 'What can I get?' })}</Text>
            <Text style={[styles.advisorSub, isDarkMode ? styles.advisorInkDark : styles.advisorInkLight]} numberOfLines={1}>{t('advisor.entry_sub', { defaultValue: 'See what your fruits can trade for' })}</Text>
          </View>
          <Icon name="chevron-forward" size={16} color={isDarkMode ? '#FBBF24' : '#B45309'} />
        </TouchableOpacity>
        <HeroCard
          tone="stock"
          title={t('tabs.stock', { defaultValue: 'Stock' })}
          sub={t('more_hub.stock_desc')}
          button={t('more_hub.stock_button')}
          icon={MORE_ICONS.stock}
          onPress={() => open('MoreStock')}
        />
        <HeroCard
          tone="codes"
          title={t('more_hub.codes_title')}
          sub={t('more_hub.codes_desc')}
          button={t('more_hub.browse')}
          icon={MORE_ICONS.codes}
          onPress={() => open('MoreCodes')}
        />

        <Text style={[styles.groupTitle, { color: c.textSecondary }]}>{t('more_hub.tools', { defaultValue: 'Tools' })}</Text>
        {grid(groups.tools)}

        <Text style={[styles.groupTitle, { color: c.textSecondary }]}>{t('more_hub.community', { defaultValue: 'Community' })}</Text>
        {grid(groups.community)}

        {groups.staff.length > 0 && (
          <>
            <Text style={[styles.groupTitle, { color: c.textSecondary }]}>Staff</Text>
            {grid(groups.staff)}
          </>
        )}

        <TouchableOpacity style={styles.guidesLink} onPress={() => open('GuidesScreen')} activeOpacity={0.7}>
          <Icon name="help-circle-outline" size={16} color={c.textSecondary} />
          <Text style={[styles.guidesText, { color: c.textSecondary }]}>{t('guides.link_text', { defaultValue: 'How It Works' })}</Text>
        </TouchableOpacity>
      </ScrollView>
      <ScreenBottomBanner background={c.bg} />
      <SignInDrawer
        visible={!!signinMessage}
        onClose={() => setSigninMessage('')}
        selectedTheme={{ colors: { background: c.bg, text: c.text } }}
        screen="More"
        message={signinMessage}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  flexText: { flex: 1, minWidth: 0 },
  advisor: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, borderWidth: 1, marginBottom: 12 },
  advisorLight: { backgroundColor: '#FFF7E6', borderColor: '#FDE3B0' },
  advisorDark: { backgroundColor: 'rgba(245,158,11,0.14)', borderColor: 'rgba(245,158,11,0.3)' },
  advisorInkLight: { color: '#B45309' },
  advisorInkDark: { color: '#FBBF24' },
  advisorIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#F59E0B', alignItems: 'center', justifyContent: 'center' },
  advisorTitle: { fontSize: 15, fontWeight: '800' },
  advisorSub: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 },
  groupTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 8, marginBottom: 8, marginLeft: 4 },
  gridRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  tile: { flex: 1, flexBasis: 0, minWidth: 0, minHeight: 100, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 12, paddingBottom: 10, paddingHorizontal: 6, gap: 6 },
  // Same padding + border as a tile, so a short row splits evenly.
  tileSpacer: { flex: 1, flexBasis: 0, minWidth: 0, paddingHorizontal: 6, borderWidth: 1, borderColor: 'transparent' },
  tileIcon: { width: 46, height: 46 },
  tileLabel: { fontSize: 12.5, fontWeight: '700', textAlign: 'center', lineHeight: 16 },
  guidesLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 16 },
  guidesText: { fontSize: 13, fontWeight: '500' },

  hero: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    padding: 18, paddingRight: 10, borderRadius: 22, marginBottom: 12, overflow: 'hidden',
  },
  hero_stock: {
    backgroundColor: '#7C3AED',
    backgroundImage: 'linear-gradient(135deg, #A855F7 0%, #7C3AED 45%, #4338CA 100%)',
  },
  hero_codes: {
    backgroundColor: '#F59E0B',
    backgroundImage: 'linear-gradient(135deg, #FBBF24 0%, #F59E0B 45%, #EA580C 100%)',
  },
  heroGlow: {
    position: 'absolute', right: -30, top: -40, width: 170, height: 170, borderRadius: 85,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  heroTitle: { color: '#fff', fontSize: 20, fontWeight: '800' },
  heroSub: { color: 'rgba(255,255,255,0.92)', fontSize: 12.5, lineHeight: 17, marginTop: 4 },
  heroBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start',
    marginTop: 12, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, backgroundColor: '#fff',
  },
  heroBtnText: { fontSize: 12.5, fontWeight: '800' },
  heroInk_stock: { color: HERO_INK.stock },
  heroInk_codes: { color: HERO_INK.codes },
  heroIcon: { width: 96, height: 96 },

  row: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  card: {
    flex: 1, minHeight: 148, padding: 14, borderRadius: 20, borderWidth: 1, overflow: 'hidden',
  },
  cardSpacer: { flex: 1 },
  cardWash: { position: 'absolute', left: 0, right: 0, top: 0, height: 74 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 },
  cardIcon: { width: 52, height: 52 },
  chevron: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  cardDesc: { fontSize: 11.5, lineHeight: 15, marginTop: 3 },
});

export default MoreHubScreen;
