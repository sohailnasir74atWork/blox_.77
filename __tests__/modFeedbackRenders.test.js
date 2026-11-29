// The mod-feedback screens render: the Moderators roster (no thumbs, no
// percentage, thanks + compliments, the mod's own monthly line), a mod's page
// for a player and for the mod, the composer in both kinds, and the admin tab.
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { Text } from 'react-native';

jest.mock('react-native-vector-icons/Ionicons', () => 'Icon');
jest.mock('react-native-vector-icons/FontAwesome6', () => 'Icon');
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key, o) => (o && o.count !== undefined ? `${key}:${o.count}` : key), i18n: { language: 'en' } }),
}));
let mockRoute = { params: {} };
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
  useRoute: () => mockRoute,
  useFocusEffect: (cb) => { require('react').useEffect(cb, [cb]); },
}));
let mockUser = { id: 'P1' };
const mockDb = {};
jest.mock('../Code/GlobelStats', () => ({
  useGlobalState: () => ({ theme: 'light', appdatabase: mockDb, user: mockUser }),
}));
jest.mock('@react-native-firebase/database', () => ({
  ref: (db, p) => p,
  get: async () => ({
    exists: () => true,
    val: () => ({
      M1: { displayName: 'Mod One', avatar: '', role: 'mod' },
      J1: { displayName: 'Junior', avatar: '', role: 'jmod' },
      A0: { displayName: 'Alpha Mod', avatar: '', role: 'mod' },
    }),
  }),
}));
jest.mock('../Code/Supabase/userBackend', () => ({ getRolesBatch: async () => new Map() }));
jest.mock('../Code/Helper/Environment', () => ({ colors: { primary: '#000' } }));
jest.mock('../Code/ChatScreen/GroupChat/BottomDrawer', () => () => null);
jest.mock('../Code/Ads/ScreenBottomBanner', () => () => null);
jest.mock('../Code/Helper/ContentModeration', () => ({ validateContent: () => ({ isValid: true }) }));
jest.mock('../Code/Helper/modFeedback', () => {
  const actual = jest.requireActual('../Code/Helper/modFeedback');
  return {
    ...actual,
    getSummary: jest.fn(),
    listNotes: jest.fn(),
    adminOverview: jest.fn(),
    adminQueue: jest.fn(),
  };
});
jest.mock('../Code/Supabase/client', () => ({ supabase: { rpc: jest.fn() } }));

const mf = require('../Code/Helper/modFeedback');
const ModsScreen = require('../Code/Engagement/ModsScreen').default;
const ModFeedbackScreen = require('../Code/Engagement/ModFeedbackScreen').default;
const ModFeedbackComposer = require('../Code/Engagement/ModFeedbackComposer').default;
const ModFeedbackAdminTab = require('../Code/AppHelper/ModFeedbackAdminTab').default;

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const render = async (el) => {
  let tree;
  ReactTestRenderer.act(() => { tree = ReactTestRenderer.create(el); });
  await ReactTestRenderer.act(async () => { await flush(); });
  await ReactTestRenderer.act(async () => { await flush(); });
  return tree;
};
const texts = (tree) => tree.root.findAllByType(Text).map((n) => [].concat(n.props.children).join(''));

const SUMMARY = {
  mods: { M1: { notes: 3, thanks: 12, tags: { kind: 3, fair: 1 } } },
  thanked: ['J1'],
  self: { enough: true, avg: 4.6, count: 7, top: ['kind', 'fair'] },
};

describe('ModsScreen', () => {
  test('roster: thanks and compliments, no score, sorted by role then name', async () => {
    mockUser = { id: 'P1' };
    mf.getSummary.mockResolvedValue(SUMMARY);
    const t = texts(await render(<ModsScreen />));
    expect(t).toContain('mod_feedback.thanks_count:12');
    expect(t).toContain('💛 mod_feedback.tag_kind · 3');
    expect(t.join(' ')).not.toMatch(/positive|top_rated|👑/);
    const names = t.filter((x) => ['Alpha Mod', 'Mod One', 'Junior'].includes(x));
    expect(names).toEqual(['Alpha Mod', 'Mod One', 'Junior']);
    expect(t.filter((x) => x === 'mod_feedback.thanked')).toHaveLength(1); // J1
    expect(t.join(' ')).not.toContain('mod_feedback.month_summary'); // P1 is not a mod
  });

  test('a mod sees their own monthly line and no Thank button on their card', async () => {
    mockUser = { id: 'M1' };
    mf.getSummary.mockResolvedValue(SUMMARY);
    const t = texts(await render(<ModsScreen />));
    expect(t.some((x) => x.startsWith('mod_feedback.month_summary:7'))).toBe(true);
    expect(t.filter((x) => x === 'mod_feedback.thank')).toHaveLength(1); // only A0 (J1 already thanked)
  });
});

describe('ModFeedbackScreen', () => {
  const page = {
    items: [{ id: 5, tags: ['kind'], body: 'So kind to everyone in chat.', at: new Date().toISOString(), mine: false, flagged: false, disputed: false }],
    stats: { notes: 1, thanks: 9, tags: { kind: 1 } },
    isSelf: false, mine: { id: 6, tags: ['fair'], body: '', status: 'held' }, myPrivate: null,
    thankedAt: null, actedOnMe: true, month: null,
  };

  test('player view', async () => {
    mockUser = { id: 'P1' };
    mockRoute = { params: { mod: { uid: 'M1', displayName: 'Mod One', role: 'mod' } } };
    mf.listNotes.mockResolvedValue(page);
    const t = texts(await render(<ModFeedbackScreen />));
    expect(t).toEqual(expect.arrayContaining([
      'mod_feedback.thanks_count:9', 'mod_feedback.thank', 'mod_feedback.anonymous',
      'So kind to everyone in chat.', 'mod_feedback.edit_btn', 'mod_feedback.private_btn',
      '● mod_feedback.status_held',
    ]));
  });

  test('the mod sees the monthly line, no thank or write buttons', async () => {
    mockUser = { id: 'M1' };
    mf.listNotes.mockResolvedValue({ ...page, isSelf: true, mine: null, actedOnMe: false, month: { enough: false } });
    const t = texts(await render(<ModFeedbackScreen />));
    expect(t).toContain('mod_feedback.month_not_enough');
    expect(t).toContain('mod_feedback.dispute');
    expect(t).not.toContain('mod_feedback.thank');
    expect(t).not.toContain('mod_feedback.write_btn');
  });

  const chatBtns = (r) => r.root.findAll((x) => x.props && x.props.accessibilityLabel === 'chat.start_chat' && x.props.onPress);

  test('player: 💬 opens a private chat with the mod (same params as the Mods list)', async () => {
    mockUser = { id: 'P1' };
    mockRoute = { params: { mod: { uid: 'M1', displayName: 'Mod One', avatar: 'a.png', role: 'mod' } } };
    mf.listNotes.mockResolvedValue(page);
    mockNavigate.mockReset();
    const r = await render(<ModFeedbackScreen />);
    const btns = chatBtns(r);
    expect(btns.length).toBeGreaterThan(0);
    ReactTestRenderer.act(() => { btns[0].props.onPress(); });
    expect(mockNavigate).toHaveBeenCalledWith('PrivateChatRoot', {
      selectedUser: { senderId: 'M1', sender: 'Mod One', avatar: 'a.png' },
    });
  });

  test('no 💬 on your own page', async () => {
    mockUser = { id: 'M1' };
    mf.listNotes.mockResolvedValue({ ...page, isSelf: true });
    const r = await render(<ModFeedbackScreen />);
    expect(chatBtns(r)).toHaveLength(0);
  });
});

describe('ModFeedbackComposer', () => {
  const mod = { uid: 'M1', displayName: 'Mod One' };
  test('public: positive tags only', async () => {
    const t = texts(await render(<ModFeedbackComposer visible kind="public" mod={mod} onClose={() => {}} />));
    expect(t).toContain('💛 mod_feedback.tag_kind');
    expect(t.join(' ')).not.toMatch(/too_strict|rude|abuse|unfair/);
    expect(t).toContain('mod_feedback.public_privacy');
  });
  test('private: stars, all tags, admin-only wording, appeal notice', async () => {
    const t = texts(await render(<ModFeedbackComposer visible kind="private" mod={mod} actedOnMe onClose={() => {}} />));
    expect(t).toEqual(expect.arrayContaining([
      'mod_feedback.stars_label', 'mod_feedback.private_privacy', 'mod_feedback.appeal_title', '🧊 mod_feedback.ptag_too_strict',
    ]));
  });
});

describe('ModFeedbackAdminTab', () => {
  test('overview: thanks, fair stars, the line the mod sees', async () => {
    mf.adminOverview.mockResolvedValue({
      reports: 2, review: 1,
      mods: [{ uid: 'M1', name: 'Mod One', role: 'srmod', notes: 1, tags: { kind: 1 }, thanks: 9, thanks30: 4,
        held: 1, openReports: 2, private30: 6, rated30: 5, avg30: 4.2, appeals30: 1, blanket30: 1,
        privateTags30: { rude: 1 }, flags30: 0, disputes: 0, month: { enough: true, avg: 4.2, count: 5, top: ['kind'] } }],
    });
    const t = texts(await render(<ModFeedbackAdminTab isDark={false} />));
    expect(t.join(' ')).toContain('★4.2 from 5');
    expect(t.join(' ')).toContain('Mod sees: ★4.2 from 5 players · top: Kind');
    expect(t).toContain('SR MOD');
  });
});
