# Perspective-board warp experiment (image 16)

**Question:** `16-reddit-vfreobi8bz5g1.jpeg` is a tilted angled 3D board photo
(flat-grid: 0/50 `ok` in `docs/corpus/failure-analysis.md`). Bottom-row bees are
foreshortened/tilted away from the camera. If we warp the board plane flat via
homography, does recognition recover — specifically in the bottom rows?

**Verdict: REJECT-ONLY (detect-and-warn in R5 commit 5; no rectification
follow-up).** Homography fully rectifies the board geometry — all 50 hexes become
uniform ~280×280 front-facing tiles, including the bottom rows — yet detector
`ok` stays at **2/50 (4.0%)**, bottom half **1/25 (4.0%)**, and labeled top-1 on
23 visually confident top-half cells is only **4/23 (17.4%)** (rows 6–10:
**3/19 = 15.8%**). Both oracle thresholds fail (`bottom okFrac 4.0% < 30%`,
`labeled top1 17.4% << 50%`). The failure is appearance OOD (screen moiré, huge
level digits, gold bevels, sticker skin, cape/drum beequips, balloon occlusion),
not fixable by a plane homography.

## Core hash / provenance

`src/lib/recognizeCore.ts` is being edited concurrently by the R5 fix-32 lane.
Recorded at the final benchmark run:

- `sha256(src/lib/recognizeCore.ts)` = `51a325999d37314e5188704a659b3363703dbf8211517c2c988098f960877b21`
- `sha256(git diff src/lib/recognizeCore.ts)` = `88e09f73ac392aa2ef4acfc7455212d80f665ef26b2040fd2a3753f40239411e`
- Run UTC: `2026-12-27T07:01:14Z`; game templates: 56 (22 real patches across 12 bees + 34 synthesized templates for the remaining 34 bees; `kind!='synthcomp'` filter per `bench-corpus.ts`).

The core hash changed multiple times during this experiment
(`14fcf222` → `e3733250` → `c3e8102d` → `039ec092` → `5a923325` → `651d5709` →
`51a32599` → `4b9a37c6`, diffs likewise). Two back-to-back full runs
(07:01 and 07:03 UTC, different core hashes) reproduce identical `ok` counts
and labeled top-1; means shift by ±0.02 and individual `check`/`none` statuses
by ±3 cells. Across all revisions, `ok` counts on image 16 stayed at 0–2/50
and labeled top-1 at 3–4/23. Read-only on `src/lib/*` and `docs/corpus/labels.json`.

## Method / corner choices

`python3 scripts/bench-perspective.py` (Pillow + stdlib, no numpy) rectifies the
board quad with `Image.transform(PERSPECTIVE)` using 8-coefficient 4-corner
homography (pure-Python Gaussian elimination), saves `/tmp/opencode/perspective/warped.png`,
a first-variant `warped_v1.png`, a grid overlay `warped_grid.png`, and raw RGBA
fixtures in `/tmp/opencode/perspective/fixtures/`. `bun scripts/bench-perspective.ts`
re-runs the Python step and evaluates `autoDetectGridCore` (best heuristic over
rows 10..5 with geometric sanity, mirroring `bench-corpus.ts`) + `recognizeCellsCore`
on each variant; full machine results → `/tmp/opencode/perspective/bench-results.json`.

Source image 3024×4032. Corner estimates from the manual flat grid
(`rows=10, cx=769, cy=665, cw=210, ch=195` in `docs/corpus/labels.json`) plus
100px/200px coordinate overlays of the photo; refined by viewing each warp:

| Variant | Source quad (TL, TR, BR, BL) | Target | Visual result |
|---|---|---|---|
| v1 initial | `(525,580) (2120,580) (1900,3240) (540,3240)` | 1500×2820 | Hexes uniform/front-facing, outermost columns + top/bottom rows clipped |
| **v2 final** | `(420,500) (2220,500) (2020,3320) (420,3320)` | 1500×2820 | All 5 columns × 10 rows inside frame; uniform ~280×280 flat hex lattice |

Derived flat grid on v2 (verified by overlay `warped_grid.png`):
`rows=10, cx=220, cy=180, cw=280, ch=280`. Odd columns sit `ch/2` below even
columns, exactly matching `cellCenter`'s `-ch/2` convention when read from the
top row; all visible hex centers land on predicted centers (4 empty slots at
row 10 cols 2–5).

## Warped screenshot description

`/tmp/opencode/perspective/warped.png` (1500×2820, viewed via read tool): the
board is a flat, front-parallel honeycomb. Hex tiles are uniform ~280×280 with
horizontal top/bottom edges, no trapezoid taper, and no visible oblique
foreshortening. **Bottom rows (rows 1–3) are front-facing and readable**: their
glyphs (cyan dot-face Baby with level "1", green Puppy/Gummy "3!", red/purple
Precise "3 T", green "4") are drawn flat in the board plane, same frontal
orientation and size as top-row glyphs. What obscures them is not foreshortening
but giant white/black level digits, strong screen moiré, gold bevel borders, and
the bottom-left Blessing-balloon / beequip overlap.

## Numbers

Row convention: row 1 = bottom of hive (bottom of image), row 10 = top.
`topHalf` = rows 6–10, `bottomHalf` = rows 1–5. Auto = best `autoDetectGridCore`
candidate; manual = fixed grid (`warped16-manual` uses the derived flat grid).

### Headline

| Variant | rows | grid (cx,cy,cw,ch) | mean | ok/check/none | topHalf mean / okFrac | bottomHalf mean / okFrac | labeled top1 | labeled ok-prec |
|---|---:|---|---:|---|---|---|---|---|
| orig16-auto | 8 | 439.6,865.0,432.3,348.4 | 0.412 | 0/30/10 | 0.449 / 0.000 | 0.389 / 0.000 | N/A | N/A |
| orig16-manual (baseline) | 10 | 769,665,210,195 | 0.433 | 1/35/14 | 0.430 / 0.000 | 0.436 / 0.040 | N/A | N/A |
| warped16-auto | 9 | 187.6,302.4,281.3,296.2 | 0.452 | 1/33/11 | 0.430 / 0.000 | 0.470 / 0.040 | N/A | N/A |
| **warped16-manual** | 10 | **220,180,280,280** | **0.421** | **2/31/17** | **0.458 / 0.040** | **0.384 / 0.040** | **4/23 (17.4%)** | **1/1** |
| warped16-v1-manual (clipped) | 10 | 220,180,280,280 | 0.382 | 0/25/25 | 0.369 / 0.000 | 0.395 / 0.000 | N/A | N/A |

`warped16-manual` labeled split: rows 6–10 (top half) **3/19 = 15.8%**, ok-precision
**1/1** (only 1 of 19 reached `ok`: idx 26 Crimson); rows 1–5 (bottom half, 4 labels
on row 5) **1/4 = 25.0%**, ok-precision **0/0**. Overall **4/23 = 17.4%** top-1,
**1/23 = 4.3%** `ok` coverage. Correct cells: idx 24 Precise, 26 Crimson (`ok`),
36 Bomber, 41 Basic. See `docs/corpus/perspective-labels.json` for the 23 visual
labels (11 high / 12 med confidence, matched against `src/data/templates.json`,
never copied from predictions).

### Per-row (`warped16-manual` vs `orig16-manual`)

| Row | orig mean | orig ok/check/none | warped mean | warped ok/check/none | warped labeled | warped top1 |
|---:|---:|---|---:|---|---:|---:|
| 10 (top) | 0.559 | 0/5/0 | 0.524 | 0/5/0 | 1 | 0 |
| 9 | 0.359 | 0/2/3 | 0.338 | 0/2/3 | 5 | 1 |
| 8 | 0.303 | 0/0/5 | 0.415 | 0/4/1 | 5 | 1 |
| 7 | 0.485 | 0/5/0 | 0.519 | 0/5/0 | 5 | 0 |
| 6 | 0.446 | 0/5/0 | 0.492 | 1/4/0 | 3 | 1 |
| 5 | 0.424 | 0/4/1 | 0.504 | 1/3/1 | 4 | 1 |
| 4 | 0.440 | 0/4/1 | 0.421 | 0/3/2 | 0 | 0 |
| 3 | 0.494 | 1/3/1 | 0.358 | 0/3/2 | 0 | 0 |
| 2 | 0.444 | 0/4/1 | 0.301 | 0/1/4 | 0 | 0 |
| 1 (bottom) | 0.379 | 0/3/2 | 0.335 | 0/1/4 | 0 | 0 |

Bottom-half mean actually *drops* after warp (0.436 → 0.384), and the bottom two
rows have the worst `none` counts (4/5 each). `warped16-auto` (9 rows) slightly
improves bottom-half mean (0.470) but still only 1/25 `ok`; auto grid cannot lock
onto the rectified lattice reliably either.

### Mild case: image 01 (photo-of-screen slight tilt)

Same pipeline on `01-reddit-1x4wbxj.jpeg` (quad `(330,340) (2810,660) (2640,3800) (150,3800)` →
1900×1760): `orig01-auto` 4/45 `ok` (8.9%, bottom half 4/25 = 16.0%) →
`warped01-auto` 0/40 `ok` (0.0%); `orig01-manual` 0/50 → slight-keystone warp
does not improve recognition. Confirms the exit criterion is driven by skin/
digits/beequips/moiré, not tilt alone.

## Decision (oracle rule)

- **Bottom-half `okFrac` after warp: 1/25 = 4.0%** — below the 30% recovery floor,
  and far below 50% of labeled top rows (which themselves only reach 15.8% top-1
  and 4% `okFrac`).
- **Bottom faces visually front-facing: YES** after homography (uniform hexes,
  frontal glyphs), so pure geometric foreshortening was a real but *not dominant*
  cause of failure. Even the front-facing top half fails at 3/19 top-1.
- **Therefore: reject rectification. R5 commit 5 should detect-and-warn**
  ("straight-on Hive View screenshot required" / angled board OOD) and never fold
  perspective board results into flat Hive View accuracy. Row-wise homography
  rectification is not a viable follow-up on its own; any future attempt would
  first need digit/beequip/moiré-invariant templates, not geometry alone.