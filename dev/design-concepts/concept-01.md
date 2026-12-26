# Concept 01 — Living Honeycomb
Palette: deep #160B03 ground, wet amber #FFB31E / #FFCD4D honey, wax cream #FFE9B0, caramel #8A4B0F shadows; red/blue/violet reserved only for bee identity.
Type: Fraunces 900 (display, soft serif warmth) + Outfit body + JetBrains Mono for slot/level numbers; system fallbacks Georgia/system-ui/monospace.
Signature motions: staggered breathing hexes (4.8s scale+brightness, per-cell delay), hanging drips that stretch then fall from the board edge, drifting glow orbs and caustic-light drift.
Signature motions (cont.): swap arrows flow via dash-offset + a travelling dot (SMIL animateMotion), the combo stroke flows along the connected shape, hint A/B hexes pulse in amber/coral.
Signature motions (cont.): hover lifts a hex with a honey sheen sweep across its face; the Export button grows its own drip on a loop.
Interaction: palette chips place bees, tools (place/gifted/mutation/hint/erase) act on hexes, swap steps highlight their pair on the board, combo card hover glows its three bees.
Implementation: Tailwind v4 tokens (--color-honey, --color-wax-*, --color-panel-warm) + keyframes breathe/dripGrow/dripFall/dashFlow/hintPulse in app.css as animate-* utilities; hexes stay CSS clip-path.
Implementation (cont.): Svelte only adds state (selected bee, active tool/step); bee SVG becomes one <BeeGlyph tone> component, drips/orbs are presentational and respect prefers-reduced-motion.
Cost: medium — mostly CSS, no new deps or assets; risk is perf/noise, so cap orbs/drips and keep grain/caustics pointer-events:none and GPU-friendly transforms.
