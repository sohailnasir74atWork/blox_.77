// FramedAvatar level of detail (2026-11-29, speed first): small list avatars
// draw ring + glow only; large ones and forceDetail previews keep the art.
jest.mock('react-native-svg', () => {
  const React = require('react');
  const mk = (n) => (p) => React.createElement(n, p, p.children);
  const names = ['Svg', 'Circle', 'Path', 'Defs', 'LinearGradient', 'RadialGradient', 'Stop', 'ClipPath', 'Image', 'G', 'Ellipse', 'Rect', 'Polygon', 'Line', 'Text'];
  const m = {};
  names.forEach((n) => { m[n] = mk(`svg_${n}`); });
  return { __esModule: true, default: m.Svg, ...m };
});
jest.mock('../Code/Helper/themeColors', () => ({ getThemeColors: () => ({ bg: '#fff', border: '#eee' }) }));

const React = require('react');
const renderer = require('react-test-renderer');
const FramedAvatar = require('../Code/ChatScreen/GroupChat/FramedAvatar').default;

const count = (props) => {
  let tree;
  renderer.act(() => {
    tree = renderer.create(React.createElement(FramedAvatar, {
      avatarUri: 'https://example.com/a.png',
      frame: { id: 'void_dragon', borderColors: ['#7c3aed', '#111827'], glowColor: '#a855f7' },
      ...props,
    }));
  });
  return tree.root.findAll((x) => typeof x.type === 'string' && x.type.startsWith('svg_')).length;
};

test('a 28 px chat avatar draws the light frame', () => {
  expect(count({ avatarSize: 28 })).toBeLessThanOrEqual(30);
});

test('hero sizes and forceDetail previews keep the full art', () => {
  const light = count({ avatarSize: 28 });
  expect(count({ avatarSize: 72 })).toBeGreaterThan(light * 3);
  expect(count({ avatarSize: 28, forceDetail: true })).toBeGreaterThan(light * 3);
});
