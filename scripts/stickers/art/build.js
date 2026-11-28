// node build.js  → out/<pack>/<id>.webp (+ .svg) and preview sheets.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const packs = require('./packs');

const SIZE = 192; // final px; shown at 90-110dp in chat
const OUT = path.join(__dirname, 'out');

(async () => {
  const sheet = [];
  for (const [packName, items] of Object.entries(packs)) {
    const dir = path.join(OUT, packName.toLowerCase());
    fs.mkdirSync(dir, { recursive: true });
    let total = 0;
    for (const [id, fn] of Object.entries(items)) {
      const svg = fn();
      fs.writeFileSync(path.join(dir, `${id}.svg`), svg);
      const buf = await sharp(Buffer.from(svg), { density: 144 })
        .resize(SIZE, SIZE)
        .webp({ quality: 82, alphaQuality: 90, effort: 6 })
        .toBuffer();
      fs.writeFileSync(path.join(dir, `${id}.webp`), buf);
      total += buf.length;
      sheet.push({ packName, id, svg });
    }
    console.log(packName, Object.keys(items).length, 'stickers,', Math.round(total / 1024), 'KB total');
  }
  // preview sheet per pack, on a chat-like background
  for (const packName of Object.keys(packs)) {
    const items = sheet.filter((s) => s.packName === packName);
    const cols = 4, cell = 200, rows = Math.ceil(items.length / cols);
    const comps = [];
    for (let i = 0; i < items.length; i++) {
      const png = await sharp(Buffer.from(items[i].svg), { density: 144 }).resize(cell - 16, cell - 16).png().toBuffer();
      comps.push({ input: png, left: (i % cols) * cell + 8, top: Math.floor(i / cols) * cell + 8 });
    }
    await sharp({ create: { width: cols * cell, height: rows * cell, channels: 4, background: '#eef0f6' } })
      .composite(comps).png().toFile(path.join(OUT, `sheet-${packName.toLowerCase()}.png`));
  }
})();
