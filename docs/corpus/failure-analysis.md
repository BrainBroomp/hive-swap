# Corpus failure analysis (round 1)

Scope: 18 real hive screenshots in `dev/corpus/` (gitignored), current
`src/lib/recognizeCore.ts` (R4 lane landed: `3ce02e4` synth-transfer; no core
edits this round per directive). Runner: `bun scripts/bench-corpus.ts`
(Pillow RGBA fixtures in `/tmp/opencode/corpus-fixtures/`).

## Headline

- **59 visual labels** (48 high-confidence on `15-reddit-wznmgn.png`, 11 med on
  `10-reddit-1x4ho2e.png`); no guess-labels, no positional post-text labels.
- **Labeled top-1: 33/59 = 55.9%**; **ok-precision: 18/24 = 75.0%**.
- Per shot type: only `cropped hive-only` has labels this round (59 cells);
  other shot types have 0 labels because auto-grid drift made cell indices
  unreliable — they are recorded for grid/detector behavior only.
- **Grid source: auto 0 / manual 18 / fallback 0.** Manual grid overrides
  (calibrated by local coordinate descent on downscaled images + visual check)
  are stored in `docs/corpus/labels.json` as `{grid:{...}}`.
- **Patch-only → cells-final flips: 346/830 cells (41.7%)** — dominated by the
  hive-wide EM prior (`LAMBDA_EM=0.06`) shifting all 46 scores, not only
  uncertain cells.

## Per-image grid / detect outcome

`bestAuto` = highest-heuristic `autoDetectGridCore(img, rows)` over rows
10..5; `manual` = grid used for the decision logs. Rows/cx/cy/cw/ch rounded.

| Image | Manual (rows; cx,cy,cw,ch) | Auto best rows; cx,cy,cw,ch | Sanity rows | Auto okFrac | Match? |
|---|---|---|---:|---:|---|
| 01-reddit-1x4wbxj.jpeg | 10; 964,638,190,176 | 9; 634,1074,384,356 | 6/6 | 0.07 | ✗ scale 2× |
| 02-reddit-1x4k9rb.jpeg | 10; 757,549,160,148 | 10; 491,399,284,286 | 4/6 | 0.06 | ✗ scale 1.8× |
| 03-reddit-1x3bhef.png | 10; 1525,331,70,65 | 7; 1472,286,85,75 | 4/6 | 0.03 | ✗ rows+offset |
| 04-reddit-1x3dwz9.png | 10; 495,287,70,65 | 9; 502,244,67,59 | 4/6 | 0.24 | ✗ rows |
| 05-reddit-1x3q3lp.png | 10; 190,82,43,40 | 9; 188,86,45,42 | 5/6 | 0.07 | ✗ rows |
| 06-reddit-1x3ags2.png | 9; 173,74,82,85 | 6; 173,107,110,107 | 5/6 | 0.03 | ✗ rows+scale |
| 07-reddit-1x4hmmt.jpeg | 10; 1870,1262,185,172 | 8; 864,1138,191,180 | 6/6 | 0.05 | ✗ cx 1000px |
| 08-reddit-1x4qa44.jpeg | 10; 351,148,58,54 | 7; 316,165,81,77 | 5/6 | 0.14 | ✗ rows+scale |
| 09-reddit-1x39skt.png | 10; 27,53,48,60 | 7; 49,71,74,71 | 5/6 | 0.14 | ✗ rows+scale |
| 10-reddit-1x4ho2e.png | 10; 44,34,24,30 | 10; 47,38,33,30 | 4/6 | 0.30 | ~ close (cw +9) |
| 11-reddit-1x33pvn.jpeg | 10; 1742,151,61,55 | 7; 1745,140,74,60 | 6/6 | 0.17 | ✗ rows |
| 12-reddit-12ql54d.png | 10; 577,62,67,62 | 10; 585,62,67,62 | 5/6 | 0.06 | ✓ (cx +8) |
| 13-reddit-1pv692p.png | 8; 250,154,55,51 | 5; 170,144,90,95 | 5/6 | 0.20 | ✗ rows+scale |
| 14-reddit-1qbosqq.png | 10; 422,125,42,39 | 9; 433,112,44,44 | 5/6 | 0.07 | ✗ rows |
| 15-reddit-wznmgn.png | 10; 150,156,56,51 | 10; 161,162,51,53 | 4/6 | 0.04 | ~ close (cx +11) |
| 16-reddit-vfreobi8bz5g1.jpeg | 10; 769,665,210,195 | 8; 440,865,432,348 | 6/6 | 0.00 | ✗ perspective |
| 17-reddit-eeu395afxiba1.png | 10; 86,47,60,57 | 8; 75,67,69,67 | 5/6 | 0.00 | ✗ rows+offset |
| 18-embedded-import-review.png | 10; 301,90,36,33 | 10; 299,90,35,33 | 5/6 | 0.52 | ✓ |

**Grid success rate:** 2/18 exact-ish auto detections (12, 18), 2/18 near
(10, 15), 14/18 wrong row count / scale / hive selection. No fallback used
because manual overrides were supplied; without overrides the detector would
have produced wrong grids on 16/18 images.

## Top confusion pairs (expected → predicted, labeled cells)

| Pair | Count |
|---|---:|
| Bubble → none | 3 |
| Baby → Tadpole | 3 |
| Rage → Spicy | 2 |
| Bucko → Honey, Hasty → Honey, Looker → Honey, Tabby → Honey, Bear → Honey | 1 each |
| Windy → Photon, Crimson → Spicy, Precise → Spicy, Music → Tadpole | 1 each |
| Fuzzy → Brave, Bubble → Diamond, Music → Spicy, Music → Baby, Baby → Spicy | 1 each |
| Crimson → Vector, Bear → Spicy, Looker → none, Commander → Spicy | 1 each |

## Failure taxonomy (counts + exemplar cells)

1. **Grid detection / row-count & scale errors — 14/18 images wrong auto grid.**
   Exemplars: `01` (auto cw=384 vs true 190, 2× overshoot on photo-of-screen
   red sticker skin), `02` (cw=284 vs 160), `07` (cx=864 vs 1870, latched onto
   wrong gold region), `16` (perspective board photo, cw=432 vs 210, okFrac 0).
   Cause: gold-CC selection uses aspect ratio + area only; moiré, sticker
   backgrounds, multiple hives and tilted boards produce large spurious CCs.
2. **Residual grid misalignment / half-cell drift — 8 labeled errors.**
   Exemplars: `15:30` (Bubble→none, score 0.16), `15:41` (Bubble→none, 0.08),
   `15:43` (Bubble→none, 0.08), `15:48` (Looker→none, 0.15), `10:12`
   (Looker→Honey, 0.49). Score decomposition shows low RGB/edge/colorCheck
   (e.g. `15:30` beeSim=0.22, boxSim=0.00), i.e. sampling the hex border
   rather than the bee face.
3. **Glyph confusions on aligned cells — 8 labeled errors.**
   - Baby → Tadpole (3): `15:35` (0.56, ok), `15:39` (0.60, ok), `15:44`
     (0.55, ok). Winner beat truth by edge +0.40..+0.58 and RGB +0.28..+0.39;
     colorCheck beeSim≈0.65-0.67. Both glyphs are cyan/blue dot-eyes + smile;
     Tadpole's blue dots dominate the Sobel edge descriptor.
   - Rage → Spicy (2): `15:37` (0.44), `15:42` (0.42). RGB +0.68/+0.72;
     both are red-faced bees on purple boxes, Spicy's large red petals win NCC.
   - Others: `15:0` Windy→Photon (color +0.16), `15:4` Crimson→Spicy,
     `15:46` Crimson→Vector (edge +0.26), `15:49` Commander→Spicy,
     `15:32` Fuzzy→Brave (RGB +0.25).
4. **Hive-wide EM / cluster flips — 346/830 cells (41.7%).**
   Exemplars where EM hurt: `15:13` Precise→Spicy (patch-only Precise, final
   Spicy), `15:36` Music→Spicy, `15:40` Baby→Spicy, `10:25` Tabby→Honey.
   `LAMBDA_EM=0.06` applies `log(pi)` to all 46 bees on every cell, so a
   frequent hive bee (Spicy in 15, Honey in 10) overrides clear visual matches.
5. **Pruning-by-box under skins / bevels — affects 01, 02, 16 (0 ok cells).**
   Gold bevel hexes + brown/purple combo outlines + red sticker background
   shift `box` colour away from template box colours; `PRUNE_TOP_K=24` cheap
   pre-filter (0.5 box / 0.5 innerHist for real templates) can drop the true bee
   before full shift search. `colorCheckForBeeCore` on `15:4` gives
   boxSim=0.35 for a real red bee under this skin.
6. **Beequip occlusion — 01 (black cape covering faces, drum beequips), 16
   (Blessing balloon occluding corner).** `maskedNcc` outlier masking is
   applied only to top-3 rescoring, not to the coarse/fine shift search that
   selects the winner; a cape covering >30% of the face biases RGB/edge NCC.
7. **Mutation digits / level numbers & ☢ radioactive badges — 01, 02, 16.**
   White "18" digits upper-left (~25-30% cell height) and red/green/blue/white
   digit colours (mutation groups in `GAME_MUTATION_COLORS`) add a strong
   common edge component across all cells; orange ☢ badge (right side + green
   glow/particles) is a temporary radioactive status orthogonal to mutation
   and gifted (gold hex border). Neither is masked during classification.
8. **Empty FP/FN — 0 in labeled set** (no labeled empty cells); unlabeled cells
   show `status='empty'` on some downscaled crops (e.g. `06`, `13`), so
   calibrate `EMPTY_EDGE_MAX=0.088` on real JPEG/noisy downscales before
   trusting empty counts.
9. **Synth-bee confusions — 6 labeled errors** involving synth-only bees
   (Bubble→none ×3, Bubble→Diamond, Fuzzy→Brave, Music→Tadpole/Baby/Spicy):
   synthesized templates lack real beequip/digit/skin variance and rely on
   cluster-estimated box colours.

## Proposed fixes (ranked, for blind-oracle round)

1. **[Grid, highest impact]** Replace single-CC aspect selection with a
   multi-hypothesis row-count search (rows 5..10) scored by icon-center
   consistency + hex-border gold correlation; reject CCs with `ch > 0.16·H`
   for rows≥8 and downscale/blur before gold masking to suppress photo moiré.
   Expected: recover 14/18 currently wrong auto grids.
2. **[Grid snap]** Add sub-cell hex-border/box-edge correlation snap after
   coarse grid fit to remove half-cell drift (fixes ~8 labeled errors with
   `status='none'` / low colorCheck).
3. **[EM prior]** Apply `LAMBDA_EM·log(pi)` only to `check` cells (or damp
   `LAMBDA_EM` 0.06 → 0.02) so high-confidence visual matches are not
   overridden by frequent hive bees; target 346 flips → <100.
4. **[Glyph discrimination]** Add real-crop or digit-masked templates for
   Baby/Tadpole and Rage/Spicy; increase inner-face edge weight or mask the
   upper-left digit region during coarse/fine NCC.
5. **[Pruning under skins]** When gold-bevel fraction is high, switch the cheap
   pre-filter to inner-histogram-only (0.2 box / 0.8 innerHist) and raise
   `PRUNE_TOP_K` for skin-shifted cells so true bees survive pruning.
6. **[Beequip occlusion]** Extend outlier masking to the shift-selection pass
   (not only top-3 rescoring) and raise the masked-pixel budget for cape/drum/
   balloon occlusion.
7. **[Digits & ☢]** Mask upper-left 25-30% level-digit area and right-side ☢
   badge + green glow before descriptor computation; keep gifted gold ring and
   mutation digit colour as separate classifiers.
8. **[Empty calibration]** Re-calibrate `EMPTY_EDGE_MAX` on real JPEG
   downscales with labeled empty slots; add explicit empty labels in round 2.

## Honesty notes

- No core edits were made this round (directive). All fixes above are proposals
  for the blind-oracle round.
- User-supplied screenshots (`dev/shot.png`, `dev/corpus/user-hive-*.png`)
  were absent on disk; public Reddit shots with the described features
  (01 red sticker skin + cape/drum/☢/level 18; 16 tilted perspective board
  with Blessing balloon + levels 14/15) stand in as adversarial cases.
- Fandom gallery API succeeded but static CDN returned 403; no Fandom images
  were downloaded. `bsswiki.com` skipped per terms.

## Perspective-board separate log (NOT merged into flat Hive View stats)

Perspective / angled 3D board photos are a distinct regime: the hex grid is
tilted, cell height and width vary across the board, and **bottom-row bees are
foreshortened / tilted away from the camera** rather than front-facing like the
32×32 template crops. A flat `GridParams` (cx, cy, cw, ch) cannot represent
this geometry, so these images are reported separately from flat Hive View
accuracy (which uses only `15` and `10` labels this round).

**`16-reddit-vfreobi8bz5g1.jpeg`** (3024×4032, tilted board photo, username/honey
UI, Blessing balloon occluding corner, levels 14/15):
- Detector on flat-grid approximation (rows=10, cx=769, cy=665, cw=210, ch=195):
  **0/50 `ok`**, 43 `check`, 7 `none`, 0 `empty`, mean score 0.283.
- **Labeled per-row accuracy: N/A** (0 confident visual labels — foreshortened
  faces and tilted hexes prevent reliable visual slot identification; no
  guess-labels).
- Detector status by row (row 10 = top, row 1 = bottom):

| Row | ok | check | none | empty | mean score |
|---:|---:|---:|---:|---:|---:|
| 10 (top) | 0 | 5 | 0 | 0 | 0.296 |
| 9 | 0 | 3 | 2 | 0 | 0.230 |
| 8 | 0 | 2 | 3 | 0 | 0.177 |
| 7 | 0 | 5 | 0 | 0 | 0.316 |
| 6 | 1 | 3 | 1 | 0 | 0.312 |
| 5 | 0 | 5 | 0 | 0 | 0.297 |
| 4 | 0 | 5 | 0 | 0 | 0.291 |
| 3 | 0 | 5 | 0 | 0 | 0.314 |
| 2 | 0 | 5 | 0 | 0 | 0.332 |
| 1 (bottom) | 0 | 4 | 1 | 0 | 0.267 |

- **Top half (rows 6–10): 1/25 ok (4.0%), mean score 0.266; labeled accuracy N/A.**
- **Bottom half (rows 1–5): 0/25 ok (0.0%), mean score 0.300; labeled accuracy N/A.**
  Bottom-row cells (`16:0`–`16:4`) fail differently from the upper rows:
  foreshortened/tilted faces never reach `ok` even though mean RGB/color score
  is comparable to the top half — the front-facing template descriptors cannot
  match a face seen at an oblique angle. Upper-mid rows (`16:35`–`16:44`)
  additionally produce 7 `none` cells from flat-grid drift over the tilted board.
- `01` and `02` are *photos of a flat screen* (moiré / gold bevel / cape
  beequips), not angled 3D boards; they stay in the flat-screen cohort.

### Taxonomy addition

10. **Perspective / foreshortened bottom rows in angled board photos — 1 image
    (`16`), 0/50 `ok`; bottom half 0/25 `ok` vs top half 1/25 `ok`.**
    Exemplar cells: `16:0`–`16:4` (bottom row, tilted away from camera),
    `16:40`–`16:44` (upper-mid flat-grid drift → `none`), `16:45`–`16:49`
    (top row). Distinct from skin/bevel and beequip occlusion: even unoccluded
    bottom-row faces fail because the view angle changes the face silhouette
    and hex aspect ratio.

### Proposed fix (ranked continuation)

9. **[Perspective OOD]** Detect angled board photos (non-uniform hex size /
   converging verticals / projective gold-mask contour) and either fit a
   per-row homography with row-dependent `ch` and foreshortening-aware
   templates, or explicitly reject the image as out-of-distribution with a
   "straight-on Hive View screenshot required" warning. Never fold perspective
   board results into flat Hive View labeled accuracy.

## R5 merged recognizer remeasurement (final)

Five staged core commits (plus this docs remeasurement) landed the merged
subset of the three blind oracles. All guardrails held at every commit and in
the final tree:

| Guardrail | Threshold | Final |
|---|---:|---:|
| Corpus manual-grid labeled top1 | >=33/59 | **33/59 (55.9%)** |
| Corpus ok precision | >=75% | **16/20 (80.0%)** |
| Real-shot auto-detect top1 (39) | >=36/39 | **36/39 (92.3%)** |
| Real-shot hive-wide top1 (39) | >=36/39 | **37/39 (94.9%)** |
| LOO synth→real transfer | >=19/22 | **19/22 (86.4%)** |
| B synth→real transfer | >=8/12 | **8/12 (66.7%)** |
| Per-cell median speed | <=6 ms | **~3.1–4.4 ms/cell** |

Stage summary:

1. **EM prior gating + pruned-score pollution fix**: pruned bees get
   `min(full)-eps`; high-confidence patch-only `ok` cells are frozen and are the
   only cluster anchors; pairwise EM log-prior swing clamped to <=0.06;
   EM-changed winners capped at `check`. Corpus flips 346→296, ok precision
   21/25 (84%) → 16/20 (80%) at top1 33/59. Dominant flip source is
   `maskedRescoreTop3` (404 stage flips), not EM.
2. **Mutation ROI + gifted ring**: upper-left digit-stroke ROI with
   dark-outline stroke detection and `GAME_MUTATION_COLORS` hue mapping
   (corpus mutation>=0.5 dropped ~80%→46/885 = 5.2%; image15 9/50, image10
   4/50, image18 0/50). Gifted ring multi-radius 0.95/1.0/1.05,
   `GIFTED_MIN_CH` 40→28, bimodal split on gold-bevel skins, saturated
   non-gold border suppression. Fewer than 10 confident visual gifted labels
   exist in images 15+18, so gifted probabilities are distribution sanity only
   (max prob 0.349, zero >=0.85 false positives on skin hives).
3. **Descriptor weighting A/B (reverted) + skin-robust pruning**: spatial
   bottom-band weighting (0.3 / 0.5, RGB-only variant) regressed LOO
   19→17/18 and real-shot auto 36→32/35, so it was reverted per guardrail.
   Robust box sampling (trimmed median of edge strips excluding near-white
   digits and gold bevel), skin-adaptive inner-only fallback when
   `maxBox < 0.35`, and cheap-rank-of-label diagnostics shipped
   (inner@24 55/59, union@24 57/59 recall on labeled cells).
4. **Recognition-scored grid hypotheses + shift refinement**:
   `autoDetectGridWithDiagnosticsCore` ranks gold-CC shape hypotheses and
   scale variants by cheap recognition score (mean patch score + 0.5×relative
   margin + row prior), applies icon-centroid least-squares shift refinement to
   the top 2, and falls back to `defaultGrid` on low confidence.
   `bench-corpus.ts --auto` grid match on the 18 manual grids improved from
   4/18 (shape-only baseline) to **6/18**; perspective/cropped shots remain
   the dominant auto-grid failure mode, so manual grid remains the benchmark
   default.
5. **Perspective detect-and-warn + conservative empty**:
   `perspectiveWarnCore` measures icon-centroid row-spacing gradient and
   lattice residual; flagged hives cap `ok`→`check` and surface additive
   `perspectiveFlagged` on each cell (no rectification/homography sampling).
   `PALE_BEE_SCORE_MIN` lowered 0.85→0.55 so flat-fill cells are only
   declared empty when no bee scores >=0.55.

### Explicitly deferred (not implemented)

- Combo-outline prior; harvesting real templates from corpus cells;
  transductive cluster extension beyond patch-ok anchors; widening masked
  rescoring beyond top-3; ML classifier; synth digit/border augmentation.
- Perspective rectification / homography warp: rejected by
  `docs/corpus/perspective-experiment.md` (warped image16 top1 4/23 = 17.4%,
  bottom-half okFrac 4.0%; mild-case 01 also worsened 4/45→0/40 ok).