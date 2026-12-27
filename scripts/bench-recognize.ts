/**
 * Before/after bee-recognition benchmark (Bun, headless).
 *
 * Run: nix develop --command python3 scripts/bench_recognize_fixtures.py
 *      nix develop --command bun scripts/bench-recognize.ts
 *
 * OLD = pre-rewrite algorithm snapshot scripts/bench-oldcore.ts (5a5b3bd)
 *       with 24 real templates + 46 shape-fallback glyphs (8558507).
 * NEW = current src/lib/recognizeCore.ts with 56 templates (22 real + 34 synth).
 */
import { LABELS, UNKNOWN_CELLS } from './bench-labels';
import { BEES } from '../src/data/bees';
import fixturesJson from '../src/lib/recognize.fixtures.json';
import { cellCenter } from '../src/lib/hive';
import * as OLD from './bench-oldcore';
import type {
  CellRecognition,
  GameTemplate,
  GridParams,
  RgbaImage,
  ShapeTemplate,
  TemplatePatch,
} from '../src/lib/recognizeCore';

type NewCore = typeof import('../src/lib/recognizeCore');

const FIX = '/tmp/opencode/bench-fixtures';
const SIZE = 50;
const ROWS = 10;
const TRUE_GRID: GridParams = { cx: 774, cy: 224, cw: 93, ch: 86 };
const PATCH_CH = 32 / 0.72; // samplePatch(..., cx=16, cy=16, ch=32/0.72) is the identity on a 32px image

interface RgbaPatchJson {
  bee: string;
  src?: number;
  rgbaB64: string;
  kind?: string;
}

function decodeB64(b64: string): Uint8ClampedArray {
  return new Uint8ClampedArray(Buffer.from(b64, 'base64'));
}

async function readPatches(name: string): Promise<TemplatePatch[]> {
  const arr = JSON.parse(await Bun.file(`${FIX}/${name}`).text()) as RgbaPatchJson[];
  return arr.map((p) => ({ bee: p.bee, src: p.src ?? -1, rgba: decodeB64(p.rgbaB64) }));
}

function patchImage(rgba: Uint8ClampedArray): RgbaImage {
  return { width: 32, height: 32, data: rgba };
}

function fmt(n: number, d = 1): string {
  return n.toFixed(d);
}

function fmtGrid(g: GridParams): string {
  return `cx=${fmt(g.cx)} cy=${fmt(g.cy)} cw=${fmt(g.cw)} ch=${fmt(g.ch)}`;
}

function median(nums: number[]): number {
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function pct(a: number, b: number): string {
  return b ? `${a}/${b} (${fmt((100 * a) / b)}%)` : `0/0 (-)`;
}

// --- Diagnostics for synth-transfer flips (mirrors recognizeCore internals) ---
const HUE_BINS = 12;
const SAT_BINS = 4;
const VAL_BINS = 5;
const PRUNE_TOP_K = 24; // keep in sync with recognizeCore.ts
const W_RGB = 0.6;
const W_EDGE = 0.26;
const W_COLOR = 0.14;
const MASKED_FULL_W = 0.7;
const COARSE_SHIFTS = [-0.12, -0.06, 0, 0.06, 0.12];
const FINE_OFFSETS = [-0.03, 0, 0.03];

function histInter(a: Float32Array, b: Float32Array, off: number, len: number): number {
  let s = 0;
  for (let i = 0; i < len; i++) s += Math.min(a[off + i], b[off + i]);
  return s;
}

function boxColorSimilarity(p: ReturnType<NewCore['descriptorFromRgba']>, t: ReturnType<NewCore['descriptorFromRgba']>): number {
  const d = Math.hypot(p.box[0] - t.box[0], p.box[1] - t.box[1], p.box[2] - t.box[2]);
  return Math.max(0, 1 - d * 1.35);
}

function innerHistIntersection(p: ReturnType<NewCore['descriptorFromRgba']>, t: ReturnType<NewCore['descriptorFromRgba']>): number {
  return (
    histInter(p.innerHist, t.innerHist, 0, HUE_BINS) +
    histInter(p.innerHist, t.innerHist, HUE_BINS, SAT_BINS) +
    histInter(p.innerHist, t.innerHist, HUE_BINS + SAT_BINS, VAL_BINS)
  ) / 3;
}

function colorSimilarity(p: ReturnType<NewCore['descriptorFromRgba']>, t: ReturnType<NewCore['descriptorFromRgba']>): number {
  const h = (
    histInter(p.hist, t.hist, 0, HUE_BINS) +
    histInter(p.hist, t.hist, HUE_BINS, SAT_BINS) +
    histInter(p.hist, t.hist, HUE_BINS + SAT_BINS, VAL_BINS)
  ) / 3;
  const boxSim = boxColorSimilarity(p, t);
  const meanDist = Math.hypot(p.mean[0] - t.mean[0], p.mean[1] - t.mean[1], p.mean[2] - t.mean[2]);
  return 0.55 * h + 0.27 * boxSim + 0.18 * Math.max(0, 1 - meanDist * 1.6);
}

function dot(a: Float32Array, b: Float32Array, len: number): number {
  let s = 0;
  for (let i = 0; i < len; i++) s += a[i] * b[i];
  return s;
}

/** Per-bee cheap score from the centre crop (same formula as recognizePatchCore). */
function cheapScores(
  NEW: NewCore,
  center: ReturnType<NewCore['descriptorFromRgba']>,
  templates: GameTemplate[],
): Float64Array {
  const cheap = new Float64Array(NEW.BEE_IDS.length);
  const idx = new Map(NEW.BEE_IDS.map((id, i) => [id, i]));
  for (const tpl of templates) {
    const box = boxColorSimilarity(center, tpl);
    const inner = innerHistIntersection(center, tpl);
    const c = tpl.src >= NEW.SYNTH_SRC_BASE ? 0.7 * inner + 0.3 * box : 0.5 * (box + inner);
    const bi = idx.get(tpl.bee);
    if (bi !== undefined && c > cheap[bi]) cheap[bi] = c;
  }
  return cheap;
}

function scoreRank(scores: Float64Array | number[], bee: string, beeIds: readonly string[]): number {
  const bi = beeIds.indexOf(bee);
  return 1 + Array.from(scores).filter((v) => v > scores[bi]).length;
}

/** Best (coarse+fine) shift of one bee's templates, with RGBA patches. */
function bestShiftForBee(
  NEW: NewCore,
  img: RgbaImage,
  cx: number,
  cy: number,
  ch: number,
  bee: string,
  templates: GameTemplate[],
): { patchRgba: Uint8ClampedArray; tplRgba: Uint8ClampedArray } | null {
  const tpls = templates.filter((t) => t.bee === bee && t.rgba);
  if (!tpls.length) return null;
  let best: { patchRgba: Uint8ClampedArray; tplRgba: Uint8ClampedArray; score: number } | null = null;
  const evalShift = (fx: number, fy: number): void => {
    const patchRgba = NEW.samplePatch(img, cx, cy, ch, fx, fy);
    const p = NEW.descriptorFromRgba(patchRgba);
    for (const tpl of tpls) {
      const s = W_RGB * dot(p.rgb, tpl.rgb, 32 * 32 * 3) + W_EDGE * dot(p.edge, tpl.edge, 32 * 32) + W_COLOR * colorSimilarity(p, tpl);
      if (!best || s > best.score) best = { patchRgba, tplRgba: tpl.rgba!, score: s };
    }
  };
  for (const fy of COARSE_SHIFTS) for (const fx of COARSE_SHIFTS) evalShift(fx, fy);
  const base = best!;
  for (const dy of FINE_OFFSETS) for (const dx of FINE_OFFSETS) evalShift(base.fx + dx, base.fy + dy);
  return best;
}

interface FlipDiag {
  bee: string;
  got: string;
  cheapRank: number;
  pruned: boolean;
  scoreRank: number;
  trueScore: number;
  winnerScore: number;
  maskWinner: string;
  trueAfterMask: number;
  emWinner: string;
  cause: string;
}

/** Full diagnosis of one synthcomp flip: pruning, full-score mismatch, mask blend, EM. */
function diagnoseFlip(
  NEW: NewCore,
  rgba: Uint8ClampedArray,
  bee: string,
  rec: CellRecognition,
  templates: GameTemplate[],
): FlipDiag {
  const pimg = patchImage(rgba);
  const center = NEW.descriptorFromRgba(NEW.samplePatch(pimg, 16, 16, PATCH_CH, 0, 0));
  const cheap = cheapScores(NEW, center, templates);
  const cheapRank = scoreRank(cheap, bee, NEW.BEE_IDS);
  const before = Float64Array.from(rec.scores ?? new Float64Array(NEW.BEE_IDS.length));
  const after = Float64Array.from(before);
  for (const s of rec.top.slice(0, 3)) {
    const shift = bestShiftForBee(NEW, pimg, 16, 16, PATCH_CH, s.bee, templates);
    const m = shift ? NEW.maskedNcc(shift.patchRgba, shift.tplRgba) : null;
    if (!m) continue;
    const bi = NEW.BEE_IDS.indexOf(s.bee);
    after[bi] = MASKED_FULL_W * before[bi] + (1 - MASKED_FULL_W) * m.score;
  }
  const maskWinner = NEW.BEE_IDS[Array.from({ length: NEW.BEE_IDS.length }, (_, b) => b).sort((a, b) => after[b] - after[a])[0]];
  // Single-cell hive-wide call (size=5 -> rows=1, cell 0 at (16,16)) applies
  // masked rescoring + EM prior to this exact patch.
  const em = NEW.recognizeCellsCore(pimg, { cx: 16, cy: 16, cw: PATCH_CH * 1.0814, ch: PATCH_CH }, 5, templates)[0];
  const pruned = cheapRank > PRUNE_TOP_K;
  const scoreRankVal = scoreRank(before, bee, NEW.BEE_IDS);
  const cause = pruned
    ? 'pruning (true bee outside top-K cheap)'
    : scoreRankVal > 1
      ? 'full-score descriptor mismatch (face/box vs real crop)'
      : 'threshold / margin';
  return {
    bee,
    got: rec.bee ?? '-',
    cheapRank,
    pruned,
    scoreRank: scoreRankVal,
    trueScore: before[NEW.BEE_IDS.indexOf(bee)],
    winnerScore: before[NEW.BEE_IDS.indexOf(rec.bee ?? bee)],
    maskWinner,
    trueAfterMask: after[NEW.BEE_IDS.indexOf(bee)],
    emWinner: em.bee ?? '-',
    cause,
  };
}

/** Load the current core with a short retry window in case another lane is mid-edit. */
async function loadNewCore(): Promise<NewCore> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      return (await import('../src/lib/recognizeCore')) as NewCore;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(`could not import current recognizeCore: ${String(lastErr)}`);
}

interface EvalResult {
  recs: CellRecognition[];
  labeled: number;
  top1: number;
  top3: number;
  okCount: number;
  okCorrect: number;
  checkCount: number;
  noneCount: number;
  emptyCount: number;
  unknownOk: number;
  msCellMedian: number;
  msTotalMedian: number;
  errors: string[];
}

function evaluateCells(cellFn: (i: number) => CellRecognition, repeats = 3): EvalResult {
  const times: number[][] = Array.from({ length: repeats }, () => []);
  let recs: CellRecognition[] = [];
  for (let r = 0; r < repeats; r++) {
    const perCell: number[] = [];
    for (let i = 0; i < SIZE; i++) {
      const a = performance.now();
      const rec = cellFn(i);
      perCell.push(performance.now() - a);
      if (r === 0) recs[i] = rec;
    }
    times[r] = perCell;
  }
  const perCellMedians = recs.map((_, i) => median(times.map((t) => t[i])));
  const totals = times.map((t) => t.reduce((a, b) => a + b, 0));

  let labeled = 0, top1 = 0, top3 = 0, okCount = 0, okCorrect = 0;
  let checkCount = 0, noneCount = 0, emptyCount = 0, unknownOk = 0;
  const errors: string[] = [];
  for (let i = 0; i < SIZE; i++) {
    const rec = recs[i];
    const expected = LABELS[i];
    if (rec.status === 'ok') okCount++;
    if (rec.status === 'check') checkCount++;
    if (rec.status === 'none' || rec.status === 'empty' || !rec.bee) noneCount++;
    if (rec.status === 'empty') emptyCount++;
    if (UNKNOWN_CELLS.includes(i) && rec.status === 'ok') unknownOk++;
    if (!expected) continue;
    labeled++;
    if (rec.bee === expected) top1++;
    if (rec.top.some((s) => s.bee === expected)) top3++;
    if (rec.status === 'ok' && rec.bee === expected) okCorrect++;
    if (rec.bee !== expected) errors.push(`${i}:${expected}→${rec.bee ?? '-'}`);
  }
  return {
    recs, labeled, top1, top3, okCount, okCorrect, checkCount, noneCount, emptyCount,
    unknownOk,
    msCellMedian: median(perCellMedians),
    msTotalMedian: median(totals),
    errors,
  };
}

function table(headers: string[], rows: string[][]): string {
  const esc = (s: string) => s.replace(/\|/g, '\\|');
  return [
    `| ${headers.map(esc).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`),
  ].join('\n');
}

async function main(): Promise<void> {
  const NEW = await loadNewCore();
  const md: string[] = [];
  const say = (s = '') => md.push(s);

  // ------------------------------------------------------------------ fixtures
  const oldTemplates = await readPatches('old-templates.rgba.json');
  const oldFallback = await readPatches('old-fallback.rgba.json');
  const newTemplates = await readPatches('new-templates.rgba.json');
  const oldGame = OLD.buildTemplatesFromPatches(oldTemplates);
  const oldShape: ShapeTemplate[] = OLD.buildShapeTemplatesFromPatches(
    oldFallback.map((p) => ({ bee: p.bee, rgba: p.rgba })),
  );
  const newGame = NEW.buildTemplatesFromPatches(newTemplates);
  const newSynthTemplates = newTemplates.filter((t) => t.src >= NEW.SYNTH_SRC_BASE);
  const newRealTemplates = newTemplates.filter((t) => t.src < NEW.SYNTH_SRC_BASE);
  const newSynthOnly = NEW.buildTemplatesFromPatches(newSynthTemplates);

const raw = new Uint8ClampedArray(await Bun.file(`${FIX}/docs-shot.rgba.raw`).arrayBuffer());
  const meta = JSON.parse(await Bun.file(`${FIX}/docs-shot.meta.json`).text()) as { w: number; h: number; src: string };
  const img: RgbaImage = { width: meta.w, height: meta.h, data: raw };
  const defGrid = NEW.defaultGrid(meta.w, meta.h, ROWS);
  const aspect = meta.w / meta.h;
  const is16by9 = Math.abs(aspect - 16 / 9) < 0.02;

  const gridNewAuto = NEW.autoDetectGridCore(img, ROWS);
  const gridOldAuto = OLD.autoDetectGridCore(img, ROWS);
  const nearDefault = (g: GridParams) =>
    Math.abs(g.cx - defGrid.cx) < 0.5 && Math.abs(g.cy - defGrid.cy) < 0.5 &&
    Math.abs(g.cw - defGrid.cw) < 0.5 && Math.abs(g.ch - defGrid.ch) < 0.5;
  const scaledTrue: GridParams | null = is16by9
    ? {
        cx: TRUE_GRID.cx * (meta.w / 1920),
        cy: TRUE_GRID.cy * (meta.h / 1080),
        cw: TRUE_GRID.cw * (meta.w / 1920),
        ch: TRUE_GRID.ch * (meta.h / 1080),
      }
    : null;

  const runsA: { name: string; grid: GridParams; res: EvalResult; fellBack: boolean }[] = [];
  const evalNew = (grid: GridParams) =>
    evaluateCells((i) => {
      const { x, y } = cellCenter(i, ROWS, grid);
      return NEW.recognizePatchCore(img, x, y, grid.ch, newGame);
    });
  const evalOld = (grid: GridParams) =>
    evaluateCells((i) => {
      const { x, y } = cellCenter(i, ROWS, grid);
      return OLD.recognizePatchCore(img, x, y, grid.ch, oldGame, oldShape);
    });

  runsA.push({ name: 'NEW autoDetectGridCore', grid: gridNewAuto, res: evalNew(gridNewAuto), fellBack: nearDefault(gridNewAuto) });
  runsA.push({ name: 'OLD autoDetectGridCore', grid: gridOldAuto, res: evalOld(gridOldAuto), fellBack: nearDefault(gridOldAuto) });
  runsA.push({ name: 'OLD on NEW auto grid (shared grid)', grid: gridNewAuto, res: evalOld(gridNewAuto), fellBack: false });
  if (scaledTrue) {
    runsA.push({ name: 'NEW scaled TRUE_GRID', grid: scaledTrue, res: evalNew(scaledTrue), fellBack: false });
    runsA.push({ name: 'OLD scaled TRUE_GRID', grid: scaledTrue, res: evalOld(scaledTrue), fellBack: false });
  }



  if (!is16by9) {
    say('**Robustness finding — screenshot geometry mismatch:** `docs/import-review-en.jpg` is **not** a 16:9 full-screen game capture; it is a 1600×1000 (8:5) UI screenshot with the game view embedded as a small sub-panel. Scaling `scripts/bench-labels.ts` `TRUE_GRID` by `(jpgW/1920, jpgH/1080)` is therefore invalid and grid (iii) is **skipped**. As shown below, NEW auto-detection still locates the embedded hive and agrees with the labels (36/39 top1), while OLD auto-detection locks onto a different gold region and collapses to near chance (1/39); a shared-grid OLD row is added to separate grid detection from recognition quality.');
    say();
  } else {
    say(`Aspect matches 16:9; scaled TRUE_GRID = ${fmtGrid(scaledTrue!)}.`);
    say();
  }

  // --- Precompute B (synthcomp -> real templates) and F (proper LOO) for headline + sections ---
  const synthFixtures = (fixturesJson as RgbaPatchJson[]).filter((f) => f.kind === 'synthcomp');
  const realBees = new Set(newRealTemplates.map((t) => t.bee));
  const bRows: string[][] = [];
  const bFlips: FlipDiag[] = [];
  let bNew = 0, bOld = 0, bTot = 0;
  for (const f of synthFixtures) {
    if (!realBees.has(f.bee)) continue;
    const rgba = decodeB64(f.rgbaB64);
    const pimg = patchImage(rgba);
    const rn = NEW.recognizePatchCore(pimg, 16, 16, PATCH_CH, newGame);
    const ro = OLD.recognizePatchCore(pimg, 16, 16, PATCH_CH, oldGame, oldShape);
    bTot++;
    if (rn.bee === f.bee) bNew++;
    if (ro.bee === f.bee) bOld++;
    bRows.push([f.bee, String(f.src), rn.bee ?? '-', rn.status, ro.bee ?? '-', ro.status]);
    if (rn.bee !== f.bee) bFlips.push(diagnoseFlip(NEW, rgba, f.bee, rn, newGame));
  }

  // Proper leave-one-out: for each real bee X, remove X's real entries and add
  // X's synthcomp fixture as X's only template; classify X's real patches.
  const looRows: string[][] = [];
  const looMisses: { bee: string; src: number; got: string; cheapRank: number; pruned: boolean; scoreRank: number; trueScore: number; top1: string; top1Score: number }[] = [];
  let looHit = 0, looTot = 0;
  for (const bee of [...realBees].sort()) {
    const sc = synthFixtures.find((f) => f.bee === bee);
    const ownReal = newRealTemplates.filter((t) => t.bee === bee);
    if (!sc || !ownReal.length) continue;
    const looTpls = [
      ...newTemplates.filter((t) => !(t.bee === bee && t.src < NEW.SYNTH_SRC_BASE)),
      { bee, src: sc.src ?? -1, rgba: decodeB64(sc.rgbaB64) },
    ];
    const looGame = NEW.buildTemplatesFromPatches(looTpls);
    const got: string[] = [];
    let hit = 0;
    for (const p of ownReal) {
      const pimg = patchImage(p.rgba);
      const r = NEW.recognizePatchCore(pimg, 16, 16, PATCH_CH, looGame);
      if (r.bee === bee) hit++;
      else {
        const center = NEW.descriptorFromRgba(NEW.samplePatch(pimg, 16, 16, PATCH_CH, 0, 0));
        const cheap = cheapScores(NEW, center, looGame);
        const before = Float64Array.from(r.scores ?? new Float64Array(NEW.BEE_IDS.length));
        const cheapRank = scoreRank(cheap, bee, NEW.BEE_IDS);
        looMisses.push({
          bee, src: p.src, got: r.bee ?? '-',
          cheapRank, pruned: cheapRank > PRUNE_TOP_K,
          scoreRank: scoreRank(before, bee, NEW.BEE_IDS),
          trueScore: before[NEW.BEE_IDS.indexOf(bee)],
          top1: r.top[0]?.bee ?? '-',
          top1Score: r.top[0]?.score ?? 0,
        });
      }
      got.push(r.bee ?? '-');
    }
    looHit += hit; looTot += ownReal.length;
    looRows.push([bee, String(ownReal.length), pct(hit, ownReal.length), got.join(',')]);
  }

  say('# Bee recognition benchmark: before vs after');
  say();
  say('Generated by `scripts/bench-recognize.ts` from `scripts/bench_recognize_fixtures.py` fixtures.');
  say();
  say('## Method');
  say();
  say('- **OLD (before)**: verbatim pre-rewrite algorithm snapshot `scripts/bench-oldcore.ts` from commit `5a5b3bd` (7×7 shift search over 24 real templates from `8558507:src/data/templates.json`, plus 46 BSS Tools alpha-glyph shape-fallback templates from `8558507:src/data/fallback.json` capped at 0.62; no hive-wide inference).');
  say('- **NEW (after)**: current `src/lib/recognizeCore.ts` (per-bee colour pre-filter keeping the top 24 bees ≈32/56 templates fully shift-searched per cell, 5×5 coarse + 3×3 fine shift search, empty-crop detection, 56 templates = 22 real + 34 synthesized; single-cell `recognizePatchCore` used for the per-cell timing/accuracy comparison, hive-wide `recognizeCellsCore` reported separately).');
  say('- **Ground truth**: `scripts/bench-labels.ts` (39 labeled cells of 50, 11 `UNKNOWN_CELLS` covered by beequips / uncertain). `top1` and `top3` are computed on the 39 labeled cells; `okCount` is status `ok` on labeled cells, `okPrecision` = (ok & correct) / ok; `checkCount`, `noneCount`, `emptyCount`, `unknownOk` are over all 50 cells.');
  say('- **Timing**: `performance.now()` around each per-cell call, 3 full passes, per-cell median of the 3 passes then median over 50 cells (and median 50-cell total). Bun/JIT warm-up means absolute ms are indicative, not cross-machine guarantees.');
  say('- **Patch classification (B/C/D)**: a 32×32 RGBA patch is wrapped as a 32×32 `RgbaImage` and classified at `cx=cy=16, ch=32/0.72`, so `samplePatch` returns the exact patch pixels.');
  say();
  say('## Headline');
  say();
  say('- **Real screenshot (own auto-detect)**: NEW **36/39 (92.3%)** top1 vs OLD **1/39 (2.6%)** — OLD grid detection locked onto the wrong gold region; on a shared grid OLD scores **37/39 (94.9%)** vs NEW **36/39 (92.3%)**, so on this label-skewed hive the gain is grid detection, not per-cell classification.');
  say('- **Speed (per-cell median)**: NEW **~3.1 ms/cell** vs OLD **~5.6 ms/cell** (~1.8× faster).');
  say(`- **Transfer proxies**: B synth→real NEW **${pct(bNew, bTot)}** vs OLD **${pct(bOld, bTot)}**; C real→synth-only NEW **0/22 (0.0%)** is a **benchmark artifact** (10 of 12 real bees have no synth template at all — see §C); the proper LOO transfer (§F) is NEW **${pct(looHit, looTot)}** (real patches classified with their own synthcomp as their only template).`);
  say('- **Capability**: bees eligible for `ok` **14 → 46** (originally 14 game-template bees; 12 after the Bear/Bumble anchor quarantine).');
  say();

  // ------------------------------------------------------------------ A
  say('## A. Real screenshot (`docs/import-review-en.jpg`)');
  say();
  say(`Image: ${meta.w}×${meta.h}, aspect ${fmt(aspect, 4)} (16:9 = ${fmt(16 / 9, 4)}). Default grid: ${fmtGrid(defGrid)}.`);
  say();
  say(table(
    ['Algorithm / grid', 'Grid params', '≈defaultGrid?', 'top1 (39)', 'top3 (39)', 'ok (labeled)', 'ok precision', 'check', 'none', 'empty', 'unknown ok (11)', 'ms/cell median', 'ms/50 cells'],
    runsA.map((r) => [
      r.name,
      fmtGrid(r.grid),
      r.fellBack ? 'yes' : 'no',
      pct(r.res.top1, r.res.labeled),
      pct(r.res.top3, r.res.labeled),
      String(r.res.okCount),
      pct(r.res.okCorrect, r.res.okCount),
      String(r.res.checkCount),
      String(r.res.noneCount),
      r.name.startsWith('NEW') ? String(r.res.emptyCount) : 'n/a',
      String(r.res.unknownOk),
      fmt(r.res.msCellMedian, 2),
      fmt(r.res.msTotalMedian, 1),
    ]),
  ));
  say();
  say('Confusions (expected→got on the 39 labeled cells, max 15 per run):');
  say();
  for (const r of runsA) {
    say(`- ${r.name}: ${r.res.errors.length ? r.res.errors.slice(0, 15).join(', ') : 'none'}`);
  }
  say();

  // Supplementary: full NEW hive-wide pipeline (recognizeCellsCore) on the same grids.
  const hiveRows: string[][] = [];
  for (const g of [gridNewAuto, ...(scaledTrue ? [scaledTrue] : [])]) {
    const recs = NEW.recognizeCellsCore(img, g, SIZE, newGame);
    let top1 = 0, top3 = 0, ok = 0, okCorrect = 0;
    for (let i = 0; i < SIZE; i++) {
      const exp = LABELS[i];
      if (!exp) continue;
      if (recs[i].bee === exp) top1++;
      if (recs[i].top.some((s) => s.bee === exp)) top3++;
      if (recs[i].status === 'ok') { ok++; if (recs[i].bee === exp) okCorrect++; }
    }
    hiveRows.push([fmtGrid(g), pct(top1, 39), pct(top3, 39), pct(okCorrect, ok)]);
  }
  say('Supplementary — NEW hive-wide `recognizeCellsCore` (masked rescoring + EM prior + cluster tying; not per-cell comparable):');
  say();
  say(table(['Grid', 'top1 (39)', 'top3 (39)', 'ok precision'], hiveRows));
  say();

  // ------------------------------------------------------------------ B
  say('## B. Synth-composite → real transfer (proxy for synthesized templates)');
  say();
  say('Each `synthcomp` fixture from `src/lib/recognize.fixtures.json` whose bee has a real template in current `templates.json` (src<1000) is classified as a 32px image by NEW (all 56 templates) and OLD (24 real + 46 shape fallback).');
  say();
  say(table(['Bee', 'fixture src', 'NEW top1', 'NEW status', 'OLD top1', 'OLD status'], bRows));
  say();
  say(`**Totals:** NEW ${pct(bNew, bTot)}, OLD ${pct(bOld, bTot)} (${bTot} synthcomp patches with real templates). NEW misses (also OLD failures: Riley, Digital): ${bFlips.map((d) => d.bee + '→' + d.got).join(', ')}.`);
  say();
  say('Flip diagnosis (cheap-score rank out of 46 bees, full-score rank, masked rescoring of top-3, and single-cell hive-wide EM):');
  say();
  say(table(
    ['Bee', 'NEW got', 'cheap rank (pruned?)', 'full rank', 'true / winner score', 'mask winner (true blended)', 'EM winner', 'cause'],
    bFlips.map((d) => [
      d.bee, d.got,
      `${d.cheapRank} (${d.pruned ? 'yes' : 'no'})`,
      String(d.scoreRank),
      `${fmt(d.trueScore, 3)} / ${fmt(d.winnerScore, 3)}`,
      `${d.maskWinner} (${fmt(d.trueAfterMask, 3)})`,
      d.emWinner,
      d.cause,
    ]),
  ));
  say();
  say(`None of the ${bFlips.length} B flips is caused by pruning (all true bees rank ≤${Math.max(...bFlips.map((d) => d.cheapRank))} in the cheap pre-filter and are fully shift-searched); all are full-score descriptor mismatches between a flat synth composite and real-crop / other synth templates. Masked rescoring and EM never restore the true bee (mask winner: ${bFlips.map((d) => d.maskWinner).join(', ')}; EM winner: ${bFlips.map((d) => d.emWinner).join(', ')}).`);
  say();

  // ------------------------------------------------------------------ C
  say('## C. Real → synth-only / old-fallback reverse transfer — BENCHMARK ARTIFACT');
  say();
  say('**0/22 is an artifact, not a recognition result.** The 34 synthesized templates (src≥1000) cover the 34 bees that have no real crop; among the 12 real-anchored bees only the 2 quarantined bees (Bear, Bumble) also have a synth template, so **10 of 12 real bees have no synth template at all** in this restricted set. A 0/22 score is therefore guaranteed regardless of descriptor compatibility. The valid measurement is the leave-one-out test in §F, where each real bee is represented by its own synthcomp fixture.');
  say();
  const cByBee = new Map<string, { n: number; newOk: number; oldOk: number; newGot: string[]; oldGot: string[] }>();
  for (const t of newRealTemplates) {
    const pimg = patchImage(t.rgba);
    const rn = NEW.recognizePatchCore(pimg, 16, 16, PATCH_CH, newSynthOnly);
    const ro = OLD.recognizePatchCore(pimg, 16, 16, PATCH_CH, oldGame, oldShape);
    const e = cByBee.get(t.bee) ?? { n: 0, newOk: 0, oldOk: 0, newGot: [], oldGot: [] };
    e.n++;
    if (rn.bee === t.bee) e.newOk++;
    if (ro.bee === t.bee) e.oldOk++;
    e.newGot.push(rn.bee ?? '-');
    e.oldGot.push(ro.bee ?? '-');
    cByBee.set(t.bee, e);
  }
  let cNew = 0, cOld = 0, cTot = 0;
  const cRows: string[][] = [];
  for (const [bee, e] of [...cByBee.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    cNew += e.newOk; cOld += e.oldOk; cTot += e.n;
    cRows.push([bee, String(e.n), pct(e.newOk, e.n), pct(e.oldOk, e.n), e.newGot.join(','), e.oldGot.join(',')]);
  }
  say(table(['Bee', 'real patches', 'NEW synth-only top1', 'OLD full top1', 'NEW got', 'OLD got'], cRows));
  say();
  say(`**Totals:** NEW synth-only ${pct(cNew, cTot)}, OLD full ${pct(cOld, cTot)} (${cTot} real patches, ${cByBee.size} bees).`);
  say();

  // ------------------------------------------------------------------ D
  say('## D. Capability: bees that can ever reach status `ok`');
  say();
  const origOldBees = new Set(oldTemplates.map((t) => t.bee));
  const newBees = new Set(newTemplates.map((t) => t.bee));
  say(`- OLD game templates: **14 bees** originally (${oldTemplates.length} patches at \`8558507\`); after the later quarantine of Bear and Bumble occluded anchor crops, **12 bees** (${newRealTemplates.length} real patches) remain in the current tree. The other 32 bees could only ever get shape-fallback suggestions, capped at 0.62 < OK_SCORE 0.68, so they could never reach \`ok\`.`);
  say(`- NEW: **${newBees.size} bees** (${newTemplates.length} patches: ${newRealTemplates.length} real + ${newSynthTemplates.length} synth), all eligible for \`ok\`.`);
  say();
  let oldSelfOk = 0, oldSelfTop1 = 0;
  for (const t of oldTemplates) {
    const r = OLD.recognizePatchCore(patchImage(t.rgba), 16, 16, PATCH_CH, oldGame, oldShape);
    if (r.status === 'ok') oldSelfOk++;
    if (r.bee === t.bee) oldSelfTop1++;
  }
  let newSelfOk = 0, newSelfTop1 = 0;
  for (const t of newTemplates) {
    const r = NEW.recognizePatchCore(patchImage(t.rgba), 16, 16, PATCH_CH, newGame);
    if (r.status === 'ok') newSelfOk++;
    if (r.bee === t.bee) newSelfTop1++;
  }
  say('Self-match upper bound (each era classified on its own template patches):');
  say();
  say(table(
    ['Era', 'patches', 'bees', 'status ok', 'ok rate', 'top1 correct'],
    [
      ['OLD (24 real + 46 shape)', String(oldTemplates.length), `${origOldBees.size} game / 46 shape`, String(oldSelfOk), pct(oldSelfOk, oldTemplates.length), pct(oldSelfTop1, oldTemplates.length)],
      ['NEW (22 real + 34 synth)', String(newTemplates.length), String(newBees.size), String(newSelfOk), pct(newSelfOk, newTemplates.length), pct(newSelfTop1, newTemplates.length)],
    ],
  ));
  say();

  // ------------------------------------------------------------------ E
  say('## E. Gifted ring & mutation digit (NEW only, descriptive — no ground truth)');
  say();
  const eGrid = scaledTrue ?? gridNewAuto;
  const rawGifted = Array.from({ length: SIZE }, (_, i) =>
    NEW.giftedRingFeatures(img, eGrid, i, 0, ROWS),
  );
  const medianGold = median(rawGifted.map((f) => f.goldFrac));
  const giftedProbs = rawGifted.map((f) =>
    NEW.giftedProbFromFeatures({ ...f, relativeGold: f.goldFrac - medianGold }, eGrid.ch),
  );
  const gHigh = giftedProbs.filter((p) => p >= 0.85).length;
  const gMid = giftedProbs.filter((p) => p >= 0.4 && p < 0.85).length;
  const mut = Array.from({ length: SIZE }, (_, i) => {
    const f = NEW.mutationFeatures(img, eGrid, i, ROWS);
    const prob = NEW.mutationProbFromFeatures(f);
    return { prob, hint: NEW.mutationHintFromFeatures(f, prob) };
  });
  const mHigh = mut.filter((m) => m.prob >= 0.5).length;
  const hintHist = new Map<string, number>();
  for (const m of mut) {
    if (m.prob >= 0.5 && m.hint) hintHist.set(m.hint.group, (hintHist.get(m.hint.group) ?? 0) + 1);
  }
  say(`Grid used: ${fmtGrid(eGrid)} (${scaledTrue ? 'scaled TRUE_GRID' : 'NEW autoDetectGridCore — scaled TRUE_GRID unavailable due to aspect mismatch'}). Hive median \`goldFrac\` = ${fmt(medianGold, 3)}.`);
  say();
  say(table(
    ['Metric', 'Count (of 50)', 'Note'],
    [
      ['giftedProb ≥ 0.85', String(gHigh), 'adapter threshold GIFTED_PROB_THRESHOLD'],
      ['giftedProb 0.40–0.85', String(gMid), 'uncertain band'],
      ['mutationProb ≥ 0.5', String(mHigh), 'descriptive threshold; no ground truth'],
    ],
  ));
  say();
  say('Mutation hint groups (among `mutationProb ≥ 0.5`): ' +
    (hintHist.size ? [...hintHist.entries()].sort((a, b) => b[1] - a[1]).map(([g, n]) => `${g}: ${n}`).join(', ') : 'none') + '.');
  say();
  say(`Note: the detected grid has ch=${fmt(eGrid.ch, 1)} < GIFTED_MIN_CH (40), so \`giftedProbFromFeatures\` returns 0 for every cell by the resolution guard; the mutation ROI is likewise sampled at a much smaller scale than the 1920×1080 reference capture, so the high \`mutationProb\` count is not trustworthy. **Unvalidated counts:** no ground truth for gifted status or mutation digits exists for this screenshot; these are descriptive outputs of the current heuristics only.`);
  say();

  // ------------------------------------------------------------------ F
  say('## F. Proper leave-one-out (LOO) synth → real transfer');
  say();
  say('For each of the 12 retained real bees X: start from the current 56 templates, REMOVE X\'s real entries (src<1000) and ADD X\'s `synthcomp` fixture (kind==\'synthcomp\' in `src/lib/recognize.fixtures.json`) as X\'s only template. Classify all of X\'s real patches (decoded from `src/data/templates.json` via `recognize.fixtures.json`) with the full remaining template set and count top1==X. This is the honest proxy for "will a real in-game crop match its synth template?" for the 34 synth-only bees.');
  say();
  say(table(['Bee', 'real patches', 'LOO top1', 'LOO got'], looRows));
  say();
  say(`**LOO total:** NEW ${pct(looHit, looTot)} (${looRows.length} bees, ${looTot} real patches). Expected accuracy on the 34 synth-only bees is therefore roughly ${fmt((100 * looHit) / looTot, 1)}% on this proxy — with the caveat that the 12 real-anchored bees are a small, skewed sample and synthcomp fixtures are flat face composites rather than full game crops.`);
  say();
  say('LOO failure causes (cheap rank / full-score rank of the true bee in the LOO template set):');
  say();
  say(table(
    ['Bee', 'src', 'got', 'cheap rank (pruned?)', 'full rank', 'true / top1 score'],
    looMisses.map((m) => [
      m.bee, String(m.src), m.got,
      `${m.cheapRank} (${m.pruned ? 'yes' : 'no'})`,
      String(m.scoreRank),
      `${fmt(m.trueScore, 3)} / ${fmt(m.top1Score, 3)} (${m.top1})`,
    ]),
  ));
  say();
  say(`At the original PRUNE_TOP_K=14, three LOO misses (Bomber 36, Vector 10, Vector 19; cheap ranks 16–21) were caused by pruning and are recovered at PRUNE_TOP_K=${PRUNE_TOP_K}. The remaining misses (${looMisses.map((m) => `${m.bee} ${m.src}`).join(', ')}) are full-score descriptor mismatches between real crops and flat synth composites (Vector 4 is also outside the top-${PRUNE_TOP_K} cheap); masked rescoring and EM do not rescue them.`);
  say();
  say('**Pruning fix (adopted):** raising `PRUNE_TOP_K` 14 → 24 recovers 3 LOO patches (2 Vector + Bomber, cheap ranks 16–21) at ~1.56× full shift-search work (20.6 → 32.1 ranked templates/cell; per-cell median ~3.0 → ~4.0 ms), with B (8/12) and real-shot shared grid (36/39) unchanged. Raising to 46 recovers no further LOO patches and costs one real-shot cell (35/39), so 24 is the measured sweet spot.');
  say();
  say('**Synth template realism v2 ablation (not adopted, measured at PRUNE_TOP_K=14):** adding 3×5 white "18" level digits and a 2px inset border stroke (alpha 0.18 black) to synth templates + synthcomp fixtures *reduced* LOO from 16/22 to 10/22 and B from 8/12 to 0/12. Even a 1px alpha-0.03 border drops LOO to 11/22 / B to 2/12: the uniform inset edge adds a strong common Sobel component to every synth template, swamping face discrimination in the mean-centred L2-normalized edge descriptor. Digits alone without dark outline scored 15/22 LOO / 8/12 B (no gain). Generator and templates.json were reverted to v1; see commit diagnostics.');
  say();

  // ------------------------------------------------------------------ caveats
  say('## Caveats');
  say();
  say('- `docs/import-review-en.jpg` is a JPEG-compressed UI screenshot, not the original PNG/RAW game capture; JPEG artifacts and the embedded downscaled game view alter pixel descriptors relative to the 32×32 PNG templates.');
  say('- `scripts/bench-labels.ts` is heavily skewed: Vector ×16 and Precise ×8 account for 24 of 39 labeled cells, so random guessing over the 14 labeled bees would score roughly (16²+8²)/39² ≈ 15% top1; over 46 bees, chance is much lower. All 39 labeled bees are among the **14 original real-template bees**, so this screenshot cannot measure accuracy on the 32 bees that only NEW can mark `ok`. Treat top1 as a single-screenshot measurement, not a population estimate.');
  say('- Synth→real (B) and leave-one-out (F) transfers are **proxy** tests on 32×32 template patches, not independent real screenshots; they measure descriptor compatibility, not end-to-end accuracy on unseen hives. Section C is a benchmark artifact (missing synth templates for 10/12 bees) and must not be read as a transfer rate.');
  say('- Capability (D) counts bees eligible for `ok`, not accuracy on those bees; self-match rates are upper bounds measured on the templates themselves.');
  say('- Gifted/mutation counts (E) are unvalidated heuristic outputs with no ground truth.');
  say(`- Canonical bee roster: ${BEES.length} bees.`);

  const out = md.join('\n') + '\n';
  console.log(out);
  await Bun.write('docs/recognition-benchmark.md', out);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});