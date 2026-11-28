// Phone-width mock of the picker (4 columns) and stickers in chat at 88dp (x3 px).
const sharp = require('sharp');
const path = require('path');
const packs = require('./packs');
const S = 3, W = 360 * S;
(async () => {
  for (const [name, dir, dark] of [['ADOPTME', 'adoptme', false], ['BLOX', 'blox', true], ['MM2', 'mm2', false]]) {
    const ids = Object.keys(packs[name]);
    const bg = dark ? '#1f1f24' : '#f2f3f7', sheetBg = dark ? '#2C2C2C' : '#FFFFFF', txt = dark ? '#fff' : '#111';
    const comps = [];
    // chat: 3 messages with a sticker each
    const chatH = 3 * 120 * S;
    for (let i = 0; i < 3; i++) {
      const y = (14 + i * 118) * S;
      const bubble = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${112 * S}"><circle cx="${30 * S}" cy="${22 * S}" r="${16 * S}" fill="#9aa7c7"/><rect x="${54 * S}" y="0" width="${200 * S}" height="${108 * S}" rx="${16 * S}" fill="${dark ? '#34343c' : '#fff'}"/><text x="${66 * S}" y="${18 * S}" font-family="Arial" font-size="${12 * S}" fill="#8a8fa3">Player${i + 1}</text></svg>`);
      comps.push({ input: bubble, left: 0, top: y });
      const st = await sharp(path.join('out', dir, `${ids[i * 5]}.webp`)).resize(88 * S, 88 * S).png().toBuffer();
      comps.push({ input: st, left: 66 * S, top: y + 18 * S });
    }
    // picker sheet
    const cell = W / 4, rows = 3, top = chatH + 10 * S;
    const head = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${80 * S}"><rect width="${W}" height="${80 * S}" rx="${20 * S}" fill="${sheetBg}"/><text x="${20 * S}" y="${28 * S}" font-family="Arial" font-weight="bold" font-size="${18 * S}" fill="${txt}">Stickers</text>
      <rect x="${16 * S}" y="${44 * S}" width="${84 * S}" height="${28 * S}" rx="${14 * S}" fill="#1E88E5"/><text x="${58 * S}" y="${63 * S}" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="${13 * S}" fill="#fff">${{ ADOPTME: 'Cuties', BLOX: 'Fruit Squad', MM2: 'Mystery' }[name]}</text>
      <rect x="${108 * S}" y="${44 * S}" width="${74 * S}" height="${28 * S}" rx="${14 * S}" fill="${dark ? '#3A3A3A' : '#EEE'}"/><text x="${145 * S}" y="${63 * S}" text-anchor="middle" font-family="Arial" font-size="${13 * S}" fill="${txt}">${name === 'MM2' ? 'Cuties' : 'Mystery'}</text>
      <rect x="${190 * S}" y="${44 * S}" width="${84 * S}" height="${28 * S}" rx="${14 * S}" fill="${dark ? '#3A3A3A' : '#EEE'}"/><text x="${232 * S}" y="${63 * S}" text-anchor="middle" font-family="Arial" font-size="${13 * S}" fill="${txt}">${name === 'BLOX' ? 'Cuties' : 'Fruit Squad'}</text>
      <rect x="${282 * S}" y="${44 * S}" width="${70 * S}" height="${28 * S}" rx="${14 * S}" fill="${dark ? '#3A3A3A' : '#EEE'}"/><text x="${317 * S}" y="${63 * S}" text-anchor="middle" font-family="Arial" font-size="${13 * S}" fill="${txt}">Classic</text></svg>`);
    comps.push({ input: head, left: 0, top });
    const gridBg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${rows * cell}"><rect width="${W}" height="${rows * cell}" fill="${sheetBg}"/></svg>`);
    comps.push({ input: gridBg, left: 0, top: top + 70 * S });
    for (let i = 0; i < rows * 4; i++) {
      const st = await sharp(path.join('out', dir, `${ids[i]}.webp`)).resize(Math.round(cell - 16 * S), Math.round(cell - 16 * S)).png().toBuffer();
      comps.push({ input: st, left: Math.round((i % 4) * cell + 8 * S), top: Math.round(top + 70 * S + Math.floor(i / 4) * cell + 8 * S) });
    }
    const H = top + 70 * S + rows * cell;
    await sharp({ create: { width: W, height: Math.round(H), channels: 4, background: bg } }).composite(comps).png().toBuffer().then((b) => sharp(b).resize(540).png().toFile(path.join('out', `phone-${dir}.png`)));
  }
  console.log('ok');
})();
