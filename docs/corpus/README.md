# Hive corpus (dev/corpus/)

Real-world Bee Swarm Simulator hive screenshots gathered for recognizer validation.
**Images are gitignored** (`dev/corpus/` in `.gitignore`); only the metadata, labels,
decision logs and analysis under `docs/corpus/` are committed.

Accessed: 2026-12-26. All Reddit media was fetched from `i.redd.it` / `preview.redd.it`
(public CDN; no login). `www.reddit.com`, `old.reddit.com` and `api.reddit.com` returned
HTTP 403 in this environment, so post metadata came from the public Pushshift-compatible
archive (`api.pullpush.io`) and web-index snippets; media IDs from search snippets were
resolved to originals via `https://i.redd.it/<media-id>`.

Fandom wiki `api.php` was reachable (200) and returned the Hive gallery image list
(`File:Hive.JPG`, `File:CustomizedHive.png`, `File:HiveStickerUpdate.png`,
`File:GtmNDoA.png`, `File:HivesInHiveHub.jpg`, `File:NewUnclaimedHive.png`, ...),
but `static.wikia.nocookie.net` returned HTTP 403 for every image URL, so no Fandom
gallery images could be downloaded. `bsswiki.com` was skipped per its terms.

**Pending / absent on disk (round 1):** user-supplied screenshots mentioned in
the chat (`dev/shot.png`, `dev/corpus/user-hive-1.png`, `user-hive-2.png`,
`user-hive-3.png`) were **not present on disk** — re-check at each round and
include with `source: 'user'` when they appear. Equivalent public shots covering
the described features are
included (01 = red sticker skin + gold bevel hexes + brown/purple combo outlines +
black cape beequips + drum beequips + orange ☢ badges + level 18 digits;
16 = tilted 3D perspective board photo with username/honey UI, Blessing balloon
occluding corner, levels 14/15). Re-check on each round.

## Sources

| # | File | Source URL | Author / post title | Post date | Dimensions | Shot type | Attribution / license note |
|---|---|---|---|---|---|---|---|
| 01 | `01-reddit-1x4wbxj.jpeg` | https://i.redd.it/7h3n90ipi8vh1.jpeg (post https://www.reddit.com/r/BeeSwarmSimulator/comments/1x4wbxj/) | u/OnlyAmbassador4223 — "Any thing I should change? When I get ssa I'm gonna go red." | 2026-10-13 | 3024×4032 | portrait mobile / photo of screen (red sticker skin, gold bevel, cape beequips, ☢ badges, level 18) | Reddit user content; credit author, fair-use benchmark only |
| 02 | `02-reddit-1x4k9rb.jpeg` | https://i.redd.it/bspxm6w055vh1.jpeg (post .../1x4k9rb/) | u/Draqul0rg — "How to get swirled waxes faster?" | 2026-10-13 | 2268×4032 | portrait mobile / photo of screen (black background, gold bevel, level 18) | Reddit user content; credit author |
| 03 | `03-reddit-1x3bhef.png` | https://i.redd.it/npjdk8pnzuuh1.png (post .../1x3bhef/) | u/Direct_Ad_7145 — "What changes, if any, should I make to my hive?" (festive hive skin) | 2026-10-11 | 2160×1620 | full-screen HUD | Reddit user content; credit author |
| 04 | `04-reddit-1x3dwz9.png` | https://i.redd.it/urxfuaszgvuh1.png (post .../1x3dwz9/) | u/OscarLad04 — "I need more buoyant bees, do I get rid of other bees or get rid of some tads?" | 2026-10-11 | 1920×1080 | full-screen HUD | Reddit user content; credit author |
| 05 | `05-reddit-1x3q3lp.png` | https://i.redd.it/etd4lirz4yuh1.png (post .../1x3q3lp/) | u/Zip_FPE24 — "i havent played in a while what should i get to continue" | 2026-10-12 | 876×591 | full-screen HUD (downscaled) | Reddit user content; credit author |
| 06 | `06-reddit-1x3ags2.png` | https://i.redd.it/foe3w5qbsuuh1.png (post .../1x3ags2/) | u/deV1Ns0N — "Quick questions guys" | 2026-10-11 | 684×695 | full-screen HUD (downscaled) | Reddit user content; credit author |
| 07 | `07-reddit-1x4hmmt.jpeg` | https://i.redd.it/0r8oht5fi4vh1.jpeg (post .../1x4hmmt/) | u/Status_Seesaw_4456 — "What should i do next im lost" | 2026-10-12 | 3072×4096 | portrait mobile / full-screen HUD | Reddit user content; credit author |
| 08 | `08-reddit-1x4qa44.jpeg` | https://i.redd.it/a7a72b80t6vh1.jpeg (post .../1x4qa44/) | u/Excellent_Dust_6325 — "Help with hive" | 2026-10-13 | 949×687 | cropped hive-only | Reddit user content; credit author |
| 09 | `09-reddit-1x39skt.png` | https://i.redd.it/qhstzni4nuuh1.png (post .../1x39skt/) | u/yaleveilvale — "Looking for legendary gifteds for SSA I rolled into 2 buoyant bees and a tadpole..." | 2026-10-11 | 397×536 | cropped hive-only | Reddit user content; credit author |
| 10 | `10-reddit-1x4ho2e.png` | https://i.redd.it/a6o5zrqoi4vh1.png (post .../1x4ho2e/) | u/Other_Sun_3009 — "Tips for my hive comp to transition to early blue?" | 2026-10-12 | 203×329 | cropped hive-only (tiny / heavy downscale) | Reddit user content; credit author |
| 11 | `11-reddit-1x33pvn.jpeg` | https://i.redd.it/324wp6j53tuh1.jpeg (post .../1x33pvn/) | u/Arosha2 — "What should I change? (Right blue skin)" | 2026-10-11 | 2408×1080 | full-screen HUD (two hives side by side) | Reddit user content; credit author |
| 12 | `12-reddit-12ql54d.png` | https://i.redd.it/13g8kcr2wmua1.png (post .../12ql54d/) | returning player post (author not in archive snapshot) — "returning player, and im so confused." | 2023-04 (indexed) | 1280×1017 | full-screen HUD | Reddit user content; credit author |
| 13 | `13-reddit-1pv692p.png` | https://i.redd.it/prpe3oirda9g1.png (post .../1pv692p/) | "Amateur Blue Hive Advice" (author not in archive snapshot) | 2025-12 (indexed) | 696×573 | full-screen HUD | Reddit user content; credit author |
| 14 | `14-reddit-1qbosqq.png` | https://i.redd.it/pzow5kfcfl9f1.png (post .../1qbosqq/) | "I just found out something called 'Mixed Hive'..." (author not in archive snapshot) | 2026-01 (indexed) | 771×684 | full-screen HUD | Reddit user content; credit author |
| 15 | `15-reddit-wznmgn.png` | https://i.redd.it/1bexusn15ek91.png (post .../wznmgn/) | "Just made this red hive..." (author not in archive snapshot) | 2022-07 (indexed) | 515×713 | cropped hive-only (portrait red skin) | Reddit user content; credit author |
| 16 | `16-reddit-vfreobi8bz5g1.jpeg` | https://i.redd.it/vfreobi8bz5g1.jpeg | media ID from web index (post/author unresolved) | unknown | 3024×4032 | adversarial / 3D perspective board photo (tilted grid, username/honey UI, Blessing balloon occlusion, levels 14/15) | Reddit user content; credit author |
| 17 | `17-reddit-eeu395afxiba1.png` | https://i.redd.it/eeu395afxiba1.png | media ID from web index (post/author unresolved) | unknown | 497×573 | cropped hive-only (brown skin, watermark) | Reddit user content; credit author |
| 18 | `18-embedded-import-review.png` | crop of https://github.com/.../docs/import-review-en.jpg (repo docs) | HiveSwap project docs (embedded 3-panel Hive View composite) | repo snapshot 2026-12 | 740×415 | embedded (3 hives side by side) | Project's own documentation screenshot |

## Dedupe

All 18 files verified unique by `sha256sum` (0 duplicate hashes).

## Post-text label constraints

Post text rarely states slot positions; composition statements are stored as
`hiveConstraints` in `labels.json`, **not** as per-cell labels:
- `1x3dwz9`: "4 buoyant and 7 tadpoles with 45 bees" (counts only).
- `1x39skt`: "2 buoyant bees and a tadpole" (counts only).
- `1x33pvn`: "3 shy and crimson cobalt combo for red quests", "keep my vector bee", "gifted lion bee", "2 rage bees" (counts/mentions only).
- `1x4qhq5` (not in corpus): "All but most legendaries are gifted" — no positional info.

## Visual labels

Per-cell labels in `labels.json` come from manual visual inspection of each image
(`source: 'visual'`, confidence `high`/`med`). Uncertain, occluded, or ambiguous
cells are deliberately left unlabeled — never guess-labeled. Slot indices follow
`cellCenter(i, rows, grid)` in `src/lib/hive.ts` (row-major, 5 columns per row,
even/odd column stagger).
