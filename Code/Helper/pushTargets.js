/**
 * pushTargets.js — where a tapped push leads (2026-11-27).
 *
 * Pure: no native modules, so __tests__/pushTargets.test.js can pin every
 * push type → screen. navigationService.openPushTarget does the navigating.
 *
 * Returns one of
 *   { route }          an allowlisted push route (navigationService PUSH_ROUTES /
 *                      NESTED_PUSH_ROUTES: FruitValuesStack, Birthdays, News)
 *   { name, params }   a screen inside a tab, as navigate() arguments
 *   null               only open the app
 *
 * Senders: the value-updates and news publishers, functions/notifyBirthdays.js,
 * notifyPostComment.js, notifyPrivateMessage.js, notifyGroupNewMessage.js.
 */
// Same value as VALUE_UPDATES_TYPE in valueUpdateAlerts.js, which this pure
// file does not import (it pulls in native modules).
const VALUE_UPDATES_TYPE = 'values_update';

// Push data comes from the server: an id is only used as a route param when
// it looks like a plain document id.
const isPlainId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 128 && !/[/\s]/.test(v);

// A screen in the Chat tab's stack; `initial: false` keeps the community
// chat under it so Back leads somewhere sensible after a cold start.
const inChatStack = (screen) => ({
  name: 'Home',
  params: { screen: 'Chat', params: { screen, initial: false } },
});

export function targetForPushData(data) {
  if (!data || typeof data !== 'object') return null;

  // "Values updated" (DataFetching/publish-all lib/notify.js, 2026-12-03):
  // the Market screen with what changed in that update, the player's own
  // fruits first, and fresh values (AnalyticsScreen `fromPush`). The payload
  // keeps route 'FruitValuesStack', which builds before this still open.
  if (data.type === VALUE_UPDATES_TYPE) return { name: 'ValueChanges', params: { fromPush: true, pushAt: Date.now() } };
  if (data.type === 'news' && data.route === 'News') return { route: 'News' };
  // functions/notifyBirthdays.js: { type: 'birthday', route: 'Birthdays' }.
  if (data.type === 'birthday' && data.route === 'Birthdays') return { route: 'Birthdays' };

  // Comment on a post: the Feed tab with that post pinned on top and its
  // comments open. No usable postId → the feed.
  // merge: keeps DesignScreen's initialParams (selectedTheme, bannedUsers).
  if (data.type === 'postComment') {
    const params = isPlainId(data.postId)
      ? { focusPostId: data.postId, openComments: true, pushAt: Date.now() }
      : {};
    return {
      name: 'Home',
      params: { screen: 'Designs', params: { screen: 'DesignScreen', params, merge: true } },
    };
  }

  // Group messages open the Groups list and DMs the Inbox (owner 2026-11-27):
  // the user picks the chat, so a tap never marks anything read.
  if (data.type === 'group_message') return inChatStack('Groups');
  if (data.type === 'private_message') return inChatStack('Inbox');

  return null;
}

/**
 * The data a notifee notification shown in the foreground carries to its
 * press: every field the router reads, as strings (notifee requires them).
 */
export function pressDataFor(data) {
  if (!data || typeof data !== 'object') return undefined;
  const out = {};
  for (const k of ['type', 'route', 'postId', 'groupId', 'chatId', 'senderId']) {
    if (data[k] != null && data[k] !== '') out[k] = String(data[k]);
  }
  return Object.keys(out).length ? out : undefined;
}
