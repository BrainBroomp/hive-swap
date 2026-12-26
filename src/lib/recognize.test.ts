import { describe, expect, test } from 'bun:test';
import { cellCenter, hexPoints } from './hive';
import fixturesJson from './recognize.fixtures.json';
import {
  COLOR_MID,
  COLOR_OK,
  EMPTY_COLOR_DEV_MAX,
  EMPTY_DARK_FRAC_MAX,
  EMPTY_EDGE_MAX,
  autoDetectGridCore,
  buildTemplatesFromPatches,
  clampGrid,
  colorCheckBucket,
  colorCheckForBeeCore,
  defaultGrid,
  descriptorFromRgba,
  emptyMetricsFromRgba,
  giftedProbFromFeatures,
  giftedRingFeatures,
  isGold,
  isPatchEmpty,
  maskedNcc,
  mutationFeatures,
  mutationHintFromFeatures,
  mutationProbFromFeatures,
  recognizeCellsCore,
  recognizePatchCore,
  refineGridByIconsCore,
  samplePatch,
  summarizeRecognition,
} from './recognizeCore';
import type { GridParams, RgbaImage, TemplatePatch } from './recognizeCore';

interface Fixture {
  bee: string;
  src: number;
  rgbaB64: string;
}

const fixtures = fixturesJson as Fixture[];
const patches: TemplatePatch[] = fixtures.map((f) => ({
  bee: f.bee,
  src: f.src,
  rgba: new Uint8ClampedArray(Buffer.from(f.rgbaB64, 'base64')),
}));
const templates = buildTemplatesFromPatches(patches);

/** Wraps a 32x32 patch in a 32x32 image so samplePatch at ch=32/0.72 is identity. */
const CH = 32 / 0.72;
function patchImage(rgba: Uint8ClampedArray): RgbaImage {
  return { width: 32, height: 32, data: rgba };
}

describe('recognizeCore fixtures', () => {
  test('all 56 templates decode to 32x32 RGBA covering 46 bees', () => {
    expect(patches.length).toBe(56);
    expect(new Set(patches.map((p) => p.bee)).size).toBe(46);
    for (const p of patches) expect(p.rgba.length).toBe(32 * 32 * 4);
  });

  test('descriptorFromRgba is deterministic', () => {
    const a = descriptorFromRgba(patches[0].rgba);
    const b = descriptorFromRgba(patches[0].rgba);
    expect(Array.from(a.rgb)).toEqual(Array.from(b.rgb));
    expect(Array.from(a.edge)).toEqual(Array.from(b.edge));
    expect(Array.from(a.hist)).toEqual(Array.from(b.hist));
    expect(Array.from(a.innerHist)).toEqual(Array.from(b.innerHist));
    expect(a.box).toEqual(b.box);
    expect(a.mean).toEqual(b.mean);
    expect(a.innerMean).toEqual(b.innerMean);
  });

  test('samplePatch at integer-aligned 32x32 crop is identity', () => {
    const out = samplePatch(patchImage(patches[0].rgba), 16, 16, CH, 0, 0);
    for (let i = 0; i < patches[0].rgba.length; i++) {
      expect(out[i]).toBe(patches[0].rgba[i]);
    }
  });

  test('self-match accuracy on template patches', () => {
    let real = 0;
    let realTotal = 0;
    let synth = 0;
    let synthTotal = 0;
    const misses: string[] = [];
    for (const p of patches) {
      const r = recognizePatchCore(patchImage(p.rgba), 16, 16, CH, templates);
      const hit = r.top[0]?.bee === p.bee;
      if (p.src < 1000) {
        realTotal++;
        if (hit) real++;
      } else {
        synthTotal++;
        if (hit) synth++;
      }
      if (!hit) misses.push(`${p.bee}(src=${p.src})->${r.top[0]?.bee ?? '-'}`);
    }
    console.log(`self-match real=${real}/${realTotal} synth=${synth}/${synthTotal} misses=${misses.join(', ')}`);
    expect(real / realTotal).toBeGreaterThanOrEqual(0.9);
    expect((real + synth) / patches.length).toBeGreaterThanOrEqual(0.8);
  });

  test('empty detection calibration: solid fills vs all template patches', () => {
    const solidFill = (r: number, g: number, b: number): Uint8ClampedArray => {
      const out = new Uint8ClampedArray(32 * 32 * 4);
      for (let i = 0; i < 32 * 32; i++) {
        out[i * 4] = r;
        out[i * 4 + 1] = g;
        out[i * 4 + 2] = b;
        out[i * 4 + 3] = 255;
      }
      return out;
    };
    let solidMaxEdge = 0;
    let solidMaxDev = 0;
    let solidMaxDark = 0;
    let darkFills = 0;
    for (const p of patches) {
      const box = descriptorFromRgba(p.rgba).box.map((c) => Math.round(c * 255));
      const lum = (0.299 * box[0] + 0.587 * box[1] + 0.114 * box[2]) / 255;
      if (lum < 0.4) {
        // Dark solid fills are excluded by the darkFrac < 0.06 guard.
        const dark = solidFill(box[0], box[1], box[2]);
        expect(emptyMetricsFromRgba(dark).darkFrac).toBeGreaterThanOrEqual(EMPTY_DARK_FRAC_MAX);
        darkFills++;
        continue;
      }
      const fill = solidFill(box[0], box[1], box[2]);
      const m = emptyMetricsFromRgba(fill);
      solidMaxEdge = Math.max(solidMaxEdge, m.edgeInner);
      solidMaxDev = Math.max(solidMaxDev, m.colorDev);
      solidMaxDark = Math.max(solidMaxDark, m.darkFrac);
      const r = recognizePatchCore(patchImage(fill), 16, 16, CH, templates);
      expect(r.status).toBe('empty');
      expect(r.bee).toBeNull();
      expect(r.empty).toBe(true);
    }
    let tplMinEdge = Infinity;
    let tplEmpty = 0;
    for (const p of patches) {
      const m = emptyMetricsFromRgba(p.rgba);
      tplMinEdge = Math.min(tplMinEdge, m.edgeInner);
      if (isPatchEmpty(m)) tplEmpty++;
      const r = recognizePatchCore(patchImage(p.rgba), 16, 16, CH, templates);
      expect(r.status).not.toBe('empty');
      expect(r.empty).toBe(false);
    }
    console.log(
      `empty calibration: solid max edge=${solidMaxEdge.toFixed(4)} dev=${solidMaxDev.toFixed(4)} dark=${solidMaxDark.toFixed(4)}; template min edge=${tplMinEdge.toFixed(4)}`,
    );
    expect(darkFills).toBeGreaterThan(0);
    expect(solidMaxEdge).toBeLessThan(EMPTY_EDGE_MAX);
    expect(solidMaxDev).toBeLessThan(EMPTY_COLOR_DEV_MAX);
    expect(solidMaxDark).toBeLessThan(EMPTY_DARK_FRAC_MAX);
    expect(tplMinEdge).toBeGreaterThan(EMPTY_EDGE_MAX);
    expect(tplEmpty).toBe(0);
  });

  test('colorCheckForBeeCore: matching bee beats a different box cluster', () => {
    const p = patches.find((x) => x.bee === 'Basic' && x.src < 1000)!;
    const img = patchImage(p.rgba);
    const match = colorCheckForBeeCore(img, 16, 16, CH, 'Basic', templates)!;
    const wrong = colorCheckForBeeCore(img, 16, 16, CH, 'Crimson', templates)!;
    expect(match).not.toBeNull();
    expect(match.beeSim).toBeGreaterThan(0.7);
    expect(match.beeSim).toBeGreaterThan(wrong.beeSim);
    expect(colorCheckBucket(match.beeSim, match.boxSim)).toBe('match');
    expect(colorCheckBucket(0.2, 0.9)).toBe('bad');
    expect(COLOR_OK).toBeGreaterThan(COLOR_MID);
  });

  test('autoDetectGridCore smoke on synthetic gold blob', () => {
    const W = 480;
    const H = 300;
    const data = new Uint8ClampedArray(W * H * 4);
    // Gold-ish rectangle with hive aspect (5.767 / 10.5 ~ 0.549) at 240-wide scale.
    for (let y = 30; y < 270; y++) {
      for (let x = 174; x < 306; x++) {
        const o = (y * W + x) * 4;
        data[o] = 200;
        data[o + 1] = 160;
        data[o + 2] = 40;
        data[o + 3] = 255;
      }
    }
    const g = autoDetectGridCore({ width: W, height: H, data }, 10);
    for (const v of [g.cx, g.cy, g.cw, g.ch]) expect(Number.isFinite(v)).toBe(true);
    const clamped = clampGrid(g, W, H);
    expect(g.ch).toBeGreaterThanOrEqual(H * 0.03);
    expect(g.ch).toBeLessThanOrEqual(H * 0.2);
    expect(g.cw / g.ch).toBeGreaterThan(0.85);
    expect(g.cw / g.ch).toBeLessThan(1.3);
    expect(clamped.cw).toBe(g.cw);
    const refined = refineGridByIconsCore({ width: W, height: H, data }, 10, g);
    for (const v of [refined.cx, refined.cy, refined.cw, refined.ch]) expect(Number.isFinite(v)).toBe(true);
    const def = defaultGrid(W, H, 10);
    expect(def.ch).toBeGreaterThan(0);
    expect(isGold(200, 160, 40)).toBe(true);
    expect(isGold(30, 30, 30)).toBe(false);
  });

  test('summarizeRecognition counts ok/check/none and empty separately', () => {
    const recs = [
      { bee: 'Basic', score: 0.9, status: 'ok' as const, top: [] },
      { bee: 'Bear', score: 0.5, status: 'check' as const, top: [] },
      { bee: null, score: 0.1, status: 'empty' as const, top: [], empty: true },
      null,
    ];
    const edited = [{ bee: 'Basic', gifted: false, mutation: null }, null, null, null];
    expect(summarizeRecognition(recs, edited, 4)).toEqual({ ok: 1, check: 1, none: 2, empty: 1 });
  });
});
/** Renders a 32x32 template patch into a cell at (cx, cy) with nearest sampling. */
function pastePatch(
  img: RgbaImage,
  patch: Uint8ClampedArray,
  cx: number,
  cy: number,
  ch: number,
  rowsRange?: [number, number],
): void {
  const srcSize = 0.72 * ch;
  const x0 = cx - srcSize / 2;
  const y0 = cy - srcSize / 2;
  const step = srcSize / 32;
  const [r0, r1] = rowsRange ?? [0, 32];
  for (let py = r0; py < r1; py++) {
    for (let px = 0; px < 32; px++) {
      const tx = Math.floor(x0 + (px + 0.5) * step);
      const ty = Math.floor(y0 + (py + 0.5) * step);
      if (tx < 0 || tx >= img.width || ty < 0 || ty >= img.height) continue;
      const o = (ty * img.width + tx) * 4;
      const s = (py * 32 + px) * 4;
      img.data[o] = patch[s];
      img.data[o + 1] = patch[s + 1];
      img.data[o + 2] = patch[s + 2];
      img.data[o + 3] = 255;
    }
  }
}

function solidFill(img: RgbaImage, x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]): void {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(img.height, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(img.width, Math.ceil(x1)); x++) {
      const o = (y * img.width + x) * 4;
      img.data[o] = rgb[0];
      img.data[o + 1] = rgb[1];
      img.data[o + 2] = rgb[2];
      img.data[o + 3] = 255;
    }
  }
}

function hiveImage(rows: number, ch: number, margin = 8): { img: RgbaImage; grid: GridParams } {
  const cw = ch * 1.0814;
  const W = Math.ceil(5 * cw + 2 * margin);
  const H = Math.ceil((rows + 0.5) * ch + 2 * margin);
  const img: RgbaImage = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
  solidFill(img, 0, 0, W, H, [205, 205, 195]);
  const grid: GridParams = { cx: cw / 2 + margin, cy: ch / 2 + margin + ch / 2, cw, ch };
  return { img, grid };
}

describe('recognizeCellsCore hive-wide inference', () => {
  test('synthetic 5x10 hive: repeated bees, singletons, empties and occlusion', () => {
    const ch = 64;
    const rows = 10;
    const size = rows * 5;
    const { img, grid } = hiveImage(rows, ch);
    const byBee = (bee: string): TemplatePatch[] => patches.filter((p) => p.bee === bee);
    const vector = byBee('Vector');
    const precise = byBee('Precise');
    const singletons = ['Basic', 'Bear', 'Bomber', 'Bumble', 'Hasty', 'Honey', 'Music', 'Riley'].map(byBee);
    const expected: (string | null)[] = new Array(size).fill(null);
    let k = 0;
    for (let n = 0; n < 10; n++) {
      const p = vector[n % vector.length];
      const { x, y } = cellCenter(k, rows, grid);
      pastePatch(img, p.rgba, x, y, ch);
      expected[k] = p.bee;
      k++;
    }
    for (let n = 0; n < 6; n++) {
      const p = precise[n % precise.length];
      const { x, y } = cellCenter(k, rows, grid);
      pastePatch(img, p.rgba, x, y, ch);
      expected[k] = p.bee;
      k++;
    }
    for (const list of singletons) {
      const p = list[0];
      const { x, y } = cellCenter(k, rows, grid);
      pastePatch(img, p.rgba, x, y, ch);
      expected[k] = p.bee;
      k++;
    }
    // Occluded Vector: top 40% of the patch replaced by Riley pixels.
    const occludedIdx = k++;
    {
      const { x, y } = cellCenter(occludedIdx, rows, grid);
      pastePatch(img, vector[0].rgba, x, y, ch);
      pastePatch(img, byBee('Riley')[0].rgba, x, y, ch, [0, 13]);
      expected[occludedIdx] = 'Vector';
    }
    // Remaining cells are solid empty slots (including at least 2 explicit checks).
    const emptyChecks: number[] = [];
    for (; k < size; k++) {
      const { x, y } = cellCenter(k, rows, grid);
      solidFill(img, x - grid.cw * 0.5, y - grid.ch * 0.5, x + grid.cw * 0.5, y + grid.ch * 0.5, [205, 205, 195]);
      expected[k] = null;
      if (emptyChecks.length < 2) emptyChecks.push(k);
    }

    const recs = recognizeCellsCore(img, grid, size, templates);
    let correct = 0;
    let total = 0;
    const misses: string[] = [];
    for (let i = 0; i < size; i++) {
      if (!expected[i]) {
        expect(recs[i].status).toBe('empty');
        expect(recs[i].bee).toBeNull();
        continue;
      }
      total++;
      if (recs[i].top[0]?.bee === expected[i]) correct++;
      else misses.push(`slot${i}:${expected[i]}->${recs[i].top[0]?.bee ?? '-'}`);
    }
    console.log(`synthetic hive top1=${correct}/${total} misses=${misses.join(', ')}`);
    expect(correct / total).toBeGreaterThanOrEqual(0.9);
    expect(recs[occludedIdx].top[0]?.bee).toBe('Vector');
    for (const i of emptyChecks) expect(recs[i].status).toBe('empty');
    for (const r of recs) expect(r.giftedProb ?? 0).toBeLessThan(0.01);
    expect(recs.every((r) => r.scores?.length === 46)).toBe(true);
  });

  test('EM non-degradation on all 56 fixture patches in a synthetic hive', () => {
    const ch = 64;
    const rows = 12;
    const size = rows * 5;
    const { img, grid } = hiveImage(rows, ch);
    for (let i = 0; i < patches.length; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      pastePatch(img, patches[i].rgba, x, y, ch);
    }
    const recs = recognizeCellsCore(img, grid, size, templates);
    let real = 0, realTotal = 0, synth = 0, synthTotal = 0;
    const misses: string[] = [];
    for (let i = 0; i < patches.length; i++) {
      const hit = recs[i].top[0]?.bee === patches[i].bee;
      if (patches[i].src < 1000) { realTotal++; if (hit) real++; }
      else { synthTotal++; if (hit) synth++; }
      if (!hit) misses.push(`${patches[i].bee}(${patches[i].src})->${recs[i].top[0]?.bee ?? '-'}`);
    }
    console.log(`EM hive self-match real=${real}/${realTotal} synth=${synth}/${synthTotal} misses=${misses.join(', ')}`);
    expect(real).toBe(24);
    expect(synth).toBeGreaterThanOrEqual(30);
  });

  test('maskedNcc ignores a strong occlusion block', () => {
    const clean = patches.find((p) => p.bee === 'Vector' && p.src < 1000)!.rgba;
    const occluded = new Uint8ClampedArray(clean);
    for (let y = 0; y < 10; y++) {
      for (let x = 0; x < 10; x++) {
        const o = (y * 32 + x) * 4;
        occluded[o] = 255; occluded[o + 1] = 0; occluded[o + 2] = 0;
      }
    }
    const m = maskedNcc(occluded, clean)!;
    expect(m).not.toBeNull();
    expect(m.maskedFrac).toBeGreaterThanOrEqual(0.05);
    expect(m.maskedFrac).toBeLessThanOrEqual(0.45);
    expect(m.score).toBeGreaterThan(0.8);
  });
});
/** Draws a filled rounded rectangle (box) for one cell. */
function drawBox(img: RgbaImage, cx: number, cy: number, cw: number, ch: number, rgb: [number, number, number]): void {
  const hw = cw * 0.42;
  const hh = ch * 0.42;
  const rad = ch * 0.12;
  for (let y = Math.max(0, Math.floor(cy - hh)); y <= Math.min(img.height - 1, Math.ceil(cy + hh)); y++) {
    for (let x = Math.max(0, Math.floor(cx - hw)); x <= Math.min(img.width - 1, Math.ceil(cx + hw)); x++) {
      const dx = Math.max(Math.abs(x - cx) - (hw - rad), 0);
      const dy = Math.max(Math.abs(y - cy) - (hh - rad), 0);
      if (Math.hypot(dx, dy) > rad) continue;
      const o = (y * img.width + x) * 4;
      img.data[o] = rgb[0];
      img.data[o + 1] = rgb[1];
      img.data[o + 2] = rgb[2];
      img.data[o + 3] = 255;
    }
  }
}

function drawHexRing(
  img: RgbaImage,
  cx: number,
  cy: number,
  cw: number,
  ch: number,
  edges: number[],
  rgb: [number, number, number],
): void {
  const pts = hexPoints(cx, cy, cw * 1.03, ch * 1.03)
    .split(' ')
    .map((pair) => pair.split(',').map(Number) as [number, number]);
  for (const e of edges) {
    const [ax, ay] = pts[e];
    const [bx, by] = pts[(e + 1) % 6];
    for (let k = 0; k <= 200; k++) {
      const t = k / 200;
      const px = Math.round(ax + (bx - ax) * t);
      const py = Math.round(ay + (by - ay) * t);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = px + dx, y = py + dy;
          if (x < 0 || x >= img.width || y < 0 || y >= img.height) continue;
          const o = (y * img.width + x) * 4;
          img.data[o] = rgb[0];
          img.data[o + 1] = rgb[1];
          img.data[o + 2] = rgb[2];
          img.data[o + 3] = 255;
        }
      }
    }
  }
}

describe('gifted ring classifier', () => {
  test('full gold ring > 0.85 > partial ring > no ring', () => {
    const W = 465, H = 430, rows = 5, size = 25;
    const cw = 93, ch = 78;
    const img: RgbaImage = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
    solidFill(img, 0, 0, W, H, [90, 80, 60]);
    const grid: GridParams = { cx: cw / 2, cy: ch, cw, ch };
    const gold: [number, number, number] = [255, 210, 40];
    const fullIdx: number[] = [];
    const partialIdx: number[] = [];
    const noneIdx: number[] = [];
    for (let i = 0; i < size; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      drawBox(img, x, y, cw, ch, [150, 170, 180]);
      if (i % 5 === 0) {
        drawHexRing(img, x, y, cw, ch, [0, 1, 2, 3, 4, 5], gold);
        fullIdx.push(i);
      } else if (i % 5 === 1) {
        drawHexRing(img, x, y, cw, ch, [0, 1], gold);
        partialIdx.push(i);
      } else {
        noneIdx.push(i);
      }
    }
    const recs = recognizeCellsCore(img, grid, size, templates);
    const mean = (list: number[]) => list.reduce((a, i) => a + (recs[i].giftedProb ?? 0), 0) / list.length;
    const pFull = mean(fullIdx), pPartial = mean(partialIdx), pNone = mean(noneIdx);
    console.log(`gifted probs: full=${pFull.toFixed(4)} partial=${pPartial.toFixed(4)} none=${pNone.toFixed(4)}`);
    expect(pFull).toBeGreaterThan(0.85);
    expect(pPartial).toBeLessThan(0.85);
    expect(pNone).toBeLessThan(pPartial);
    expect(giftedProbFromFeatures(giftedRingFeatures(img, grid, fullIdx[0], 0, rows), 39)).toBe(0);
  });
});

describe('mutation digit classifier', () => {
  test('white digit -> low prob; red -> Attack; cyan -> Movespeed', () => {
    const rows = 5, size = 25, ch = 64, cw = ch * 1.0814;
    const { img, grid } = hiveImage(rows, ch);
    for (let i = 0; i < size; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      drawBox(img, x, y, cw, ch, [150, 170, 180]);
    }
    const paintRoi = (idx: number, rgb: [number, number, number]): void => {
      const { x: cx, y: cy } = cellCenter(idx, rows, grid);
      for (let y = Math.floor(cy + 0.16 * ch); y <= Math.ceil(cy + 0.50 * ch); y++) {
        for (let x = Math.floor(cx - 0.38 * cw); x <= Math.ceil(cx + 0.06 * cw); x++) {
          if (x < 0 || x >= img.width || y < 0 || y >= img.height) continue;
          const o = (y * img.width + x) * 4;
          img.data[o] = rgb[0];
          img.data[o + 1] = rgb[1];
          img.data[o + 2] = rgb[2];
          img.data[o + 3] = 255;
        }
      }
    };
    paintRoi(0, [255, 255, 255]);
    paintRoi(1, [232, 58, 54]);
    paintRoi(2, [79, 184, 240]);

    const fWhite = mutationFeatures(img, grid, 0, rows);
    const fRed = mutationFeatures(img, grid, 1, rows);
    const fCyan = mutationFeatures(img, grid, 2, rows);
    const pWhite = mutationProbFromFeatures(fWhite);
    const pRed = mutationProbFromFeatures(fRed);
    const pCyan = mutationProbFromFeatures(fCyan);
    const hRed = mutationHintFromFeatures(fRed, pRed);
    const hCyan = mutationHintFromFeatures(fCyan, pCyan);
    console.log(
      `mutation: white=${pWhite.toFixed(4)} red=${pRed.toFixed(4)}(${hRed?.group},${hRed?.confidence.toFixed(3)}) cyan=${pCyan.toFixed(4)}(${hCyan?.group},${hCyan?.confidence.toFixed(3)})`,
    );
    expect(pWhite).toBeLessThan(0.3);
    expect(pRed).toBeGreaterThan(0.7);
    expect(hRed?.group).toBe('Attack');
    expect(hRed?.confidence).toBeGreaterThanOrEqual(0.75);
    expect(hCyan?.group).toBe('Movespeed');
    expect(hCyan?.confidence).toBeGreaterThanOrEqual(0.75);
    expect(mutationProbFromFeatures({ ...fWhite, brightCount: 2 })).toBe(0);
  });
});