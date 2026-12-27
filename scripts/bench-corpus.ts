#!/usr/bin/env bun
/**
 * Real-hive corpus benchmark (Bun + Pillow-generated RGBA fixtures).
 *
 *   bun scripts/bench-corpus.ts [--auto] [--loio]
 *
 * --auto: use auto-detected grids (instead of manual labels.json grids) and
 *         report the auto-detection candidate table.
 * --loio: additive leave-one-image-out harvest validation; never writes logs.
 * Env: CORPUS_DIR (default dev/corpus), CORPUS_FIXTURES_DIR (default
 *      <tempdir>/hiveswap-corpus-fixtures), PYTHON_BIN, PYTHONPATH
 *      (Pillow == 13.0.0 required).
 *
 * Decodes every image in CORPUS_DIR to raw row-major RGBA in
 * CORPUS_FIXTURES_DIR, runs the CURRENT recognizer core
 * (autoDetectGridCore over rows 10..5, recognizePatchCore per cell without EM,
 * recognizeCellsCore full hive-wide pipeline), compares against manual visual /
 * post labels in docs/corpus/labels.json, and writes:
 *   docs/corpus/decision-logs.json  (machine-readable per-cell log)
 *   docs/corpus/decision-logs.md    (human-readable summary + error table)
 *
 * No DOM/canvas: the exact same pure RGBA core used by the app.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import * as C from '../src/lib/recognizeCore';
import { cellCenter, colRow, slotNumber } from '../src/lib/hive';
import fixtures from '../src/lib/recognize.fixtures.json';
import labelsJson from '../docs/corpus/labels.json';
import { assertPillow, PILLOW_VERSION, runPythonScript } from './lib/python';
import { loadCommittedFixtures, loadTemplatePatches } from './lib/fixtures';

interface LabelEntry { bee: string; source: 'post' | 'visual' | 'user'; confidence: 'high' | 'med' }
interface CorpusLabels {
  rows?: Record<string, number>;
  grid?: Record<string, C.GridParams>;
  labels?: Record<string, Record<string, LabelEntry>>;
  shotTypes?: Record<string, string>;
  hiveConstraints?: Record<string, string>;
  notes?: Record<string, string>;
}
const L = labelsJson as CorpusLabels;
const GRIDS = L.grid ?? {};

const ROOT = resolve(import.meta.dir, '..');
const CORPUS = process.env.CORPUS_DIR ?? join(ROOT, 'dev/corpus');
const FIX = process.env.CORPUS_FIXTURES_DIR ?? join(tmpdir(), 'hiveswap-corpus-fixtures');
const OUT_JSON = join(ROOT, 'docs/corpus/decision-logs.json');
const OUT_MD = join(ROOT, 'docs/corpus/decision-logs.md');
const ROWS_TO_TRY = [10, 9, 8, 7, 6, 5];
const AUTO_MODE = process.argv.includes('--auto');
const LOIO_MODE = process.argv.includes('--loio');

/** E-lite harvest provenance (QR-09 / QA25 R4): bee -> labeled corpus source cell.
 *  Used only by --loio to exclude same-image crops from each held-out evaluation. */
const HARVEST_SOURCES: Record<string, { image: string; idx: number; ncc: number; gain: number }> = {
  Frosty: { image: '11-reddit-1x33pvn.jpeg', idx: 18, ncc: 0.2668, gain: 2 },
  Looker: { image: '14-reddit-1qbosqq.png', idx: 0, ncc: 0.2144, gain: 1 },
  Ninja: { image: '11-reddit-1x33pvn.jpeg', idx: 17, ncc: 0.2023, gain: 3 },
  Stubborn: { image: '13-reddit-1pv692p.png', idx: 20, ncc: 0.1725, gain: 1 },
  Vicious: { image: '11-reddit-1x33pvn.jpeg', idx: 15, ncc: 0.1601, gain: 1 },
  Windy: { image: '14-reddit-1qbosqq.png', idx: 18, ncc: 0.294, gain: 1 },
};

/** Additive leave-one-image-out harvest validation; never writes decision logs. */
async function runLoio(): Promise<void> {
  const meta = await ensureFixtures();
  const basePatches = loadTemplatePatches(fixtures.filter((f) => f.kind !== 'synthcomp'));
  const baseline: C.GameTemplate[] = C.buildTemplatesFromPatches(basePatches);
  // Regenerate each harvested 32x32 crop from its labeled source cell using
  // the exact samplePatch geometry of the harvest (no PNG decode needed).
  const harvestByBee = new Map<string, Uint8ClampedArray>();
  for (const [bee, h] of Object.entries(HARVEST_SOURCES)) {
    const m = meta.find((x) => x.image === h.image)!;
    const data = new Uint8ClampedArray(await Bun.file(join(FIX, m.raw)).arrayBuffer());
    if (data.length !== m.width * m.height * 4) {
      throw new Error(`${m.raw}: expected ${m.width * m.height * 4} RGBA bytes, got ${data.length}`);
    }
    const img: C.RgbaImage = { width: m.width, height: m.height, data };
    const rows = L.rows?.[m.image] ?? 10;
    const manualGrid = GRIDS[m.image];
    if (!manualGrid) throw new Error(`missing manual grid for ${m.image} in docs/corpus/labels.json`);
    const grid = C.clampGrid(manualGrid, m.width, m.height);
    const { x, y } = cellCenter(h.idx, rows, grid);
    harvestByBee.set(bee, C.samplePatch(img, x, y, grid.ch, 0, 0));
  }
  const labeledImages = meta.filter((m) => Object.keys(L.labels?.[m.image] ?? {}).length > 0);
  const evalTop1 = async (m: Meta, tpls: C.GameTemplate[]): Promise<{ correct: number; labeled: number }> => {
    const data = new Uint8ClampedArray(await Bun.file(join(FIX, m.raw)).arrayBuffer());
    if (data.length !== m.width * m.height * 4) {
      throw new Error(`${m.raw}: expected ${m.width * m.height * 4} RGBA bytes, got ${data.length}`);
    }
    const img: C.RgbaImage = { width: m.width, height: m.height, data };
    const rows = L.rows?.[m.image] ?? 10;
    const manualGrid = GRIDS[m.image];
    if (!manualGrid) throw new Error(`missing manual grid for ${m.image} in docs/corpus/labels.json`);
    const grid = C.clampGrid(manualGrid, m.width, m.height);
    const recs = C.recognizeCellsCore(img, grid, rows * 5, tpls, []);
    const labs = L.labels?.[m.image] ?? {};
    let correct = 0, labeled = 0;
    for (let i = 0; i < rows * 5; i++) {
      const lab = labs[String(i)];
      if (!lab) continue;
      labeled++;
      if (recs[i].bee === lab.bee) correct++;
    }
    return { correct, labeled };
  };
  const rows: string[] = [];
  let baseTotal = 0, harvTotal = 0;
  for (const m of labeledImages) {
    const b = await evalTop1(m, baseline);
    const active = basePatches.map((t) => {
      const h = HARVEST_SOURCES[t.bee];
      return h && h.image !== m.image && harvestByBee.has(t.bee)
        ? { ...t, rgba: harvestByBee.get(t.bee)! } : t;
    });
    const h = await evalTop1(m, C.buildTemplatesFromPatches(active));
    baseTotal += b.correct; harvTotal += h.correct;
    rows.push(`| ${m.image} | ${b.correct}/${b.labeled} | ${h.correct}/${h.labeled} | ${h.correct - b.correct >= 0 ? '+' : ''}${h.correct - b.correct} |`);
  }
  console.log('# LOIO harvest validation (--loio, additive)');
  console.log('Held-out labeled image: synthetic baseline vs harvest from OTHER images only.');
  console.log('| Held-out image | Synth top1 | Harvest top1 | Delta |');
  console.log('|---|---:|---:|---:|');
  console.log(rows.join('\n'));
  console.log(`LOIO total: synth ${baseTotal} -> harvest ${harvTotal} (delta ${harvTotal - baseTotal >= 0 ? '+' : ''}${harvTotal - baseTotal})`);
}


function checkCorpus(): void {
  const expected = Object.keys(L.grid ?? {});
  if (!existsSync(CORPUS) || !readdirSync(CORPUS).length) {
    throw new Error(
      `Corpus images not found in ${CORPUS}. Place the ${expected.length} images listed in ` +
      'docs/corpus/README.md there, or set CORPUS_DIR to their directory.',
    );
  }
  const present = new Set(readdirSync(CORPUS));
  const missing = expected.filter((name) => !present.has(name));
  if (missing.length) {
    throw new Error(
      `Missing ${missing.length} corpus image(s) in ${CORPUS}: ${missing.join(', ')}. ` +
      'See docs/corpus/README.md for sources, or set CORPUS_DIR.',
    );
  }
}

async function ensureFixtures(): Promise<Meta[]> {
  assertPillow();
  const out = runPythonScript(join(import.meta.dir, 'fixtures.py'), [CORPUS, FIX]);
  console.log(out.trim());
  return JSON.parse(await Bun.file(join(FIX, 'meta.json')).text()) as Meta[];
}

interface Meta { image: string; raw: string; width: number; height: number }
interface SuggestionLog { bee: string; score: number }
interface CellLog {
  image: string;
  idx: number;
  slotPosition: string;
  predicted: string | null;
  status: string;
  score: number;
  margin: number;
  top3: SuggestionLog[];
  scoresTop5: SuggestionLog[];
  patchOnly: { bee: string | null; score: number; status: string };
  hiveWideFlip: boolean;
  giftedProb: number;
  mutationProb: number;
  mutationHint: { group: string; confidence: number } | null;
  emptyMetrics: C.EmptyMetrics | null;
  gridSource: 'auto' | 'manual' | 'fallback';
  label: string | null;
  labelSource: string | null;
  labelConfidence: string | null;
  cheapRank: { inner: number; box: number; union: number } | null;
  correct: boolean | null;
  why: string | null;
}
interface GridCandidate {
  rows: number;
  grid: C.GridParams;
  sanity: boolean;
  meanScore: number;
  okFrac: number;
  goldFrac: number;
  inBoundsFrac: number;
  nearDefault: boolean;
  heuristic: number;
}
interface ImageLog {
  image: string;
  width: number;
  height: number;
  shotType: string;
  rows: number;
  grid: C.GridParams;
  gridSource: 'auto' | 'manual' | 'fallback';
  gridMatch: boolean | null;
  autoMeanMargin: number | null;
  autoFellBack: boolean | null;
  gridCandidates: GridCandidate[];
  cells: CellLog[];
  labeled: number;
  top1Correct: number;
  okPrecisionNum: number;
  okPrecisionDen: number;
}

const templates: C.GameTemplate[] = loadCommittedFixtures(fixtures).templates;

const COARSE = [-0.12, -0.06, 0, 0.06, 0.12];
const FINE = [-0.03, 0, 0.03];
const NPIX = C.N * C.N;

function dot(a: Float32Array, b: Float32Array, len: number): number {
  let s = 0;
  for (let i = 0; i < len; i++) s += a[i] * b[i];
  return s;
}
function histInter(a: Float32Array, b: Float32Array, off: number, len: number): number {
  let s = 0;
  for (let i = 0; i < len; i++) s += Math.min(a[off + i], b[off + i]);
  return s;
}
function boxSim(p: C.PatchDesc, t: C.PatchDesc): number {
  return Math.max(0, 1 - Math.hypot(p.box[0] - t.box[0], p.box[1] - t.box[1], p.box[2] - t.box[2]) * 1.35);
}
function colorSim(p: C.PatchDesc, t: C.PatchDesc): number {
  const h = (histInter(p.hist, t.hist, 0, 12) + histInter(p.hist, t.hist, 12, 4) + histInter(p.hist, t.hist, 16, 5)) / 3;
  const meanDist = Math.hypot(p.mean[0] - t.mean[0], p.mean[1] - t.mean[1], p.mean[2] - t.mean[2]);
  return 0.55 * h + 0.27 * boxSim(p, t) + 0.18 * Math.max(0, 1 - meanDist * 1.6);
}

/** Best (template, shift) component decomposition for one bee, mirroring the
 *  core's 5x5 coarse + 3x3 fine shift search around the winning (tpl, fx, fy). */
function componentsForBee(img: C.RgbaImage, cx: number, cy: number, ch: number, bee: string) {
  const tpls = templates.filter((t) => t.bee === bee);
  if (!tpls.length) return null;
  type Best = { tpl: C.GameTemplate; rgb: number; edge: number; color: number; total: number; fx: number; fy: number };
  const state: { best: Best | null } = { best: null };
  const evalShift = (fx: number, fy: number, candidates: C.GameTemplate[]): void => {
    const p = C.descriptorFromRgba(C.samplePatch(img, cx, cy, ch, fx, fy));
    for (const t of candidates) {
      const rgb = dot(p.rgb, t.rgb, NPIX * 3);
      const edge = dot(p.edge, t.edge, NPIX);
      const color = colorSim(p, t);
      const total = 0.6 * rgb + 0.26 * edge + 0.14 * color;
      if (!state.best || total > state.best.total) state.best = { tpl: t, rgb, edge, color, total, fx, fy };
    }
  };
  for (const fy of COARSE) for (const fx of COARSE) evalShift(fx, fy, tpls);
  if (state.best) {
    const base = state.best;
    for (const dy of FINE) for (const dx of FINE) evalShift(base.fx + dx, base.fy + dy, [base.tpl]);
  }
  return state.best;
}

function fmt(n: number, d = 3): string { return n.toFixed(d); }
function fmtGrid(g: C.GridParams): string {
  return `cx=${fmt(g.cx, 1)} cy=${fmt(g.cy, 1)} cw=${fmt(g.cw, 1)} ch=${fmt(g.ch, 1)}`;
}

function gridSanity(img: C.RgbaImage, g: C.GridParams, rows: number): { sanity: boolean; inBoundsFrac: number } {
  const ratio = g.cw / g.ch;
  let inBounds = 0;
  for (let i = 0; i < rows * 5; i++) {
    const { x, y } = cellCenter(i, rows, g);
    if (x >= 0 && x <= img.width && y >= 0 && y <= img.height) inBounds++;
  }
  const inBoundsFrac = inBounds / (rows * 5);
  const sanity =
    ratio > 0.9 && ratio < 1.25 &&
    g.ch > img.height * 0.025 && g.ch < img.height * 0.25 &&
    g.cw > img.width * 0.02 && g.cw < img.width * 0.3 &&
    inBoundsFrac >= 0.8;
  return { sanity, inBoundsFrac };
}

function nearDefault(g: C.GridParams, img: C.RgbaImage, rows: number): boolean {
  const d = C.defaultGrid(img.width, img.height, rows);
  return Math.abs(g.cx - d.cx) < 2 && Math.abs(g.cy - d.cy) < 2 && Math.abs(g.cw - d.cw) < 2 && Math.abs(g.ch - d.ch) < 2;
}

function evalCandidate(img: C.RgbaImage, g: C.GridParams, rows: number): GridCandidate {
  const { sanity, inBoundsFrac } = gridSanity(img, g, rows);
  const size = rows * 5;
  let sum = 0, ok = 0, gold = 0;
  for (let i = 0; i < size; i++) {
    const { x, y } = cellCenter(i, rows, g);
    const r = C.recognizePatchCore(img, x, y, g.ch, templates);
    sum += r.score;
    if (r.status === 'ok') ok++;
    gold += C.giftedRingFeatures(img, g, i, 0, rows).goldFrac;
  }
  const meanScore = sum / size;
  const okFrac = ok / size;
  const goldFrac = gold / size;
  const nd = nearDefault(g, img, rows);
  const heuristic =
    (sanity ? 0.25 : -0.35) +
    meanScore + 0.35 * okFrac + 0.25 * goldFrac -
    0.15 * (1 - inBoundsFrac) - (nd ? 0.15 : 0);
  return { rows, grid: g, sanity, meanScore, okFrac, goldFrac, inBoundsFrac, nearDefault: nd, heuristic };
}

function errorWhy(
  img: C.RgbaImage, cx: number, cy: number, ch: number,
  predicted: string | null, truth: string, r: C.CellRecognition,
): string {
  const w = componentsForBee(img, cx, cy, ch, predicted ?? '');
  const t = componentsForBee(img, cx, cy, ch, truth);
  const cc = C.colorCheckForBeeCore(img, cx, cy, ch, predicted ?? truth, templates);
  const parts: string[] = [];
  if (w && t) {
    const dRgb = w.rgb - t.rgb, dEdge = w.edge - t.edge, dCol = w.color - t.color;
    const dom = [['RGB', dRgb], ['edge', dEdge], ['color', dCol]].sort((a, b) => (b[1] as number) - (a[1] as number))[0][0];
    parts.push(`${predicted ?? 'none'} beat ${truth} by ${fmt(dRgb, 2)} RGB / ${fmt(dEdge, 2)} edge / ${fmt(dCol, 2)} color (dominant: ${dom})`);
  } else {
    parts.push(`top3: ${r.top.map((s) => s.bee + ' ' + fmt(s.score, 2)).join(', ')}`);
  }
  if (cc) parts.push(`colorCheck(beeSim=${fmt(cc.beeSim, 2)}, boxSim=${fmt(cc.boxSim, 2)})`);
  return parts.join('; ');
}

async function main(): Promise<void> {
  checkCorpus();
  if (LOIO_MODE) { await runLoio(); return; }
  const meta = await ensureFixtures();
  const imageLogs: ImageLog[] = [];
  const allCells: CellLog[] = [];
  const allTraces: C.CellStageTrace[] = [];
  const confusions = new Map<string, number>();

  for (const m of meta) {
    const data = new Uint8ClampedArray(await Bun.file(join(FIX, m.raw)).arrayBuffer());
    if (data.length !== m.width * m.height * 4) {
      throw new Error(`${m.raw}: expected ${m.width * m.height * 4} RGBA bytes, got ${data.length}`);
    }
    const img: C.RgbaImage = { width: m.width, height: m.height, data };
    const manual = L.grid?.[m.image];
    const rowOverride = L.rows?.[m.image];
    // Candidates are evaluated lazily only when auto-detection is needed (M12).
    let candidates: GridCandidate[] = [];
    let rows: number;
    let grid: C.GridParams;
    let gridSource: 'auto' | 'manual' | 'fallback';
    let autoMeanMargin: number | null = null;
    let autoFellBack: boolean | null = null;
    if (AUTO_MODE) {
      const dets = ROWS_TO_TRY.map((r) => C.autoDetectGridWithDiagnosticsCore(img, r, templates));
      const best = dets.sort((a, b) => b.score - a.score)[0];
      rows = best.rows;
      grid = best.grid;
      gridSource = best.fellBack ? 'fallback' : 'auto';
      autoMeanMargin = best.meanMargin;
      autoFellBack = best.fellBack;
      candidates = ROWS_TO_TRY.map((r) => evalCandidate(img, C.autoDetectGridCore(img, r), r));
    } else if (manual) {
      grid = C.clampGrid(manual, m.width, m.height);
      rows = rowOverride ?? 10;
      gridSource = 'manual';
    } else {
      candidates = ROWS_TO_TRY.map((r) => evalCandidate(img, C.autoDetectGridCore(img, r), r));
      const sane = candidates.filter((c) => c.sanity && !c.nearDefault);
      const pool = sane.length ? sane : candidates.filter((c) => c.sanity);
      const best = (pool.length ? pool : candidates).sort((a, b) => b.heuristic - a.heuristic)[0];
      rows = rowOverride ?? best.rows;
      grid = best.grid;
      gridSource = best.nearDefault ? 'fallback' : 'auto';
    }
    const patchRecs: (C.CellRecognition | null)[] = new Array(rows * 5).fill(null);
    for (let i = 0; i < rows * 5; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      patchRecs[i] = C.recognizePatchCore(img, x, y, grid.ch, templates);
    }
    const trace: C.CellStageTrace[] = [];
    const finalRecs = C.recognizeCellsCore(img, grid, rows * 5, templates, trace);
    // Non-tautological gridMatch: compare the auto-detected grid against the
    // manual reference (never the clamped manual grid against itself).
    const autoDiag = manual ? C.autoDetectGridWithDiagnosticsCore(img, rows, templates) : null;
    const gridMatch = manual && autoDiag
      ? rows === (rowOverride ?? 10) &&
        Math.hypot(autoDiag.grid.cx - manual.cx, autoDiag.grid.cy - manual.cy) < 0.25 * manual.ch &&
        Math.abs(autoDiag.grid.cw - manual.cw) < 0.25 * manual.cw
      : null;
    const imageLabels = L.labels?.[m.image] ?? {};
    const cells: CellLog[] = [];
    let labeled = 0, top1Correct = 0, okNum = 0, okDen = 0;

    for (let i = 0; i < rows * 5; i++) {
      const r = finalRecs[i];
      const p = patchRecs[i]!;
      const { x, y } = cellCenter(i, rows, grid);
      const { col, row } = colRow(i);
      const lab = imageLabels[String(i)];
      const s1 = r.top[0]?.score ?? r.score;
      const s2 = r.top[1]?.score ?? 0;
      const scoresTop5 = Array.from(r.scores ?? new Float64Array(C.BEE_IDS.length))
        .map((v, b) => ({ bee: C.BEE_IDS[b], score: v }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map((s) => ({ bee: s.bee, score: Number(s.score.toFixed(4)) }));
      const correct = lab ? r.bee === lab.bee : null;
      if (lab) {
        labeled++;
        if (correct) top1Correct++;
        if (r.status === 'ok') { okDen++; if (correct) okNum++; }
        const key = lab.bee + '→' + (r.bee ?? (r.status === 'empty' ? 'empty' : 'none'));
        if (!correct) confusions.set(key, (confusions.get(key) ?? 0) + 1);
      }
      const cheap = C.cheapBeeScores(img, x, y, grid.ch, templates);
      const cheapRank = lab ? C.cheapRankOfLabel(cheap, lab.bee) : null;
      const emFlip = (p.bee ?? null) !== (r.bee ?? null);
      const why = lab && !correct ? errorWhy(img, x, y, grid.ch, r.bee, lab.bee, r) : null;
      const cell: CellLog = {
        image: m.image,
        idx: i,
        slotPosition: `col ${col + 1}, row ${row + 1} (slot ${slotNumber(i)})`,
        predicted: r.bee,
        status: r.status,
        score: Number(r.score.toFixed(4)),
        margin: Number((s1 - s2).toFixed(4)),
        top3: r.top.slice(0, 3).map((s) => ({ bee: s.bee, score: Number(s.score.toFixed(4)) })),
        scoresTop5,
        patchOnly: { bee: p.bee, score: Number(p.score.toFixed(4)), status: p.status },
        hiveWideFlip: emFlip,
        giftedProb: Number((r.giftedProb ?? 0).toFixed(4)),
        mutationProb: Number((r.mutationProb ?? 0).toFixed(4)),
        mutationHint: r.mutationHint ?? null,
        emptyMetrics: r.status === 'empty' ? C.emptyMetricsFromRgba(C.samplePatch(img, x, y, grid.ch, 0, 0)) : null,
        gridSource,
        label: lab?.bee ?? null,
        labelSource: lab?.source ?? null,
        labelConfidence: lab?.confidence ?? null,
        cheapRank,
        correct,
        why,
      };
      cells.push(cell);
      allCells.push(cell);
      allTraces.push(trace[i]);
    }
    imageLogs.push({
      image: m.image, width: m.width, height: m.height,
      shotType: L.shotTypes?.[m.image] ?? 'unknown',
      rows, grid, gridSource, gridMatch, autoMeanMargin, autoFellBack, gridCandidates: candidates, cells,
      labeled, top1Correct, okPrecisionNum: okNum, okPrecisionDen: okDen,
    });
  }

  const totalLabeled = allCells.filter((c) => c.label).length;
  const totalCorrect = allCells.filter((c) => c.correct === true).length;
  const okDenAll = allCells.filter((c) => c.label && c.status === 'ok').length;
  const okNumAll = allCells.filter((c) => c.label && c.status === 'ok' && c.correct).length;
  const patchLabeled = allCells.filter((c) => c.label && c.patchOnly.bee);
  const patchTop1 = patchLabeled.filter((c) => c.patchOnly.bee === c.label).length;
  const patchOkDen = allCells.filter((c) => c.label && c.patchOnly.status === 'ok').length;
  const patchOkNum = allCells.filter((c) => c.label && c.patchOnly.status === 'ok' && c.patchOnly.bee === c.label).length;
  const rankStats = { inner: 0, box: 0, union: 0, n: 0, innerTop24: 0, boxTop8: 0, unionTop24: 0 };
  for (const c of allCells) {
    if (!c.cheapRank) continue;
    rankStats.n++;
    if (c.cheapRank.inner <= 24) rankStats.innerTop24++;
    if (c.cheapRank.box <= 8) rankStats.boxTop8++;
    if (c.cheapRank.union <= 24) rankStats.unionTop24++;
  }
  const stageFlips = { masked: 0, em: 0, cluster: 0, frozen: 0 };
  for (const t of allTraces) {
    if (t.frozen) stageFlips.frozen++;
    if (t.patch !== t.masked) stageFlips.masked++;
    if (t.masked !== t.em) stageFlips.em++;
    if (t.em !== t.final) stageFlips.cluster++;
  }
  const byType = new Map<string, { labeled: number; correct: number; okDen: number; okNum: number }>();
  for (const il of imageLogs) {
    const t = byType.get(il.shotType) ?? { labeled: 0, correct: 0, okDen: 0, okNum: 0 };
    t.labeled += il.labeled; t.correct += il.top1Correct; t.okDen += il.okPrecisionDen; t.okNum += il.okPrecisionNum;
    byType.set(il.shotType, t);
  }
  const stats = {
    images: imageLogs.length,
    labeledCells: totalLabeled,
    top1Correct: totalCorrect,
    top1Accuracy: totalLabeled ? totalCorrect / totalLabeled : 0,
    okPrecisionDen: okDenAll,
    okPrecisionNum: okNumAll,
    okPrecision: okDenAll ? okNumAll / okDenAll : 0,
    gridAuto: imageLogs.filter((i) => i.gridSource === 'auto').length,
    gridManual: imageLogs.filter((i) => i.gridSource === 'manual').length,
    gridFallback: imageLogs.filter((i) => i.gridSource === 'fallback').length,
    gridMatch: imageLogs.filter((i) => i.gridMatch === true).length,
    gridMatchDen: imageLogs.filter((i) => i.gridMatch !== null).length,
    hiveWideFlips: allCells.filter((c) => c.hiveWideFlip).length,
    patchTop1,
    patchTop1Accuracy: patchLabeled.length ? patchTop1 / patchLabeled.length : 0,
    patchOkDen,
    patchOkNum,
    patchOkPrecision: patchOkDen ? patchOkNum / patchOkDen : 0,
    stageFlips,
    cheapRankRecall: rankStats,
    byShotType: Object.fromEntries([...byType].map(([k, v]) => [k, {
      labeled: v.labeled, top1Correct: v.correct,
      top1Accuracy: v.labeled ? v.correct / v.labeled : 0,
      okPrecision: v.okDen ? v.okNum / v.okDen : 0,
    }])),
    confusions: [...confusions].sort((a, b) => b[1] - a[1]).map(([pair, count]) => ({ pair, count })),
  };

  await Bun.write(OUT_JSON, JSON.stringify({ stats, images: imageLogs }, null, 2) + '\n');

  const lines: string[] = [];
  lines.push('# Corpus decision logs (round 1)');
  lines.push('');
  lines.push(`Generated by \`bun scripts/bench-corpus.ts\`${AUTO_MODE ? ' --auto' : ''} on the current \`src/lib/recognizeCore.ts\` (Pillow ${PILLOW_VERSION}, Bun ${Bun.version}).`);
  lines.push('Decision = final `recognizeCellsCore` (masked rescoring + hive-wide EM + cluster tying);');
  lines.push('`patchOnly` = `recognizePatchCore` on the same cell without hive-wide inference.');
  lines.push('');
  lines.push('## Headline');
  lines.push('');
  lines.push(`- Images: **${stats.images}**; labeled cells: **${stats.labeledCells}**`);
  lines.push(`- Labeled top-1 accuracy: **${totalCorrect}/${totalLabeled} (${fmt(100 * stats.top1Accuracy, 1)}%)**`);
  lines.push(`- Labeled ok-precision: **${okNumAll}/${okDenAll} (${fmt(100 * stats.okPrecision, 1)}%)**`);
  lines.push(`- Grid source: auto ${stats.gridAuto}, manual ${stats.gridManual}, fallback ${stats.gridFallback}`);
  lines.push(`- Patch-only → cells-final flips: **${stats.hiveWideFlips}**`);
  lines.push(`- Patch-only labeled top-1: **${patchTop1}/${patchLabeled.length} (${fmt(100 * stats.patchTop1Accuracy, 1)}%)**; patch-only ok-precision: **${patchOkNum}/${patchOkDen} (${fmt(100 * stats.patchOkPrecision, 1)}%)**`);
  lines.push('');
  lines.push('| Shot type | Labeled | Top-1 | Accuracy | ok-precision |');
  lines.push('|---|---:|---:|---:|---:|');
  for (const [k, v] of Object.entries(stats.byShotType)) {
    lines.push(`| ${k} | ${v.labeled} | ${v.top1Correct} | ${fmt(100 * v.top1Accuracy, 1)}% | ${fmt(100 * v.okPrecision, 1)}% |`);
  }
  lines.push('');
  lines.push('## Top confusions (expected → predicted)');
  lines.push('');
  lines.push('| Pair | Count |');
  lines.push('|---|---:|');
  for (const c of stats.confusions.slice(0, 20)) lines.push(`| ${c.pair} | ${c.count} |`);
  lines.push('');
  lines.push('## Per-image grid decisions');
  lines.push('');
  lines.push('| Image | Rows | Grid | Source | Auto matches manual? | Sanity candidates (rows: heuristic) |');
  lines.push('|---|---:|---|---|---|---|');
  for (const il of imageLogs) {
    const cands = il.gridCandidates.length
      ? il.gridCandidates.map((c) => `${c.rows}:${fmt(c.heuristic, 2)}${c.sanity ? '' : '*'}`).join(' ')
      : '(manual grid; candidates skipped)';
    const match = il.gridMatch === null ? 'n/a' : (il.gridMatch ? 'yes' : 'no');
    lines.push(`| ${il.image} | ${il.rows} | ${fmtGrid(il.grid)} | ${il.gridSource} | ${match} | ${cands} |`);
  }
  lines.push('');
  lines.push('* = grid failed geometric sanity (ratio / bounds / scale). `Auto matches manual?` compares the auto-detected grid to `docs/corpus/labels.json` (not the clamped manual grid to itself).');
  lines.push('');
  lines.push('## Per-cell decisions (labeled cells + errors)');
  lines.push('');
  lines.push('Columns: image, idx, slot, predicted, status, score, margin, top3, top5 scores, patch-only, flip, gifted, mutation, empty, grid, label, ✓/✗, why.');
  lines.push('');
  lines.push('| Image | idx | slot | predicted | status | score | margin | top3 | scores[] top5 | patch-only | flip | gifted | mut | empty | grid | label | ✓/✗ | why |');
  lines.push('|---|---:|---|---|---:|---:|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const c of allCells) {
    if (!c.label && !c.why) continue;
    const top3 = c.top3.map((s) => `${s.bee}:${fmt(s.score, 2)}`).join(', ');
    const top5 = c.scoresTop5.map((s) => `${s.bee}:${fmt(s.score, 2)}`).join(', ');
    const emp = c.emptyMetrics ? `e=${fmt(c.emptyMetrics.edgeInner, 3)} d=${fmt(c.emptyMetrics.colorDev, 3)} k=${fmt(c.emptyMetrics.darkFrac, 3)}` : '';
    const mut = c.mutationProb > 0.5 ? `${fmt(c.mutationProb, 2)} ${c.mutationHint?.group ?? ''}` : fmt(c.mutationProb, 2);
    const mark = c.correct === null ? '' : (c.correct ? '✓' : '✗');
    lines.push([
      c.image, c.idx, c.slotPosition, c.predicted ?? '-', c.status, fmt(c.score), fmt(c.margin),
      top3, top5, `${c.patchOnly.bee ?? '-'} (${fmt(c.patchOnly.score, 2)}, ${c.patchOnly.status})`,
      c.hiveWideFlip ? 'YES' : '', fmt(c.giftedProb, 2), mut, emp, c.gridSource,
      c.label ? `${c.label} [${c.labelSource}/${c.labelConfidence}]` : '', mark, c.why ?? '',
    ].map((s) => String(s).replace(/\|/g, '\\|')).join(' | '));
  }
  lines.push('');
  lines.push('## Notes on mutation / gifted / radioactive badges');
  lines.push('');
  lines.push('- Gifted = gold hex border (`giftedProb`), independent of mutation.');
  lines.push('- Mutation = level-digit colour (`GAME_MUTATION_COLORS` in `src/lib/beeVisual.ts`), digits upper-left ~25-30% cell height; `mutationHint` is the nearest hue group.');
  lines.push('- Orange ☢ badge (right side + green glow) is a temporary radioactive status, orthogonal to mutation; it is not a mutation label.');
  lines.push('');
  lines.push('## Perspective-board images (logged separately — not in flat Hive View stats)');
  lines.push('');
  const persp = imageLogs.find((il) => il.image === '16-reddit-vfreobi8bz5g1.jpeg');
  if (persp) {
    const cells = persp.cells;
    const count = (status: string) => cells.filter((c) => c.status === status).length;
    const mean = cells.length ? cells.reduce((a, c) => a + c.score, 0) / cells.length : 0;
    const halfStats = (top: boolean) => {
      const h = cells.filter((c) => (colRow(c.idx).row >= 5) === top);
      return {
        ok: h.filter((c) => c.status === 'ok').length,
        n: h.length,
        mean: h.length ? h.reduce((a, c) => a + c.score, 0) / h.length : 0,
      };
    };
    const top = halfStats(true), bottom = halfStats(false);
    lines.push(`\`${persp.image}\` (angled 3D board photo, tilted grid, Blessing`);
    lines.push(`balloon occlusion, levels 14/15): flat-grid approximation rows=${persp.rows},`);
    lines.push(`${fmtGrid(persp.grid)} → **${count('ok')}/${cells.length} \`ok\`**, ${count('check')} \`check\`, ${count('none')} \`none\`,`);
    lines.push(`mean score ${fmt(mean)}. **Labeled per-row accuracy: N/A** (0 confident visual labels;`);
    lines.push('bottom-row bees are foreshortened/tilted away from camera, not front-facing');
    lines.push(`like template crops). Detector status split: top half (rows 6–10) ${top.ok}/${top.n} \`ok\`,`);
    lines.push(`mean ${fmt(top.mean)}; bottom half (rows 1–5) ${bottom.ok}/${bottom.n} \`ok\`, mean ${fmt(bottom.mean)}. Full per-row table`);
    lines.push('and taxonomy entry in `docs/corpus/failure-analysis.md`.');
  } else {
    lines.push('`16-reddit-vfreobi8bz5g1.jpeg` not present in the current corpus run; see `docs/corpus/failure-analysis.md`.');
  }
  lines.push('');
  await Bun.write(OUT_MD, lines.join('\n'));
  console.log('cheapRankRecall:', JSON.stringify(rankStats));
  console.log('stageFlips:', JSON.stringify(stageFlips));
  console.log(`gridMatch=${stats.gridMatch}/${stats.gridMatchDen}`);
  console.log(`images=${stats.images} labeled=${stats.labeledCells} top1=${totalCorrect}/${totalLabeled} (${fmt(100 * stats.top1Accuracy, 1)}%) okPrec=${okNumAll}/${okDenAll} grid(auto/manual/fallback)=${stats.gridAuto}/${stats.gridManual}/${stats.gridFallback} flips=${stats.hiveWideFlips} patchTop1=${patchTop1}/${patchLabeled.length} patchOkPrec=${patchOkNum}/${patchOkDen}`);
  console.log('top confusions:', stats.confusions.slice(0, 10).map((c) => `${c.pair} x${c.count}`).join(', '));
}

await main();
