/**
 * PrivateMessageInput in safe chat: no keyboard, no photo button, a picker
 * whose taps send (canonical English, tpl id), and a game-ID row only for a
 * verified Roblox name.
 */
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { TextInput, TouchableOpacity, Text } from 'react-native';

const mockGlobal = { theme: 'light', isAdmin: false, user: { id: 'me' } };
jest.mock('../Code/GlobelStats', () => ({ useGlobalState: () => mockGlobal }));
jest.mock('../Code/ChatScreen/Style', () => ({ getStyles: () => ({}) }));
const mockT = (k, o) => (o && o.name ? `${k}:${o.name}` : k);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: mockT }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('react-native-image-picker', () => ({ launchImageLibrary: () => {} }));
jest.mock('../Code/Helper/safeCompressImage', () => ({ safeCompressImage: () => Promise.resolve({}) }));
jest.mock('../Code/Helper/imageUpload', () => ({ uploadImage: () => Promise.resolve(null), UPLOAD_KIND: { dm: 'dm' } }));
jest.mock('../Code/Helper/ContentModeration', () => ({ validateContent: () => ({ isValid: true }) }));
jest.mock('../Code/ChatScreen/Stickers/StickerPicker', () => ({ __esModule: true, default: () => null, useStickersSupported: () => true }));
jest.mock('../Code/ChatScreen/ChatHelper', () => ({ MAX_MESSAGE_LENGTH: 500 }));
jest.mock('../Code/Helper/Environment', () => ({ colors: { primary: '#000' } }));
jest.mock('react-native-vector-icons/Ionicons', () => () => null);
jest.mock('../Code/Helper/growthAnalytics', () => ({ trackGrowthEvent: () => {} }));
jest.mock('@react-native-firebase/database', () => ({ ref: () => ({}), get: () => Promise.resolve({ val: () => null }) }));

const PrivateMessageInput = require('../Code/ChatScreen/PrivateChat/PrivateMessageInput').default;

const render = (props) => {
  let r;
  act(() => {
    r = ReactTestRenderer.create(
      <PrivateMessageInput
        onSend={props.onSend || jest.fn()}
        replyTo={null}
        onCancelReply={() => {}}
        isBanned={false}
        setPetModalVisible={() => {}}
        selectedFruits={[]}
        setSelectedFruits={() => {}}
        safeChatMode={props.safeChatMode}
      />,
    );
  });
  return r;
};
const texts = (r) => r.root.findAllByType(Text).map((n) => [].concat(n.props.children).join(''));
const press = async (r, label) => {
  const node = r.root.findAllByType(Text).find((n) => [].concat(n.props.children).join('') === label);
  let p = node.parent;
  while (p && p.type !== TouchableOpacity) p = p.parent;
  await act(async () => { await p.props.onPress(); });
};

afterEach(() => { mockGlobal.user = { id: 'me' }; });

test('normal chat keeps the keyboard', () => {
  const r = render({ safeChatMode: null });
  expect(r.root.findAllByType(TextInput)).toHaveLength(1);
  expect(texts(r)).not.toContain('chat.safe_chat.notice');
});

test('safe chat hides the keyboard and shows the notice', () => {
  const r = render({ safeChatMode: 'them' });
  expect(r.root.findAllByType(TextInput)).toHaveLength(0);
  expect(texts(r)).toContain('chat.safe_chat.notice');
});

test('a picked template sends English + tpl id', async () => {
  const onSend = jest.fn(() => Promise.resolve(true));
  const r = render({ safeChatMode: 'me', onSend });
  await press(r, 'chat.safe_chat.placeholder'); // the box opens the picker
  await press(r, 'chat.private_message_input.quick_9');
  expect(onSend).toHaveBeenCalledWith('What fruits do you have?', null, [], null, null, null, null, 'what_fruits');
});

test('game-ID row: verified name sends it, unverified shows the hint', async () => {
  mockGlobal.user = { id: 'me', robloxUsername: 'Builderman', robloxUsernameVerified: true };
  const onSend = jest.fn(() => Promise.resolve(true));
  let r = render({ safeChatMode: 'me', onSend });
  await press(r, 'chat.safe_chat.placeholder');
  await press(r, 'chat.safe_chat.share_game_id:Builderman');
  expect(onSend).toHaveBeenCalledWith('Builderman', null, [], null, null, null, null, 'game_id');

  mockGlobal.user = { id: 'me', robloxUsername: 'Builderman', robloxUsernameVerified: false };
  r = render({ safeChatMode: 'me' });
  await press(r, 'chat.safe_chat.placeholder');
  expect(texts(r)).toContain('chat.safe_chat.share_game_id_empty');
  expect(texts(r)).not.toContain('chat.safe_chat.share_game_id:Builderman');
});
