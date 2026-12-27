#!/usr/bin/env bun
/**
 * Perspective-warp recognition benchmark (Bun + Pillow RGBA fixtures).
 *
 *   bun scripts/bench-perspective.ts
 *
 * Runs scripts/bench-perspective.py to rectify the angled board photo
 * (16-reddit-vfreobi8bz5g1.jpeg) and decode the original + warped images to
 * raw row-major RGBA in /tmp/opencode/perspective/fixtures/, then runs the
 * CURRENT recognizeCore (autoDetectGridCore + recognizeCellsCore) on each
 * variant. Reports per-row score/status means, top-half vs bottom-half,
 * labeled accuracy (when docs/corpus/perspective-labels.json supplies labels),
 * and the sha256 of src/lib/recognizeCore.ts at run time.
 *
 * Read-only on src/lib/* and docs/corpus/labels.json.
 */
import * as C from '../src/lib/recognizeCore';
import { cellCenter } from '../src/lib/hive';
import labelsJson from '../docs/corpus/labels.json';
import perspectiveLabelsJson from '../docs/corpus/perspective-labels.json';

const ROOT = new URL('..', import.meta.url).pathname;
const FIX = '/tmp/opencode/perspective/fixtures';
const OUT = '/tmp/opencode/perspective/bench-results.json';
const ROWS_TO_TRY = [10, 9, 8, 7, 6, 5];

interface Meta { name: string; raw: string; width: number; height: number }
interface LabelEntry { bee: string; source: 'visual'; confidence: 'high' | 'med' }
interface PerspectiveLabels {
  labels?: Record<string, Record<string, LabelEntry>>;
}
const PL = perspectiveLabelsJson as PerspectiveLabels;
const L = labelsJson as { grid?: Record<string, C.GridParams>; rows?: Record<string, number> };

const PY = ROOT + 'scripts/bench-perspective.py';

async function ensureFixtures(): Promise<Meta[]> {
  const r = Bun.spawnSync(['python3', PY], { cwd: ROOT });
  if (r.exitCode !== 0) {
    throw new Error('bench-perspective.py failed: ' + new TextDecoder().decode(r.stderr));
  }
  return JSON.parse(await Bun.file(FIX + '/meta.json').text()) as Meta[];
}

const fixturesJson = await Bun.file(ROOT + 'src/lib/recognize.fixtures.json').json();
const templates: C.GameTemplate[] = C.buildTemplatesFromPatches(
  fixturesJson
    .filter((f: { kind?: string }) => f.kind !== 'synthcomp')
    .map((f: { bee: string; src: string; rgbaB64: string }) => ({
      bee: f.bee, src: f.src, rgba: new Uint8ClampedArray(Buffer.from(f.rgbaB64, 'base64')),
    })),
);

function gridSanity(img: C.RgbaImage, g: C.GridParams, rows: number): boolean {
  const ratio = g.cw / g.ch;
  let inBounds = 0;
  for (let i = 0; i < rows * 5; i++) {
    const { x, y } = cellCenter(i, rows, g);
    if (x >= 0 && x <= img.width && y >= 0 && y <= img.height) inBounds++;
  }
  return ratio > 0.9 && ratio < 1.25 &&
    g.ch > img.height * 0.025 && g.ch < img.height * 0.25 &&
    g.cw > img.width * 0.02 && g.cw < img.width * 0.3 &&
    inBounds / (rows * 5) >= 0.8;
}

function nearDefault(g: C.GridParams, img: C.RgbaImage, rows: number): boolean {
  const d = C.defaultGrid(img.width, img.height, rows);
  return Math.abs(g.cx - d.cx) < 2 && Math.abs(g.cy - d.cy) < 2 &&
    Math.abs(g.cw - d.cw) < 2 && Math.abs(g.ch - d.ch) < 2;
}

function evalCandidate(img: C.RgbaImage, g: C.GridParams, rows: number) {
  const sanity = gridSanity(img, g, rows);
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
  const heuristic = (sanity ? 0.25 : -0.35) + meanScore + 0.35 * okFrac +
    0.25 * goldFrac - (nd ? 0.15 : 0);
  return { rows, grid: g, sanity, meanScore, okFrac, goldFrac, nearDefault: nd, heuristic };
}

function bestAuto(img: C.RgbaImage) {
  const cands = ROWS_TO_TRY.map((rows) => evalCandidate(img, C.autoDetectGridCore(img, rows), rows));
  const sane = cands.filter((c) => c.sanity && !c.nearDefault);
  const pool = sane.length ? sane : cands.filter((c) => c.sanity);
  const best = (pool.length ? pool : cands).sort((a, b) => b.heuristic - a.heuristic)[0];
  return { best, cands };
}

interface RowStat {
  row: number; // 1 = bottom, 10 = top (corpus convention)
  mean: number;
  ok: number; check: number; none: number; empty: number;
  labeled: number; top1: number; okCorrect: number; okDen: number;
}
interface HalfStat {
  mean: number; okFrac: number; checkFrac: number;
  labeled: number; top1: number; okPrecision: number;
}
interface VariantResult {
  name: string;
  image: string;
  width: number; height: number;
  rows: number;
  grid: C.GridParams;
  gridSource: 'auto' | 'manual';
  meanScore: number;
  ok: number; check: number; none: number; empty: number;
  topHalf: HalfStat;
  bottomHalf: HalfStat;
  perRow: RowStat[];
  autoCandidates?: { rows: number; grid: C.GridParams; sanity: boolean; heuristic: number; okFrac: number }[];
}

async function runVariant(name: string, meta: Meta, rows: number, grid: C.GridParams,
                    gridSource: 'auto' | 'manual', autoCands?: ReturnType<typeof bestAuto>['cands']): VariantResult {
  const data = new Uint8ClampedArray(await Bun.file(FIX + '/' + meta.raw).arrayBuffer());
  const img: C.RgbaImage = { width: meta.width, height: meta.height, data };
  const recs = C.recognizeCellsCore(img, grid, rows * 5, templates);
  const labs = PL.labels?.[name] ?? {};
  const perRow: RowStat[] = [];
  for (let r = 0; r < rows; r++) {
    const st: RowStat = { row: r + 1, mean: 0, ok: 0, check: 0, none: 0, empty: 0,
      labeled: 0, top1: 0, okCorrect: 0, okDen: 0 };
    for (let col = 0; col < 5; col++) {
      const i = r * 5 + col;
      const rec = recs[i];
      st.mean += rec.score;
      if (rec.status === 'ok') st.ok++;
      else if (rec.status === 'check') st.check++;
      else if (rec.status === 'empty') st.empty++;
      else st.none++;
      const lab = labs[String(i)];
      if (lab) {
        st.labeled++;
        if (rec.bee === lab.bee) st.top1++;
        if (rec.status === 'ok') { st.okDen++; if (rec.bee === lab.bee) st.okCorrect++; }
      }
    }
    st.mean /= 5;
    perRow.push(st);
  }
  const half = (from: number, to: number): HalfStat => {
    const rs = perRow.slice(from, to);
    const n = rs.length * 5;
    const sum = (f: (r: RowStat) => number) => rs.reduce((a, r) => a + f(r), 0);
    const okDen = sum((r) => r.okDen);
    return {
      mean: sum((r) => r.mean * 5) / n,
      okFrac: sum((r) => r.ok) / n,
      checkFrac: sum((r) => r.check) / n,
      labeled: sum((r) => r.labeled), top1: sum((r) => r.top1),
      okPrecision: okDen ? sum((r) => r.okCorrect) / okDen : 0,
    };
  };
  const all = perRow.reduce((a, r) => ({
    ok: a.ok + r.ok, check: a.check + r.check, none: a.none + r.none, empty: a.empty + r.empty,
  }), { ok: 0, check: 0, none: 0, empty: 0 });
  return {
    name, image: meta.name, width: meta.width, height: meta.height,
    rows, grid, gridSource,
    meanScore: perRow.reduce((a, r) => a + r.mean * 5, 0) / (rows * 5),
    ...all,
    topHalf: half(5, rows), // rows 6..rows (top half of image)
    bottomHalf: half(0, 5), // rows 1..5 (bottom half of image)
    perRow,
    autoCandidates: autoCands?.map((c) => ({
      rows: c.rows, grid: c.grid, sanity: c.sanity,
      heuristic: Number(c.heuristic.toFixed(4)), okFrac: Number(c.okFrac.toFixed(4)),
    })),
  };
}

function fmt(n: number, d = 3): string { return n.toFixed(d); }
function fmtGrid(g: C.GridParams): string {
  return `cx=${fmt(g.cx, 1)} cy=${fmt(g.cy, 1)} cw=${fmt(g.cw, 1)} ch=${fmt(g.ch, 1)}`;
}

const meta = await ensureFixtures();
const byName = new Map(meta.map((m) => [m.name, m]));
const get = (n: string): Meta => {
  const m = byName.get(n);
  if (!m) throw new Error('missing fixture ' + n);
  return m;
};

const variants: VariantResult[] = [];

// 16: original flat-grid baseline (manual grid from labels.json) + auto grid.
{
  const m = get('orig16');
  const data = new Uint8ClampedArray(await Bun.file(FIX + '/' + m.raw).arrayBuffer());
  const img: C.RgbaImage = { width: m.width, height: m.height, data };
  const { best, cands } = bestAuto(img);
  variants.push(await runVariant('orig16-auto', m, best.rows, best.grid, 'auto', cands));
  const manual = L.grid?.['16-reddit-vfreobi8bz5g1.jpeg']!;
  variants.push(await runVariant('orig16-manual', m, L.rows?.['16-reddit-vfreobi8bz5g1.jpeg'] ?? 10, manual, 'manual'));
}
// 16: warped final (v2) auto + manual flat grid derived from warp geometry.
{
  const m = get('warped16');
  const data = new Uint8ClampedArray(await Bun.file(FIX + '/' + m.raw).arrayBuffer());
  const img: C.RgbaImage = { width: m.width, height: m.height, data };
  const { best, cands } = bestAuto(img);
  variants.push(await runVariant('warped16-auto', m, best.rows, best.grid, 'auto', cands));
  variants.push(await runVariant('warped16-manual', m, 10, { cx: 220, cy: 180, cw: 280, ch: 280 }, 'manual'));
}
// 16: first warp variant (v1, clipped edges) with same derived grid.
variants.push(await runVariant('warped16-v1-manual', get('warped16_v1'), 10,
  { cx: 220, cy: 180, cw: 280, ch: 280 }, 'manual'));
// 01: mild photo-of-screen tilt control.
{
  const m = get('orig01');
  const data = new Uint8ClampedArray(await Bun.file(FIX + '/' + m.raw).arrayBuffer());
  const img: C.RgbaImage = { width: m.width, height: m.height, data };
  const { best, cands } = bestAuto(img);
  variants.push(await runVariant('orig01-auto', m, best.rows, best.grid, 'auto', cands));
  variants.push(await runVariant('orig01-manual', m, 10, L.grid?.['01-reddit-1x4wbxj.jpeg']!, 'manual'));
}
{
  const m = get('warped01');
  const data = new Uint8ClampedArray(await Bun.file(FIX + '/' + m.raw).arrayBuffer());
  const img: C.RgbaImage = { width: m.width, height: m.height, data };
  const { best, cands } = bestAuto(img);
  variants.push(await runVariant('warped01-auto', m, best.rows, best.grid, 'auto', cands));
}

const sha = Bun.spawnSync(['sha256sum', ROOT + 'src/lib/recognizeCore.ts']).stdout.toString().trim().split(/\s+/)[0];
const diffHash = Bun.spawnSync(['bash', '-c', 'git diff src/lib/recognizeCore.ts | sha256sum'], { cwd: ROOT })
  .stdout.toString().trim().split(/\s+/)[0];
const coreDate = Bun.spawnSync(['bash', '-c', 'date -u +%Y-%m-%dT%H:%M:%SZ']).stdout.toString().trim();

const result = {
  coreSha256: sha, coreGitDiffSha256: diffHash, runUtc: coreDate,
  templates: templates.length,
  variants,
};
await Bun.write(OUT, JSON.stringify(result, null, 2) + '\n');

console.log(`recognizeCore.ts sha256=${sha} gitDiffSha256=${diffHash} runUtc=${coreDate} templates=${templates.length}`);
console.log('');
console.log('=== SUMMARY ===');
console.log('variant | rows | grid | source | mean | ok/check/none/empty | topHalf mean/okFrac | bottomHalf mean/okFrac | labeled top1 / okPrec (top / bottom)');
for (const v of variants) {
  const lab = (h: HalfStat) => h.labeled ? `${h.top1}/${h.labeled} / ${fmt(h.okPrecision, 2)}` : '-';
  console.log([
    v.name, v.rows, fmtGrid(v.grid), v.gridSource, fmt(v.meanScore),
    `${v.ok}/${v.check}/${v.none}/${v.empty}`,
    `${fmt(v.topHalf.mean)} / ${fmt(v.topHalf.okFrac)}`,
    `${fmt(v.bottomHalf.mean)} / ${fmt(v.bottomHalf.okFrac)}`,
    `${lab(v.topHalf)} | ${lab(v.bottomHalf)}`,
  ].join(' | '));
}
console.log('');
console.log('=== PER-ROW (row 1 = bottom, row 10 = top) ===');
for (const v of variants) {
  console.log(`-- ${v.name} (${v.rows} rows, ${v.gridSource}) --`);
  console.log('row | mean | ok | check | none | empty | labeled | top1 | okCorrect/okDen');
  for (const r of [...v.perRow].reverse()) {
    console.log([r.row, fmt(r.mean), r.ok, r.check, r.none, r.empty, r.labeled, r.top1,
      `${r.okCorrect}/${r.okDen}`].join(' | '));
  }
}
console.log('');
console.log('results -> ' + OUT);