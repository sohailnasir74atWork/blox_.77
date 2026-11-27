// navigationService.js — root navigation ref for code that runs outside a
// screen (push-notification taps). Same shape as adoptme-jan7's helper.
import { createNavigationContainerRef } from '@react-navigation/native';
import { getCrashlytics, setAttribute, log as crashlyticsLog } from '@react-native-firebase/crashlytics';
import { getAnalytics, logEvent } from '@react-native-firebase/analytics';

export const navigationRef = createNavigationContainerRef();

// Screen names for crash reports (same as adoptme-jan7, 2026-10-12). Before
// this every Android crash breadcrumb said only "MainActivity", so the Fabric
// addViewAt crash (Crashlytics c907906e) could not be tied to a screen. The
// screen_view event becomes a Crashlytics breadcrumb, the log line lands in
// the crash's logs, and the `screen` key shows where the app was at the
// moment it crashed.
// One analytics name per screen (UX review 2026-11-27): the same component
// is registered in several stacks (PrivateChat ×4, the image viewer ×2), which
// split one feature across many screen names. Log one name plus where it
// was opened from; the route names themselves stay (pushes and stacks use them).
const SCREEN_ALIASES = {
  PrivateChat: ['PrivateChat', 'chat'],
  PrivateChatTrade: ['PrivateChat', 'trade'],
  PrivateChatDesign: ['PrivateChat', 'feed'],
  PrivateChatRoot: ['PrivateChat', 'root'],
  ImageViewerScreen: ['ImageViewer', 'feed'],
  ImageViewerScreenChat: ['ImageViewer', 'chat'],
};
const screenViewParams = (route) => {
  const [screen, from] = SCREEN_ALIASES[route] || [route, null];
  return from ? { screen_name: screen, screen_class: screen, from } : { screen_name: screen, screen_class: screen };
};

let _lastScreen = null;
export function trackCurrentScreen() {
  const name = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : null;
  if (!name || name === _lastScreen) return;
  _lastScreen = name;
  try {
    const c = getCrashlytics();
    crashlyticsLog(c, `screen ${name}`);
    setAttribute(c, 'screen', name).catch(() => {});
  } catch (_) {}
  try {
    logEvent(getAnalytics(), 'screen_view', screenViewParams(name)).catch(() => {});
  } catch (_) {}
}

/** Navigate from outside a screen. No-op until the navigator is ready. */
export function navigate(name, params) {
  if (navigationRef.isReady()) {
    navigationRef.navigate(name, params);
  }
}

// Routes a tapped push may open (its data.route), with the params each gets.
// Anything not listed is ignored.
//
// FruitValuesStack lands on the values list (ValuesHome) even when that stack
// is already open on another page. `pop` goes back to an existing entry rather
// than stacking a second copy: React Navigation 7's navigate no longer does
// that by itself.
const PUSH_ROUTES = {
  FruitValuesStack: { screen: 'ValuesHome', pop: true },
  // Birthday pushes (functions/notifyBirthdays.js, route 'Birthdays'),
  // 2026-11-27: the root-stack Birthdays screen, no params.
  Birthdays: undefined,
};

// Push routes inside a tab's own stack, as navigate() arguments. 'News'
// (2026-11-26) opens More ▸ News for news-post pushes (data.type 'news');
// `initial: false` keeps the More hub under it so Back lands there. Builds
// before this ignore the route and just open the app.
const NESTED_PUSH_ROUTES = {
  News: ['Home', { screen: 'More', params: { screen: 'MoreNews', initial: false } }],
};

const isPushRoute = (route) =>
  typeof route === 'string' &&
  (Object.prototype.hasOwnProperty.call(PUSH_ROUTES, route) ||
    Object.prototype.hasOwnProperty.call(NESTED_PUSH_ROUTES, route));

// A cold-start tap can arrive before the NavigationContainer exists (or while
// onboarding is still on screen); it waits here until onNavigationReady.
let pendingPushRoute = null;

/** Open the screen a tapped notification points to, if it is allowlisted. */
export function openPushRoute(route) {
  if (!isPushRoute(route)) {
    return;
  }
  if (!navigationRef.isReady()) {
    pendingPushRoute = route;
    return;
  }
  pendingPushRoute = null;
  try {
    if (Object.prototype.hasOwnProperty.call(NESTED_PUSH_ROUTES, route)) {
      navigationRef.navigate(...NESTED_PUSH_ROUTES[route]);
      return;
    }
    navigationRef.navigate(route, PUSH_ROUTES[route], { pop: true });
  } catch (_) {
    // Never let a notification tap crash the app.
  }
}

// A { name, params } push target (Helper/pushTargets.js) that arrived
// before the NavigationContainer was ready.
let pendingPushTarget = null;

/**
 * Open what a tapped push points to (Helper/pushTargets.js): an allowlisted
 * route, or a screen inside a tab. Waits for onNavigationReady on a cold
 * start. Never throws.
 */
export function openPushTarget(target) {
  if (!target) return;
  if (target.route) {
    openPushRoute(target.route);
    return;
  }
  if (!navigationRef.isReady()) {
    pendingPushTarget = target;
    return;
  }
  pendingPushTarget = null;
  try {
    navigationRef.navigate(target.name, target.params);
  } catch (_) {
    // Never let a notification tap crash the app.
  }
}

/** NavigationContainer onReady: open a route a tap asked for before then. */
export function onNavigationReady() {
  trackCurrentScreen();
  const route = pendingPushRoute;
  pendingPushRoute = null;
  if (route) {
    openPushRoute(route);
  }
  const target = pendingPushTarget;
  pendingPushTarget = null;
  if (target) {
    openPushTarget(target);
  }
}
