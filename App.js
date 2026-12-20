import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  View,
  StatusBar,
  Animated,
  ActivityIndicator,
  TouchableOpacity,
  Platform,

} from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { navigationRef, onNavigationReady, trackCurrentScreen } from './Code/Helper/navigationService';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import SettingsScreen from './Code/SettingScreen/Setting';
import { useGlobalState } from './Code/GlobelStats';
import { useLocalState } from './Code/LocalGlobelStats';
// Imported at the top on purpose: its launch clock is the cold-start ad budget.
import AppOpenAdManager from './Code/Ads/openApp';

// The splash waits for login (isAppReady) but never longer than this from JS
// start: most logins are well under it; a slower one lets the app open and
// the profile fill in behind it (SigninDrawer never asks a signed-in player to
// sign in meanwhile).
const SPLASH_LOGIN_CAP_MS = 3000;
const JS_STARTED_AT = Date.now();
import { AdsConsentStatus } from 'react-native-google-mobile-ads';
import { requestTrackingPermission, getTrackingStatus } from 'react-native-tracking-transparency';
import AttPrimer from './Code/AppHelper/AttPrimer';
import EmailOptInGate from './Code/AppHelper/EmailOptInGate';
import DateOfBirthModal from './Code/AppHelper/DateOfBirthModal';
import TranslationHost from './Code/ChatScreen/translation/TranslationHost';
import useDobGate from './Code/AppHelper/useDobGate';
import { gatherAdsConsent, openAdsGate } from './Code/Ads/init';
import { installLeaveAppGuard } from './Code/Ads/leaveAppGuard';
import { installRobloxSignInListener } from './Code/Helper/robloxLink';
import RobloxSignInOverlay from './Code/Helper/RobloxSignInOverlay';
import MainTabs from './Code/AppHelper/MainTabs';
import Icon from 'react-native-vector-icons/Ionicons';
import {
  MyDarkTheme,
  MyLightTheme,
} from './Code/AppHelper/AppHelperFunction';
import { noteReviewActiveDay } from './Code/AppHelper/reviewPrompt';
import OnboardingScreen from './Code/AppHelper/OnBoardingScreen';
import { useTranslation } from 'react-i18next';
import RewardRulesModal from './Code/SettingScreen/RewardRulesModel';
import InterstitialAdManager from './Code/Ads/IntAd';
// AppOpenAdManager is lazy-required inside requestIdleCallback (below) so the
// ad manager stays off the critical startup path — matches adoptme-jan7.
import RNBootSplash from "react-native-bootsplash";
import SocialDashboard from './Code/AppHelper/SocialDashboard';
import { MoreStack } from './Code/More/MoreNavigator';
import LeaderboardScreen from './Code/ChatScreen/GroupChat/LeaderboardScreen';
import PrivateChatScreen from './Code/ChatScreen/PrivateChat/PrivateChat';
import PrivateChatHeader from './Code/ChatScreen/PrivateChat/PrivateChatHeader';
import { checkForUpdate } from './Code/AppHelper/InAppUpdateCheck';
import SubscriptionScreen from './Code/SettingScreen/OfferWall';
import AnalyticsScreen from './Code/Analytics/AnalyticsScreen';
import TradeJournal from './Code/Engagement/TradeJournal';
import MyCosmeticsScreen from './Code/Engagement/MyCosmeticsScreen';
import MysteryEggScreen from './Code/Engagement/MysteryEgg';
import FruitCrashScreen from './Code/Engagement/FruitCrash';
import GameScreen from './Code/Engagement/GameScreen';
import BadgesScreen from './Code/SettingScreen/BadgesScreen';
import GuidesScreen from './Code/SettingScreen/GuidesScreen';
import ModsScreen from './Code/Engagement/ModsScreen';

// Wrapper for MyStuffScreen — feeds global state into TradeJournal
const MyStuffScreenWrapper = () => {
  const { firestoreDB, appdatabase, user, theme } = useGlobalState();
  return (
    <TradeJournal
      firestoreDB={firestoreDB}
      db={appdatabase}
      uid={user?.id}
      isDarkMode={theme === 'dark'}
    />
  );
};

// Wrapper for PrivateChat used from root stack (SocialDashboard → Chat)
const PrivateChatRootWrapper = (props) => {
  const [isDrawerVisible, setIsDrawerVisible] = useState(false);
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, paddingBottom: insets.bottom }}>
      <PrivateChatScreen
        {...props}
        bannedUsers={[]}
        isDrawerVisible={isDrawerVisible}
        setIsDrawerVisible={setIsDrawerVisible}
        noTabBar={true}
        showBanner
      />
    </View>
  );
};



const Stack = createNativeStackNavigator();

// Picker / share / sign-in / links: our own trips out never come back to an
// app-open ad (Code/Ads/leaveAppGuard.js).
installLeaveAppGuard();

// const adUnitId = getAdUnitId('openapp');

// Module-level singleton for the ATT request. Native lib (0.1.2) can resolve
// its promise twice if the system dialog is interrupted by a scene transition;
// caching the in-flight promise + short-circuiting on already-determined
// statuses ensures requestTrackingPermission is reached at most once per
// app session, even if the caller is invoked multiple times.
// Longest the ad gate waits on the ATT primer + system dialog after consent.
// Past this, ads initialise without IDFA rather than not at all.
const ATT_GATE_MAX_MS = 30000;

let _attPromise = null;
async function ensureAttRequested(beforePrompt) {
  if (_attPromise) return _attPromise;
  _attPromise = (async () => {
    try {
      const status = await getTrackingStatus().catch(() => 'unavailable');
      if (status !== 'not-determined') return status;
      // First launch only: show our own priming screen explaining WHY we
      // ask before triggering Apple's one-shot system dialog. A higher
      // opt-in rate here directly lifts iOS eCPM (IDFA → personalised ads +
      // clean SKAdNetwork attribution). The primer is informational only,
      // so a failure/skip must never block the real prompt — hence the
      // swallow. beforePrompt resolves when the user taps "Continue".
      if (typeof beforePrompt === 'function') {
        try { await beforePrompt(); } catch {}
      }
      return await requestTrackingPermission();
    } catch {
      return 'unavailable';
    }
  })();
  return _attPromise;
}

function App() {
  const { theme, single_offer_wall, user, appdatabase } = useGlobalState();
  const { t } = useTranslation();
  const { localState, updateLocalState } = useLocalState();

  const [chatFocused, setChatFocused] = useState(true);
  const [modalVisibleChatinfo, setModalVisibleChatinfo] = useState(false)
  const [loading, setLoading] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);

  const [showofferwall, setShowofferwall] = useState(false);
  // ATT priming pre-prompt (iOS). The resolver ref lets the async consent
  // flow await the user tapping "Continue" before Apple's system dialog fires.
  const [attPrimerVisible, setAttPrimerVisible] = useState(false);
  const attPrimerResolveRef = React.useRef(null);

  // ✅ Fixed: Use ref to prevent infinite loop when updating warnedAboutTheme
  const warnedAboutThemeRef = React.useRef(false);
  const selectedTheme = useMemo(() => {
    if (!theme && !warnedAboutThemeRef.current && !localState?.warnedAboutTheme) {
      warnedAboutThemeRef.current = true;
      updateLocalState('warnedAboutTheme', true);
    }
    return theme === 'dark' ? MyDarkTheme : MyLightTheme;
  }, [theme, localState?.warnedAboutTheme]); // ✅ Removed updateLocalState from deps


  useEffect(() => {
    InterstitialAdManager.init();
    checkForUpdate()
    // initAds()
  }, []);

  // One-time date-of-birth screen for every signed-in player (Birthdays,
  // owner decision 2026-10-07). See Code/AppHelper/useDobGate.js.
  const dobGate = useDobGate(user?.id, appdatabase);




  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color="#1E88E5" />
      </View>
    );
  }




  // Store review: count active days here; the prompt itself is asked at
  // success moments (Code/AppHelper/reviewPrompt.js), never at launch.
  useEffect(() => {
    noteReviewActiveDay();
  }, []);

  // ✅ Memoize saveConsentStatus to prevent recreation - use ref to avoid dependency
  const updateLocalStateRef = React.useRef(updateLocalState);
  React.useEffect(() => {
    updateLocalStateRef.current = updateLocalState;
  }, [updateLocalState]);

  const saveConsentStatus = useCallback((status) => {
    updateLocalStateRef.current('consentStatus', status);
  }, []); // ✅ Empty deps - uses ref instead

  // Shows the ATT primer and resolves once the user taps "Continue", so the
  // consent flow can then trigger Apple's real tracking dialog.
  const showAttPrimer = useCallback(
    () => new Promise((resolve) => {
      attPrimerResolveRef.current = resolve;
      setAttPrimerVisible(true);
    }),
    [],
  );
  const handleAttPrimerContinue = useCallback(() => {
    setAttPrimerVisible(false);
    const resolve = attPrimerResolveRef.current;
    attPrimerResolveRef.current = null;
    if (resolve) resolve();
  }, []);

  const handleUserConsent = useCallback(async () => {
    try {
      // UMP consent first (Google's order): shows the EEA/UK/CH form only to
      // users who need it, and decides whether ads may be requested at all.
      const consentInfo = await gatherAdsConsent();
      // UNKNOWN means the flow could not complete (offline); keep whatever
      // status an earlier launch persisted rather than overwrite it.
      if (consentInfo?.status && consentInfo.status !== AdsConsentStatus.UNKNOWN) {
        saveConsentStatus(consentInfo.status);
      }

      // Then ATT (iOS), once per app session. Guarded inside
      // ensureAttRequested: skips if already determined, and shares an
      // in-flight promise so the library's known double-resolve bug (when the
      // system dialog is interrupted by a scene transition) can't fire twice.
      // Capped so a stuck dialog can never keep ads off for the session.
      if (Platform.OS === 'ios') {
        await Promise.race([
          ensureAttRequested(showAttPrimer),
          new Promise((resolve) => setTimeout(resolve, ATT_GATE_MAX_MS)),
        ]);
      }
    } catch (error) {
      // Silently handle consent errors
    } finally {
      // Ads may initialise and load from here on — never before. The gate
      // re-checks canRequestAds itself, so opening it after a failure is safe.
      openAdsGate();
    }
  }, [saveConsentStatus, showAttPrimer]);

  // Handle Consent
  useEffect(() => {
    handleUserConsent();
  }, [handleUserConsent]);

  // Memoize screen render functions to prevent unnecessary re-renders
  const renderMainTabs = useCallback(() => (
    <MainTabs
      selectedTheme={selectedTheme}
      setChatFocused={setChatFocused}
      chatFocused={chatFocused}
      setModalVisibleChatinfo={setModalVisibleChatinfo}
      modalVisibleChatinfo={modalVisibleChatinfo}
    />
  ), [selectedTheme, chatFocused, modalVisibleChatinfo]);

  const renderSettingsScreen = useCallback(() => (
    <SettingsScreen selectedTheme={selectedTheme} />
  ), [selectedTheme]);

  const handleCloseModal = useCallback(() => {
    setModalVisible(false);
  }, []);

  const handleCloseOfferWall = useCallback(() => {
    setShowofferwall(false);
  }, []);

  return (
    <View style={{ flex: 1 }} onTouchStartCapture={AppOpenAdManager.noteUserTouch}>
      <Animated.View style={{ flex: 1 }}>
        {/* ref + onReady: lets a tapped push (Code/Firebase/FrontendNotificationHandling.js)
            open its screen, including a tap that cold-started the app. */}
        <NavigationContainer ref={navigationRef} onReady={onNavigationReady} onStateChange={trackCurrentScreen} theme={selectedTheme}>
          {/* Edge-to-edge: backgroundColor/translucent are ignored by the OS here, and
              forcing them conflicted with the window on some older devices (whole-screen
              shift / wrong header inset). Only barStyle (icon color) is set; all spacing
              comes from useSafeAreaInsets on each screen. */}
          <StatusBar
            barStyle={theme === 'dark' ? 'light-content' : 'dark-content'}
          />

          <Stack.Navigator screenOptions={{ animation: 'fade', animationDuration: 200 }}>
            <Stack.Screen name="Home" options={{ headerShown: false }}>
              {renderMainTabs}
            </Stack.Screen>

            <Stack.Screen name="FruitValuesStack" options={{
              headerShown: false,
              animation: 'fade',
              animationDuration: 250,
            }}>
              {() => <MoreStack selectedTheme={selectedTheme} />}
            </Stack.Screen>

            <Stack.Screen name="LeaderboardStack" options={{ headerShown: false }}>
              {() => <LeaderboardScreen selectedTheme={selectedTheme} />}
            </Stack.Screen>


            {/* <Stack.Screen
              name="Store"
              options={{
                title: "Coin Store",
                headerStyle: { backgroundColor: selectedTheme.colors.background },
                headerTintColor: selectedTheme.colors.text,
                headerRight: () => (
                  <TouchableOpacity onPress={() => setModalVisible(true)} style={{ marginRight: 16 }}>
                    <Icon name="information-circle-outline" size={24} color={selectedTheme.colors.text} />
                  </TouchableOpacity>
                ),
              }}
            >
              {() => <CoinStore selectedTheme={selectedTheme} />}
            </Stack.Screen> */}

            {/* Move this outside of <Stack.Navigator> */}


            <Stack.Screen
              name="Analytics"
              options={{
                title: t('home.app.analytics_title'),
                headerStyle: { backgroundColor: selectedTheme.colors.background },
                headerTintColor: selectedTheme.colors.text,
                headerTitleStyle: { fontWeight: 'bold' },
              }}
            >
              {() => <AnalyticsScreen />}
            </Stack.Screen>
            {/* "What changed" (2026-12-03): the Market screen, own fruits that changed + the last value update on top.
                Same route name in all three apps; the value push opens it ({ fromPush, pushAt }), other callers pass no params. */}
            <Stack.Screen
              name="ValueChanges"
              options={{
                title: t('home.app.analytics_title'),
                headerStyle: { backgroundColor: selectedTheme.colors.background },
                headerTintColor: selectedTheme.colors.text,
                headerTitleStyle: { fontWeight: 'bold' },
              }}
            >
              {() => <AnalyticsScreen />}
            </Stack.Screen>

            <Stack.Screen
              name="SocialDashboardScreen"
              options={{
                title: t('home.app.friends_title'),
                headerStyle: { backgroundColor: selectedTheme.colors.background },
                headerTintColor: selectedTheme.colors.text,
                headerTitleStyle: { fontWeight: 'bold' },
              }}
              component={SocialDashboard}
            />

            <Stack.Screen
              name="PrivateChatRoot"
              options={({ route }) => ({
                headerTitle: route.params?.selectedUser ? () => (
                  <PrivateChatHeader
                    selectedUser={route.params?.selectedUser}
                    selectedTheme={selectedTheme}
                    bannedUsers={[]}
                    isDrawerVisible={route.params?._drawerVisible || false}
                    setIsDrawerVisible={(v) => {}}
                  />
                ) : '',
                headerStyle: { backgroundColor: selectedTheme.colors.background },
                headerTintColor: selectedTheme.colors.text,
                headerTitleStyle: { fontWeight: 'bold' },
              })}
            >
              {(props) => <PrivateChatRootWrapper {...props} />}
            </Stack.Screen>

            <Stack.Screen
              name="MyStuffScreen"
              options={{
                headerShown: false,
                animation: 'fade',
              }}
              component={MyStuffScreenWrapper}
            />

            {/* "What can I get?" trade advisor (2026-12-11, port of MM2's).
                Params { entry, items }. Code/TradeAdvisor; lazily required. */}
            <Stack.Screen
              name="TradeAdvisor"
              options={{
                title: t('advisor.title', { defaultValue: 'What can I get?' }),
                headerStyle: { backgroundColor: selectedTheme.colors.background },
                headerTintColor: selectedTheme.colors.text,
                headerTitleStyle: { fontWeight: 'bold' },
              }}
              getComponent={() => require('./Code/TradeAdvisor/TradeAdvisorScreen').default}
            />

            <Stack.Screen
              name="CosmeticsScreen"
              options={{ headerShown: false, animation: 'fade' }}
              component={MyCosmeticsScreen}
            />

            <Stack.Screen
              name="MysteryEggScreen"
              options={{ headerShown: false, animation: 'fade' }}
              component={MysteryEggScreen}
            />

            <Stack.Screen
              name="FruitCrashScreen"
              options={{ headerShown: false, animation: 'fade' }}
              component={FruitCrashScreen}
            />

            {/* Sea Beast Raid (2026-10-31): the WebView mini game. Lazy: the game HTML string loads on first open. */}
            {/* Value Guess (2026-11-27): daily mystery fruit, Code/ValueGuess. Lazy. */}
            <Stack.Screen
              name="ValueGuess"
              options={{ headerShown: false, animation: 'fade' }}
              getComponent={() => require('./Code/ValueGuess/ValueGuessScreen').default}
            />

            <Stack.Screen
              name="RaidScreen"
              options={{ headerShown: false, animation: 'fade', gestureEnabled: false }}
              getComponent={() => require('./Code/Raid/RaidScreen').default}
            />

            <Stack.Screen
              name="GameScreen"
              options={{ headerShown: false, animation: 'fade' }}
              component={GameScreen}
            />

            {/* Blocked users opened from Settings ▸ Privacy and chat (2026-12-20). Same screen as Chat ▸ ⋯ ▸ Blocked users; root route so Back returns to Settings. */}
            <Stack.Screen
              name="BlockedUsersRoot"
              options={{
                title: t('chat.blocked_users'),
                headerStyle: { backgroundColor: selectedTheme.colors.background },
                headerTintColor: selectedTheme.colors.text,
                headerTitleStyle: { fontWeight: 'bold' },
              }}
              getComponent={() => require('./Code/ChatScreen/PrivateChat/BlockUserList').default}
            />

            <Stack.Screen
              name="BadgesScreen"
              options={{ headerShown: false, animation: 'fade' }}
              component={BadgesScreen}
            />

            <Stack.Screen
              name="GuidesScreen"
              options={{ headerShown: false, animation: 'fade' }}
              component={GuidesScreen}
            />

            <Stack.Screen
              name="ModsScreen"
              options={{ headerShown: false, animation: 'fade' }}
              component={ModsScreen}
            />

            <Stack.Screen
              name="ModFeedback"
              options={{ headerShown: false }}
              getComponent={() => require('./Code/Engagement/ModFeedbackScreen').default}
            />

            <Stack.Screen
              name="Birthdays"
              options={{ headerShown: false }}
              getComponent={() => require('./Code/Birthdays/BirthdaysScreen').default}
            />

            {/* Fruit Cards (FRUIT_CARDS_PLAN.md, supabase/057) */}
            <Stack.Screen name="FruitCards" options={{ headerShown: false }} getComponent={() => require('./Code/FruitCards/FruitCardsScreen').default} />
            <Stack.Screen name="PackOpening" options={{ headerShown: false, animation: 'fade', gestureEnabled: false }} getComponent={() => require('./Code/FruitCards/PackOpeningScreen').default} />
            <Stack.Screen name="CardAlbum" options={{ headerShown: false }} getComponent={() => require('./Code/FruitCards/CardAlbumScreen').default} />
            <Stack.Screen name="CardWallpaper" options={{ headerShown: false }} getComponent={() => require('./Code/FruitCards/CardWallpaper').default} />

            <Stack.Screen
              name="Setting"
              options={{
                title: t('tabs.settings'),
                headerStyle: { backgroundColor: selectedTheme.colors.background },
                headerTintColor: selectedTheme.colors.text,
              }}
            >
              {renderSettingsScreen}
            </Stack.Screen>

          </Stack.Navigator>
          {/* <AppUpdateChecker /> */}
        </NavigationContainer>
        {modalVisible && (
          <RewardRulesModal visible={modalVisible} onClose={handleCloseModal} selectedTheme={selectedTheme} />
        )}
        <SubscriptionScreen visible={showofferwall} onClose={handleCloseOfferWall} track='Home' showoffer={!single_offer_wall} oneWallOnly={single_offer_wall} />
        {/* ATT priming pre-prompt (iOS) — shown once before Apple's system
            tracking dialog to lift opt-in, which lifts iOS eCPM. */}
        <AttPrimer
          visible={attPrimerVisible}
          onContinue={handleAttPrimerContinue}
          isDarkMode={theme === 'dark'}
        />
        {/* Email news-and-updates opt-in: applies the sign-in checkbox, asks
            undecided users once, and backs the Settings switch. Asks for a
            date of birth the first time someone opts in (13+ only). */}
        <EmailOptInGate
          user={user}
          appdatabase={appdatabase}
          isDarkMode={theme === 'dark'}
          knownDob={dobGate.dob}
          blocked={attPrimerVisible || dobGate.visible}
        />
        {/* Birthday gate: asks once, before the email opt-in (which then
            reuses the date instead of asking again). */}
        <DateOfBirthModal
          visible={dobGate.visible && !attPrimerVisible}
          onSubmit={dobGate.submit}
          isDarkMode={theme === 'dark'}
        />
        {/* Chat / review translation: settings sync + the Pro offer
            (Code/ChatScreen/translation). One for the whole app. */}
        <TranslationHost />
      </Animated.View>
    </View>
  );
}

export default function AppWrapper() {
  // Sign in with Roblox: the browser comes back via bloxvalues://roblox-login.
  // Here, not in App, so the link is also caught while onboarding is on screen
  // (App is not mounted then, and new players sign in from onboarding).
  useEffect(() => installRobloxSignInListener(), []);
  const { localState, updateLocalState } = useLocalState();
  const { theme, proGranted } = useGlobalState();
  const adFree = !!(localState.isPro || proGranted);

  // Launch App Open ad: decided once per launch. The splash no longer waits
  // for it; it shows when it loads, over the splash or Home, under the window
  // and no-touch rules in Code/Ads/openApp.js / adPolicy.js. start() registers
  // the AppState listener so the ad
  // also shows on every genuine background→foreground return (frequency-capped,
  // Pro-gated via MMKV, de-duped against other full-screen ads).
  const [splashCapReached, setSplashCapReached] = useState(false);
  const coldStartPrepared = useRef(false);
  useEffect(() => {
    if (!coldStartPrepared.current) {
      coldStartPrepared.current = true;
      if (localState.showOnBoardingScreen || adFree) {
        AppOpenAdManager.skipColdStart();
      } else {
        AppOpenAdManager.prepareColdStart();
      }
    }
    if (adFree) {
      // Pro bought mid-session (either source): drop the warm app-open and
      // interstitial ads and their timers now, not at the next launch.
      AppOpenAdManager.stop();
      InterstitialAdManager.cleanup();
      return undefined;
    }
    if (localState.showOnBoardingScreen) return undefined;
    AppOpenAdManager.start();
    return undefined;
  }, [localState.showOnBoardingScreen, adFree]);

  useEffect(() => {
    const id = setTimeout(() => setSplashCapReached(true),
      Math.max(0, JS_STARTED_AT + SPLASH_LOGIN_CAP_MS - Date.now()));
    return () => clearTimeout(id);
  }, []);

  // Hide the splash once login is done (or the cap passed). rAF, not
  // requestIdleCallback: an idle callback can be starved and leave the splash
  // stuck on screen.
  useEffect(() => {
    if (localState.isAppReady || splashCapReached) {
      const raf = requestAnimationFrame(() => {
        // Once the splash has faded, Home is on screen: that starts the launch
        // ad's no-touch rule (Code/Ads/openApp.js).
        Promise.resolve(RNBootSplash.hide({ fade: true }))
          .catch(() => {})
          .then(() => AppOpenAdManager.noteHomeVisible());
      });
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [localState.isAppReady, splashCapReached]);

  // ✅ Tear down the AppState listener + warm ad on unmount.
  useEffect(() => {
    return () => {
      try { AppOpenAdManager.stop(); } catch (_) {}
    };
  }, []);

  const selectedTheme = useMemo(() => {
    if (!theme) {
      // console.warn("⚠️ Theme not found! Falling back to Light Theme.");
    }
    return theme === 'dark' ? MyDarkTheme : MyLightTheme;
  }, [theme]);

  // ✅ Memoize handleSplashFinish to prevent recreation - use ref to avoid dependency
  const updateLocalStateRef = React.useRef(updateLocalState);
  React.useEffect(() => {
    updateLocalStateRef.current = updateLocalState;
  }, [updateLocalState]);

  const handleSplashFinish = useCallback(() => {
    updateLocalStateRef.current('showOnBoardingScreen', false);
  }, []); // ✅ Empty deps - uses ref instead

  if (localState.showOnBoardingScreen) {
    return (
      <>
        <OnboardingScreen onFinish={handleSplashFinish} selectedTheme={selectedTheme} />
        <RobloxSignInOverlay />
      </>
    );
  }

  return (
    <>
      <App />
      <RobloxSignInOverlay />
    </>
  );
}