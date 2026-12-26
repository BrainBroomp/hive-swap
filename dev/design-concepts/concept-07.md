# Concept 07 — Bauhaus Poster / Swiss Kinetic

**Prototype:** `07-bauhaus-poster.html` (single self-contained file, works from `file://`)
**Territory:** 1920s poster meets Swiss grid — primary blocks, huge grotesque type, numbered sections in circles, mechanical sliding strips.

## The pitch in one line

HiveSwap as a printed exhibition poster: the planner is a sheet of paper ruled on a grid, stamped with red, cobalt, honey and black — and every panel slides in like a strip of a printing press.

## Palette

| Token | Hex | Used for |
|---|---|---|
| Paper | `#F1EBDB` | Sheet background, faint 28px rule grid printed underneath everything |
| Ink | `#141310` | Type, rules, borders (3–4px), the frame, gifted ring |
| Honey | `#FFC400` | SWAP display type's offset shadow, stat band, active plan row, gifted quarters |
| Vermilion | `#D92323` | Target board band, B highlights, arrow blocks, poster circle |
| Cobalt | `#1D3FAE` | Current board band, A highlights, tagline chip |

Dominant: paper + ink. Accents are used in full-strength blocks, never soft tints (two tints only: cobalt pale `#B9C8F2` for Diamond, paper shades for colourless bees). No gradients, no soft shadows except hard offset block-shadows — everything is flat ink on paper.

## Typography

- **Archivo Black** for display: HIVE / SWAP at `clamp(4–9rem)`, tight leading (0.8), −0.035em tracking. SWAP is outlined (transparent fill, 3px stroke) over a honey block-shadow — the cheapest poster trick there is.
- **Archivo** for interface text, set heavy (900) for names and section titles.
- **Space Mono** for the mechanical layer: kickers, slot numbers, stats, marquee, rotated side labels. Mono + grotesque is the Swiss pairing.

Poster conventions kept throughout: numbered sections in black circles, rotated labels in the margins, diagonal hazard rules between sections, a bee-name marquee as the top/bottom border, and a 4-block colour bar that doubles as in-page navigation.

## Surfaces

- **Masthead poster header** — giant stacked HIVE/SWAP, Bauhaus primitives (red circle, cobalt triangle, honey square) breaking the grid on the right with hover quarter-turns, plus a 3-cell spec strip.
- **Boards on paper grid** — the honeycomb sits on the poster's own ruled paper. Each hexagon is a flat colour block with a 2-letter monogram and slot number. **Gifted = black/honey quartered ring** (conic-gradient ring around the bee colour). **A = cobalt disc, B = vermilion disc** with big letters, popping onto the hex corners.
- **Plan as numbered poster rows** — each step is a full-width row: step number, slot + bee name, a red arrow block (A ⇄ B) that slides back and forth while active, then the partner slot. Hover inverts the row to black instantly (steps easing, no mush).
- **Dock as colour-block strip** — bees are solid slabs (vermilion = red bees, cobalt = blue bees, honey/paper/black = colourless), widening on hover; the picked bee gets an inset ink frame and a rotated "IN HAND" tag.
- **Combo card as mini-poster** — black card, outlined display type, a huge cross glyph that quarter-turns on hover. "Apply to target" really stamps the cross into the Want board and the plan recounts.

## Motion (mechanical, precise)

- **Strip slide-ins:** every major band is a panel that slides in from off-canvas left/right (or clip-reveals) on load, staggered 0.05–0.65s, `cubic-bezier(.85,0,.15,1)` — like press strips locking into place.
- **Count-up numbers:** stats and the minimum-swap total count up in discrete ticks (55ms steps), re-running whenever a board edit changes the plan.
- **Quarter-turn hexes:** hovering a cell rotates its hexagon 90° in 5 mechanical steps; A/B-highlighted cells hold the turned position. The combo glyph and header primitives do the same.
- **Bee-name marquee:** top and bottom borders scroll catalogue names separated by ◆; pauses on hover.
- **Player:** Prev/Play/Next steps the plan like a counter — Play advances every 1.3s and stops at the end; arrow keys work too. `prefers-reduced-motion` kills all of it.

## Interactivity in the prototype

Pick a bee in the dock (or toggle ★ Gifted / Erase), click hexagons on either board — slot numbers, gifted rings and the plan all update live. The solver is honest: if the two boards hold different bee sets it shows a "Sets differ" poster block instead of inventing swaps; if they're identical it declares zero swaps. Reset demo restores the 3-swap demo hive.

## Cost to build for real

**Medium — mostly tokens, little new machinery.**

- Palette/type are CSS variables + Google Fonts (Archivo Black / Archivo / Space Mono, with Helvetica/Arial fallbacks offline). Cheapest of the eight concepts to ship in the existing Tailwind 4 setup: swap the token layer, keep components.
- New work: hexagons via `clip-path`, the conic-gradient gifted ring, marquee + strip-reveal keyframes — all small, dependency-free CSS.
- Risks: outlined display type needs a `@supports` fallback (included); `clip-path` hexes can't carry box-shadows (use the drop-shadow filter trick, included); marquee text must be `aria-hidden` decoration. A print stylesheet would be a bonus — this design is the only one of the eight that prints beautifully as-is.

## Verdict

Highest poster impact per line of code. If HiveSwap ever wants to be remembered as *the* poster in the BSS toolshed rather than another dark dashboard, this is the one — and it's the cheapest to print on a wall.