# Concept M3 — Swiss System

**Territory:** typography and grid only. A spec sheet, not a scene. White paper,
black ink, one cobalt that does a job — and nothing else on the page. No boxes
inside boxes, no shadows, gradients, texture, rotation, or motion. The layout is
held together by alignment and hairlines.

Prototype: `m3-swiss-system.html` (single file, inline CSS/JS/SVG, no images).

## The pitch in one line

HiveSwap typeset like a Swiss railway timetable: you always know where you are
(01 · 02 · 03 · 04), every number is the same size in the same place, and the
plan reads top-to-bottom like instructions you can tick off.

## Why this answers the rejection

The scrapped scrapbook concept asked the eye to read rotated stickers, tape,
handwriting, and three competing highlight colours at once. M3 removes every
signal except the ones that carry information:

- **One colour, functional only.** Cobalt `#2138D8` means exactly four things:
  the active tab, the **A** slot of a swap, the selected bee, and the primary
  button. The **B** slot is always plain black. There is never a second hue
  competing for attention — rarity, bee colour (Blue/Red/White), gifted, and
  mutation are all spelled out as type instead (`MYTH`, `B`, `★`, `ATK`).
- **Hairlines, not cards.** Columns and rows are separated by 1px rules
  (`#D9D9D2`) and one 2px ink rule under the topbar. A surface exists because
  text aligns to it, not because it was boxed.
- **Numbers do the talking.** 46 bees, 50 slots, 3 swaps — set at 40–64px in a
  tabular face, always left-aligned on the same baseline grid. Step numbers,
  slot numbers, and row/column indices are mono micro-type in fixed gutters.
- **Instant hover, zero motion.** There are no transitions anywhere in the file.
  Hovering inverts black/white in the same frame. If it moves, it was printed wrong.

## Palette

| Token | Hex | Used for |
|---|---|---|
| Paper | `#FAFAF7` | background everywhere (flat, no texture) |
| Ink | `#111110` | text, board frame, B chips, hover inversion |
| Cobalt | `#2138D8` | **only**: active tab, A chips/hints, selected bee row, primary buttons, editing-board marker, focus outline |
| Hairline | `#D9D9D2` | column rules, cell gridlines, table rules |
| Grey | `#6E6E68` | secondary indices and metadata only |

Bee faces are drawn inline as ink line-art (ellipse, two stripes, eyes,
antennae, one of five accessories by name hash). No rarity rainbows: a bee is
identified by its face, its name under the face, and its code tokens in the
cell corners. Gifted = `★`; mutation = 8px mono token (`ATK`, `CVT`, `CRT`);
empty slot = a large `—`.

## Type

- **Archivo** (Google Fonts, weights 400–900) — a neo-grotesque in the
  Helvetica lineage. Display: 900, tight tracking, uppercase. Micro-labels:
  10px/700/+0.16em uppercase, used sparingly (section kickers only).
- **IBM Plex Mono** (400–600) — every index, slot number, code, and status
  line, with tabular figures (`tnum`) so columns never jitter.
- Fallbacks: `"Helvetica Neue", Helvetica, Arial, sans-serif` — the concept
  stays legible with no fonts loaded at all.

## Layout — measured at 1920×1080, no page scroll

Strict three-column grid, full-bleed hairlines between columns:

| Column | Width | Contents |
|---|---|---|
| 01 Palette | 360px | Search, Brush/Gifted/Erase tools, scrolling bee list (52px rows, internal scroll only) |
| 02 Boards | 1080px (`1fr`) | Current and Target **side by side**, centred |
| 03 Plan + 04 Combo | 480px | Spec table of steps, actions, combo spec card |

360 + 1080 + 480 = **1920 exactly**. Vertical budget (1080): topbar 56 +
status bar 36 + board chrome (title 30 + column numbers 16 + footer ~20 +
padding/gaps) = 232, leaving 848 for the board ⇒ cell pitch is derived, not fixed:

```
--cell: min(88px, (100dvh − 232px)/10, (100vw − 1040px)/10)
→ at 1920×1080: min(88, 84.8, 88) = 84.8px
```

- Board: 5 cols × 84.8 = **424px wide**, 10 rows = **848px tall** per board
  (≥72px cells ✓, with ~13px margin over the requirement).
- Two boards + row-number gutter (26px each) + 56px inter-board gap =
  424·2 + 52 + 56 = **956px ≤ 1032px** available (1080 − 48 padding), centred
  with slack to spare — the slack is the point: boards never touch the rules.
- Total height: 56 + 848 + 140 chrome/padding + 36 = **1080, no page scroll** ✓
  (measured in headless Chromium at 1920×1080: scroll size = viewport,
  cell 84.8px, 100 board cells, 46 palette rows, 3 plan rows).
  Palette and plan columns scroll internally if content exceeds their height;
  the page itself never does. On shorter viewports the same formula shrinks
  cells (e.g. 85px → 67px at 900px tall) instead of scrolling.

**Why side-by-side boards:** the in-game hive is 5 wide × 10 tall. Stacked
vertically, two 10-row boards need 20 rows of cells — impossible at ≥72px in
1080px. Side by side they share the row axis, so slot 07 on Current sits on
exactly the same baseline as slot 07 on Target, and an A/B hint pair reads
left-to-right in one eye movement. Row numbers (10→1) sit in a fixed gutter;
slot 01 is bottom-left, as in game.

**Plan as spec table:** each step is one table row — step № · A chip + slot +
bee · ↔ · B chip + slot + bee · checkbox. Hovering/tapping a row inverts it
and dims both boards except the two hinted cells (A = cobalt outline + chip,
B = black chip). *Apply next swap* performs the exchange in Current instantly;
the big numeral counts down 3 → 0.

**Combo spec card (04):** tabular label/value rows (Bees / Requires / Slots /
Rarity / Status) for combo Nº 047 *Pyronado*, with one outline button that
stamps Spicy·Demon·Fire into Target slots 07·19·28 and flips Status to
`STAMPED ✓ TARGET` in cobalt.

### Mobile (≤900px)

Single column stack, page scroll allowed: topbar wraps with the section tabs
as a full-width row; the palette becomes a **horizontal scroll strip** of
150px bee chips (snap-scrolling); boards stack vertically at
`--cell = (100vw − 88px)/5` (≈64px at 390px wide, ≈58px at 360px); plan and
combo spec follow below. Nothing is hidden — order becomes 01 → 02 → 03 → 04,
top to bottom.

## Motion

None. No transitions, no easing, no staggered reveals. Hover and selection are
instant inversions (white/black, or cobalt). The only state changes are
discrete: a bee appears in a cell, a swap is exchanged, a checkbox fills. This
is deliberate — in a planner you re-read constantly, motion is friction.

## Interaction in the prototype

- Click a palette row → selected (cobalt). Click a cell → place; Gifted tool
  toggles `★`; Erase clears. Click a board title area to switch editing board.
- Search filters the 46-bee list by name or rarity code.
- Size buttons (25–50) reflow both boards to 5 × N rows.
- Plan rows: hover/focus highlights A/B on both boards; click toggles done
  (and applies the swap once); *Apply next swap* / *Execute all* drive the plan.
- Topbar tabs are visual anchors in the prototype (active = cobalt inversion).

## Production cost

**Low — the cheapest of the three M3 options to ship**, because nothing here
needs new assets or new behaviour:

1. **Theme swap (~½ day):** M3 is a token set on the existing components —
   paper/ink/cobalt variables, square corners, 1–2px hairline borders, remove
   all shadows/gradients from `app.css` and board/palette/plan components.
2. **Layout (~1 day):** the 360/1fr/480 grid and the `--cell` formula slot
   into the existing three-region planner; the palette list and plan table
   already exist as lists — restyle rows, add mono indices and the big
   numerals. Board cell sizing reuses the current fit logic with the
   height-derived pitch instead of width-derived.
3. **Bee faces (~½ day):** the inline SVG generator replaces image sprites in
   cells/palette; or keep existing bee art inside the square cells if exact
   in-game faces matter — the grid tolerates either. Rarity-colour cell fills
   are dropped in favour of the type codes (name + rarity code + colour letter
   already exist in `src/data/bees.ts`).
4. **No new dependencies:** Archivo + IBM Plex Mono via the existing
   `@fontsource-variable` pipeline (or Google Fonts); solver, import,
   recognition, Natro, and combos code are untouched.

Main trade-off to flag: colour-blind-to-rarity cells. Players who identify
bees purely by box colour lose that shortcut; mitigation is already in the
prototype — name is printed in every cell and rarity/colour codes are in the
corners — but a usability pass with real players should confirm it. Second
trade-off: at short viewport heights (≤800px) cells fall below 72px to honour
no-scroll; the alternative (internal board scroll) breaks the Current↔Target
baseline alignment that makes the layout worth having.