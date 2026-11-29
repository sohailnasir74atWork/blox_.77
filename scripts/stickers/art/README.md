# Chat sticker art (all three apps)

Original sticker packs drawn as SVG and rendered to small WebP files (192 px, about 6–8 KB each).
Each app shows its own pack first, then the other two, then "Classic" (the old painted stickers, shrunk from PNG to WebP).

| Pack id | Name | Made for | First tab in |
|---|---|---|---|
| `cuties` | Cuties | Adopt Me (pastel bunnies, kitties, unicorns, puppies, pandas, foxes) | Adopt Me |
| `fruit_squad` | Fruit Squad | Blox Fruits (bold fruit buddies: flame, ice, bolt, horns) | Blox |
| `mystery_pals` | Mystery | MM2 (ghosts, cats, detective, hero star) | MM2 |

All art is original: no game logos, characters or items.

```
cd scripts/stickers/art
node build.js        # out/<pack>/*.webp + *.svg + sheet-<pack>.png previews
node chatmock.js     # out/phone-<app>.png: how it looks in chat and in the picker
node prepare.js      # upload/stickers/v1/... + manifest.json, manifest-adoptme.json, manifest-mm2.json
node upload.js       # dry run
node upload.js --go  # live: Blox switches as soon as manifest.json is up
```

- Edit or add stickers in `packs.js` (toolkit in `lib.js`). Changed pictures go in a new folder (`v2`), never over `v1` files: Bunny edge rules cache `*/stickers/v1/*` for 1 year on phones and on the edge (pull zone blox-api 3851232).
- Bump the manifest `version` in `prepare.js` when the list changes: phones only swap their cached list when it changes.
- Hosting: storage zone `blox-data-de`, served at `https://blox-api.b-cdn.net/stickers/`. The URL rule in the apps (and Blox's `supabase/050_stickers.sql`) only allows this folder and the old WordPress folder.
