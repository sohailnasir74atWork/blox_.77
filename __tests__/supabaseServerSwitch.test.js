// Remote server switch in Code/Supabase/client.js (2026-12-03): the app's
// `supabase` object forwards to the client of the chosen server; only the two
// built-in servers can be chosen; a switch moves to a new client, tells
// listeners (resilientChannel reopens every chat channel) and closes the old one.

function load({ initialConfig = null } = {}) {
  jest.resetModules();
  const made = [];
  const cfg = { listener: null };
  jest.doMock('react-native-url-polyfill/auto', () => ({}));
  jest.doMock('@react-native-firebase/auth', () => ({
    getAuth: () => ({ currentUser: null }),
    getIdToken: async () => null,
    onAuthStateChanged: () => () => {},
  }));
  jest.doMock('../Code/Helper/Environment', () => ({
    __esModule: true,
    default: {
      supabaseUrl: 'https://cloud.example', supabasePublishableKey: 'k-cloud',
      supabaseSelfUrl: 'https://self.example', supabaseSelfPublishableKey: 'k-self',
    },
  }));
  jest.doMock('../Code/Helper/appConfig', () => ({
    getAppConfig: () => initialConfig,
    onAppConfig: (fn) => { cfg.listener = fn; return () => {}; },
  }));
  jest.doMock('@supabase/supabase-js', () => ({
    createClient: (url, key) => {
      const c = {
        url, key,
        removed: 0, disconnected: 0,
        from: function from(t) { return { table: t, url: this.url }; },
        removeAllChannels() { this.removed++; },
        realtime: { disconnect() { c.disconnected++; }, getChannels: () => [] },
      };
      made.push(c);
      return c;
    },
  }));
  jest.useFakeTimers();
  const mod = require('../Code/Supabase/client');
  return { mod, made, cfg };
}

afterEach(() => jest.useRealTimers());

test('starts on cloud when nothing is set', () => {
  const { mod, made } = load();
  expect(mod.getSupabaseServer()).toBe('cloud');
  expect(made[0].url).toBe('https://cloud.example');
  expect(mod.supabase.from('messages')).toEqual({ table: 'messages', url: 'https://cloud.example' });
});

test('starts on self when the cached setting says self', () => {
  const { mod } = load({ initialConfig: { v: 1, supabase_server: 'self' } });
  expect(mod.getSupabaseServer()).toBe('self');
  expect(mod.supabase.from('x').url).toBe('https://self.example');
});

test('any other value (even an address) means cloud', () => {
  for (const v of ['https://evil.example', 'SELF', 1, true, {}]) {
    const { mod } = load({ initialConfig: { v: 1, supabase_server: v } });
    expect(mod.getSupabaseServer()).toBe('cloud');
  }
});

test('a live switch builds the new client, notifies listeners, closes the old one', () => {
  const { mod, made, cfg } = load();
  const seen = [];
  mod.onServerSwitch((s) => seen.push(s));
  cfg.listener({ v: 1, supabase_server: 'self' });
  expect(mod.getSupabaseServer()).toBe('self');
  expect(seen).toEqual(['self']);
  expect(mod.supabase.from('m').url).toBe('https://self.example');
  jest.runAllTimers();
  expect(made[0].removed).toBe(1);
  expect(made[0].disconnected).toBe(1);
  // switching back works the same way
  cfg.listener({ v: 1, supabase_server: 'cloud' });
  expect(mod.supabase.from('m').url).toBe('https://cloud.example');
  expect(seen).toEqual(['self', 'cloud']);
});

test('the same value again does nothing', () => {
  const { mod, made, cfg } = load();
  const seen = jest.fn();
  mod.onServerSwitch(seen);
  cfg.listener({ v: 1, supabase_server: 'cloud' });
  cfg.listener({ v: 1 });
  expect(made).toHaveLength(1);
  expect(seen).not.toHaveBeenCalled();
});
