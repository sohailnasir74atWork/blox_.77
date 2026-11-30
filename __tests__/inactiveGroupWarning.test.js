jest.mock('@react-native-firebase/firestore', () => ({ doc: jest.fn(), getDoc: jest.fn() }));
jest.mock('react-native-vector-icons/Ionicons', () => 'Icon');
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k) => k }) }));
import { inactiveDaysLeft } from '../Code/ChatScreen/GroupChat/InactiveGroupWarning';

const D = 864e5;
const now = 100 * D;
const quiet = (days) => now - days * D - 1000;

test('big or unknown groups: warn from day 7, deleted on day 15', () => {
  expect(inactiveDaysLeft(quiet(6), now, 9)).toBeNull();
  expect(inactiveDaysLeft(quiet(7), now, 9)).toBe(7);
  expect(inactiveDaysLeft(quiet(14), now, 9)).toBe(0);
  expect(inactiveDaysLeft(quiet(7), now)).toBe(7);
  expect(inactiveDaysLeft(quiet(1), now, 0)).toBeNull();
});

test('groups of 1-5: warn from day 1, deleted on day 3', () => {
  expect(inactiveDaysLeft(quiet(0), now, 5)).toBeNull();
  expect(inactiveDaysLeft(quiet(1), now, 5)).toBe(1);
  expect(inactiveDaysLeft(quiet(2), now, 2)).toBe(0);
  expect(inactiveDaysLeft(quiet(6), now, 1)).toBe(0);
  expect(inactiveDaysLeft(quiet(1), now, 6)).toBeNull();
});
