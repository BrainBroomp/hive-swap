# Concept 06 — PRISM LAB

**Territory:** glass pushed to the extreme — *as a candidate*. Frosted panels float over a living aurora/prism field so HiveSwap reads like it is sitting inside a light show. The user judges whether "gorgeous" beats "clear" here; this concept deliberately leans maximal so the trade-off is visible, not timid.

Prototype: `dev/design-concepts/06-prism-lab.html` — one self-contained file, works over `file://`, no build step.

## Pitch

A dark ink-violet base (so the glass has something to refract against) with five layered light sources: three drifting aurora blobs, one spinning conic prism disc, a caustic ripple web, a faint prism lattice, and four floating light orbs. Every surface is frosted glass built from stacked `backdrop-filter` layers — blur + saturation, a diagonal sheen that slides with the cursor, an inner top highlight and a soft violet under-glow. Two small SVG bee silhouettes drift through the background as living light, not decoration-for-decoration's-sake.

The hive board is a true honeycomb of 25 hexes. Each hex is an iridescent rarity tile whose hue **shifts with mouse position** (a JS lerp feeds `--hue` / `--mx` / `--my` custom properties through `requestAnimationFrame`, so motion eases instead of snapping). Gifted bees wear a spinning prismatic-gold conic ring with a sparkle badge; hop hints glow cyan (already in your hive) or rose (still missing) with a breathing pulse. The plan card carries a rotating aurora edge — a conic-gradient border that sweeps light around the frame. The palette dock is a heavily frosted bar whose sheen tracks the pointer and whose hue readout updates live. The combo card shows its feature bee as an RGB-split triple image — the prism-refraction idea made literal — and hovering any heading splits its text chromatically (magenta/cyan shadows).

It is fully interactive as a prototype: click hexes to build/clear the plan, click dock rarities to filter the board, hit *Optimise plan* to auto-fill from the best honey rates.

## Palette

| Role | Value | Notes |
|---|---|---|
| Ink base | `#060313` → `#0b0620` | near-black violet; glass needs darkness to read |
| Glass fill | white 5–13% over blur | layered, never one flat translucent slab |
| Cyan (primary accent / hint-in) | `#38e8ff` | caustics, hints, active states |
| Rose (accent / hint-missing) | `#ff4fa3` | aurora counterweight, combo split |
| Violet | `#9d7bff` | plan-card edge light |
| Prism gold (gifted) | `#ffd166` | conic ring + badges |
| Mint | `#5cffbe` | soft counterpoint in the gradient ring |
| Rarity hues (base) | Common 152° · Rare 205° · Epic 268° · Legendary 32° · Mythic 322° · Event 172° | all shifted ± by the live `--hue` |

Because rarity hue is modulated by pointer position, colours *drift through* their neighbours rather than sitting still — Epic violet slides toward Mythic rose at the screen's right edge. That is the concept's signature and its biggest readability risk (see below).

## Type

- **Unbounded** (500/700/900) — display: brand, hero headline, panel titles, stat numbers. Wide, futuristic, prism-adjacent letterforms.
- **Space Grotesk** (400–700) — body and UI labels; a technical grotesque that keeps the glass from feeling Apple-generic.
- **Space Mono** — eyebrows, readouts, legend, dock metadata. The lab-instrument voice: `POINTER 62% / 38% · HUE 190°`.

## Motion

- **Pointer caustics (hero interaction):** `--mx/--my/--hue` updated in a lerped rAF loop; a radial spotlight + concentric ripple rings follow the cursor across the whole page, the dock sheen sweeps, and tile hues refract. One well-timed system, not scattered micro-motion.
- **Blob drift:** three aurora fields translate/scale on 24–38s alternate loops; a conic blob rotates continuously (`@property --a`).
- **Gifted ring spin:** 3.4s linear conic rotation on gifted hex frames + plan aurora edge at 9s.
- **Chromatic hover split:** headings/nav items separate into magenta/cyan shadows on hover.
- **Hint pulse:** cyan/rose hexes breathe brightness every 1.6s.
- **Ambient life:** floating orbs, drifting bee silhouettes, sliding hero gradient, caustic web slowly rotating.
- `prefers-reduced-motion` collapses all of it to near-static.

## Honest performance risk

This is the expensive concept, and it should be judged with eyes open:

- **`backdrop-filter` is the cost centre.** The page stacks ~10 large blurred panels (26–30px blur + 190–210% saturation) over animated, full-screen gradient blobs. On a mid-range laptop this is fine; on low-end phones and integrated-GPU machines it can mean dropped frames while scrolling, a warm device, and shortened battery. Safari historically handles multiple large frosted surfaces poorly.
- **The rAF pointer loop** constantly repaints custom properties that feed gradients everywhere — pretty, but it keeps the compositor busy even when the user is idle (mitigated here only by the lerp-settles check).
- **Hue-shifting rarity tiles** trade stable colour-coding (a real usability feature in the shipping planner) for spectacle. Colour-blind users also lose the fixed rarity anchor entirely.
- **Legibility:** glass over moving light is the hardest surface to read small text on; muted `--dim` text at 12px will shimmer over bright blobs.

If this territory won, the fixes would be: drop dock blur to ~16px, freeze blobs off-screen / on `visibilitychange`, offer a "reduce glass" toggle, and keep rarity base hues fixed while only shifting *decorative* sheens. As a prototype it intentionally does none of that trimming — it exists to show the extreme.

## Cost

One HTML file (~30 KB), zero dependencies besides Google Fonts (with system fallbacks), zero images — bees and sparkles are inline SVG, light is pure CSS gradients, one small inline script. No build, no assets folder, validation over plain `file://`.