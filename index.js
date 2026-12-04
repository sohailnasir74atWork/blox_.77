// Before any screen mounts: freeze hidden tabs (MainTabs freezeOnBlur), as MM2 does.
import { enableScreens, enableFreeze } from 'react-native-screens';
enableScreens();
enableFreeze(true);

import React, { lazy, Suspense } from 'react';
import { AppRegistry, Platform, StatusBar, Text, FlatList } from 'react-native';
import { getCrashlytics, recordError, log as crashlyticsLog } from '@react-native-firebase/crashlytics';
import AppWrapper from './App';
import { name as appName } from './app.json';
import { GlobalStateProvider } from './Code/GlobelStats';
import { LocalStateProvider } from './Code/LocalGlobelStats';
import { MenuProvider } from 'react-native-popup-menu';
import { LanguageProvider } from './Code/Translation/LanguageProvider';
import { getMessaging, setBackgroundMessageHandler } from '@react-native-firebase/messaging';
import { createMMKV } from 'react-native-mmkv';
import notifee, { EventType } from '@notifee/react-native';
import { openPushTarget } from './Code/Helper/navigationService';
import { targetForPushData } from './Code/Helper/pushTargets';
import FlashMessage from 'react-native-flash-message';
import { SafeAreaProvider } from 'react-native-safe-area-context';

// Android FlatLists default removeClippedSubviews to TRUE (RN's
// removeClippedSubviewsOrDefault). On Fabric that detaches off-screen rows
// natively, and when the window resizes — returning from a full-screen ad is
// the common case — the re-clip races mounting. Crashlytics 4.0.12 (Sep 28 –
// Oct 5) had ~75 users on exactly those stacks: "Unable to find viewState",
// "getChildDrawingOrder() returned invalid index", "ScrollView … parameter must
// be a descendant". Adopt Me sets it false list by list (45 call sites); this
// makes false the default for all 56 lists here. An explicit prop still wins.
FlatList.defaultProps = { ...(FlatList.defaultProps || {}), removeClippedSubviews: false };

// 🚀 Lazy load Notification Handler for better startup performance
const NotificationHandler = lazy(() => import('./Code/Firebase/FrontendNotificationHandling'));

// 👥 Lazy load Global Group Invite Toast for group invitations
const GlobalGroupInviteToast = lazy(() => import('./Code/ValuesScreen/GlobalGroupInviteToast'));

// In-the-moment Pro offers (Code/Helper/proNudge.js), owner 2026-12-03.
const ProNudgeBar = lazy(() => import('./Code/Ads/ProNudgeBar'));
// Install source, first-time actions, where players leave (Code/Helper/insights.js,
// owner 2026-12-03). Started after launch so it never slows the first screen.
setTimeout(() => {
  try { require('./Code/Helper/insights').initInsights(); } catch (_) {}
}, 3000);

// ✅ Create a messaging instance (default Firebase app)
const messaging = getMessaging();

// ✅ Create MMKV storage instance for background access
const storage = createMMKV();

// ✅ Helper function to safely parse JSON from storage
const safeParseJSON = (key, defaultValue) => {
  try {
    const value = storage.getString(key);
    return value ? JSON.parse(value) : defaultValue;
  } catch (error) {
    return defaultValue;
  }
};

const STATUS_BAR_HEIGHT = Platform.OS === 'android' ? StatusBar.currentHeight || 18 : 44;

// ✅ Background Notification Handler (modular API)
setBackgroundMessageHandler(messaging, async remoteMessage => {
  try {
    if (!remoteMessage) return;
    // Silent flag-refresh signal (2026-12-03): nothing to show. The next
    // launch / foreground reads the flags anyway.
    if (remoteMessage?.data?.type === 'refresh_flags') return;

    const { data } = remoteMessage || {};
    const senderId = data?.senderId || data?.sender_id || null;

    if (senderId && typeof senderId === 'string' && senderId.trim() !== '') {
      const bannedUsers = safeParseJSON('bannedUsers', []);
      if (Array.isArray(bannedUsers) && bannedUsers.includes(senderId.trim())) {
        return;
      }
    }
  } catch (error) {
    // Fail open to ensure users receive important notifications
  }
});

// 🔥 Global JS error handler → Crashlytics (modular API)
const crashlyticsInstance = getCrashlytics();
// A press on a notification the app displayed itself (foreground pushes,
// FrontendNotificationHandling.js) while the app is in the background. notifee
// allows one background handler; it opens the same screen as any other tap.
notifee.onBackgroundEvent(async ({ type, detail }) => {
  try {
    if (type === EventType.PRESS) {
      try { require('./Code/Helper/growthAnalytics').trackPushOpen(detail?.notification?.data); } catch (_) {}
      openPushTarget(targetForPushData(detail?.notification?.data));
    }
  } catch (_) {}
});

const originalHandler = ErrorUtils.getGlobalHandler();
ErrorUtils.setGlobalHandler((error, isFatal) => {
  try {
    recordError(crashlyticsInstance, error);
    crashlyticsLog(crashlyticsInstance, `Global error | Fatal: ${isFatal} | ${error?.message || error}`);
  } catch (_) {}
  originalHandler(error, isFatal);
});

class ErrorBoundary extends React.Component {
  state = { hasError: false };
  static getDerivedStateFromError(error) {
    return { hasError: true };
  }
  componentDidCatch(error, info) {
    console.error('Caught in ErrorBoundary:', error, info);
    try {
      recordError(crashlyticsInstance, error);
      crashlyticsLog(crashlyticsInstance, `ErrorBoundary: ${info?.componentStack || 'no stack'}`);
    } catch (_) {}
  }
  render() {
    return this.state.hasError ? <Text>Something went wrong.</Text> : this.props.children;
  }
}

// ✅ Memoized App component to prevent unnecessary re-renders
const App = React.memo(() => (
  <SafeAreaProvider>
    <MenuProvider skipInstanceCheck>
      <LanguageProvider>
        <LocalStateProvider>
          <GlobalStateProvider>
            <ErrorBoundary>
              <AppWrapper />
            </ErrorBoundary>
            <FlashMessage
              position="top"
              floating
              statusBarHeight={STATUS_BAR_HEIGHT}
            />
            <Suspense fallback={null}>
              <NotificationHandler />
              <GlobalGroupInviteToast />
              <ProNudgeBar />
            </Suspense>
          </GlobalStateProvider>
        </LocalStateProvider>
      </LanguageProvider>
    </MenuProvider>
  </SafeAreaProvider>
));

AppRegistry.registerComponent(appName, () => App);
