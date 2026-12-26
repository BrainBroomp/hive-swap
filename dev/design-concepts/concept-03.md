# Concept 03 — Paper & Sticker Scrapbook

**Territory:** the sticker-covered hive skins in-game, brought to the whole app. A dark
desk, torn kraft paper, washi tape, die-cut bee stickers with white outlines, doodle
arrows that draw themselves, and a plan you tick off like a homework checklist.
Prototype: `03-sticker-scrapbook.html` (single file, inline CSS/JS/SVG, no images).

## The pitch in one line

HiveSwap as a kid's scrapbook page about your hive — the solver's answer isn't a
table, it's three swaps *stuck down with tape*, each one checkable by hand.

## Palette

| Token | Hex | Used for |
|---|---|---|
| Desk | `#2b1d12` → `#21150c` | dark wood desk, vignette + plank seams |
| Kraft | `#e5cd9c` / `#d9bd85` | hive board card (torn bottom edge) |
| Paper | `#fffdf4` / `#fdf6dd` | checklist + sticker sheet |
| Ink | `#33241a` | hand-drawn borders, text |
| Red marker | `#e05252` | doodle arrows, tick marks, margin line |
| Marker blue | `#2a9db8` | **A** letter stickers, highlights |
| Marker pink | `#e84e72` | **B** letter stickers, combo card, tape |
| Honey gold | `#f2b63d` / `#e99a1d` | gifted stars, progress bar, wordmark |
| Washi | `#f5e6a3`, `#a8d8e8`, `#f6c3cf` | translucent tape strips (striped, torn clip-path ends) |
| Sticky note | `#ffd23d` | toasts + "only 3 swaps!" note |
| Rarity tints | `#e5d28a` Common, `#a8d0f0` Rare, `#d3a6e8` Epic, `#ffb347` Legendary, `#ff9ad5` Mythic | hex sticker fills (muted to paper tones) |

Marker highlights are translucent skewed blocks (yellow/pink/blue) behind key words —
one per idea, never a wash over whole paragraphs.

## Type

- **Display / handwriting:** Caveat (700) — title, headings, sticky notes. Wobbly,
  personal, slightly rotated everywhere.
- **Body:** Patrick Hand — readable at small sizes, still hand-drawn. Fallbacks:
  Shantell Sans → Comic Sans MS → Segoe Print → cursive, so the single-file offline
  build degrades gracefully with no fonts at all.
- **Numbers:** slot numbers sit on tiny paper tabs under each hex, same hand font.

## Surfaces (all in the prototype)

- **Scrapbook page / desk** — plank gradients + an SVG `feTurbulence` grain overlay
  (fixed, `mix-blend-mode: overlay`) so every surface feels like paper, not pixels.
- **Hive board** — a torn-edge kraft card, taped at two corners, holding Current and
  Target as rows of **hex stickers**: white die-cut hex behind a coloured hex, inline
  SVG bee (stripes, wings, 4 faces: happy / brave / cool shades / sleepy) popping in
  with a stagger. Gifted = a spinning **gold star sticker**; swap slots carry blob
  **A/B letter stickers** (blue/pink, white outline) that scale up when active.
- **Plan steps** — ruled notebook card (red margin line, ruled lines) with hand-drawn
  checkbox circles; the tick is an SVG path that draws itself (`stroke-dashoffset`).
  Clicking a step highlights its A/B hexes on *both* boards and dims the rest.
- **Palette dock** — a perforated sticker-sheet strip (radial-gradient punch holes
  top/bottom edge) of die-cut bee chips at slight random rotations, plus dashed
  tool stickers: gold-star "gifted" and "peel off" eraser. Peel a bee → it lifts,
  tilts, and a red "peeled! ↑" scribble appears; then click any target hex to stamp.
- **Combo card** — pink paper sticker with a wobbling SVGFILTER starburst badge
  ("204 combos!"), a mini hex cross of mythics, and a *Stamp it!* button that bursts
  sparkle doodles and stamps the combo into target slots 7·12·13·14·18.
- **Sticky-note toast** — every action reports back on a rotated yellow sticky note.

## Motions

| Motion | Where | Technique |
|---|---|---|
| Sticker pop-in stagger | all hexes + palette on load | `popIn` scale/rotate overshoot, `animation-delay: var(--i)*38ms` |
| Wiggle-on-hover | hexes, palette bees | infinite `wiggle` rotate keyframes + lift/scale, springy `cubic-bezier(.34,1.8,.6,1)` |
| Tape peel shimmer | every washi strip | translucent `::after` highlight sweeping across on a 3.6s loop; corners lift on card hover |
| Arrow draw-on loop | doodle arrows by the plan + board divider | SVG `stroke-dasharray/dashoffset` draw, hold, erase, repeat (3.4s) |
| Active-slot pulse | A/B hexes of the selected step | white ring blooms blue/pink + brightness pulse; non-swap hexes dim |
| Tick draw-on | checklist boxes | check path `stroke-dashoffset → 0` when ticked |
| Stamp-in | edited hexes, combo stamp | scale 1.7→1 with rotation snap |
| Starburst pulse / star spin | combo badge, gifted stars | slow scale+rotate; sparkles twinkle on the desk |
| Reduced motion | everywhere | `prefers-reduced-motion` collapses all animation |

## Interaction in the prototype

1. Hover/click any A/B hex or plan step → both boards light up the pair.
2. Tick steps in-game style; the washi progress bar fills ("0/3 stuck down!").
3. Peel a palette bee (or the ★/eraser tools) and stamp/erase/gift target hexes —
   the toast note narrates each stick-down.
4. *Stamp it!* on the combo card animates the cross into the target hive.

## Cost / production notes

- **Effort: medium.** The look is pure CSS/SVG (clip-path hexes, torn polygons,
  wobble radii, one turbulence filter) — no image assets, so it ports to the Svelte
  build as a theme + a `BeeSticker`/`Tape`/`DoodleArrow` component set. The bee SVG
  generator replaces the current face templates; rarity tints reuse existing data.
- **Risks:** Caveat/Patrick Hand are Latin-only — a Russian build needs a Cyrillic
  hand font (e.g. Caveat *does* ship Cyrillic; Patrick Hand doesn't — swap body font
  or accept fallback). Rotated cards + clip-paths can clip focus rings; keep z-index
  and padding generous. Endless wiggle must stay hover-only to avoid motion overload
  (already gated, plus reduced-motion support).
- **Perf:** grain is one fixed overlay div (data-URI SVG noise), no blur filters on
  large areas; `filter: url(#wobble)` is used only on the small starburst.
- **Accessibility wins to keep:** real `<button>`s with `aria-pressed`/labels,
  `aria-live` toast, dashed focus outlines, and colour is never the only signal —
  A/B letters and ★ stars carry meaning too.

## Best for

Younger / casual players and anyone who loves the game's sticker skins — the planner
stops feeling like a spreadsheet and starts feeling like *their* hive, taped into a
notebook. Pairs well with sharing ("my scrapbook page") screenshots.