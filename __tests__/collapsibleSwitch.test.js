// Remote switch for Android collapsible banners (Code/Ads/collapsibleSwitch.js).
// Since 2026-12-03 the value comes from the CDN settings file
// (Code/Helper/appConfig.js) instead of a session-long RTDB listener.
// Each test loads a fresh copy of the module with its own fake config + MMKV.

function load({ cached, config = null, firstRead } = {}) {
  const store = new Map();
  if (cached !== undefined) store.set('collapsibleBannersV2', cached);
  const cfg = { onChange: null, readCalls: [] };
  jest.resetModules();
  jest.doMock('react-native-mmkv', () => ({
    createMMKV: () => ({
      getBoolean: (k) => store.get(k),
      set: (k, v) => store.set(k, v),
    }),
  }));
  jest.doMock('../Code/Helper/appConfig', () => ({
    getAppConfig: () => config,
    onAppConfig: (fn) => { cfg.onChange = fn; return () => {}; },
    readSetting: (path) => { cfg.readCalls.push(path); return Promise.resolve(firstRead); },
  }));
  const mod = require('../Code/Ads/collapsibleSwitch');
  return { mod, cfg, store };
}

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('collapsibleSwitch', () => {
  it('is OFF on a first launch until the settings file says otherwise', () => {
    const { mod } = load();
    expect(mod.collapsibleBannersEnabled()).toBe(false);
  });

  it('turns ON only for an explicit true', () => {
    const { mod, cfg, store } = load({ config: { v: 1 } });
    for (const v of [null, false, 'true', 1, {}]) {
      cfg.onChange({ collapsible_banners_v2: v });
      expect(mod.collapsibleBannersEnabled()).toBe(false);
    }
    cfg.onChange({ collapsible_banners_v2: true });
    expect(mod.collapsibleBannersEnabled()).toBe(true);
    expect(store.get('collapsibleBannersV2')).toBe(true);
  });

  it('uses the cached value before this session has read anything', () => {
    const { mod } = load({ cached: true });
    expect(mod.collapsibleBannersEnabled()).toBe(true);
  });

  it('applies the cached settings file at once', () => {
    const { mod } = load({ config: { v: 1, collapsible_banners_v2: true } });
    expect(mod.collapsibleBannersEnabled()).toBe(true);
  });

  it('first launch with no settings file: one read (CDN, else RTDB)', async () => {
    const { mod, cfg } = load({ firstRead: true });
    expect(cfg.readCalls).toEqual(['collapsible_banners_v2']);
    await flush();
    expect(mod.collapsibleBannersEnabled()).toBe(true);
  });

  it('a switch-off in a later settings file turns it off', () => {
    const { mod, cfg } = load({ config: { v: 1, collapsible_banners_v2: true } });
    cfg.onChange({ v: 1, collapsible_banners_v2: false });
    expect(mod.collapsibleBannersEnabled()).toBe(false);
  });
});
