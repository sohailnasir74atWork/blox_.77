const L = require('./lib');
const { Pen, critter, fruit, ghost, label, bubble, heartPath, sparkle, starShape } = L;

// ── Adopt Me: "Cuties" (pastel, girly) ───────────────────────────────────
const AM_INK = '#5a2e4f';
const am = (fn) => () => { const p = new Pen(AM_INK); return L.render(p, fn(p)); };
const amLabel = (p, t, o = {}) => label(p, t, { fill: o.fill || '#ff5fa2', size: o.size || 42, y: o.y || 230, rot: o.rot || -4, ...o });
const hearts = (p) => heartPath(42, 60, 1.6, '#ff6fa8', p) + heartPath(214, 74, 1.2, '#ffb3d1', p);
const sparks = (p) => sparkle(40, 70, 1.3, '#ffe066', p) + sparkle(218, 56, 1, '#bfe9ff', p);

const ADOPTME = {
  love_it: am((p) => hearts(p) + critter(p, { kind: 'bunny', color: '#ffe3ef', eye: 'heart', mouth: 'open', cy: 136 }) + amLabel(p, 'LOVE IT!')),
  trade: am((p) => critter(p, { kind: 'cat', color: '#fff0c9', inner: '#ffb38a', eye: 'dot', mouth: 'cat', cy: 162, r: 58 }) + bubble(p, 'Trade?', { y: 48, w: 156, fill: '#fff', color: '#ff5fa2', tail: 'right' })),
  omg: am((p) => sparks(p) + critter(p, { kind: 'unicorn', color: '#fdf3ff', eye: 'star', mouth: 'o', cy: 142 }) + amLabel(p, 'OMG!', { fill: '#b06cff', size: 48 })),
  yes: am((p) => critter(p, { kind: 'puppy', color: '#ffe2bf', eye: 'happy', mouth: 'open', cy: 128 }) + amLabel(p, 'YES PLS!', { fill: '#3fbf7f', size: 40 })),
  no_thx: am((p) => critter(p, { kind: 'bear', color: '#e9cfb8', inner: '#ffc2c2', eye: 'side', mouth: 'frown', cy: 130 }) + amLabel(p, 'No thx', { fill: '#7c8cff' })),
  sad: am((p) => critter(p, { kind: 'panda', color: '#ffffff', eye: 'cry', mouth: 'wobble', cy: 132 }) + amLabel(p, 'So sad', { fill: '#6cb8ff' })),
  deal: am((p) => critter(p, { kind: 'fox', color: '#ffb27a', inner: '#ffe1cc', eye: 'wink', mouth: 'smile', cy: 134 }) + amLabel(p, 'DEAL!', { fill: '#ff8a3d', size: 48 })),
  rich: am((p) => critter(p, { kind: 'bunny', color: '#fff4d6', inner: '#ffd27a', eye: 'money', mouth: 'grin', cy: 138 }) + sparkle(40, 150, 1.2, '#ffe066', p) + amLabel(p, 'RICH!', { fill: '#ffc21a', size: 48 })),
  wait: am((p) => critter(p, { kind: 'cat', color: '#e6dcff', inner: '#ffb3d1', eye: 'big', mouth: 'flat', cy: 134 }) + amLabel(p, 'Wait...', { fill: '#9b7bff' })),
  hiii: am((p) => sparks(p) + critter(p, { kind: 'unicorn', color: '#fff6fb', eye: 'happy', mouth: 'open', cy: 140 }) + amLabel(p, 'Hiii!', { fill: '#ff5fa2', size: 48 })),
  lol: am((p) => critter(p, { kind: 'bear', color: '#ffd9c2', inner: '#ff9cb6', eye: 'happy', mouth: 'tongue', cy: 132 }) + amLabel(p, 'LOL', { fill: '#ffb21a', size: 52 })),
  so_cute: am((p) => hearts(p) + critter(p, { kind: 'puppy', color: '#fff2e0', eye: 'heart', mouth: 'cat', cy: 128 }) + amLabel(p, 'So cute!', { fill: '#ff5fa2', size: 40 })),
  bye: am((p) => critter(p, { kind: 'cat', color: '#ffe6f0', eye: 'sleepy', mouth: 'cat', cy: 136 }) + label(p, 'z', { x: 196, y: 70, size: 30, fill: '#9fb8ff', sw: 6 }) + label(p, 'z', { x: 214, y: 46, size: 22, fill: '#9fb8ff', sw: 5 }) + amLabel(p, 'Bye bye', { fill: '#9fb8ff' })),
  thank_u: am((p) => hearts(p) + critter(p, { kind: 'bunny', color: '#ffffff', eye: 'happy', mouth: 'smile', cy: 136 }) + amLabel(p, 'Thank u!', { fill: '#ff6fa8', size: 40 })),
  hmph: am((p) => critter(p, { kind: 'panda', color: '#ffffff', eye: 'angry', mouth: 'frown', cy: 132 }) + amLabel(p, 'Hmph!', { fill: '#ff5f6d' })),
  help: am((p) => critter(p, { kind: 'fox', color: '#ffc59a', inner: '#ffe6d6', eye: 'big', mouth: 'o', cy: 134 }) + amLabel(p, 'HELP!', { fill: '#ff7a3d', size: 48 })),
};

// ── Blox Fruits: "Fruit Squad" (bold, boyish) ────────────────────────────
const BX_INK = '#1c1f3f';
const bx = (fn) => () => { const p = new Pen(BX_INK); return L.render(p, fn(p)); };
const big = (p, t, o = {}) => label(p, t, { fill: o.fill || '#ffd23f', size: o.size || 58, y: o.y || 236, rot: o.rot ?? -6, sw: 12, font: 'Arial Rounded MT Bold', ...o });

const BLOX = {
  w: bx((p) => fruit(p, { color: '#ff7a1f', top: 'flame', eye: 'cool', mouth: 'grin', cy: 138 }) + big(p, 'W', { size: 72, fill: '#43e06a', x: 206, y: 226, rot: -10 })),
  l: bx((p) => fruit(p, { color: '#8a6cff', top: 'leaf', eye: 'cry', mouth: 'wobble', cy: 132 }) + big(p, 'L', { size: 72, fill: '#ff4d5e', x: 206, y: 226, rot: 8 })),
  gg: bx((p) => fruit(p, { color: '#ffd93a', top: 'bolt', eye: 'happy', mouth: 'grin', cy: 140 }) + big(p, 'GG', { fill: '#3fa9ff' })),
  ez: bx((p) => fruit(p, { color: '#7fd8ff', top: 'ice', eye: 'cool', mouth: 'smile', cy: 140, pattern: 'stripes' }) + big(p, 'EZ', { fill: '#ffffff', stroke: '#1c4f8f' })),
  bruh: bx((p) => fruit(p, { color: '#5b5f8f', top: 'horns', eye: 'side', mouth: 'flat', cy: 138 }) + big(p, 'BRUH', { size: 50, fill: '#c9c3ff' })),
  lets_go: bx((p) => fruit(p, { color: '#ff5a2a', top: 'flame', eye: 'star', mouth: 'open', cy: 132, pattern: 'spots' }) + big(p, "LET'S GO!", { size: 40, fill: '#ffe14d' })),
  trade: bx((p) => fruit(p, { color: '#ff4d5e', top: 'leaf', eye: 'dot', mouth: 'smile', cy: 164, r: 58, pattern: 'spots' }) + bubble(p, 'TRADE?', { y: 46, w: 166, color: '#1c1f3f', size: 32, tail: 'right' })),
  deal: bx((p) => fruit(p, { color: '#ffd93a', top: 'bolt', eye: 'wink', mouth: 'grin', cy: 136 }) + big(p, 'DEAL!', { size: 52, fill: '#43e06a' })),
  no_way: bx((p) => fruit(p, { color: '#6f4bd8', top: 'horns', eye: 'angry', mouth: 'frown', cy: 136, pattern: 'stripes' }) + big(p, 'NO WAY', { size: 44, fill: '#ff4d5e' })),
  rich: bx((p) => fruit(p, { color: '#43c25a', top: 'leaf', leaf: '#2e9a44', eye: 'money', mouth: 'grin', cy: 136 }) + starShape(36, 70, 1.6, '#ffd23f', p) + big(p, 'RICH', { fill: '#ffd23f' })),
  op: bx((p) => fruit(p, { color: '#ff8a1f', top: 'flame', eye: 'angry', mouth: 'grin', cy: 136, pattern: 'stripes' }) + big(p, 'OP!', { size: 64, fill: '#ff4d1f', stroke: '#2a0f00' })),
  sus: bx((p) => fruit(p, { color: '#9fe6ff', top: 'ice', eye: 'side', mouth: 'flat', cy: 136 }) + big(p, 'SUS', { fill: '#ff4d5e' })),
  hmm: bx((p) => fruit(p, { color: '#c06cff', top: 'leaf', eye: 'side', mouth: 'wobble', cy: 136, pattern: 'spots' }) + big(p, 'HMM...', { size: 48, fill: '#e3c9ff' })),
  what: bx((p) => fruit(p, { color: '#ffe14d', top: 'bolt', eye: 'big', mouth: 'o', cy: 138 }) + big(p, 'WHAT?!', { size: 48, fill: '#ff8a1f' })),
  thanks: bx((p) => fruit(p, { color: '#3fd17a', top: 'leaf', leaf: '#1f9e4f', eye: 'happy', mouth: 'smile', cy: 136 }) + big(p, 'THANKS!', { size: 42, fill: '#ffffff', stroke: '#0f5a2e' })),
  afk: bx((p) => fruit(p, { color: '#7a86b8', top: 'horns', eye: 'sleepy', mouth: 'o', cy: 136 }) + label(p, 'Z', { x: 206, y: 70, size: 34, fill: '#c9d4ff', sw: 7 }) + big(p, 'AFK', { fill: '#c9d4ff' })),
};

// ── MM2: "Mystery Pals" (mixed audience) ─────────────────────────────────
const MM_INK = '#231a3d';
const mm = (fn) => () => { const p = new Pen(MM_INK); return L.render(p, fn(p)); };
const mLabel = (p, t, o = {}) => label(p, t, { fill: o.fill || '#ffffff', size: o.size || 46, y: o.y || 234, rot: o.rot ?? -5, sw: 11, stroke: o.stroke || '#3b1f6b', ...o });
const detectiveHat = (p, cx, top) => `<path d="M${cx - 56} ${top + 22} Q${cx} ${top - 44} ${cx + 56} ${top + 22} Q${cx} ${top + 8} ${cx - 56} ${top + 22}Z" fill="${p.grad('#a8743f')}" ${p.s(5)}/><path d="M${cx - 60} ${top + 22} Q${cx} ${top + 4} ${cx + 64} ${top + 24} L${cx + 78} ${top + 30} Q${cx} ${top + 18} ${cx - 60} ${top + 30}Z" fill="#7c5128" ${p.s(4)}/><path d="M${cx - 30} ${top - 2} Q${cx} ${top - 14} ${cx + 30} ${top - 2}" fill="none" stroke="#5a3a1c" stroke-width="5" stroke-linecap="round"/>`;
const badge = (p, cx, cy) => `<path transform="translate(${cx} ${cy}) scale(5.2)" d="M0 -11 L3 -3 L11 -3 L5 2 L7 10 L0 5 L-7 10 L-5 2 L-11 -3 L-3 -3Z" fill="${p.grad('#ffd23f')}" ${p.s(0.9)}/>`;

const MM2 = {
  sus: mm((p) => ghost(p, { eye: 'side', mouth: 'flat', cy: 124 }) + mLabel(p, 'SUS', { fill: '#ff4d6d', size: 54 })),
  who: mm((p) => ghost(p, { color: '#e9e4ff', eye: 'big', mouth: 'o', cy: 124 }) + mLabel(p, 'Who?', { fill: '#ffd23f' })),
  not_me: mm((p) => critter(p, { kind: 'cat', color: '#6f6699', lightEyes: true, inner: '#ff9cc2', eye: 'wink', mouth: 'tongue', cy: 136 }) + mLabel(p, 'Not me!', { fill: '#7cf0b0', size: 42 })),
  boo: mm((p) => ghost(p, { eye: 'happy', mouth: 'open', cy: 124 }) + mLabel(p, 'BOO!', { fill: '#b78cff', size: 54 })),
  i_saw: mm((p) => critter(p, { kind: 'cat', color: '#ffcf8a', inner: '#ffb3a0', eye: 'side', mouth: 'flat', cy: 146, r: 58 }) + detectiveHat(p, 128, 74) + mLabel(p, 'I saw u', { fill: '#ffd23f', size: 42 })),
  gg: mm((p) => ghost(p, { color: '#dff7ff', eye: 'happy', mouth: 'smile', cy: 124 }) + mLabel(p, 'GG', { fill: '#5ad1ff', size: 58 })),
  l: mm((p) => ghost(p, { color: '#e6e6f0', eye: 'cry', mouth: 'wobble', cy: 124 }) + mLabel(p, 'L', { fill: '#ff4d6d', size: 66, x: 200, y: 232 })),
  w: mm((p) => critter(p, { kind: 'cat', color: '#6f6699', lightEyes: true, inner: '#ff9cc2', eye: 'cool', mouth: 'smile', cy: 134 }) + mLabel(p, 'W', { fill: '#7cf0b0', size: 66, x: 204, y: 234 })),
  lol: mm((p) => ghost(p, { color: '#fff3d6', eye: 'happy', mouth: 'tongue', cy: 124 }) + mLabel(p, 'LOL', { fill: '#ffb21a', size: 54 })),
  trade: mm((p) => critter(p, { kind: 'cat', color: '#ffffff', inner: '#ffb3d1', eye: 'dot', mouth: 'cat', cy: 164, r: 58 }) + bubble(p, 'Trade?', { y: 48, w: 156, color: '#6b3fd6', tail: 'right' })),
  deal: mm((p) => ghost(p, { color: '#e3fff0', eye: 'wink', mouth: 'grin', cy: 124 }) + mLabel(p, 'DEAL!', { fill: '#43e06a', size: 50 })),
  hide: mm((p) => critter(p, { kind: 'cat', color: '#c9c3e6', inner: '#ffb3d1', eye: 'big', mouth: 'o', cy: 134 }) + mLabel(p, 'HIDE!', { fill: '#ff8a3d', size: 50 })),
  shh: mm((p) => ghost(p, { color: '#f0ecff', eye: 'side', mouth: 'shh', cy: 124 }) + `<rect x="120" y="112" width="16" height="40" rx="8" fill="#fff" stroke="#231a3d" stroke-width="4"/>` + mLabel(p, 'Shh...', { fill: '#b78cff' })),
  hehe: mm((p) => fruit(p, { color: '#ff9a2e', leaf: '#3aa655', top: 'leaf', eye: 'happy', mouth: 'grin', cy: 136, pattern: 'stripes' }) + mLabel(p, 'Hehe', { fill: '#ffd23f' })),
  hero: mm((p) => badge(p, 128, 122) + L.face(p, 128, 128, 52, { eye: 'star', mouth: 'grin' }) + mLabel(p, 'HERO!', { fill: '#5ad1ff', size: 50 })),
  thank_u: mm((p) => heartPath(44, 60, 1.6, '#ff6fa8', p) + ghost(p, { color: '#fff0f6', eye: 'heart', mouth: 'smile', cy: 124 }) + mLabel(p, 'Thank u!', { fill: '#ff6fa8', size: 40 })),
};

module.exports = { ADOPTME, BLOX, MM2 };
