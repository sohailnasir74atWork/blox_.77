// Every Blox push type → what a tap opens (Code/Helper/pushTargets.js).
// Payloads copied from functions/*.js and the publishers. A new push type
// gets a row here.

const { targetForPushData, pressDataFor } = require('../Code/Helper/pushTargets');

const chat = (screen) => ({ name: 'Home', params: { screen: 'Chat', params: { screen, initial: false } } });
const feed = (params) => ({
  name: 'Home',
  params: { screen: 'Designs', params: { screen: 'DesignScreen', params, merge: true } },
});

describe('push → screen', () => {
  test('values update → Market screen with the changes (route kept for old builds)', () => {
    expect(targetForPushData({ type: 'values_update', route: 'FruitValuesStack' }))
      .toEqual({ name: 'ValueChanges', params: { fromPush: true, pushAt: expect.any(Number) } });
  });
  test('news → News', () => {
    expect(targetForPushData({ type: 'news', route: 'News' })).toEqual({ route: 'News' });
    expect(targetForPushData({ type: 'news' })).toBeNull();
  });
  test('birthday → Birthdays (was ignored before 2026-11-27)', () => {
    expect(targetForPushData({ type: 'birthday', route: 'Birthdays' })).toEqual({ route: 'Birthdays' });
  });
  test('post comment → feed, post pinned, comments open', () => {
    expect(targetForPushData({ type: 'postComment', postId: 'p1', commentId: 'c', commenterId: 'u' }))
      .toEqual(feed({ focusPostId: 'p1', openComments: true, pushAt: expect.any(Number) }));
  });
  test('post comment with an unusable postId → plain feed', () => {
    expect(targetForPushData({ type: 'postComment', postId: '' })).toEqual(feed({}));
    expect(targetForPushData({ type: 'postComment', postId: 'a/b' })).toEqual(feed({}));
  });
  test('group message → Groups list', () => {
    expect(targetForPushData({ type: 'group_message', groupId: 'g', senderId: 'u', messageId: 'm' })).toEqual(chat('Groups'));
  });
  test('private message → Inbox only', () => {
    expect(targetForPushData({ type: 'private_message', chatId: 'c', senderId: 'u', messageId: 'm' })).toEqual(chat('Inbox'));
  });
  test('a route without its type, or unknown data → only open the app', () => {
    expect(targetForPushData({ route: 'Birthdays' })).toBeNull();
    expect(targetForPushData({ type: 'ban' })).toBeNull();
    expect(targetForPushData({})).toBeNull();
    expect(targetForPushData(null)).toBeNull();
  });
});

describe('pressDataFor (foreground notifications keep what the tap needs)', () => {
  test('round-trips through the router', () => {
    for (const data of [
      { type: 'private_message', chatId: 'c', senderId: 'u', messageId: 'm' },
      { type: 'group_message', groupId: 'g', senderId: 'u' },
      { type: 'birthday', route: 'Birthdays' },
    ]) {
      const direct = targetForPushData(data);
      expect(targetForPushData(pressDataFor(data))).toEqual(direct);
    }
  });
  test('nothing usable → undefined', () => {
    expect(pressDataFor({})).toBeUndefined();
  });
});
