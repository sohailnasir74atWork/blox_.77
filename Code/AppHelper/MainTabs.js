import React, { useCallback, useMemo, useEffect, useState } from 'react';
import { TouchableOpacity, View, Text, Image } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { useLocalState } from '../LocalGlobelStats';
import CalculatorTab, { CalcValuesSwitch, CALC_VIEW } from '../Homescreen/CalculatorTab';
import { subscribeCalcView, CALC_REQUEST } from '../Homescreen/calcRequests';
import { subscribeCounterRequest } from '../CounterOffer/counterOffer';
import HomeTabScreen from '../HomeTab/HomeTabScreen';
import { ChatStack } from '../ChatScreen/ChatNavigator';
import { TradeStack } from '../Trades/TradeNavigator';
import { useTranslation } from 'react-i18next';
import config from '../Helper/Environment';
import FontAwesome from 'react-native-vector-icons/FontAwesome6';
import { MoreStack } from '../More/MoreNavigator';
import DesignStack from '../Design/DesignNavigation';
import ThemeHeader from '../Design/componenets/ThemeHeader';
import { useGlobalState } from '../GlobelStats';
import { checkDailyStreak } from '../ChatScreen/GroupChat/badgeUtils';
import { syncMyCosmetics } from '../Helper/cosmeticsCache';
import InterstitialAdManager from '../Ads/IntAd';
import { NATURAL_BREAK } from '../Ads/adPolicy';

// Natural-break interstitial on a tab switch, gentle form (revenue LOG
// 2026-11-18, owner approved; removed 2026-11-04 by the "Ad diet"): the
// manager allows at most one per session (RTDB /natural_break_per_session),
// never on the first press, not in the first 2 min or a user's first 24 h,
// 3 min after any full-screen ad, never for Pro, and never waits for a fill,
// so the switch itself is never delayed. Pressing the already active tab
// (scroll-to-top) and entering Chat are not breaks.
const tabScreenListeners = ({ navigation, route }) => ({
  tabPress: () => {
    if (navigation.isFocused()) return;
    if (NATURAL_BREAK.EXCLUDED_TABS.includes(route.name)) return;
    InterstitialAdManager.showAtNaturalBreak(`tab:${route.name}`);
  },
});

const Tab = createBottomTabNavigator();

// Glossy tab images from scripts/app-icons/make-icons.mjs: colour when
// selected, soft grey otherwise. Routes without an image keep the font icon.
const TAB_IMAGES = {
  HomeTab: [require('../../assets/tab-icons/home.png'), require('../../assets/tab-icons/home-off.png')],
  Calculator: [require('../../assets/tab-icons/calculator.png'), require('../../assets/tab-icons/calculator-off.png')],
  Trade: [require('../../assets/tab-icons/trade.png'), require('../../assets/tab-icons/trade-off.png')],
  Designs: [require('../../assets/tab-icons/feed.png'), require('../../assets/tab-icons/feed-off.png')],
  Chat: [require('../../assets/tab-icons/chat.png'), require('../../assets/tab-icons/chat-off.png')],
  More: [require('../../assets/tab-icons/more.png'), require('../../assets/tab-icons/more-off.png')],
};
const TAB_IMAGE_STYLE = { width: 24, height: 24 };
const TAB_IMAGE_STYLE_FOCUSED = { width: 24, height: 24, transform: [{ scale: 1.08 }] };

const AnimatedTabIcon = React.memo(({ routeName, iconName, color, size, focused }) => {
  const images = TAB_IMAGES[routeName];
  if (images) {
    return (
      <Image resizeMethod="resize"
        source={focused ? images[0] : images[1]}
        style={focused ? TAB_IMAGE_STYLE_FOCUSED : TAB_IMAGE_STYLE}
        resizeMode="contain"
      />
    );
  }
  return (
    <FontAwesome
      name={iconName}
      size={size}
      color={color}
      solid={focused}
    />
  );
});

// Tab labels (Apple audit 2026-11-29): 10 pt (was 9). 11 pt does not fit
// "Calculator" (or es/fr/ru "Calculadora", "Calculateur", "Калькулятор") in a
// ~52 dp tab on a 360 dp phone; adjustsFontSizeToFit shrinks only a word that
// still would not fit, instead of cutting it off.
const TAB_LABEL_SIZE = 10;
// Selected label on the selected pill (primary + '42' over the bar =
// #cfcbec light / #272854 dark): #27579D 4.57:1 / #4C93FC 4.54:1 (was
// secondary #3E8BFC, 2.13:1 / 4.15:1). Inactive keeps the theme text colour
// (black / white, 18:1).
const TAB_LABEL_SELECTED = { light: '#27579D', dark: '#4C93FC' };
const renderTabLabel = ({ color, children }) => (
  <Text
    numberOfLines={1}
    adjustsFontSizeToFit
    minimumFontScale={0.8}
    style={{ fontSize: TAB_LABEL_SIZE, fontWeight: 'bold', color, textAlign: 'center' }}
  >
    {children}
  </Text>
);

const MainTabs = React.memo(({ selectedTheme, chatFocused, setChatFocused, modalVisibleChatinfo, setModalVisibleChatinfo }) => {
  const { t } = useTranslation();
  const { user, appdatabase } = useGlobalState();
  // GA4 user properties (2026-11-27, as Adopt Me) so every screen and event
  // can be split into Pro / free / guest. Set here, not App.js, because the
  // tab host mounts once for the whole session.
  const { localState: propsState } = useLocalState();
  const isProProp = propsState?.isPro ? 'true' : 'false';
  const signedInProp = user?.id ? 'true' : 'false';
  useEffect(() => {
    try {
      const { getAnalytics, setUserProperties } = require('@react-native-firebase/analytics');
      setUserProperties(getAnalytics(), { is_pro: isProProp, signed_in: signedInProp }).catch(() => {});
    } catch (_) { /* analytics unavailable */ }
  }, [isProProp, signedInProp]);

  // 🔥 Daily login streak check (fire-and-forget)
  useEffect(() => {
    if (user?.id && appdatabase) {
      checkDailyStreak(appdatabase, user.id);
      syncMyCosmetics(appdatabase, user.id, true); // ✅ Sync cosmetics on app start
    }
  }, [user?.id, appdatabase]);

  const getTabIcon = useCallback((routeName, focused) => {

    const icons = {
      HomeTab: ['house', 'house'],
      Calculator: ['calculator', 'calculator'],
      Trade: ['handshake', 'handshake'],
      Chat: ['envelope', 'envelope'],
      Values: ['angles-right', 'angles-right'],
      Designs: ['chart-simple', 'chart-simple'],
      More: ['table-cells-large', 'table-cells-large'],
    };

    return icons[routeName] ? (focused ? icons[routeName][0] : icons[routeName][1]) : 'alert-circle-outline';
  }, []);

  // Memoize screen render functions to prevent unnecessary re-renders
  const renderHomeTabScreen = useCallback(() => (
    <HomeTabScreen selectedTheme={selectedTheme} />
  ), [selectedTheme]);

  // Calculator | Values switch lives in the Calculator tab's header (CalculatorTab.jsx).
  const [calcView, setCalcView] = useState(CALC_VIEW.CALC);
  // A feed "Counter" lands on the calculator, never on Values.
  useEffect(() => subscribeCounterRequest(() => setCalcView(CALC_VIEW.CALC)), []);
  // Home quick actions (Values / Scanner) pick the side (Homescreen/calcRequests.js).
  useEffect(() => subscribeCalcView((kind) => setCalcView(kind === CALC_REQUEST.VALUES ? CALC_VIEW.VALUES : CALC_VIEW.CALC)), []);
  const renderHomeScreen = useCallback(() => (
    <CalculatorTab view={calcView} selectedTheme={selectedTheme} />
  ), [calcView, selectedTheme]);

  // More tab (replaced the Stock tab, owner decision 2026-10-08): the card hub
  // with its own stack, so Stock, Codes and the rest open inside the tab.
  const renderMoreStack = useCallback(() => (
    <MoreStack selectedTheme={selectedTheme} inTab />
  ), [selectedTheme]);

  const renderTradeStack = useCallback(() => (
    <TradeStack
      selectedTheme={selectedTheme}
      setChatFocused={setChatFocused}
      modalVisibleChatinfo={modalVisibleChatinfo}
      setModalVisibleChatinfo={setModalVisibleChatinfo}
    />
  ), [selectedTheme, modalVisibleChatinfo]);

  const renderDesignStack = useCallback(() => (
    <DesignStack selectedTheme={selectedTheme} />
  ), [selectedTheme]);

  const renderChatStack = useCallback(() => (
    <ChatStack
      selectedTheme={selectedTheme}
      setChatFocused={setChatFocused}
      modalVisibleChatinfo={modalVisibleChatinfo}
      setModalVisibleChatinfo={setModalVisibleChatinfo}
    />
  ), [selectedTheme, modalVisibleChatinfo]);


  // Memoize screenOptions to prevent recreation on every render
  const screenOptions = useCallback(({ route }) => ({
    tabBarIcon: ({ focused, color, size }) => (
      <AnimatedTabIcon
        focused={focused}
        routeName={route.name}
        iconName={getTabIcon(route.name)}
        color={focused ? config.colors.secondary : selectedTheme.colors.text}
        size={14}
      />
    ),
    tabBarButton: (props) => {
      const { children, onPress, onLongPress, testID } = props;
      const isSelected = props?.['aria-selected'];

      // React Navigation's own button carries the tab role, selected state and
      // label; this custom one passes them on so VoiceOver / TalkBack hear
      // "Home, tab, selected".
      return (
        <TouchableOpacity
          onPress={onPress}
          onLongPress={onLongPress}
          testID={testID}
          accessibilityRole="tab"
          accessibilityState={{ selected: !!isSelected }}
          accessibilityLabel={props['aria-label'] || props.accessibilityLabel || props.accessibilityLargeContentTitle}
          activeOpacity={0.9}
          style={{
            flex: 1,
            backgroundColor: isSelected ? config.colors.primary + '42' : 'transparent',
            borderRadius: 12,
            marginHorizontal: 4,
            marginVertical: 2,
            justifyContent: 'center',
            alignItems: 'center'
          }}
        >
          {children}
        </TouchableOpacity>
      );
    },
    tabBarStyle: {
      // height: 50,
      backgroundColor: selectedTheme.colors.background,
    },
    tabBarLabel: renderTabLabel,
    tabBarLabelStyle: {
      fontSize: TAB_LABEL_SIZE,
      fontWeight: 'bold', // Optional: Custom font family
    },
    tabBarActiveTintColor: selectedTheme.dark ? TAB_LABEL_SELECTED.dark : TAB_LABEL_SELECTED.light,
    tabBarInactiveTintColor: selectedTheme.colors.text,
    headerStyle: {
      backgroundColor: selectedTheme.colors.background,
    },
    headerTintColor: selectedTheme.colors.text,
    headerTitleStyle: { fontWeight: 'bold', fontSize: 24 },
    // Tabs stay mounted; frozen while hidden so they stop re-rendering on every
    // global/local state change and catch up the moment they are focused again
    // (MM2 does the same). Fewer view-tree changes queued behind a hidden tab
    // when it comes back (Ops/bugs/LOG.md, 174 HomeTab addViewAt, 2026-10-17).
    freezeOnBlur: true,
  }), [selectedTheme, getTabIcon]);

  // Memoize Calculator tab options
  const calculatorOptions = useCallback(() => ({
    title: t('tabs.calculator', { defaultValue: 'Calculator' }),
    header: () => (
      <ThemeHeader
        title=""
        leftContent={<CalcValuesSwitch value={calcView} onChange={setCalcView} />}
      />
    ),
  }), [t, calcView]);

  return (
    <Tab.Navigator screenOptions={screenOptions} screenListeners={tabScreenListeners}>
      <Tab.Screen
        name="HomeTab"
        options={{
          title: t('tabs.home', { defaultValue: 'Home' }),
          headerShown: false,
        }}
      >
        {renderHomeTabScreen}
      </Tab.Screen>

      <Tab.Screen
        name="Calculator"
        options={calculatorOptions}
      >
        {renderHomeScreen}
      </Tab.Screen>

      <Tab.Screen
        name="Trade"
        options={{
          headerShown: false,
          title: t('tabs.trade'), // Translation applied here
        }}
      >
        {renderTradeStack}
      </Tab.Screen>
      <Tab.Screen
        name="Designs"
        options={{
          title: t('app.main_tabs.feed'), // Translation applied here
          headerShown: false
        }}
      >
        {renderDesignStack}
      </Tab.Screen>

      <Tab.Screen
        name="Chat"
        options={({ route }) => ({
          headerShown: false,
          // The Mod Panel is a full-screen tool: give it the tab bar's space.
          ...(getFocusedRouteNameFromRoute(route) === 'AdminDashboard'
            ? { tabBarStyle: { display: 'none' } }
            : null),
          title: t('tabs.chat'), // Translation applied here
          tabBarBadge: chatFocused ? "" : null,
          tabBarBadgeStyle: {
            maxWidth: 4,
            height: 8,
            borderRadius: 4,
            fontSize: 10,
            // backgroundColor: 'red',
            color: 'white',
          },
        })}
      >
        {renderChatStack}
      </Tab.Screen>

      <Tab.Screen
        name="More"
        options={({ route }) => ({
          headerShown: false,
          // The Admin Dashboard (moved here from the chat header) is full screen.
          ...(getFocusedRouteNameFromRoute(route) === 'MoreAdminDashboard'
            ? { tabBarStyle: { display: 'none' } }
            : null),
          title: t('tabs.more', { defaultValue: 'More' }),
        })}
      >
        {renderMoreStack}
      </Tab.Screen>

    </Tab.Navigator>
  );
});

export default MainTabs;
