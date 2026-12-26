# Concept 08 — Physics Playground

**Territory:** the UI is toys. Every hex is a springy tile that leans
toward your cursor, every bee squashes and stretches when poked, buttons
drift toward the pointer, and plan steps arrive with a springy cascade.
A tactile, silly-in-a-good-way prototype of the HiveSwap planner.

Deliverable: `08-physics-playground.html` — one self-contained file
(inline CSS/JS, bees drawn as inline SVG, no assets, works from `file://`).

## Palette

Dark warm-neutral base (deliberately *not* the production violet — this
concept trades it for a workbench feel):

| Token | Hex | Job |
|---|---|---|
| `--bg` / `--bg2` | `#131110` / `#1a1713` | app base, dotted workbench texture |
| `--panel` / `--panel2` | `#211d19` / `#29241e` | cards, dock chips |
| `--line` | `rgba(255,214,140,.15)` | borders, hairlines |
| `--honey` | `#ffc233` | primary accent, gifted glow, magnetic buttons |
| `--honey2` | `#ff9e2c` | gradient end for buttons/hex logo |
| `--honey-soft` | `#ffe3a1` | pale honey text on dark |
| `--hint-a` | `#3ae2ff` | swap slot A (always paired with an "A" badge) |
| `--hint-b` | `#ff708f` | swap slot B (always paired with a "B" badge) |

Rarity tints dim each hex face (`.face-layer --bee-bg`) so the board
reads as a hive at a glance; gifted slots get a pulsing gold drop-shadow
plus a ★ — never colour alone.

## Type

Rounded display stack for chunky toy labels — `"SF Pro Rounded"`,
`"Hiragino Maru Gothic ProN"`, `"Trebuchet MS"`, then system-ui — with
Avenir Next / Trebuchet / Segoe UI for body text. No webfont download:
the file stays fully offline and the rounded fallbacks keep the playful
voice on macOS/Windows. Headings are display-weight 800; eyebrows are
11 px uppercase honey labels.

## Motions (the whole point)

- **Per-cell 3D tilt.** One `pointermove` on the board feeds a single
  `requestAnimationFrame` loop; each of the 25 tiles runs its own spring
  (`v += (target − x) · 0.16`, damping ×0.66) toward a target derived
  from cursor distance (smoothstep falloff, max ±16°), so tiles lean
  hardest near the cursor and wobble-settle with overshoot when you
  sweep away. The loop only runs while the pointer is in the board or a
  spring is still moving.
- **Tilt glare sweeps.** Each tile carries a `--gx` highlight that
  follows its `rotateY`, fading in on hover/focus.
- **Parallax board layers.** Grooves, a honey light pool, and a dot
  layer translate at different rates from `--px/--py` set in the same
  pointer handler — the board feels like stacked sheets.
- **Squash-and-stretch.** Hovering (or focusing) a tile loops a 0.74 s
  squash keyframe on its bee: flatten to `scale(1.18,.72)`, stretch up,
  settle with two smaller bounces. Dock bees do the same, bigger, for
  as long as you hover.
- **A/B swap-flip loop.** The two hinted hexes flip (`rotateY` through
  360°) every **2.4 s**, trading bee faces at the midpoint, staggered
  0.14 s apart. Hovering/clicking a plan step re-points the hint.
- **Plan cascade.** Steps spring in staggered (`translateY + scale +
  rotate`, overshoot curve, 0.16 s apart) on load; **Replay cascade**
  restarts them by class toggle + reflow.
- **Combo self-draw.** The outline is an SVG rect with
  `pathLength=100`; `stroke-dashoffset` animates 100 → 0 with a slight
  overshoot past 0, then a pulse loop on opacity/stroke-width.
  **Redraw outline** replays it.
- **Drag ghosts wobble.** Dragging a dock bee spawns a fixed ghost;
  its inner bee loops a rotate/squash wobble while carried. Dropping on
  a tile lands the bee with a bounce and lights the target tile honey.
  Clicking a chip picks it as a brush (click tiles to place).
- **Magnetic buttons.** Replay buttons translate up to ~12 px toward
  the cursor; the springy CSS transition gives the snap-back overshoot.
- **Cursor sparkles.** Throttled (≥90 ms), capped at 14 live sparks,
  mouse-only, tiny 4-point honey glints that drift up and fade.

## Cost

- **JS:** ~350 lines vanilla, no framework, no assets. The tilt loop is
  one rAF, O(25) cells, transform-only (compositor-friendly); centres
  are cached and invalidated on resize/scroll/enter instead of measured
  per frame.
- **CSS:** ~430 lines. Animations are transform/opacity/filter only
  (the gifted `drop-shadow` pulse is the priciest and applies to 4
  tiles). No layout thrash, no blur filters on animated elements.
- **Risk if productionised:** the per-frame spring loop and sparkle
  spawner are the battery/mechanical-noise costs. Both already
  self-disable when idle (loop stops when settled; sparkles are capped).

## Reduced motion & performance notes

- `@media (prefers-reduced-motion: reduce)` kills **all** keyframe
  animations and transitions, forces the combo outline to its drawn
  state (`stroke-dashoffset: 0`), hides the guest swap faces and
  sparkles, and flattens tiles.
- JS mirrors it with `matchMedia("(prefers-reduced-motion: reduce)")`:
  the tilt loop, magnetic pull, sparkles, and parallax vars are never
  started, and the top-bar pill flips to "Motion: reduced (system)".
  `body.reduced-motion` carries the same CSS kill-switch for the
  JS-driven path, so both layers agree.
- Under reduced motion every *fact* survives: plan steps render in
  final position (base opacity is 1; the cascade only animates *in*),
  A/B badges stay put, gifted ★ stays, brush-click placing still works
  (just without the landing bounce), and drag ghosts still follow the
  pointer with their wobble animation removed.
- Touch: tilt and sparkles are pointer-type gated (mouse only); the
  board remains fully usable by tap/focus, and squash plays on focus.