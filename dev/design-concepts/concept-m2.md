# Concept M2 — Dark Studio

**Territory:** a matte, near-black professional workspace — the planner as a quiet
editing tool you can sit with for an hour, not a poster. Flat surfaces, hairline
rules, soft white text, and one muted amber used only where something is active
or primary. Prototype: `m2-dark-studio.html` (single file, inline CSS/JS/SVG
bee faces, no images; Google Fonts optional with system fallbacks).

## The pitch in one line

HiveSwap as a calm studio bench: everything you need is on screen at once, nothing
moves unless you touch it, and the only colour that asks for attention is the
amber on the step you are currently following in game.

## Palette

| Token | Hex | Used for |
|---|---|---|
| Canvas | `#0E0E10` | app background — matte near-black, flat |
| Panel | `#131316` / `#17171A` / `#1B1B1F` | boards, rails, raised rows (three flat steps, no gradients, no glass, no shadows) |
| Hairline | `#26262A` (strong `#323238`) | 1px borders carry all separation |
| Text | `#EDEDEF` | primary text, bee names |
| Muted / faint | `#9B9BA3` / `#6E6E76` | secondary text, slot numbers, hints |
| Accent (only) | `#D9A441` muted amber | primary button, active step, selected bee, gifted ring, slot **A** |

Bee identity is data, not chrome: cell faces use very desaturated flat tints by
colour family (colourless `#37311E`, blue `#2E3644`, red `#3D2C26`) with a pale,
low-saturation body in the SVG face, so the amber remains the only saturated
colour in the interface. Gifted = a **thin amber ring** around the hex face (plus the
word in the aria label). Mutations = 1–3 small white dots bottom-right of the
cell. Slot A = amber ring + amber `A` badge; slot B = white ring + white `B`
badge — A/B never rely on colour alone.

## Type

- **UI:** IBM Plex Sans (400/500/600), system fallbacks (`-apple-system`, Segoe UI,
  Roboto) so the offline single-file build stays clean with no fonts at all.
- **Numbers / stats:** IBM Plex Mono with `font-variant-numeric: tabular-nums` —
  slot numbers (9px, quiet grey, top-left of each hex), plan counts, `STEP 1 / 3`,
  hive-size segments, and panel meta (`50 SLOTS · 6 GIFTED`) never jitter or wrap.
- Hierarchy is size + weight only: 13–14px labels, one 34px mono numeral (the
  swap count), uppercase 10px mono eyebrows for rail headers. Nothing shouts.

## Layout — and why

```
┌────────────────────────────────────────────────────────────────────────┐ 52px topbar
│ HiveSwap. Planner   [25|35|50]        status · Import Combos Export EN/RU [Find swaps]
├──────────┬──────────────────────────────────────────────┬──────────────┤
│ Palette  │  Current hive            │  Target hive       │  Plan        │
│ 248px    │         (two boards side by side, centre)    │  344px       │
│ search   │                                              │  summary "3" │
│ tools    │                                              │  steps 1–3   │
│ chips    │                                              │  ‹ Prev 1/3 Next ›
│ combo    │                                              │  (pinned foot)│
└──────────┴──────────────────────────────────────────────┴──────────────┘
```

- **Palette = slim left vertical rail (248px).** Picking bees is intermittent and
  narrow: a persistent rail keeps search (with a `/` shortcut), the three text
  tools (Brush / Gifted / Eraser — words, not icon-only buttons) and the 2-column
  chip grid always one glance away, while its internal scroll absorbs all 46
  bees without pushing the boards. A bottom strip would either truncate bee
  names or steal 120px+ of board height; the rail costs width the boards do
  not need (see measurements).
- **Boards = large centre, side by side.** Current and Target sit at the same
  eye height so comparing slot-for-slot is a horizontal glance, not a scroll.
  Hexes keep the production geometry (5 columns, odd columns dropped half a
  step), quiet mono slot numbers, amber gifted rings, mutation dots.
- **Plan = calm right rail (344px) with a pinned player foot.** Following swaps
  in game means board ↔ steps back and forth, so the steps stay visible beside
  the boards instead of hiding under them. The rail reads top-to-bottom like
  the in-game order: big mono swap count, three numbered step rows, then a
  full-width progress hairline and 44px **‹ Prev / Next ›** buttons with a
  tabular `STEP 1 / 3` readout. Clicking a step (or Prev/Next) lights slot A
  amber and slot B white on *both* boards and dims everything else.
- One **minimal combo card** lives at the foot of the palette rail (name,
  `3 SLOTS · MYTHIC`, a 7-dot shape, one text button) — present, never competing
  with the boards. It stamps Spicy/Vector/Tadpole into target slots 7·18·31.
- The topbar is deliberately boring: wordmark, hive size, quiet status text,
  Import/Combos/Export as plain text buttons, EN/RU, and the single amber
  **Find swaps** primary.

### Measured fit at 1920 × 1080 (no page scroll)

Vertical budget: 52px topbar + 16px workspace padding + **996px** workspace +
16px padding = 1080px. Horizontal: 248px palette + 16px gap + **1264px** centre
+ 16px gap + 344px plan + 32px padding = 1920px.

| Measure | Value |
|---|---|
| Centre column | 1264 × 996px → each board panel **624 × 996px** (16px gap between) |
| Board drawing area per panel | 584 × 927px (after 20px side padding, 18/20px top/bottom, 31px header row) |
| Cell size (50-slot hive) | **112 × 78px** flat-top hex (JS caps width at 112px and shrinks to fit height at smaller viewports) |
| Board size (5 × 10, staggered) | 448 wide × 819px tall — centred in the drawing area with ~68px side and ~54px top/bottom breathing room |
| Palette rail | 248px wide → 216px inner → 2 chip columns of 104px; grid scrolls internally (46 bees) |
| Plan rail | 344px wide → 312px inner; 44px player buttons |

So at the target viewport every cell clears the 72px comfort floor in both
dimensions, both complete 50-slot hives are fully visible at once, and the page
itself never scrolls — only the palette chips and (with longer plans) the step
list scroll, each inside its own rail. Hive sizes 25/35 re-render both boards
and recompute the visible steps; the 25-slot board simply centres with more air.

**Mobile (≤900px):** one column, page scroll returns by design — boards first
(Current stacked over Target), then the plan (steps and player controls still
work, now below the hives), then the palette with a 3-column chip grid capped
at 300px. The topbar wraps into two rows and sticks. Below ~1180px the rails
narrow (214px / 300px) and the status text drops out before anything is cut off.

## Motion

Almost none, on purpose. There is **no idle animation, no entrance stagger, no
pulse** — a studio tool should be still until touched.

| Motion | Where | Detail |
|---|---|---|
| Hover / active fades | cells, chips, buttons, steps | 120ms ease on background, border, opacity only |
| Step highlight | A/B slots on both boards | ring colours swap instantly; non-swap cells dim to 52% over 120ms |
| Progress hairline | plan player foot | amber fill width transitions over 120ms on Prev/Next |
| Board re-fit | window resize | 60ms debounce re-render; sizes jump, never animate |
| Reduced motion | everywhere | `prefers-reduced-motion` removes all transitions |

## Interaction in the prototype

1. Search the palette (or press `/`), pick a bee — the chip takes the amber
   border — then click any slot on either hive to place it. Text tools switch
   between Brush, Gifted (toggles the gold ring), and Eraser.
2. Click a numbered step, or use the big Prev/Next buttons: slots light up as
   A (amber) and B (white) on both hives, the rest dims, and the status line
   reads the pair aloud for assistive tech.
3. Hive-size segments (25/35/50), Copy→target, Gift all, the combo stamp, and
   Find swaps all do their quiet, literal job; ghost topbar buttons report
   what they would open in production.

## Production cost

- **Effort: low–medium.** This is the cheapest territory of the three: flat
  tokens (mostly already hue-less neutrals), one sans + one mono, 1px borders,
  6–8px radii, no shadows/glass/texture assets. It maps onto the existing
  Svelte components as a theme retoken plus layout: `HiveBoard` already renders
  the 5-column staggered geometry and slot numbers — the cell sizing rule
  (cap 112px, fit-to-height) replaces the current fixed scale math, and the
  A/B cyan/rose hint becomes amber/white (a small, localised change in
  `HiveBoard.svelte` + `PlanPanel`).
- **No new assets.** Bee faces stay the existing template/icon art in
  production; the prototype's inline SVG is a stand-in. Desaturated cell tints
  derive from the existing `beeVisual.ts` colour families.
- **Risks:** the single-accent rule must be enforced in review (rarity colours
  in the catalogue/combo views are the obvious leak — keep them as muted text
  labels, not fills). At intermediate widths (~1100px) cells drop below the
  112px cap toward the 72px floor; the JS fit-rule guarantees fit, but
  designers should eyeball the 35-slot board there. IBM Plex has no Cyrillic
  in the Google Fonts subset loaded here — production already self-hosts
  fonts; keep a Cyrillic-capable fallback stack (Manrope is the current UI
  font and a natural drop-in) so RU does not fall back to a default sans.
- **Accessibility is the point:** real buttons with `aria-pressed`/`aria-current`,
  text-labelled tools, `aria-live` status, visible amber focus rings, A/B
  letters + gifted rings + mutation dots that never encode meaning by colour
  alone, and zero motion to trigger vestibular issues.

## Best for

Anyone who plans for more than five minutes at a time — returning players
juggling a 50-slot hive, macro users, and anyone who found the scrapbook
version fun to look at but tiring to use. It trades personality for calm:
the app disappears, and only the hives and the plan remain.