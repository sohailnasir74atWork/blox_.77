// Code/Helper/wallTest.js — Android first-open paywall test groups (2026-12-11).
const mockStore = {};
jest.mock('react-native-mmkv', () => ({ createMMKV: () => ({ getString: (k) => mockStore[k], set: (k, v) => { mockStore[k] = v; } }) }));
jest.mock('@react-native-firebase/analytics', () => ({ getAnalytics: () => ({}), setUserProperty: jest.fn(() => Promise.resolve()) }));
import { Platform } from 'react-native';
import { pickGroup, clampPct, wallTestGroup, DEFAULT_NO_WALL_PCT } from '../Code/Helper/wallTest';

test('share is clamped and defaults to 50', () => {
  expect(DEFAULT_NO_WALL_PCT).toBe(50);
  expect(clampPct(undefined)).toBe(50);
  expect(clampPct('x')).toBe(50);
  expect(clampPct(-5)).toBe(0);
  expect(clampPct(140)).toBe(100);
});
test('roll below the share skips the wall', () => {
  expect(pickGroup(50, 10)).toBe('no_wall');
  expect(pickGroup(50, 50)).toBe('wall');
  expect(pickGroup(0, 0)).toBe('wall');
  expect(pickGroup(100, 99.9)).toBe('no_wall');
});
test('Android keeps one group per install; iOS gets none', async () => {
  Platform.OS = 'android';
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ no_wall_pct: 100 }) }));
  expect(await wallTestGroup()).toBe('no_wall');
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ no_wall_pct: 0 }) }));
  expect(await wallTestGroup()).toBe('no_wall');
  Platform.OS = 'ios';
  expect(await wallTestGroup()).toBe(null);
});
