// Uploads upload/stickers/** to Bunny (storage zone blox-data-de, served at
// https://blox-api.b-cdn.net/stickers/...) and purges the three manifests.
//
//   node build.js && node prepare.js     # make the files
//   node upload.js                       # dry run: lists what would go up
//   node upload.js --go                  # upload pictures first, manifests last, then purge
//
// Keys come from the macOS Keychain only (same ones publish-all uses):
//   bunny-sz-blox-data-de  storage zone password (upload)
//   bunny-api-key          account key (purge)
// Pictures go into a versioned folder (v1/...) and are never overwritten in
// place; a changed picture gets a new folder (v2/...). Manifests are uploaded
// last, so phones never see a manifest that points at a missing picture.
// Blox reads manifest.json as soon as it is live; Adopt Me / MM2 read
// manifest-adoptme.json / manifest-mm2.json once the app update with the new
// sticker picker is out. Bump "version" in prepare.js output on every edit.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ZONE = 'blox-data-de';
const HOST = 'storage.bunnycdn.com';
const PUBLIC = 'https://blox-api.b-cdn.net';
const ROOT = path.join(__dirname, 'upload');
const GO = process.argv.includes('--go');

const secret = (service) =>
  execFileSync('security', ['find-generic-password', '-s', service, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const TYPES = { '.webp': 'image/webp', '.json': 'application/json' };

(async () => {
  const files = walk(ROOT).map((f) => path.relative(ROOT, f).split(path.sep).join('/'));
  const manifests = files.filter((f) => f.endsWith('.json'));
  const pictures = files.filter((f) => !f.endsWith('.json'));
  console.log(`${pictures.length} pictures + ${manifests.length} manifests -> ${PUBLIC}/`);
  if (!GO) { [...pictures.slice(0, 5), '...', ...manifests].forEach((f) => console.log('  ', f)); console.log('dry run; add --go to upload'); return; }

  const zoneKey = secret('bunny-sz-blox-data-de');
  const apiKey = secret('bunny-api-key');
  const put = async (rel) => {
    const body = fs.readFileSync(path.join(ROOT, rel));
    const res = await fetch(`https://${HOST}/${ZONE}/${rel}`, {
      method: 'PUT',
      headers: { AccessKey: zoneKey, 'Content-Type': TYPES[path.extname(rel)] || 'application/octet-stream', Checksum: crypto.createHash('sha256').update(body).digest('hex').toUpperCase() },
      body,
    });
    if (!res.ok) throw new Error(`${rel}: HTTP ${res.status} ${await res.text()}`);
  };
  for (const f of pictures) await put(f);
  console.log('pictures uploaded');
  for (const f of manifests) await put(f);
  for (const f of manifests) {
    const url = `${PUBLIC}/${f}`;
    const res = await fetch(`https://api.bunny.net/purge?url=${encodeURIComponent(url)}&async=false`, { method: 'POST', headers: { AccessKey: apiKey } });
    if (!res.ok) throw new Error(`purge ${url}: HTTP ${res.status}`);
  }
  // Check what phones will get.
  for (const f of manifests) {
    const res = await fetch(`${PUBLIC}/${f}`, { cache: 'no-store' });
    const m = res.ok ? await res.json() : null;
    console.log(f, res.status, m ? `version ${m.version}, ${m.packs.length} packs` : '');
    if (m) {
      const first = m.packs[0].stickers[0].url;
      const pic = await fetch(first, { method: 'HEAD' });
      console.log('   first picture', pic.status, pic.headers.get('content-type'));
    }
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
