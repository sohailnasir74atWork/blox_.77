// openPushRoute: which data.route values a tapped push may open, and how.

const mockNavigate = jest.fn();
let mockReady = true;

jest.mock('@react-navigation/native', () => ({
  createNavigationContainerRef: () => ({
    isReady: () => mockReady,
    navigate: (...args) => mockNavigate(...args),
    getCurrentRoute: () => null,
  }),
}));
jest.mock('@react-native-firebase/crashlytics', () => ({
  getCrashlytics: jest.fn(), setAttribute: jest.fn(() => Promise.resolve()), log: jest.fn(),
}));
jest.mock('@react-native-firebase/analytics', () => ({
  getAnalytics: jest.fn(), logEvent: jest.fn(() => Promise.resolve()),
}));

const { openPushRoute, onNavigationReady } = require('../Code/Helper/navigationService');

beforeEach(() => {
  mockNavigate.mockReset();
  mockReady = true;
});

test('News opens Home ▸ More ▸ News with the More hub underneath', () => {
  openPushRoute('News');
  expect(mockNavigate).toHaveBeenCalledWith('Home', {
    screen: 'More',
    params: { screen: 'MoreNews', initial: false },
  });
});

test('values route still opens the values list', () => {
  openPushRoute('FruitValuesStack');
  expect(mockNavigate).toHaveBeenCalledWith('FruitValuesStack', { screen: 'ValuesHome', pop: true }, { pop: true });
});

test('unknown and prototype-key routes are ignored', () => {
  openPushRoute('MoreNews');
  openPushRoute('toString');
  openPushRoute(undefined);
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('cold start: News waits for the navigator', () => {
  mockReady = false;
  openPushRoute('News');
  expect(mockNavigate).not.toHaveBeenCalled();
  mockReady = true;
  onNavigationReady();
  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(mockNavigate.mock.calls[0][0]).toBe('Home');
});
