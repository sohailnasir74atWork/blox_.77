import React, { useMemo, useCallback, useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert,
  Image, Platform, Dimensions, Share, StatusBar, Modal, Animated, Linking, AppState,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome from 'react-native-vector-icons/FontAwesome6';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useGlobalState } from '../GlobelStats';
import { useLocalState } from '../LocalGlobelStats';
import config from '../Helper/Environment';
import { useTranslation } from 'react-i18next';
import { setAppLanguage } from '../../i18n';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { doc, getDoc } from '@react-native-firebase/firestore';
import { ref as dbRef, get as dbGet } from '@react-native-firebase/database';
import { getServerTime, getServerTimeQuick } from '../Helper/serverTime';

import { getStarStatus } from '../Engagement/starUtils';
import { getLevelFromXP, getXPProgress, getLevelTitle } from '../Engagement/xpUtils';

import LinearGradient from 'react-native-linear-gradient';
import SignInDrawer from '../Firebase/SigninDrawer';
import { isNew as isNewBadge, markSeen as markSeenBadge } from './newBadges';
import MarketSnapshot from './MarketSnapshot';
import StatusFeed from '../Design/StatusFeed';
import FramedAvatar from '../ChatScreen/GroupChat/FramedAvatar';
import { getCachedAvatar } from '../Helper/cosmeticsCache';
import { getActiveCosmetics } from '../Engagement/shopUtils';
import GameLeaderboard from '../Engagement/GameLeaderboard';
import BirthdayHomeCard from '../Birthdays/BirthdayHomeCard';
import FruitCardsHomeCard from '../FruitCards/FruitCardsHomeCard';
import { openReportForm } from '../Reports/openReportForm';
import { requestCalc, CALC_REQUEST } from '../Homescreen/calcRequests';
import BannerAdComponent from '../Ads/bannerAds';
import SubscriptionScreen from '../SettingScreen/OfferWall';
import { trackGrowthEvent } from '../Helper/growthAnalytics';


const { width } = Dimensions.get('window');
const TILE_MARGIN = 4;
const TILE = (width - 32 - TILE_MARGIN * 10) / 5; // 5 per row

const formatValue = (v) => {
  if (!v || typeof v !== 'number') return '0';
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  if (v < 1) return v.toFixed(2);
  return v % 1 === 0 ? v.toString() : v.toFixed(2);
};

const AVAILABLE_LANGUAGES = [
  { code: 'en', name: 'English', flag: '🇺🇸' },
  { code: 'es', name: 'Español', flag: '🇪🇸' },
  { code: 'pt', name: 'Português', flag: '🇧🇷' },
  { code: 'fr', name: 'Français', flag: '🇫🇷' },
  { code: 'de', name: 'Deutsch', flag: '🇩🇪' },
  { code: 'fil', name: 'Filipino', flag: '🇵🇭' },
  { code: 'vi', name: 'Tiếng Việt', flag: '🇻🇳' },
  { code: 'id', name: 'Bahasa Indonesia', flag: '🇮🇩' },
  { code: 'ru', name: 'Русский', flag: '🇷🇺' },
  { code: 'ar', name: 'العربية', flag: '🇸🇦' },
  { code: 'ja', name: '日本語', flag: '🇯🇵' },
];



// The two Home-focus reads below (user_profiles/{me} for owned fruits, RTDB
// active cosmetics) ran on EVERY focus of the Home tab. Serve the last result
// for 10 min per uid instead; the first focus for a uid (and any uid change)
// still reads immediately and the screen shows the same data.
const HOME_FOCUS_REFRESH_MS = 10 * 60 * 1000;
const ownedFruitsFocusCache = new Map(); // uid -> { ts, ownedFruits }
const cosmeticsFocusCache = new Map();   // uid -> { ts, cosmetics }

const HomeTabScreen = ({ selectedTheme }) => {
  const { theme, user, appdatabase, firestoreDB, strikeInfo, muteInfo, isUserBlocked, isUserMuted, proGranted, single_offer_wall } = useGlobalState();
  const [showOfferWall, setShowOfferWall] = useState(false);
  // Which spot opened the wall (paywall_trigger in growthAnalytics.js).
  const [offerTrigger, setOfferTrigger] = useState(null);
  const openOfferWall = (spot) => { setOfferTrigger(spot); setShowOfferWall(true); };
  const { localState, updateLocalState } = useLocalState();
  const { t, i18n } = useTranslation();
  const navigation = useNavigation();
  const isDarkMode = theme === 'dark';
  const insets = useSafeAreaInsets();

  const [canClaimStar, setCanClaimStar] = useState(false);
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [userXP, setUserXP] = useState({ total: 0, level: 1 });
  const starPulse = useRef(new Animated.Value(1)).current;
  const [isSigninDrawerVisible, setSigninDrawerVisible] = useState(false);
  const [, bumpBadges] = useState(0); // re-render after a NEW tag is marked seen (newBadges)
  const [signinMessage, setSigninMessage] = useState('');
  const [ownedFruits, setOwnedFruits] = useState([]);
  const [myCosmetics, setMyCosmetics] = useState(null);
  const [showGameLeaderboard, setShowGameLeaderboard] = useState(false);

  // Helper: require sign-in before performing action
  const requireSignIn = (action, message) => {
    const finalMessage = message || t('home_tab.sign_in_default', { defaultValue: 'Sign in to continue' });
    if (!user?.id) {
      setSigninMessage(finalMessage);
      setSigninDrawerVisible(true);
      return;
    }
    action();
  };

  const currentLang = AVAILABLE_LANGUAGES.find(l => l.code === i18n.language) || AVAILABLE_LANGUAGES[0];

  const changeLanguage = async (langCode) => {
    setAppLanguage(langCode);
    setShowLangPicker(false);
  };

  const heroGradient = isDarkMode
    ? ['#1a1035', '#2d1b69', '#1a1035']
    : [config.colors.primary, '#4f46e5', '#6366f1'];

  // Set status bar light text when Home screen is focused
  useFocusEffect(
    useCallback(() => {
      StatusBar.setBarStyle('light-content', true);
      return () => {
        StatusBar.setBarStyle(isDarkMode ? 'light-content' : 'dark-content', true);
      };
    }, [isDarkMode])
  );

  // Fetch/refresh owned fruits on focus for portfolio value (at most once per
  // 10 min per uid — see ownedFruitsFocusCache)
  useFocusEffect(
    useCallback(() => {
      if (!user?.id || !firestoreDB) return;
      const uid = user.id;
      const cached = ownedFruitsFocusCache.get(uid);
      if (cached && (Date.now() - cached.ts) < HOME_FOCUS_REFRESH_MS) {
        if (Array.isArray(cached.ownedFruits)) setOwnedFruits(cached.ownedFruits);
        return;
      }
      (async () => {
        try {
          let snap = await getDoc(doc(firestoreDB, 'user_profiles', uid));
          const fromProfiles = snap.exists();
          if (!fromProfiles) snap = await getDoc(doc(firestoreDB, 'reviews', uid));
          let fruits = null;
          if (snap.exists()) {
            fruits = Array.isArray(snap.data()?.ownedFruits) ? snap.data().ownedFruits : [];
            setOwnedFruits(fruits);
            // Phone copy for the Values screen's "Your items that changed" card
            // (this read already happens on Home; no extra cost). Only from
            // user_profiles, the list's real home.
            if (fromProfiles) updateLocalState('ownedFruits', fruits);
          }
          ownedFruitsFocusCache.set(uid, { ts: Date.now(), ownedFruits: fruits });
        } catch (e) { console.warn('[Home] fetch fruits:', e?.message); }
      })();
    }, [user?.id, firestoreDB, updateLocalState])
  );

  // Fetch active cosmetics on focus (at most once per 10 min per uid)
  useFocusEffect(
    useCallback(() => {
      if (!user?.id || !appdatabase) return;
      const uid = user.id;
      const cached = cosmeticsFocusCache.get(uid);
      if (cached && (Date.now() - cached.ts) < HOME_FOCUS_REFRESH_MS) {
        setMyCosmetics(cached.cosmetics);
        return;
      }
      getActiveCosmetics(appdatabase, uid)
        .then((cosmetics) => {
          cosmeticsFocusCache.set(uid, { ts: Date.now(), cosmetics });
          setMyCosmetics(cosmetics);
        })
        .catch(() => {});
    }, [user?.id, appdatabase])
  );

  // XP: read when Home is shown (at most once a minute) instead of a
  // session-long RTDB listener (2026-12-03, Firebase cost cut). XP only
  // changes after a game, and the player comes back to Home to see it.
  const xpReadAtRef = useRef({ uid: null, at: 0 });
  useFocusEffect(
    useCallback(() => {
      if (!user?.id || !appdatabase) return;
      const last = xpReadAtRef.current;
      if (last.uid === user.id && Date.now() - last.at < 60000) return;
      xpReadAtRef.current = { uid: user.id, at: Date.now() };
      dbGet(dbRef(appdatabase, `users/${user.id}/xp`))
        .then((snap) => {
          if (snap.exists()) {
            const data = snap.val();
            setUserXP({ total: data.total || 0, level: data.level || 1 });
          }
        })
        .catch(() => {});
    }, [user?.id, appdatabase])
  );

  // Star badge pulse animation
  useEffect(() => {
    if (canClaimStar) {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(starPulse, { toValue: 1.4, duration: 500, useNativeDriver: true }),
          Animated.timing(starPulse, { toValue: 1, duration: 500, useNativeDriver: true }),
        ])
      );
      pulse.start();
      return () => pulse.stop();
    }
  }, [canClaimStar]);

  // Check if daily star is claimable
  useEffect(() => {
    if (!user?.id || !appdatabase) return;
    getStarStatus(appdatabase, user.id).then(s => setCanClaimStar(!!s?.canClaim));
  }, [user?.id, appdatabase]);

  // Ban-card countdown freshness.
  //
  // The card uses getServerTimeQuick() — Date.now() + cached probe offset.
  // If the user rolls their device clock forward, that offset goes stale
  // and the displayed countdown drops to 0 ("Expired") even though the
  // ban gate (which force-probes server time) is still blocking access.
  //
  // Two things to fix:
  //   1) Force a fresh probe on mount + AppState 'active' + every 60s, so
  //      the offset is corrected within seconds of the user reopening the
  //      app or every minute while it sits open.
  //   2) Tick a state variable so the inline countdown re-renders against
  //      the now-fresh offset.
  const [serverTimeTick, setServerTimeTick] = useState(0);
  const showModCard = isUserBlocked || isUserMuted;
  useEffect(() => {
    if (!showModCard || !appdatabase) return;

    let cancelled = false;
    const probeUid = user?.id || 'anon';

    const refresh = async () => {
      try {
        await getServerTime(appdatabase, probeUid, true);
      } catch (_) { /* fall through — keep prior offset */ }
      if (!cancelled) setServerTimeTick((t) => t + 1);
    };

    refresh();
    const interval = setInterval(refresh, 60_000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });

    return () => {
      cancelled = true;
      clearInterval(interval);
      sub.remove();
    };
  }, [showModCard, appdatabase, user?.id]);

  // Parse fruit data for value lookup
  const parsedData = useMemo(() => {
    try {
      const raw = localState?.data;
      if (!raw) return [];
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return typeof parsed === 'object' && parsed !== null ? Object.values(parsed) : [];
    } catch { return []; }
  }, [localState?.data]);

  const lookupFruitValue = useCallback((fruit) => {
    if (!fruit?.name || parsedData.length === 0) return Number(fruit?.value) || 0;
    const fruitName = (fruit.name || '').toLowerCase().trim();
    const item = parsedData.find(d => (d?.name || '').toLowerCase().trim() === fruitName);
    if (!item) return Number(fruit?.value) || 0;
    if (fruit.type === 'p') return Number(item.permValue || item.value) || 0;
    return Number(item.rvalue || item.value) || 0;
  }, [parsedData]);

  const portfolioValue = useMemo(() =>
    ownedFruits.reduce((s, f) => s + lookupFruitValue(f), 0)
    , [ownedFruits, lookupFruitValue]);

  // Quick Action Items
  // Quick actions (simpler Home, 2026-11-27, as Adopt Me): the tools players
  // open every day. Values / Scanner land in the Calculator tab
  // (calcRequests.js); Stock and Codes were only in More. Leaderboard,
  // Friends, Mods and Cosmetics (each under 6% of monthly users, GA4
  // 30 Oct – 26 Nov) moved to More ▸ Community.
  const openMore = useCallback((screen) => navigation.navigate('More', { screen, initial: false }), [navigation]);
  const quickActions = useMemo(() => [
    { key: 'values', icon: 'lemon', image: require('../../assets/home-actions/values.png'), label: t('home_tab.action_values', { defaultValue: 'Values' }), color: '#2563EB', onPress: () => { requestCalc(CALC_REQUEST.VALUES); navigation.navigate('Calculator'); } },
    { key: 'scanner', icon: 'camera', image: require('../../assets/home-actions/scanner.png'), label: t('home_tab.action_scanner', { defaultValue: 'Scanner' }), color: '#6366F1', onPress: () => { requestCalc(CALC_REQUEST.SCANNER); navigation.navigate('Calculator'); } },
    { key: 'stock', icon: 'store', image: require('../../assets/more-hub/stock.png'), label: t('tabs.stock', { defaultValue: 'Stock' }), color: '#7C3AED', onPress: () => openMore('MoreStock') },
    { key: 'codes', icon: 'gift', image: require('../../assets/more-hub/codes.png'), label: t('more_hub.codes_title', { defaultValue: 'Codes' }), color: '#D97706', onPress: () => openMore('MoreCodes') },
    { key: 'stars', icon: 'star', image: require('../../assets/home-actions/stars.png'), label: t('home_tab.action_stars', { defaultValue: 'Stars' }), color: '#FB923C', onPress: () => requireSignIn(() => navigation.navigate('BadgesScreen'), t('home_tab.signin_claim_stars', { defaultValue: 'Sign in to claim stars' })), hasBadge: canClaimStar },
  ], [t, i18n.language, navigation, canClaimStar, user?.id, openMore]);

  // XP computed values
  const currentLevel = useMemo(() => getLevelFromXP(userXP.total), [userXP.total]);
  const xpProgress = useMemo(() => getXPProgress(userXP.total), [userXP.total]);

  // Greeting based on time of day
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour < 12) return t('home_tab.good_morning', { defaultValue: 'Good Morning' });
    if (hour < 17) return t('home_tab.good_afternoon', { defaultValue: 'Good Afternoon' });
    return t('home_tab.good_evening', { defaultValue: 'Good Evening' });
  }, [t, i18n.language]);

  // ── Game navigation — ads are handled at end of round inside GameScreen ──
  const handleGamePress = useCallback((game) => {
    trackGrowthEvent('game_open', { game: String(game.id), signed_in: user?.id ? 1 : 0 }); // analytics 2026-11-27
    // Value Guess works signed out; the screen asks for sign-in only for stars.
    if (game.id === 'valueguess') { navigation.navigate('ValueGuess'); return; }
    requireSignIn(() => {
      if (game.id === 'raid') { markSeenBadge('raid'); bumpBadges((n) => n + 1); }
      if (game.gameId) {
        navigation.navigate('GameScreen', { gameId: game.gameId, title: `${game.emoji} ${game.label}`, color: game.color });
      } else {
        navigation.navigate(game.screen);
      }
    }, t('home.home_tab_screen.signin_play'));
  }, [navigation, user?.id, t]);



  return (
    <View style={{ flex: 1, backgroundColor: selectedTheme.colors.background }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        bounces={true}
        overScrollMode="never"
      >
        {/* Extends the dark top gradient infinitely upwards for smooth iOS rubber-banding */}
        <View style={{ position: 'absolute', top: -1000, left: 0, right: 0, height: 1000, backgroundColor: heroGradient[0] }} />

        {/* HERO WELCOME BANNER */}
        <LinearGradient
          colors={heroGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.heroBanner, { paddingTop: insets.top + 12 }]}
        >

          <View style={styles.heroContent}>
            <View style={styles.heroTextWrap}>
              <Text style={styles.heroGreeting}>{greeting}</Text>
              <Text style={styles.heroName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}>
                {user?.displayName || t('home_tab.fruit_trader_default', { defaultValue: 'Fruit Trader' })}
              </Text>
            </View>
            {/* Settings */}
            <View style={styles.heroRightGroup}>
              {/* Find players (2026-12-03): one-tap entry to the existing
                  More ▸ Friends ▸ Discover search; no new reads until the
                  player submits a search. */}
              <TouchableOpacity
                accessibilityRole="button" accessibilityLabel={t('home_tab.find_players', { defaultValue: 'Find players' })}
                onPress={() => requireSignIn(() => navigation.navigate('SocialDashboardScreen', { initialTab: 'search' }), t('home_tab.signin_friends', { defaultValue: 'Sign in to see friends' }))}
                style={styles.heroSearchBtn}>
                <FontAwesome name="magnifying-glass" size={20} color="#fff" />
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button" accessibilityLabel={t('home.home_tab_screen.choose_language_a11y')}
                onPress={() => setShowLangPicker(true)}
                style={{padding: 10, minWidth: 44, minHeight: 44, justifyContent: 'center'}}>
                <Text style={{fontSize: 22}}>{currentLang.flag}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => navigation.navigate('Setting')}
                activeOpacity={0.8}
              >
                {user?.avatar || getCachedAvatar() ? (
                  <FramedAvatar
                    avatarUri={user?.avatar || getCachedAvatar()}
                    frame={myCosmetics?.profileFrame || null}
                    isDarkMode={isDarkMode}
                    avatarSize={45}
                  />
                ) : (
                  <View style={{ width: 45, height: 45, borderRadius: 22.5, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                    <FontAwesome name="user" size={20} color="rgba(255,255,255,0.7)" solid />
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* XP Card */}
          <View style={[styles.xpCard]}>
            <View style={styles.xpCardRow}>
              <View style={styles.xpCardLeft}>
                <Text style={[styles.xpLevelEmoji]}>{currentLevel.emoji}</Text>
                <View>
                  <Text style={[styles.xpCardTitle, { color: isDarkMode ? config.darkColors.textPrimary : '#fff' }]}>{getLevelTitle(currentLevel)}</Text>
                  <Text style={[styles.xpCardSub, { color: isDarkMode ? config.darkColors.textSecondary : 'rgba(255,255,255,0.7)' }]}>
                    {t('home_tab.xp_level_sub', { defaultValue: `Level ${currentLevel.level} • ${userXP.total.toLocaleString()} XP`, level: currentLevel.level, xp: userXP.total.toLocaleString() })}
                  </Text>
                </View>
              </View>
            </View>
            <View style={[styles.xpBarBg, { backgroundColor: 'rgba(255,255,255,0.2)' }]}>
              <LinearGradient
                colors={['#FFC107', '#FF9800', '#FF5722']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={[styles.xpBarFill, { width: `${Math.max(5, xpProgress * 100)}%` }]}
              />
            </View>
          </View>

          {/* ── My Stuff ── */}
          <TouchableOpacity
            onPress={() => requireSignIn(() => navigation.navigate('MyStuffScreen'), t('home_tab.signin_my_stuff', { defaultValue: 'Sign in to see your stuff' }))}
            activeOpacity={0.8}
            style={[styles.stuffWorthCard, { backgroundColor: 'rgba(0,0,0,0.15)' }]}
          >
            <View style={styles.stuffWorthHeader}>
              <View style={styles.stuffWorthTitleRow}>
                <FontAwesome name="lemon" size={14} color="#fff" solid />
                <Text style={styles.stuffWorthTitle}>{t('home_tab.my_stuff_worth', { defaultValue: 'My Stuff' })}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={styles.stuffWorthTotalPill}>
                  <FontAwesome name="tags" size={10} color="#FFC107" solid />
                  <Text style={styles.stuffWorthTotalText}>{formatValue(portfolioValue)}</Text>
                </View>
                <FontAwesome name="chevron-right" size={10} color="rgba(255,255,255,0.5)" />
              </View>
            </View>
          </TouchableOpacity>

          {/* ── What can I get? ── the trade advisor (2026-12-11, port of
              MM2's Home card under My Stuff). No sign-in needed: search works
              without My Stuff. */}
          <TouchableOpacity
            onPress={() => navigation.navigate('TradeAdvisor', { entry: 'home_card' })}
            activeOpacity={0.8}
            accessibilityRole="button"
            style={[styles.stuffWorthCard, styles.advisorCard]}
          >
            <View style={styles.stuffWorthHeader}>
              <View style={[styles.stuffWorthTitleRow, styles.advisorTitleRow]}>
                <FontAwesome name="wand-magic-sparkles" size={14} color="#FFC107" />
                <Text style={styles.stuffWorthTitle} numberOfLines={1}>{t('advisor.title', { defaultValue: 'What can I get?' })}</Text>
                <Text style={styles.advisorSub} numberOfLines={1}>{t('advisor.entry_sub', { defaultValue: 'See what your fruits can trade for' })}</Text>
              </View>
              <FontAwesome name="chevron-right" size={10} color="rgba(255,255,255,0.5)" />
            </View>
          </TouchableOpacity>

        </LinearGradient>

        {/* Page content with background */}
        <View style={{ backgroundColor: selectedTheme.colors.background }}>

          {/* ═══ BAN / MUTE STATUS CARD ═══
              strikeInfo is the active ban that restricts longest across the
              email, uid and device records (GlobelStats). Cases:
                1. Direct ban (email or uid record) → Strike N / Permanent.
                2. Associated-device ban (the device record came from another
                   account) → surfaces the originating email so the user
                   understands why a fresh email didn't restore access.
                3. Mute only (chat-only restriction) → "Muted for Xm".
              A ban always wins over a mute.
          */}
          {showModCard && (strikeInfo || muteInfo) && (() => {
            const isMute = !strikeInfo;
            const info = strikeInfo || muteInfo;
            const isAssociatedBan = !isMute && info.source === 'device' && info.userId !== user?.id;
            const associatedEmail = isAssociatedBan ? (info.email || null) : null;
            const isPermanent = info.bannedUntil === 'permanent';
            return (
              <View style={{
                marginHorizontal: 16,
                marginTop: 14,
                marginBottom: 4,
                borderRadius: 16,
                overflow: 'hidden',
                borderWidth: 1.5,
                borderColor: isDarkMode ? 'rgba(239,68,68,0.3)' : 'rgba(239,68,68,0.2)',
              }}>
                {/* Red header */}
                <View style={{
                  backgroundColor: isDarkMode ? 'rgba(239,68,68,0.15)' : '#FEF2F2',
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                }}>
                  <View style={{
                    width: 36, height: 36, borderRadius: 18,
                    backgroundColor: isDarkMode ? 'rgba(239,68,68,0.25)' : '#FEE2E2',
                    alignItems: 'center', justifyContent: 'center',
                  }}>
                    <Ionicons name={isMute ? 'volume-mute' : (isAssociatedBan ? 'phone-portrait' : 'ban')} size={18} color="#EF4444" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: '#EF4444' }}>
                      {isMute
                        ? t('home_tab.mute_title', { defaultValue: 'Muted in Chat' })
                        : isAssociatedBan
                        ? (isPermanent
                            ? t('home_tab.ban_associated_permanent', { defaultValue: 'Device Permanently Restricted' })
                            : t('home_tab.ban_associated_temporary', { defaultValue: 'Device Temporarily Restricted' }))
                        : (isPermanent
                            ? t('home_tab.ban_permanent', { defaultValue: 'Account Permanently Banned' })
                            : t('home_tab.ban_temporary', { defaultValue: 'Account Temporarily Restricted' }))}
                    </Text>
                    <Text style={{ fontSize: 11, color: isDarkMode ? '#f87171' : '#DC2626', marginTop: 2 }}>
                      {!isMute && !isPermanent && (
                        <>
                          {t('home_tab.ban_strike', { defaultValue: `Strike ${info.strikeCount || 1}`, count: info.strikeCount || 1 })}
                          {' • '}
                        </>
                      )}
                      {isPermanent
                        ? (isMute
                            ? t('home_tab.mute_permanent', { defaultValue: 'Muted until a moderator lifts it' })
                            : t('home_tab.ban_permanent_label', { defaultValue: 'Permanent' }))
                        : (() => {
                            // Cosmetic countdown — use the cached server-time
                            // estimate so a rolled device clock doesn't make
                            // the timer disagree with the (server-validated)
                            // gate. The actual expiry decision lives in
                            // GlobelStats and uses an authoritative probe, and
                            // only ACTIVE records reach this card.
                            //
                            // serverTimeTick is read here so the IIFE re-runs
                            // when the periodic probe in this component
                            // refreshes the cached offset.
                            void serverTimeTick;
                            const diff = (info.bannedUntil || 0) - getServerTimeQuick().getTime();
                            if (diff <= 0) {
                              // Gate says restricted but the cached offset says
                              // expired — a stale probe that the next tick
                              // corrects (GlobelStats drops the card itself
                              // when the record really expires).
                              return t('home_tab.ban_verifying', { defaultValue: 'Verifying…' });
                            }
                            // Round up to whole minutes so the last minute never reads "0m".
                            const totalMins = Math.ceil(diff / (1000 * 60));
                            const hrs = Math.floor(totalMins / 60);
                            const mins = totalMins % 60;
                            if (isMute) {
                              const time = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
                              return t('home_tab.mute_for', { defaultValue: `Muted for ${time}`, time });
                            }
                            if (hrs > 24) return t('home_tab.ban_time_days', { defaultValue: `${Math.floor(hrs / 24)}d ${hrs % 24}h remaining`, days: Math.floor(hrs / 24), hours: hrs % 24 });
                            if (hrs > 0) return t('home_tab.ban_time_hours', { defaultValue: `${hrs}h ${mins}m remaining`, hours: hrs, minutes: mins });
                            return t('home_tab.ban_time_minutes', { defaultValue: `${mins}m remaining`, minutes: mins });
                          })()
                      }
                    </Text>
                  </View>
                </View>

                {/* Why-you're-seeing-this — associated ban only */}
                {isAssociatedBan && (
                  <View style={{
                    paddingHorizontal: 16,
                    paddingVertical: 12,
                    backgroundColor: isDarkMode ? 'rgba(239,68,68,0.06)' : '#FFFBFB',
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: isDarkMode ? 'rgba(255,255,255,0.06)' : '#FCE4E4',
                  }}>
                    <Text style={{ fontSize: 10, fontWeight: '600', color: isDarkMode ? '#888' : '#9CA3AF', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>
                      {t('home_tab.ban_why_label', { defaultValue: 'Why you are seeing this' })}
                    </Text>
                    <Text style={{ fontSize: 13, color: isDarkMode ? '#e5e5e5' : '#374151', lineHeight: 18 }}>
                      {associatedEmail
                        ? t('home_tab.ban_associated_with_email', {
                            defaultValue: `This device is linked to a banned account (${associatedEmail}). Signing in with a different email won't restore access.`,
                            email: associatedEmail,
                          })
                        : t('home_tab.ban_associated_no_email', {
                            defaultValue: "This device is linked to a banned account. Signing in with a different email won't restore access.",
                          })}
                    </Text>
                  </View>
                )}

                {/* Reason body */}
                {info.reason && (
                  <View style={{
                    paddingHorizontal: 16,
                    paddingVertical: 12,
                    backgroundColor: isDarkMode ? 'rgba(239,68,68,0.06)' : '#FFFBFB',
                    borderTopWidth: isAssociatedBan ? StyleSheet.hairlineWidth : 0,
                    borderTopColor: isDarkMode ? 'rgba(255,255,255,0.06)' : '#FCE4E4',
                  }}>
                    <Text style={{ fontSize: 10, fontWeight: '600', color: isDarkMode ? '#888' : '#9CA3AF', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>
                      {t('home_tab.ban_reason_label', { defaultValue: 'Reason' })}
                    </Text>
                    <Text style={{ fontSize: 13, color: isDarkMode ? '#e5e5e5' : '#374151', lineHeight: 18 }}>
                      {info.reason}
                    </Text>
                  </View>
                )}

                {/* Appeal (bans only): opens More ▸ Complaints & ideas with
                    "Ban appeal" picked (2026-10-18; players had no way to
                    appeal and filed appeals under any category). */}
                {!isMute && (
                  <View style={[styles.banAppealRow, isDarkMode ? styles.banAppealRowDark : styles.banAppealRowLight]}>
                    <Text style={[styles.banAppealQuestion, isDarkMode ? styles.banAppealQuestionDark : styles.banAppealQuestionLight]}>
                      {t('home_tab.ban_appeal_question')}
                    </Text>
                    <TouchableOpacity
                      onPress={() => requireSignIn(() => openReportForm({ category: 'ban_appeal' }))}
                      activeOpacity={0.85}
                      style={styles.banAppealBtn}
                    >
                      <Text style={styles.banAppealBtnText}>{t('home_tab.ban_appeal_button')}</Text>
                      <Ionicons name="chevron-forward" size={13} color="#fff" />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })()}

          {/* QUICK ACTIONS */}
          <View style={styles.quickActionsRow}>
            {quickActions.map((action) => (
              <TouchableOpacity
                key={action.key}
                style={styles.quickActionBtn}
                onPress={action.onPress}
                activeOpacity={0.7}
              >
                <View style={{ position: 'relative' }}>
                  <View style={[styles.quickActionIcon, { backgroundColor: action.color + '14' }]}>
                    {action.image
                      ? <Image resizeMethod="resize" source={action.image} style={styles.quickActionImage} resizeMode="contain" />
                      : <FontAwesome name={action.icon} size={18} color={action.color} solid />}
                  </View>
                  {action.hasBadge && (
                    <Animated.View style={[styles.starBadge, { transform: [{ scale: starPulse }] }]} />
                  )}
                </View>
                <Text
                  style={[styles.quickActionLabel, { color: isDarkMode ? config.darkColors.textSecondary : '#64748b' }]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {action.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* ═══ BIRTHDAYS: your celebration + stars gift, your countdown, or today's birthdays (Code/Birthdays) ═══ */}
          <BirthdayHomeCard userId={user?.id} userName={user?.displayName} />

          {/* ═══ FRUIT CARDS (hides itself until supabase/057 has a pack) ═══ */}
          <FruitCardsHomeCard userId={user?.id} requireSignIn={requireSignIn} />

          {/* STATUS FEED (Stories) */}
          <StatusFeed
            user={user}
            firestoreDB={firestoreDB}
            appdatabase={appdatabase}
            isDarkMode={isDarkMode}
            onRequireSignIn={() => {
              setSigninMessage(t('home_tab.signin_status', { defaultValue: 'Sign in to post a status' }));
              setSigninDrawerVisible(true);
            }}
          />

          {/* MARKET: latest value update + 24 h trades (replaces Trending Fruits; MarketSnapshot.jsx) */}
          <MarketSnapshot isDarkMode={isDarkMode} navigation={navigation} />

          {/* MINI GAMES */}
          <View style={styles.section}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="game-controller" size={22} color={selectedTheme.colors.text} />
                <Text style={[styles.sectionTitle, { color: selectedTheme.colors.text, marginBottom: 0 }]}>
                  {t('home_tab.mini_games_title', { defaultValue: 'Mini Games' })}
                </Text>
              </View>
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: isDarkMode ? config.colors.surfaceDark : '#fff', borderWidth: 1, borderColor: '#F59E0B' }}
                onPress={() => requireSignIn(() => setShowGameLeaderboard(true), t('home.home_tab_screen.signin_ranks'))}
                activeOpacity={0.7}
              >
                <Image resizeMethod="resize" source={require('../../assets/home-actions/leaderboard.png')} style={{ width: 16, height: 16 }} resizeMode="contain" />
                <Text style={{ fontSize: 12, fontWeight: '800', color: selectedTheme.colors.text }}>{t('home.home_tab_screen.ranks')}</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.gamesGrid}>
              {[
                // Value Guess (2026-11-27): the daily mystery fruit, open to guests (stars need sign-in).
                { id: 'valueguess', emoji: '🔎', label: t('value_guess.label', { defaultValue: 'Value Guess' }), color: '#7C3AED', screen: 'ValueGuess', tag: t('value_guess.daily_tag', { defaultValue: 'DAILY' }) },
                // Sea Beast Raid (2026-10-31): daily community boss in a WebView (Code/Raid). NEW until first opened on this device.
                { id: 'raid',    image: require('../../assets/game-icons/raid.png'), emoji: '🐉', label: t('home.home_tab_screen.game_raid', { defaultValue: 'Sea Beast Raid' }), color: '#0B4F8A', screen: 'RaidScreen', tag: isNewBadge('raid') ? t('home.home_tab_screen.tag_new', { defaultValue: 'NEW' }) : undefined },
                { id: 'mystery', image: require('../../assets/game-icons/mystery.png'), emoji: '🍋', label: t('home.home_tab_screen.game_mystery'),  color: '#16A34A', screen: 'MysteryEggScreen', tag: t('home.home_tab_screen.tag_hot') },
                { id: 'crash',   image: require('../../assets/game-icons/crash.png'), emoji: '🚀', label: t('home.home_tab_screen.game_crash'),    color: '#F59E0B', screen: 'FruitCrashScreen' },
                { id: 'spot',    image: require('../../assets/game-icons/smash.png'), emoji: '🍎', label: t('home.home_tab_screen.game_smash'),    color: '#B91C1C', screen: 'GameScreen', gameId: 'spot' },
                { id: 'safe',    image: require('../../assets/game-icons/chest.png'), emoji: '🔐', label: t('home.home_tab_screen.game_chest'),    color: '#D97706', screen: 'GameScreen', gameId: 'safe' },
                { id: 'draw',    image: require('../../assets/game-icons/slash.png'), emoji: '⚡', label: t('home.home_tab_screen.game_slash'),    color: '#DC2626', screen: 'GameScreen', gameId: 'draw' },
                { id: 'memory',  image: require('../../assets/game-icons/memory.png'), emoji: '🃏', label: t('home.home_tab_screen.game_memory'),   color: '#6366F1', screen: 'GameScreen', gameId: 'memory' },
              ].map((game) => (
                <TouchableOpacity
                  key={game.id}
                  style={[styles.gameTile, { backgroundColor: game.color }]}
                  onPress={() => {
                    if (game.premium && !localState?.isPro) {
                      Alert.alert(t('home.home_tab_screen.pro_feature_title'), t('home.home_tab_screen.pro_feature_body'), [
                        { text: t('common.cancel'), style: 'cancel' },
                        // The 'Store' route is commented out in App.js; open the paywall.
                        { text: t('home.home_tab_screen.get_pro'), onPress: () => openOfferWall('home_games_premium') },
                      ]);
                      return;
                    }
                    handleGamePress(game);
                  }}
                  activeOpacity={0.8}
                >
                  {game.tag && (
                    <View style={styles.gameTag}>
                      <Text style={styles.gameTagText}>{game.tag}</Text>
                    </View>
                  )}
                  {game.image
                    ? <Image resizeMethod="resize" source={game.image} style={styles.gameImage} resizeMode="contain" />
                    : <Text style={styles.gameEmoji}>{game.emoji}</Text>}
                  <Text style={styles.gameTileLabel}>{game.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <GameLeaderboard visible={showGameLeaderboard} onClose={() => setShowGameLeaderboard(false)} />
          <SubscriptionScreen trigger={offerTrigger} visible={showOfferWall} onClose={() => setShowOfferWall(false)} track='HomeGames' oneWallOnly={single_offer_wall} />

          {/* OTHER APPS PROMO - commented out */}
          {/* <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              Linking.openURL(config.otherapplink);
            }}
          >
            <LinearGradient
              colors={isDarkMode ? ['#1a1033', '#2d1b54', '#1a1033'] : ['#1E1040', '#2d1b69', '#1E1040']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.promoCard}
            >
              <View style={styles.promoContent}>
                <Image
                  source={require('../../assets/adoptme.png')}
                  style={styles.promoLogo}
                  resizeMode="cover"
                />
                <View style={styles.promoTextWrap}>
                  <View style={styles.promoNewBadge}>
                    <Text style={styles.promoNewBadgeText}>{t('home_tab.check_it_out', { defaultValue: 'CHECK IT OUT' })}</Text>
                  </View>
                  <Text style={styles.promoTitle}>{t('home_tab.adoptme_title', { defaultValue: 'AdoptMe Values' })}</Text>
                  <Text style={styles.promoSubtitle}>{t('home_tab.adoptme_desc', { defaultValue: 'Trade calculator for Adopt Me' })}</Text>
                </View>
              </View>
              <LinearGradient
                colors={['#8B5CF6', '#7C3AED']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.promoBtn}
              >
                <FontAwesome name="download" size={14} color="#fff" />
                <Text style={styles.promoBtnText}>{t('home_tab.download_now', { defaultValue: 'Download Now' })}</Text>
                <FontAwesome name="arrow-right" size={11} color="#fff" />
              </LinearGradient>
            </LinearGradient>
          </TouchableOpacity> */}

          {/* MM2 VALUES PROMO - commented out */}
          {/* <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              Linking.openURL(config.otherapplink2);
            }}
          >
            <LinearGradient
              colors={isDarkMode ? ['#1a0a0a', '#3b1010', '#1a0a0a'] : ['#2a0a0a', '#4b1515', '#2a0a0a']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.promoCard}
            >
              <View style={styles.promoContent}>
                <Image
                  source={require('../../assets/MM2logo.webp')}
                  style={styles.promoLogo}
                  resizeMode="cover"
                />
                <View style={styles.promoTextWrap}>
                  <View style={[styles.promoNewBadge, { backgroundColor: '#EF4444' }]}>
                    <Text style={styles.promoNewBadgeText}>{t('home_tab.check_it_out', { defaultValue: 'CHECK IT OUT' })}</Text>
                  </View>
                  <Text style={styles.promoTitle}>{t('home_tab.mm2_title', { defaultValue: 'MM2 Values' })}</Text>
                  <Text style={styles.promoSubtitle}>{t('home_tab.mm2_desc', { defaultValue: 'Trade calculator for Murder Mystery 2' })}</Text>
                </View>
              </View>
              <LinearGradient
                colors={['#EF4444', '#DC2626']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.promoBtn}
              >
                <FontAwesome name="download" size={14} color="#fff" />
                <Text style={styles.promoBtnText}>{t('home_tab.download_now', { defaultValue: 'Download Now' })}</Text>
                <FontAwesome name="arrow-right" size={11} color="#fff" />
              </LinearGradient>
            </LinearGradient>
          </TouchableOpacity> */}

          {/* Where the old Home items went (2026-11-27): Leaderboard, Friends,
              Mods, Cosmetics, Invite and How it works live in More now. */}
          <TouchableOpacity
            onPress={() => navigation.navigate('More')}
            activeOpacity={0.7}
            style={styles.howItWorksBtn}
          >
            <Ionicons name="grid-outline" size={17} color={isDarkMode ? '#94A3B8' : '#64748B'} />
            <Text style={[styles.howItWorksText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]} numberOfLines={1}>
              {t('home_tab.more_link', { defaultValue: 'Leaderboard, Friends, Mods & more' })}
            </Text>
            <Ionicons name="chevron-forward" size={14} color={isDarkMode ? '#64748B' : '#94A3B8'} />
          </TouchableOpacity>

          {/* FOOTER */}
          <View style={styles.footer}>
            <Image resizeMethod="resize"
              source={require('../../assets/logo.png')}
              style={styles.footerLogo}
              resizeMode="contain"
            />
            <Text style={[styles.footerText, { color: isDarkMode ? config.darkColors.textMuted : '#BBB' }]}>
              {t('home_tab.made_with_love', { defaultValue: 'Made with love for Blox Fruit traders' })}
            </Text>
          </View>

        </View>
      </ScrollView>

      {/* ═══ Sticky Banner Ad (outside ScrollView, matches adoptme) ═══ */}
      {(!localState?.isPro && !proGranted) && <BannerAdComponent collapsible />}

      {/* Sign In Drawer */}
      <SignInDrawer
        visible={isSigninDrawerVisible}
        onClose={() => setSigninDrawerVisible(false)}
        selectedTheme={selectedTheme}
        screen="Home"
        message={signinMessage}
      />

      {/* Language Picker Modal */}
      <Modal visible={showLangPicker} animationType="fade" transparent onRequestClose={() => setShowLangPicker(false)}>
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 24 }}
          activeOpacity={1}
          onPress={() => setShowLangPicker(false)}
        >
          <TouchableOpacity activeOpacity={1} style={{
            backgroundColor: isDarkMode ? '#1e293b' : '#fff',
            borderRadius: 20, padding: 20, width: '100%', maxWidth: 340,
          }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: isDarkMode ? '#f1f5f9' : '#111', marginBottom: 16, textAlign: 'center' }}>
              {t('home_tab.choose_language', { defaultValue: 'Choose Language' })}
            </Text>
            {AVAILABLE_LANGUAGES.map(lang => {
              const isActive = i18n.language === lang.code;
              return (
                <TouchableOpacity
                  key={lang.code}
                  style={{
                    flexDirection: 'row', alignItems: 'center', paddingVertical: 11, paddingHorizontal: 14,
                    borderRadius: 12, marginBottom: 4,
                    backgroundColor: isActive ? (isDarkMode ? '#3B82F620' : '#EFF6FF') : 'transparent',
                  }}
                  onPress={() => changeLanguage(lang.code)}
                >
                  <Text style={{ fontSize: 22, marginRight: 12 }}>{lang.flag}</Text>
                  <Text style={{ fontSize: 14, fontWeight: isActive ? '800' : '500', color: isDarkMode ? '#f1f5f9' : '#111', flex: 1 }}>
                    {lang.name}
                  </Text>
                  {isActive && <Text style={{ fontSize: 14, color: '#3B82F6' }}>✓</Text>}
                </TouchableOpacity>
              );
            })}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  // Ban card ▸ "Think this is a mistake?" row (2026-10-18)
  banAppealRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  banAppealRowLight: { borderTopColor: '#FCE4E4' },
  banAppealRowDark: { borderTopColor: 'rgba(255,255,255,0.06)' },
  banAppealQuestion: { flex: 1, fontSize: 12.5 },
  banAppealQuestionLight: { color: '#6B7280' },
  banAppealQuestionDark: { color: '#bbb' },
  banAppealBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#7C3AED', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  banAppealBtnText: { color: '#fff', fontSize: 12.5, fontWeight: '700' },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 40,
  },

  // Game Tiles
  gamesGrid: {
    flexDirection: 'row', flexWrap: 'wrap',
    paddingHorizontal: 0,
  },
  gameTile: {
    width: TILE,
    aspectRatio: 1,
    borderRadius: 14,
    alignItems: 'center', justifyContent: 'center',
    marginHorizontal: TILE_MARGIN,
    marginBottom: TILE_MARGIN * 2,
  },
  gameEmoji: { fontSize: 24, marginBottom: 4 },
  gameImage: { width: 32, height: 32, marginBottom: 4 },
  gameTileLabel: { color: '#fff', fontSize: 9, fontWeight: '800', textAlign: 'center', paddingHorizontal: 2 },
  gameTag: {
    position: 'absolute', top: 3, right: 3,
    backgroundColor: '#FF3B30', borderRadius: 6,
    paddingHorizontal: 4, paddingVertical: 1,
  },
  gameTagText: { color: '#fff', fontSize: 9, fontWeight: '900', letterSpacing: 0.5 }, // was 7

  // Hero Banner
  heroBanner: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 16,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    overflow: 'hidden',
    position: 'relative',
  },
  heroContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 2,
    marginBottom: 14,
  },
  heroTextWrap: {
    flex: 1,
    marginRight: 16,
  },
  heroGreeting: {
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.7)',
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  heroName: {
    fontSize: 26,
    fontWeight: '800',
    color: '#FFF',
    letterSpacing: -0.3,
  },
  heroSearchBtn: { padding: 10, minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  heroRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  langIcon: {
    backgroundColor: 'transparent',
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langIconText: {
    fontSize: 15,
  },

  // XP Card
  xpCard: {
    marginHorizontal: 0,
    borderRadius: 14,
  },
  xpCardRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  xpCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  xpLevelEmoji: {
    fontSize: 20,
  },
  xpCardTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  xpCardSub: {
    fontSize: 10,
    fontWeight: '500',
    marginTop: 1,
  },
  xpBarBg: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  xpBarFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: '#FFC107',
  },

  // My Stuff Worth card
  stuffWorthCard: {
    marginTop: 10,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  stuffWorthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stuffWorthTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stuffWorthTitle: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
  stuffWorthTotalPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  stuffWorthTotalText: {
    color: '#FFC107',
    fontSize: 13,
    fontWeight: '800',
  },
  // Trade advisor card: the My Stuff card's look, a little closer to it.
  advisorCard: {
    marginTop: 8,
    backgroundColor: 'rgba(0,0,0,0.15)',
  },
  advisorTitleRow: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },
  advisorSub: {
    flexShrink: 1,
    color: 'rgba(255,255,255,0.7)',
    fontSize: 11.5,
    fontWeight: '500',
  },

  // Quick Actions
  quickActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: 12,
    paddingVertical: 20,
  },
  quickActionBtn: {
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  quickActionIcon: {
    width: 50,
    height: 50,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickActionImage: {
    width: 32,
    height: 32,
  },
  starBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#EF4444',
    borderWidth: 2,
    borderColor: '#fff',
  },
  quickActionLabel: {
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
    width: '100%',
  },

  // Share button
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#6366F1',
    paddingVertical: 14,
    borderRadius: 16,
    shadowColor: '#6366F1',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  shareButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
  },

  // Sections
  section: {
    paddingHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 14,
  },

  // How It Works
  howItWorksBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    marginHorizontal: 16,
    marginTop: 12,
  },
  howItWorksText: {
    fontSize: 13,
    fontWeight: '600',
  },

  // Footer
  footer: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    marginTop: 8,
  },
  footerLogo: {
    width: 40,
    height: 40,
    marginBottom: 8,
    opacity: 0.5,
  },
  footerText: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },

  // Promo Card
  promoCard: {
    marginHorizontal: 16,
    marginTop: 20,
    marginBottom: 8,
    borderRadius: 20,
    padding: 16,
    overflow: 'hidden',
    position: 'relative',
  },
  promoContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    zIndex: 2,
  },
  promoLogo: {
    width: 56,
    height: 56,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  promoTextWrap: {
    flex: 1,
  },
  promoNewBadge: {
    backgroundColor: '#8B5CF6',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    marginBottom: 4,
  },
  promoNewBadgeText: {
    color: '#fff',
    fontSize: 10, // was 8
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  promoTitle: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  promoSubtitle: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
  promoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#8B5CF6',
    paddingVertical: 11,
    borderRadius: 12,
    marginTop: 14,
    zIndex: 2,
  },
  promoBtnText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '700',
  },
});

export default HomeTabScreen;
