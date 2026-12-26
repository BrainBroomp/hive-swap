# Concept 02 — “ARCADE CABINET ’26”

*Prototype 02 of 8 for HiveSwap (Bee Swarm Simulator hive planner). Standalone demo:
`02-arcade-crt.html` — open via `file://`, no build step, no external images.*

## The pitch

Your hive planner is a coin-op cabinet from the future that never was. You walk up
to a chunky marquee that screams **HIVESWAP ’26**, slot a coin in, pick your bee
like a fighting-game character, stamp it into the honeycomb, and hammer the big
green **COMPUTE PLAN** button. The CRT screen flickers, the score rolls up, and
your swap plan becomes a stage list — clear stage 1, stage 2, stage 3. Building a
hive stops feeling like spreadsheet admin and starts feeling like chasing a
high score.

Every surface is translated into cabinet hardware, not just recolored:

| HiveSwap surface | Arcade Cabinet ’26 translation |
|---|---|
| App header | Backlit marquee with chasing light bulbs, two bobbing pixel bees, chrome-apricot gradient, red/cyan chromatic-aberration title |
| Current + target hives | Two honeycomb boards (**1P YOUR HIVE** / **2P TARGET HIVE**) inside a curved CRT with scanlines, aperture grille, vignette and a roaming scan bar |
| Swap hints | Plan steps as **STAGE 01…** rows; hovering flashes **A (cyan)** and **B (rose)** hexes on *both* boards, letters blinking |
| Gifted ★ | Star badge strobing white/gold while the hex edge flashes gold ⇄ magenta |
| Plan panel | Stage list with a blinking terminal cursor (“> 3 SWAPS TO CLEAR ■”) |
| Bee palette / tools | **Character-select grid** (12 bees, rarity bar on top, key hints 1–0 − =); selected fighter gets a bouncing “▼ P1” marker and an invert flash; GIFT ★ and ERASE are LED toggle switches |
| Combo card | **“COMBO UNLOCKED” splash** — rotating starburst rays, a pulsing NEW! starburst badge, dotted-leader bonus stats, mini hex-shape preview |
| Score / credits | **1UP SCORE**, **HI-SCORE**, **CREDIT** counters in the HUD; INSERT COIN blinks in attract mode until you coin up |
| COMPLETE / actions | Physical cabinet buttons (see Motion) and a coin slot that flashes when you pay |

## Palette

Dark cabinet, hot accents — dominant color first, sharp accents second.

| Token | Hex | Used for |
|---|---|---|
| Cabinet near-black violet | `#120b22` / `#241743` | Shell, bezel, control deck — the “room” everything glows against |
| CRT screen deep purple | `#1c0f3d → #2b1a52` radial | Screen glass; purple phosphor under the amber bees |
| Marquee honey | `#ffc83d → #ff9d1c`, backlit `#ffe27a` | The one loud surface: title panel. Also gifted/star gold |
| Cream text | `#fff3d6` | Body copy on dark panels |
| Neon cyan | `#25e6ff` | Hint **A**, HUD labels, focus outlines |
| Neon rose | `#ff4d7a` | Hint **B**, “’26” year, Mythic rarity glow |
| Coin-op green / red / yellow | `#3dff7a` / `#ff3b3b` / `#ffc83d` | Big cabinet buttons (PLAN / START / INSERT COIN) |
| Magenta alt | `#ff3df2` | Gifted edge strobe, glitch pixels on Digital |

**Rarity glow** (hex outer rim + palette top bar, straight from the real bee data):
Common `#8d94a6` · Rare `#35b6ff` · Epic `#b46bff` · Legendary `#ffb02e` ·
Mythic `#ff4d6d` · Event `#2ee6c8`. The rim is the rarity color; the hex interior
stays dark so the pixel bee pops like a sprite on a black stage.

## Type

- **Display / chrome: “Press Start 2P”** (Google Fonts, optional) — marquee,
  HUD counters, stage numbers, button legends. Chunky 8-bit capitals are the
  whole voice of the piece; sized 8–12px for labels so nothing grinds to mush.
- **Fallback:** `"Courier New", ui-monospace, monospace` — the file still reads
  correctly offline or if the font CDN is blocked; the layout never depends on
  the webfont loading.
- **Functional micro-copy: system monospace** (ticker, slot numbers, stats,
  honesty notes) at 10–11px. Pixel font for flavor, mono for facts — the reverse
  pairing would hurt readability exactly where the plan must be trusted.

## Motion & interaction (all steps(1)/steps(2) — nothing smooth, everything snaps)

- **CRT flicker:** brightness jitters on a stepped keyframe loop (mostly ±2%,
  one 4% pop) — alive but never strobing. A soft scan bar drifts down the tube
  every ~7.5s.
- **Coin-op button physics:** every button is a 4px-black-bordered block on a
  hard `0 7px 0 #000` shadow. `:active` collapses it — `translateY(6px)` +
  shadow to `0 1px` — so presses compress like real microswitches. Round
  START (red) and INSERT COIN (yellow) buttons sit in raised rings on the deck.
- **Blinking attract mode:** INSERT COIN blinks until a credit is inserted, then
  parks as steady `CREDIT 01`. Marquee bulbs chase in two phases; a scrolling
  ticker runs instructions along the bottom of the screen.
- **Hover = sprite bounce + invert flash:** palette bees hop (`steps(3)`) and
  the cell inverts; board bees hop when you hover their hex. Buttons never do
  the timid “opacity fade” thing.
- **Gifted strobe & hint blink:** gifted hexes strobe gold ⇄ magenta at 2 Hz
  with a star that flips scale/rotate; active A/B hexes pulse cyan/rose with
  blinking letter badges — readable from across the room, mute-friendly.
- **READY! splash + burst:** pressing START or COMPUTE PLAN flashes a giant
  READY! / “3 SWAPS!” over the tube while the screen bursts bright/dark in
  steps, and the score counter rolls up (+500 per swap, +1000 for the combo).
- **Joystick:** decorative ball-top stick that tilts on hover — pure cabinet
  theater, zero fake functionality claimed.
- **Reduced motion:** `prefers-reduced-motion` kills flicker, blink and ticker.

## The demo inside the prototype

It isn’t a picture — it’s a working mini-planner:

- Preloaded puzzle: current hive vs. target hive differ by **3 swaps** (slots
  S03⇄S18 Honey★/Basic★, S07⇄S15 Basic/Rage, S10⇄S17 Honey/Cool).
- Palette select (click or keys `1–0 − =`) → click any **target** hex to place;
  GIFT ★ / ERASE toggles and UNDO are wired. Every edit instantly re-solves.
- The solver emits the minimum swap set (cycle-walk) as the stage list; put a
  bee the hive doesn’t own in the target and you get an honest blinking
  **NO VALID PLAN** with the offending bee named — same honesty contract as the
  real app.
- The combo splash unlocks (`MYTHIC CLUSTER`, small hex-shape preview lights
  per placed bee) once 3+ Mythics sit in the target.

## Cabinet detail (the “insane detail” budget)

- **Bezel screws** on marquee, bezel corners, deck and kickplate — radial
  metal gradient with a slot rotated differently per screw.
- **Speaker grille dots:** CSS radial-dot fields flanking the screen and in
  the kickplate, with inset shadow so they read as punched holes.
- **Pixel bee sprites:** one hand-drawn 16×14 grid rendered to SVG `<rect>`s,
  recolored per bee (body/stripe/accessory) plus per-bee accessory pixels —
  Brave’s band, Rage’s horns, Music’s headphones, Spicy’s flame tuft,
  Precise’s reticle, Vector’s triangle antenna, Digital’s glitch squares.
  Same generator feeds palette, boards and marquee bees. No image files.
- **Side art:** diagonal hazard stripes down both cabinet edges; the whole
  unit floats on a hard drop shadow over a near-black room with a violet
  spotlight.

## Implementation cost — honest version

This prototype is one static HTML file (~50 KB, zero JS dependencies, ~350
lines of vanilla JS for sprites/solver). Porting the *look* into the Svelte app
is cheap-to-moderate, in three tiers:

| Tier | What | Cost |
|---|---|---|
| **Cheap (hours)** | Reskin tokens only: dark violet shell, honey accent, Press Start 2P headings, hard-shadow “coin-op” buttons, rarity rim glow. Keeps every existing component and layout. | Low risk, immediate personality. |
| **Moderate (1–2 days)** | CRT screen treatment (scanlines/vignette/flicker layers that respect reduced-motion), character-select palette cells with sprite bounce + invert-on-hover, A/B hint blink + gifted strobe, stage-list cursor, combo splash. Mostly CSS + small component tweaks; the hex/palette are already componentized. | The “feel” tier — where this concept lives or dies. |
| **Expensive / risky** | Full cabinet framing (marquee, bezel, joystick deck) as app chrome on all viewports; pixel-sprite bee renderer replacing current SVGs (46 bees × accessory maps vs. today’s shared shapes); score/credit HUD theater. | Mobile is the enemy: a 5-wide honeycomb + side rails + character grid at 360px wide needs the deck to collapse, and the cabinet metaphor stops earning its keep. Would likely ship as desktop framing with simplified mobile. |

**Risks to budget for:** Press Start 2P at small sizes hurts legibility (keep
facts in mono, labels ≥8px); blink/flicker density must respect
`prefers-reduced-motion` and photosensitivity (≤2 Hz strobes, no full-screen
flashes on a loop — the burst is press-triggered only); scanline overlays cost
paint on low-end phones (one `repeating-linear-gradient`, fine).

**Verdict:** the highest-delight-per-line concept of the eight. Tier 1+2 gets
~80% of the joy for ~1–2 days; the full cabinet is garnish you can afford only
after the core planner is untouched.