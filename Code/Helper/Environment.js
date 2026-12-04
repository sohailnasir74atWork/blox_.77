import { Platform } from "react-native";

const isNoman = true; // Toggle this to switch configurations

// noman app id = ca-app-pub-5740215782746766~2511096424
//waqas app id = ca-app-pub-3701208411582706~4267174419
// noman pkgName= com.bloxfruitevalues
//waqas pkgName = com.bloxfruitstock
const rev_cat_id = Platform.OS === 'ios' ? 'appl_QKRWvOpeEbPWTIEzrRZScJuJDtz' : 'goog_vbOdGmvwsPRXPVNHgrVHiCRtnez'



const config = {
  appName: isNoman ? 'Blox Fruit Values Calc' : 'Blox Fruit Stock',
  andriodBanner: isNoman ? 'ca-app-pub-5740215782746766/5225162749' : 'ca-app-pub-3701208411582706/4133745803',
  andriodIntestial: isNoman ? 'ca-app-pub-5740215782746766/1206026687' : 'ca-app-pub-3701208411582706/2820664136',
  andriodRewarded: isNoman ? 'ca-app-pub-5740215782746766/6313459657' : 'ca-app-pub-3701208411582706/5175818984',
  andriodRewarded_int: isNoman ? 'ca-app-pub-5740215782746766/7546285622' : 'ca-app-pub-3701208411582706/5175818984',
  andriodOpenApp: isNoman ? 'ca-app-pub-5740215782746766/9015676434' : 'ca-app-pub-3701208411582706/2295931822',
  andriodNative: isNoman ? 'ca-app-pub-5740215782746766/2941106105' : 'ca-app-pub-3701208411582706/5457520430',
  IOsIntestial: isNoman ? 'ca-app-pub-5740215782746766/3209373499' : '',
  IOsBanner: isNoman ? 'ca-app-pub-5740215782746766/4522455164' : '',
  IOsRewarded: isNoman ? 'ca-app-pub-5740215782746766/9755679519' : '',
  IOsOpenApp: isNoman ? 'ca-app-pub-5740215782746766/1499878996' : '',
  IOsNative: isNoman ? 'ca-app-pub-5740215782746766/8838394066' : '',
  // Blox iOS has no rewarded-interstitial unit in AdMob (this held the iOS
  // native unit 8838394066 by mistake). reward_int is not used anywhere.
  andriodRewarded_int_ios: null,
  // In-feed inline banner units (Code/Ads/FeedBannerAd.jsx); null = fall back to the anchored banner unit until the dedicated AdMob units are filled in.
  andriodFeedBanner: 'ca-app-pub-5740215782746766/9555186655', // feed_inline_banner
  IOsFeedBanner: 'ca-app-pub-5740215782746766/2842352924', // feed_inline_banner
  // Post interstitials (Code/Ads/PostAd.js): own units so AdMob reports the
  // trade-post and feed-post placements apart; no AdMob frequency cap on them
  // (created 2026-10-13).
  andriodTradePostInterstitial: 'ca-app-pub-5740215782746766/5902079770', // int_trade_post
  andriodFeedPostInterstitial: 'ca-app-pub-5740215782746766/1583560811', // int_feed_post
  IOsTradePostInterstitial: 'ca-app-pub-5740215782746766/1150200569', // int_trade_post
  IOsFeedPostInterstitial: 'ca-app-pub-5740215782746766/2889078637', // int_feed_post

  apiKey: isNoman ? rev_cat_id : 'goog_hNbzYuzixIbRtuJzgHltVeZzYos',

  supportEmail: isNoman ? 'thesolanalabs@gmail.com' : 'mindfusionio.help@gmail.com',
  andriodShareLink: isNoman ? 'https://play.google.com/store/apps/details?id=com.bloxfruitevalues' : 'https://play.google.com/store/apps/details?id=com.bloxfruitstock',
  IOsShareLink: isNoman ? 'https://apps.apple.com/app/id6737775801' : '',
  webSite: isNoman ? 'https://bloxfruitscalc.com/' : 'https://bloxfruitvalue.today',

  isNoman: isNoman ? true : false,

  otherapplink: Platform.OS == 'android' ? 'https://play.google.com/store/apps/details?id=com.adoptmevaluescalc' : 'https://apps.apple.com/app/id6745400111',
  otherapplink2: Platform.OS == 'android' ? 'https://play.google.com/store/apps/details?id=com.mm2tradesvalues' : 'https://apps.apple.com/app/id6747306748',
  colors: isNoman
    ? {
      primary: '#6A5ACD', // Muted grayish blue
      secondary: '#3E8BFC', // Bright action blue
      // #28A784 (was #29AB87): white bold text on it 3.02:1 (was 2.89:1).
      hasBlockGreen: '#28A784', // Vibrant success green
      wantBlockRed: '#FF3B30', // Vivid warning red
      backgroundLight: '#f2f2f7',
      backgroundDark: '#0f172a',
      surfaceDark: '#1e293b', // cards/HUDs on the dark background
      white: 'white',
      black: 'black'
    }
    : {
      primary: '#9b7401ff', // Deep ocean navy
      secondary: '#FF6B35', // Vibrant coral orange
      hasBlockGreen: '#00B4A0', // Fresh teal emerald
      wantBlockRed: '#F72585', // Hot magenta pink
      backgroundLight: '#F0F4F8',
      backgroundDark: '#0f172a',
      surfaceDark: '#1e293b', // cards/HUDs on the dark background
      white: 'white',
      black: 'black'
    },

  // ── Supabase ────────────────────────────────────────────────────────────────
  // Project: jaimyhmanefvrijvjzxl (ap-southeast-1)
  // The publishable (anon) key is safe to ship — RLS protects data. The
  // service role key is NEVER here; it lives in Firebase secrets and is read
  // by Cloud Functions only. See SUPABASE_MIGRATION.md for full setup.
  supabaseUrl: 'https://jaimyhmanefvrijvjzxl.supabase.co',
  supabasePublishableKey: 'sb_publishable_lyvHMrAaua8qO2caLBdejA_jKv48Fng',
  // Self-hosted Supabase (netcup, 2026-12-03). Used only when the remote
  // switch `supabase_server` is "self" (Code/Supabase/client.js). Both
  // servers are built in on purpose: the switch can only choose between
  // these two, never send the app to any other address.
  supabaseSelfUrl: 'https://sb.bloxfruitscalc.com',
  supabaseSelfPublishableKey: 'sb_publishable_d5TG5icGjA6-uNFdLxtfBC_Tlvce06q',

  // ── Unified Dark Mode Palette (Slate-based) ─────────────────────────────────
  darkColors: {
    bg: '#0f172a',   // Slate-900 — main screen background
    surface: '#1e293b',   // Slate-800 — cards, bubbles, inputs
    elevated: '#334155',   // Slate-700 — modals, drawers, active pills
    border: '#3b4f66',   // border, dividers
    textPrimary: '#f1f5f9',   // Slate-100 — main text
    textSecondary: '#94a3b8',   // Slate-400 — muted text, timestamps
    textMuted: '#8a96a8',   // placeholder, muted text (4.88:1 on surface; was #64748b, 3.07:1)
  },

};

export default config;
