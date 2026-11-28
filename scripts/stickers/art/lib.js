// Sticker drawing toolkit: original kawaii characters as SVG, die-cut white
// border + soft shadow, rendered to WebP with sharp.
let gid = 0;
const uid = (p) => `${p}${++gid}`;

const shade = (hex, amt) => {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (c) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt))));
  return '#' + [f(r), f(g), f(b)].map((c) => c.toString(16).padStart(2, '0')).join('');
};

class Pen {
  constructor(ink) { this.ink = ink; this.defs = []; this.parts = []; }
  add(s) { this.parts.push(s); return this; }
  grad(color) {
    const id = uid('g');
    this.defs.push(`<radialGradient id="${id}" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="${shade(color, 0.35)}"/><stop offset="0.6" stop-color="${color}"/><stop offset="1" stop-color="${shade(color, -0.12)}"/></radialGradient>`);
    return `url(#${id})`;
  }
  lgrad(c1, c2, vertical = true) {
    const id = uid('l');
    this.defs.push(`<linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>`);
    return `url(#${id})`;
  }
  s(w = 5) { return `stroke="${this.ink}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`; }
}

// ── Face ────────────────────────────────────────────────────────────────
function eyes(p, cx, cy, gap, kind, size = 1) {
  const L = cx - gap, R = cx + gap, ink = p.eyeInk || p.ink, k = size;
  const S = (w) => `stroke="${ink}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
  const dot = (x) => `<ellipse cx="${x}" cy="${cy}" rx="${7.5 * k}" ry="${10 * k}" fill="${ink}"/><circle cx="${x + 2.5 * k}" cy="${cy - 4 * k}" r="${3.2 * k}" fill="#fff"/><circle cx="${x - 2.5 * k}" cy="${cy + 4 * k}" r="${1.4 * k}" fill="#fff"/>`;
  const arc = (x, up = true) => `<path d="M${x - 9 * k} ${cy + (up ? 3 : -3) * k} Q${x} ${cy + (up ? -9 : 9) * k} ${x + 9 * k} ${cy + (up ? 3 : -3) * k}" fill="none" ${S(5 * k)}/>`;
  const heart = (x) => `<path transform="translate(${x} ${cy}) scale(${k})" d="M0 9 C-14 -1 -9 -13 0 -6 C9 -13 14 -1 0 9Z" fill="#ff3d7f" ${S(3)}/><circle cx="${x - 4 * k}" cy="${cy - 5 * k}" r="${2 * k}" fill="#fff"/>`;
  const star = (x) => `<path transform="translate(${x} ${cy}) scale(${k * 1.1})" d="M0 -11 L3 -3 L11 -3 L5 2 L7 10 L0 5 L-7 10 L-5 2 L-11 -3 L-3 -3Z" fill="#ffd23f" ${S(2.5)}/>`;
  const big = (x) => `<ellipse cx="${x}" cy="${cy}" rx="${10 * k}" ry="${12 * k}" fill="#fff" ${S(3.5)}/><circle cx="${x}" cy="${cy + 2 * k}" r="${4 * k}" fill="${ink}"/>`;
  const x = (xx) => `<path d="M${xx - 7 * k} ${cy - 7 * k} L${xx + 7 * k} ${cy + 7 * k} M${xx + 7 * k} ${cy - 7 * k} L${xx - 7 * k} ${cy + 7 * k}" ${S(5 * k)}/>`;
  switch (kind) {
    case 'dot': return dot(L) + dot(R);
    case 'happy': return arc(L) + arc(R);
    case 'sad': return arc(L, false) + arc(R, false);
    case 'wink': return dot(L) + arc(R);
    case 'heart': return heart(L) + heart(R);
    case 'star': return star(L) + star(R);
    case 'big': return big(L) + big(R);
    case 'x': return x(L) + x(R);
    case 'angry': return dot(L) + dot(R) +
      `<path d="M${L - 11 * k} ${cy - 18 * k} L${L + 8 * k} ${cy - 11 * k} M${R + 11 * k} ${cy - 18 * k} L${R - 8 * k} ${cy - 11 * k}" ${S(5 * k)}/>`;
    case 'side': return `<path d="M${L - 9 * k} ${cy} L${L + 9 * k} ${cy} M${R - 9 * k} ${cy} L${R + 9 * k} ${cy}" ${S(5 * k)}/><circle cx="${L + 5 * k}" cy="${cy - 0.5}" r="${3.5 * k}" fill="${ink}"/><circle cx="${R + 5 * k}" cy="${cy - 0.5}" r="${3.5 * k}" fill="${ink}"/>`;
    case 'cool': return `<path d="M${L - 16 * k} ${cy - 8 * k} H${R + 16 * k} L${R + 13 * k} ${cy + 6 * k} Q${R} ${cy + 13 * k} ${R - 12 * k} ${cy + 4 * k} L${cx + 3 * k} ${cy - 2 * k} H${cx - 3 * k} L${L + 12 * k} ${cy + 4 * k} Q${L} ${cy + 13 * k} ${L - 13 * k} ${cy + 6 * k}Z" fill="#14142a" ${S(3)}/><path d="M${L - 9 * k} ${cy - 4 * k} L${L - 2 * k} ${cy - 4 * k} M${R - 9 * k} ${cy - 4 * k} L${R - 2 * k} ${cy - 4 * k}" stroke="#8fd3ff" stroke-width="${3 * k}" stroke-linecap="round"/>`;
    case 'cry': return arc(L, false) + arc(R, false) +
      `<path d="M${L - 3 * k} ${cy + 6 * k} q-6 ${14 * k} 0 ${22 * k} q6 ${-8 * k} 0 ${-22 * k}Z M${R + 3 * k} ${cy + 6 * k} q-6 ${14 * k} 0 ${22 * k} q6 ${-8 * k} 0 ${-22 * k}Z" fill="#6cc8ff" stroke="#2a8bd6" stroke-width="2"/>`;
    case 'money': return `<text x="${L}" y="${cy + 9 * k}" font-family="Arial Rounded MT Bold" font-size="${26 * k}" text-anchor="middle" fill="#2bb24c" stroke="${ink}" stroke-width="2.5" paint-order="stroke">$</text><text x="${R}" y="${cy + 9 * k}" font-family="Arial Rounded MT Bold" font-size="${26 * k}" text-anchor="middle" fill="#2bb24c" stroke="${ink}" stroke-width="2.5" paint-order="stroke">$</text>`;
    case 'sleepy': return `<path d="M${L - 9 * k} ${cy} Q${L} ${cy + 6 * k} ${L + 9 * k} ${cy} M${R - 9 * k} ${cy} Q${R} ${cy + 6 * k} ${R + 9 * k} ${cy}" fill="none" ${S(5 * k)}/>`;
    default: return dot(L) + dot(R);
  }
}

function mouth(p, cx, cy, kind, k = 1) {
  const ink = p.ink;
  switch (kind) {
    case 'cat': return `<path d="M${cx - 10 * k} ${cy - 2 * k} Q${cx - 5 * k} ${cy + 6 * k} ${cx} ${cy - 1 * k} Q${cx + 5 * k} ${cy + 6 * k} ${cx + 10 * k} ${cy - 2 * k}" fill="none" ${p.s(4.5 * k)}/>`;
    case 'smile': return `<path d="M${cx - 12 * k} ${cy - 3 * k} Q${cx} ${cy + 10 * k} ${cx + 12 * k} ${cy - 3 * k}" fill="none" ${p.s(5 * k)}/>`;
    case 'open': return `<path d="M${cx - 15 * k} ${cy - 5 * k} Q${cx} ${cy - 2 * k} ${cx + 15 * k} ${cy - 5 * k} Q${cx + 12 * k} ${cy + 18 * k} ${cx} ${cy + 18 * k} Q${cx - 12 * k} ${cy + 18 * k} ${cx - 15 * k} ${cy - 5 * k}Z" fill="#7a1f3d" ${p.s(4 * k)}/><path d="M${cx - 8 * k} ${cy + 12 * k} Q${cx} ${cy + 4 * k} ${cx + 8 * k} ${cy + 12 * k} Q${cx} ${cy + 18 * k} ${cx - 8 * k} ${cy + 12 * k}Z" fill="#ff7a9c"/>`;
    case 'o': return `<ellipse cx="${cx}" cy="${cy + 4 * k}" rx="${7 * k}" ry="${9 * k}" fill="#7a1f3d" ${p.s(4 * k)}/>`;
    case 'frown': return `<path d="M${cx - 11 * k} ${cy + 6 * k} Q${cx} ${cy - 5 * k} ${cx + 11 * k} ${cy + 6 * k}" fill="none" ${p.s(5 * k)}/>`;
    case 'wobble': return `<path d="M${cx - 13 * k} ${cy + 4 * k} q${4 * k} ${-6 * k} ${8 * k} 0 q${4 * k} ${6 * k} ${9 * k} 0 q${4 * k} ${-6 * k} ${8 * k} 0" fill="none" ${p.s(4.5 * k)}/>`;
    case 'grin': return `<path d="M${cx - 17 * k} ${cy - 4 * k} H${cx + 17 * k} Q${cx + 15 * k} ${cy + 15 * k} ${cx} ${cy + 15 * k} Q${cx - 15 * k} ${cy + 15 * k} ${cx - 17 * k} ${cy - 4 * k}Z" fill="#fff" ${p.s(4 * k)}/><path d="M${cx - 15 * k} ${cy + 3 * k} H${cx + 15 * k}" stroke="${ink}" stroke-width="2.5"/>`;
    case 'tongue': return `<path d="M${cx - 12 * k} ${cy - 2 * k} Q${cx} ${cy + 8 * k} ${cx + 12 * k} ${cy - 2 * k}" fill="none" ${p.s(4.5 * k)}/><path d="M${cx - 1 * k} ${cy + 3 * k} q${0} ${12 * k} ${7 * k} ${12 * k} q${7 * k} 0 ${7 * k} ${-12 * k}Z" fill="#ff6b8b" ${p.s(3.5 * k)}/>`;
    case 'flat': return `<path d="M${cx - 9 * k} ${cy + 2 * k} H${cx + 9 * k}" ${p.s(5 * k)}/>`;
    case 'shh': return `<ellipse cx="${cx}" cy="${cy + 3 * k}" rx="${5 * k}" ry="${4 * k}" fill="#7a1f3d" ${p.s(3.5 * k)}/>`;
    default: return '';
  }
}

const blush = (cx, cy, gap, k = 1, color = '#ff8fb1') =>
  `<ellipse cx="${cx - gap}" cy="${cy}" rx="${10 * k}" ry="${6 * k}" fill="${color}" opacity="0.65"/><ellipse cx="${cx + gap}" cy="${cy}" rx="${10 * k}" ry="${6 * k}" fill="${color}" opacity="0.65"/>`;

function face(p, cx, cy, r, { eye = 'dot', mouth: m = 'cat', blushOn = true, k } = {}) {
  const kk = k || r / 62;
  return eyes(p, cx, cy - r * 0.05, r * 0.36, eye, kk) +
    (blushOn ? blush(cx, cy + r * 0.2, r * 0.55, kk) : '') +
    mouth(p, cx, cy + r * 0.28, m, kk);
}

// ── Critters (original designs) ─────────────────────────────────────────
function critter(p, opts) {
  const { cx = 128, cy = 140, r = 62, color = '#ffd6e8', kind = 'bunny', eye, mouth: m, inner = '#ff9cc2', blushOn = true, k } = opts;
  const fill = p.grad(color);
  let back = '', front = '';
  const s = p.s(5);
  if (kind === 'bunny') {
    back += `<g transform="rotate(-12 ${cx - 28} ${cy - r})"><ellipse cx="${cx - 28}" cy="${cy - r - 22}" rx="17" ry="42" fill="${fill}" ${s}/><ellipse cx="${cx - 28}" cy="${cy - r - 18}" rx="8" ry="29" fill="${inner}"/></g>`;
    back += `<g transform="rotate(14 ${cx + 28} ${cy - r})"><ellipse cx="${cx + 28}" cy="${cy - r - 22}" rx="17" ry="42" fill="${fill}" ${s}/><ellipse cx="${cx + 28}" cy="${cy - r - 18}" rx="8" ry="29" fill="${inner}"/></g>`;
  } else if (kind === 'cat' || kind === 'fox') {
    const ear = (sx) => `<path d="M${cx + sx * 50} ${cy - r * 0.45} L${cx + sx * 46} ${cy - r - 30} L${cx + sx * 12} ${cy - r + 6}Z" fill="${fill}" ${s}/><path d="M${cx + sx * 42} ${cy - r * 0.55} L${cx + sx * 42} ${cy - r - 14} L${cx + sx * 22} ${cy - r + 6}Z" fill="${inner}"/>`;
    back += ear(-1) + ear(1);
  } else if (kind === 'bear' || kind === 'panda') {
    const ec = kind === 'panda' ? '#2b2b3a' : fill;
    back += `<circle cx="${cx - 46}" cy="${cy - r + 10}" r="20" fill="${ec}" ${s}/><circle cx="${cx + 46}" cy="${cy - r + 10}" r="20" fill="${ec}" ${s}/>`;
    if (kind === 'bear') back += `<circle cx="${cx - 46}" cy="${cy - r + 10}" r="10" fill="${inner}"/><circle cx="${cx + 46}" cy="${cy - r + 10}" r="10" fill="${inner}"/>`;
  } else if (kind === 'puppy') {
    const ec = p.grad(shade(color, -0.28));
    const ear = (sx) => `<path d="M${cx + sx * 20} ${cy - r + 2} Q${cx + sx * 74} ${cy - r - 10} ${cx + sx * 70} ${cy + 10} Q${cx + sx * 66} ${cy + 30} ${cx + sx * 50} ${cy + 18} Q${cx + sx * 46} ${cy - 20} ${cx + sx * 20} ${cy - r + 2}Z" fill="${ec}" ${s}/>`;
    front += ear(-1) + ear(1);
  } else if (kind === 'unicorn') {
    back += `<path d="M${cx - 50} ${cy - r * 0.4} L${cx - 44} ${cy - r - 22} L${cx - 14} ${cy - r + 6}Z" fill="${fill}" ${s}/><path d="M${cx + 50} ${cy - r * 0.4} L${cx + 44} ${cy - r - 22} L${cx + 14} ${cy - r + 6}Z" fill="${fill}" ${s}/>`;
    back += `<path d="M${cx - 9} ${cy - r + 6} L${cx} ${cy - r - 46} L${cx + 9} ${cy - r + 6}Z" fill="${p.lgrad('#fff3a8', '#ffc94d')}" ${s}/><path d="M${cx - 6} ${cy - r - 4} L${cx + 6} ${cy - r - 10} M${cx - 4} ${cy - r - 18} L${cx + 4} ${cy - r - 23}" stroke="${p.ink}" stroke-width="3" stroke-linecap="round"/>`;
  }
  let body = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" ${s}/>`;
  if (kind === 'panda') body += `<ellipse cx="${cx - r * 0.36}" cy="${cy - r * 0.05}" rx="17" ry="21" fill="#2b2b3a" transform="rotate(-20 ${cx - r * 0.36} ${cy})"/><ellipse cx="${cx + r * 0.36}" cy="${cy - r * 0.05}" rx="17" ry="21" fill="#2b2b3a" transform="rotate(20 ${cx + r * 0.36} ${cy})"/>`;
  if (kind === 'fox') body += `<path d="M${cx - r + 6} ${cy + 6} Q${cx - 20} ${cy - 4} ${cx} ${cy + 22} Q${cx + 20} ${cy - 4} ${cx + r - 6} ${cy + 6} Q${cx + r - 10} ${cy + r - 8} ${cx} ${cy + r} Q${cx - r + 10} ${cy + r - 8} ${cx - r + 6} ${cy + 6}Z" fill="#fff6ee"/>`;
  if (kind === 'unicorn') body += `<path d="M${cx - 40} ${cy - r + 22} Q${cx - 30} ${cy - r - 4} ${cx} ${cy - r + 2} Q${cx - 8} ${cy - r + 22} ${cx - 40} ${cy - r + 22}Z" fill="#c59bff" ${p.s(3.5)}/><path d="M${cx + 2} ${cy - r + 2} Q${cx + 32} ${cy - r - 2} ${cx + 40} ${cy - r + 24} Q${cx + 14} ${cy - r + 20} ${cx + 2} ${cy - r + 2}Z" fill="#7fd6ff" ${p.s(3.5)}/>`;
  if (kind === 'puppy') body += `<ellipse cx="${cx}" cy="${cy + r * 0.12}" rx="7" ry="5" fill="${p.ink}"/>`;
  if (kind === 'panda' || opts.lightEyes) p.eyeInk = '#ffffff';
  const fc = face(p, cx, kind === 'puppy' ? cy - 4 : cy, r, { eye, mouth: m, blushOn, k });
  p.eyeInk = null;
  return back + body + front + fc;
}

// Fruit buddy: round fruit with leaf, used for the Blox pack.
function fruit(p, { cx = 128, cy = 142, r = 64, color = '#ff8a2b', leaf = '#43c25a', eye, mouth: m, top = 'leaf', pattern = null }) {
  const s = p.s(5);
  let out = '';
  if (top === 'flame') out += `<path d="M${cx - 44} ${cy - r + 26} Q${cx - 58} ${cy - r - 26} ${cx - 26} ${cy - r - 44} Q${cx - 28} ${cy - r - 14} ${cx - 8} ${cy - r - 8} Q${cx - 10} ${cy - r - 52} ${cx + 20} ${cy - r - 62} Q${cx + 12} ${cy - r - 26} ${cx + 30} ${cy - r - 14} Q${cx + 40} ${cy - r - 36} ${cx + 54} ${cy - r - 30} Q${cx + 62} ${cy - r + 4} ${cx + 44} ${cy - r + 26}Z" fill="${p.lgrad('#ffe14d', '#ff4d1f')}" ${s}/>`;
  if (top === 'bolt') out += `<path d="M${cx + 10} ${cy - r - 52} L${cx - 26} ${cy - r + 4} L${cx - 4} ${cy - r + 4} L${cx - 16} ${cy - r + 34} L${cx + 26} ${cy - r - 18} L${cx + 4} ${cy - r - 18}Z" fill="#ffe24a" ${s}/>`;
  if (top === 'ice') out += `<path d="M${cx - 34} ${cy - r + 16} L${cx - 26} ${cy - r - 26} L${cx - 12} ${cy - r + 4} L${cx} ${cy - r - 40} L${cx + 12} ${cy - r + 4} L${cx + 26} ${cy - r - 26} L${cx + 34} ${cy - r + 16}Z" fill="${p.lgrad('#e8fbff', '#7fd8ff')}" ${s}/>`;
  if (top === 'horns') out += `<path d="M${cx - 40} ${cy - r + 20} Q${cx - 62} ${cy - r - 20} ${cx - 34} ${cy - r - 36} Q${cx - 40} ${cy - r - 6} ${cx - 18} ${cy - r + 8}Z M${cx + 40} ${cy - r + 20} Q${cx + 62} ${cy - r - 20} ${cx + 34} ${cy - r - 36} Q${cx + 40} ${cy - r - 6} ${cx + 18} ${cy - r + 8}Z" fill="${p.lgrad('#fff', '#c9c3e6')}" ${s}/>`;
  out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${p.grad(color)}" ${s}/>`;
  if (pattern === 'stripes') out += `<path d="M${cx - r + 12} ${cy - 30} Q${cx} ${cy - 48} ${cx + r - 12} ${cy - 30} M${cx - r + 4} ${cy + 22} Q${cx} ${cy + 6} ${cx + r - 4} ${cy + 22}" fill="none" stroke="${shade(color, -0.25)}" stroke-width="7" stroke-linecap="round" opacity="0.55"/>`;
  if (pattern === 'spots') out += `<circle cx="${cx - 38}" cy="${cy + 26}" r="7" fill="${shade(color, -0.22)}" opacity="0.6"/><circle cx="${cx + 40}" cy="${cy + 22}" r="6" fill="${shade(color, -0.22)}" opacity="0.6"/><circle cx="${cx + 30}" cy="${cy - 40}" r="5" fill="${shade(color, -0.22)}" opacity="0.6"/>`;
  if (top === 'leaf') out += `<path d="M${cx} ${cy - r + 4} L${cx + 4} ${cy - r - 16}" ${p.s(6)}/><path d="M${cx + 2} ${cy - r - 10} Q${cx + 26} ${cy - r - 40} ${cx + 52} ${cy - r - 22} Q${cx + 30} ${cy - r + 2} ${cx + 2} ${cy - r - 10}Z" fill="${p.grad(leaf)}" ${s}/>`;
  out += face(p, cx, cy, r, { eye, mouth: m });
  return out;
}

// Ghost (MM2 pack).
function ghost(p, { cx = 128, cy = 132, color = '#ffffff', eye = 'dot', mouth: m = 'o', blushOn = true }) {
  const s = p.s(5);
  const d = `M${cx - 58} ${cy + 64} L${cx - 58} ${cy - 6} Q${cx - 58} ${cy - 72} ${cx} ${cy - 72} Q${cx + 58} ${cy - 72} ${cx + 58} ${cy - 6} L${cx + 58} ${cy + 64} Q${cx + 44} ${cy + 50} ${cx + 30} ${cy + 64} Q${cx + 15} ${cy + 78} ${cx} ${cy + 62} Q${cx - 15} ${cy + 78} ${cx - 30} ${cy + 64} Q${cx - 44} ${cy + 50} ${cx - 58} ${cy + 64}Z`;
  return `<path d="${d}" fill="${p.grad(color)}" ${s}/>` +
    face(p, cx, cy - 8, 58, { eye, mouth: m, blushOn });
}

function label(p, text, { x = 128, y = 228, size = 44, fill = '#ffffff', stroke, rot = 0, font = 'Arial Rounded MT Bold', sw = 10, spacing = 0 }) {
  const st = stroke || p.ink;
  return `<g transform="rotate(${rot} ${x} ${y})"><text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="bold" letter-spacing="${spacing}" text-anchor="middle" fill="${fill}" stroke="${st}" stroke-width="${sw}" stroke-linejoin="round" paint-order="stroke">${text}</text></g>`;
}

function bubble(p, text, { x = 128, y = 52, w = 150, h = 58, fill = '#fff', color, size = 30, tail = 'left' }) {
  const tx = tail === 'left' ? x - w * 0.25 : x + w * 0.25;
  return `<path d="M${x - w / 2 + 20} ${y - h / 2} H${x + w / 2 - 20} Q${x + w / 2} ${y - h / 2} ${x + w / 2} ${y - h / 2 + 20} V${y + h / 2 - 20} Q${x + w / 2} ${y + h / 2} ${x + w / 2 - 20} ${y + h / 2} H${tx + 12} L${tx - 4} ${y + h / 2 + 18} L${tx - 6} ${y + h / 2} H${x - w / 2 + 20} Q${x - w / 2} ${y + h / 2} ${x - w / 2} ${y + h / 2 - 20} V${y - h / 2 + 20} Q${x - w / 2} ${y - h / 2} ${x - w / 2 + 20} ${y - h / 2}Z" fill="${fill}" ${p.s(5)}/>` +
    `<text x="${x}" y="${y + size * 0.36}" font-family="Arial Rounded MT Bold" font-size="${size}" text-anchor="middle" fill="${color || p.ink}">${text}</text>`;
}

const heartPath = (x, y, k, fill, p) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0 9 C-14 -1 -9 -13 0 -6 C9 -13 14 -1 0 9Z" fill="${fill}" ${p.s(3 / k)}/>`;
const sparkle = (x, y, k, fill = '#ffe066', p) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0 -12 Q2 -2 12 0 Q2 2 0 12 Q-2 2 -12 0 Q-2 -2 0 -12Z" fill="${fill}" ${p ? p.s(2 / k) : ''}/>`;
const starShape = (x, y, k, fill, p) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0 -11 L3 -3 L11 -3 L5 2 L7 10 L0 5 L-7 10 L-5 2 L-11 -3 L-3 -3Z" fill="${fill}" ${p.s(2.2 / k)}/>`;

function render(p, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
<defs>${p.defs.join('')}
<filter id="cut" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
 <feMorphology in="SourceAlpha" operator="dilate" radius="6" result="d"/>
 <feFlood flood-color="#ffffff"/><feComposite in2="d" operator="in" result="white"/>
 <feGaussianBlur in="d" stdDeviation="2.5" result="b"/><feOffset in="b" dy="3" result="ob"/>
 <feFlood flood-color="#1a1030" flood-opacity="0.30"/><feComposite in2="ob" operator="in" result="shadow"/>
 <feMerge><feMergeNode in="shadow"/><feMergeNode in="white"/><feMergeNode in="SourceGraphic"/></feMerge>
</filter></defs>
<g filter="url(#cut)">${body}</g></svg>`;
}

module.exports = { Pen, critter, fruit, ghost, label, bubble, heartPath, sparkle, starShape, face, eyes, mouth, shade, render };
