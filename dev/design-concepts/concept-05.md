# Concept 05 — BRUTALIST HIVE

**File 05 of 08.** Raw system aesthetic: a hive planner printed like an industrial form, a shipping label and a warning placard at the same time. No decoration that does not carry information. If a line is on screen, it is either a border, a number, or a warning.

Prototype: [`05-brutalist-hive.html`](./05-brutalist-hive.html) — single self-contained file, system monospace stack, no external assets, inline-SVG blocky bee glyphs.

## Palette

| Token | Value | Used for |
|---|---|---|
| Paper | `#FFFFFF` (page bed `#F2F2EC` with a visible 32px grid) | panels, tiles |
| Ink | `#000000` | every border (2–3px), text, hard offset shadows (`8px 8px 0`), the black panels |
| Hazard yellow | `#FFD800` | gifted tiles (inverted), active step, stats that must be read first, ticker, dock readout |
| Signal red | `#E30613` | red-bee blocks, stamp ink, glitch offset |
| Signal blue | `#003BFF` | blue-bee blocks, glitch offset |

That is the whole palette. Red and blue appear only as *data* (bee colour, rarity code block in the tile corner) or as ink (the APPROVED stamp, glitch slices). Nothing is tinted, blended or softened. `border-radius: 0 !important` is set globally — a rounded corner anywhere is a system error, not a style choice.

## Type

- **One family, system only:** `ui-monospace, "Cascadia Mono", "JetBrains Mono", Menlo, Consolas, monospace`. Zero font loading, works offline and on `file://`.
- **Oversized numerals are the hierarchy.** Slot numbers run 21–36px inside 1:1 tiles; plan indices are 76px; the file number `05` is 104px; the masthead splits "BRUTALIST" (solid) against "HIVE" (outline stroke only). Body text stays small, uppercase and blunt so the numbers win.
- **Brutally honest labels everywhere:** `SLOT 07 — VECTOR ★` over `MYTHIC · PLAIN · GIFTED`, `Bees invented: 00`, `Rounded corners: 00`, `Soft shadows: 00`. The tile label is two lines — name line, then `MYTHIC · PLAIN` (plus `· GIFTED` where it applies) — so the tile itself tells you rarity and colour without a legend lookup first.

## Surfaces

- **Boards:** two square-tile grids (25 slots, 5×5) side by side — `[A] Current hive` against `[B] Target hive`, same bee set, only the three swapped pairs change position. Gifted = hazard-yellow fill with a black label strip (invert). Hint tiles blink black/yellow in opposite phase. A colour strip runs down each tile edge: solid red, solid blue, or black/white hatch for colourless. A hexagon mark (clip-path) is reserved for Mythic. A specimen bee-index chip strip sits under the boards.
- **Plan:** a numbered brutal list, not cards. Huge index numerals in a 3px-ruled column, `SLOT 07 ⇄ SLOT 19` as the headline, bee names with colour blocks as the fine print, and a square ☐/■ done box. The active step inverts to hazard/black; a done step gets a thick strikethrough.
- **Dock:** a chunky sticky button bar, black with a hazard readout that narrates the current operation. Buttons are full-height slabs: Prev step / Next step / Mark done / Gift all / Export Natro / Approve plan. Pressing moves the button 2px — no easing, no bounce.
- **Combo card as spec sheet:** a ruled table (`Bees required 25/25`, `Gifted ★ 01 — Vector`, `Swaps required 03 minimum`), a 19-cell hex-cluster shape diagram, a barcode strip, and the APPROVED stamp slammed over the corner.

Furniture that sells the territory: barcode strips (header, spec sheet, footer), `+` registration/crop marks in the frame corners, a hazard ticker, and a black "Will not do" honesty panel (✕ invented bees, ✕ changed gifted status, ✕ hidden promises).

## Motion — all of it hard-edged

| Motion | Where | Timing |
|---|---|---|
| Ticker marquee | hazard strip under the top bar | `translateX(-50%)`, linear, 22s loop |
| Hard blink | hint tiles A/B (opposite phase), legend chip | `steps(1)` 1s — colour snaps, never fades |
| Glitch slice on hover | tiles (glyph clip-path slices + yellow/blue scan bands + red/blue label offset) and plan headlines | `steps(2)` 0.26s jitter |
| Stamp slam | APPROVED on the spec sheet, re-slammable from the dock | scale 3.4 → 0.9 → 1.08 → 1 with rotate settle, `steps(9)` 0.5s, starts 0.55s after load |
| Button press | dock + chips | instant 2px translate |

No easing curves anywhere; where a duration exists it is quantised with `steps()`. `@media (prefers-reduced-motion: reduce)` kills every animation (the blink in particular is a photosensitivity risk and must be able to be turned off).

## Interaction in the prototype

Clicking a plan step (or Prev/Next in the dock) blinks the matching slot pair on **both** boards and rewrites the operation bar and dock readout. Mark done ticks the square box. Tiles and bee-index chips report their brutally honest label into the readout. Approve plan re-slams the stamp. Gift all / Export Natro deliberately say what those actions can and cannot carry, in the dock readout, instead of pretending.

## Cost to build for real

**Low.** This is the cheapest territory of the eight to ship:

- **Assets: zero.** No fonts (system mono), no images (blocky SVG glyphs are a handful of `<rect>`s — the same trick works for all 46 bees, varied by stripe/antenna/flip), no icon library.
- **Code: one CSS token set + four components** (tile, step row, spec table, dock). The tile is a CSS grid cell with an oversized numeral; the glitch and blink are reusable keyframes. Porting into the existing Svelte/Tailwind app means replacing the radius/shadow tokens and the tile/step markup — the solver, hint and combo logic underneath does not change. Estimate: **half a day to a day** for a faithful port, mostly spent on the tile label fitting at real hive sizes (50 slots) and small screens.
- **Payload:** the prototype file is ~40 KB of HTML/CSS/JS with nothing fetched. In the app it would add effectively nothing beyond a few keyframes.

**Risks / honest costs:**

- The 1s hard blink is loud — ship it with the reduced-motion escape and consider a slower, non-flashing hint outline as the accessible default.
- Tile labels at 50 slots and on phones get tight even at 8.5px; the number-outranks-label approach means something has to give (probably the second label line first).
- Glitch-on-hover is desktop-only flavour; on touch it simply does not happen, which is fine — tap still selects and reports.
- The aesthetic is a commitment: hazard yellow and 3px black rules everywhere will read as "industrial form" to players, which is the point for a tool whose whole promise is *the minimum, exactly, no invention* — but it will not flatter screenshots meant for sharing.