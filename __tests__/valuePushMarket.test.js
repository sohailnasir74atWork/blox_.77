// Value push → Market (2026-12-03): the push opens the changes screen.
const { targetForPushData } = require('../Code/Helper/pushTargets');

test('values update opens the Market screen fresh, every tap a new pushAt', () => {
  const a = targetForPushData({ type: 'values_update', route: 'FruitValuesStack' });
  expect(a).toEqual({ name: 'ValueChanges', params: { fromPush: true, pushAt: expect.any(Number) } });
  // builds before this follow data.route; the payload still carries it
  expect(targetForPushData({ type: 'values_update' }).name).toBe('ValueChanges');
});
