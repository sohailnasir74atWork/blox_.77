jest.mock('react-native-popup-menu', () => ({ MenuOption: () => null }));
const { withReaction, DM_REACTIONS } = require('../Code/ChatScreen/PrivateChat/dmReactions');

test('add, switch and remove a reaction without touching the other player', () => {
  const a = withReaction(null, 'me', '🔥');
  expect(a).toEqual({ next: { me: '🔥' }, value: '🔥' });
  const b = withReaction({ me: '🔥', them: '❤️' }, 'me', '💀');
  expect(b).toEqual({ next: { me: '💀', them: '❤️' }, value: '💀' });
  const c = withReaction({ me: '💀', them: '❤️' }, 'me', '💀');
  expect(c).toEqual({ next: { them: '❤️' }, value: null });
  expect(withReaction({ me: '❤️' }, 'me', '❤️')).toEqual({ next: null, value: null });
});

test('input map is never changed; same five emojis as group chat', () => {
  const src = { them: '😍' };
  withReaction(src, 'me', '🎯');
  expect(src).toEqual({ them: '😍' });
  expect(DM_REACTIONS).toEqual(['❤️', '🔥', '😍', '💀', '🎯']);
});
