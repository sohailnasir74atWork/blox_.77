// Builds upload/stickers/... : new packs (from out/), shrunk legacy stickers,
// and one manifest per app. Nothing is uploaded here.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const packs = require('./packs');

const BASE = 'https://blox-api.b-cdn.net/stickers';
const UP = path.join(__dirname, 'upload', 'stickers');
const V = 'v1';

const NAMES = {
  cuties: { name: 'Cuties', names: { ar: 'لطيفين', de: 'Süße', es: 'Monitos', fr: 'Mignons', ko: '귀요미', ru: 'Милашки', ja: 'かわいい', pt: 'Fofinhos', fil: 'Cute', id: 'Imut', vi: 'Dễ thương' } },
  fruit_squad: { name: 'Fruit Squad', names: { ar: 'فريق الفواكه', de: 'Frucht-Team', es: 'Frutas', fr: 'Fruits', ko: '과일 팀', ru: 'Фрукты', ja: 'フルーツ', pt: 'Frutas', fil: 'Prutas', id: 'Buah', vi: 'Trái cây' } },
  mystery_pals: { name: 'Mystery', names: { ar: 'غموض', de: 'Rätsel', es: 'Misterio', fr: 'Mystère', ko: '미스터리', ru: 'Тайна', ja: 'ミステリー', pt: 'Mistério', fil: 'Misteryo', id: 'Misteri', vi: 'Bí ẩn' } },
  classic: { name: 'Classic', names: {} },
};
const PACK_SRC = { cuties: 'adoptme', fruit_squad: 'blox', mystery_pals: 'mm2' };

const LEGACY_URL = 'https://bloxfruitscalc.com/wp-content/uploads/2025/Emojies/';
async function fetchLegacy() {
  const dir = path.join(__dirname, 'legacy');
  fs.mkdirSync(dir, { recursive: true });
  const names = [...Array.from({ length: 31 }, (_, i) => `pic_${i + 1}`), ...Array.from({ length: 16 }, (_, i) => `e${i + 1}`)];
  for (const n of names) {
    const f = path.join(dir, `${n}.png`);
    if (fs.existsSync(f)) continue;
    const res = await fetch(`${LEGACY_URL}${n}.png`);
    if (!res.ok) throw new Error(`${n}.png: HTTP ${res.status}`);
    fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  }
}

(async () => {
  await fetchLegacy();
  fs.rmSync(path.join(__dirname, 'upload'), { recursive: true, force: true });
  const packStickers = {};
  for (const [packId, srcDir] of Object.entries(PACK_SRC)) {
    const dir = path.join(UP, V, packId);
    fs.mkdirSync(dir, { recursive: true });
    packStickers[packId] = Object.keys(packs[srcDir.toUpperCase()]).map((id) => {
      fs.copyFileSync(path.join(__dirname, 'out', srcDir, `${id}.webp`), path.join(dir, `${id}.webp`));
      return { id: `${packId}_${id}`, url: `${BASE}/${V}/${packId}/${id}.webp` };
    });
  }
  // Legacy, shrunk: same pictures, 192px WebP.
  const legacy = async (folder, names) => {
    const dir = path.join(UP, V, folder);
    fs.mkdirSync(dir, { recursive: true });
    const out = [];
    for (const n of names) {
      const buf = await sharp(path.join(__dirname, 'legacy', `${n}.png`))
        .resize(192, 192, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .webp({ quality: 80, alphaQuality: 90, effort: 6 }).toBuffer();
      fs.writeFileSync(path.join(dir, `${n}.webp`), buf);
      out.push({ id: n, url: `${BASE}/${V}/${folder}/${n}.webp` });
    }
    return out;
  };
  const classicPic = await legacy('classic-pic', Array.from({ length: 31 }, (_, i) => `pic_${i + 1}`));
  const classicE = await legacy('classic-e', Array.from({ length: 16 }, (_, i) => `e${i + 1}`));

  const pack = (id, stickers) => ({ id, ...NAMES[id], stickers });
  const manifests = {
    // Blox app reads manifest.json (already shipped URL).
    'manifest.json': [pack('fruit_squad', packStickers.fruit_squad), pack('mystery_pals', packStickers.mystery_pals), pack('cuties', packStickers.cuties), pack('classic', classicE)],
    'manifest-adoptme.json': [pack('cuties', packStickers.cuties), pack('mystery_pals', packStickers.mystery_pals), pack('fruit_squad', packStickers.fruit_squad), pack('classic', classicPic)],
    'manifest-mm2.json': [pack('mystery_pals', packStickers.mystery_pals), pack('cuties', packStickers.cuties), pack('fruit_squad', packStickers.fruit_squad), pack('classic', classicPic)],
  };
  for (const [file, ps] of Object.entries(manifests)) {
    fs.writeFileSync(path.join(UP, file), JSON.stringify({ version: 1, packs: ps }, null, 1));
  }
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = walk(UP);
  const kb = (list) => Math.round(list.reduce((a, f) => a + fs.statSync(f).size, 0) / 1024);
  console.log(files.length, 'files,', kb(files), 'KB total');
  for (const folder of ['cuties', 'fruit_squad', 'mystery_pals', 'classic-pic', 'classic-e']) {
    const fl = files.filter((f) => f.includes(`/${folder}/`));
    console.log(folder, fl.length, 'files', kb(fl), 'KB');
  }
})();
