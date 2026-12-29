import { describe, expect, test } from 'bun:test';
import { cellCenter, hexPoints } from './hive';
import fixturesJson from './recognize.fixtures.json';
import {
  BEE_IDS,
  CELL_ASPECT,
  COLOR_MID,
  COLOR_OK,
  EM_MAX_DELTA,
  EM_OK_SCORE,
  MASKED_FLIP_MARGIN,
  tieVisualClusters,
  OK_MARGIN,
  OK_SCORE,
  EMPTY_COLOR_DEV_MAX,
  EMPTY_DARK_FRAC_MAX,
  EMPTY_EDGE_MAX,
  GIFTED_MIN_CH,
  GIFTED_PROB_THRESHOLD,
  MUTATION_CONFIDENCE_CAP,
  MUTATION_HINT_THRESHOLD,
  assertRgbaImage,
  autoDetectGridCore,
  autoDetectGridWithDiagnosticsCore,
  downscaleRgba,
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
  perspectiveWarnCore,
  recognizeCellsCore,
  recognizeCellsCoreAsync,
  RecognitionAbortedError,
  recognizePatchCore,
  refineGridByIconsCore,
  SYNTH_SRC_BASE,
  samplePatch,
  summarizeRecognition,
} from './recognizeCore';
import type { GridParams, RgbaImage, TemplatePatch } from './recognizeCore';

interface Fixture {
  bee: string;
  src: number;
  kind?: 'synthcomp';
  rgbaB64: string;
}

const fixtures = fixturesJson as Fixture[];
const patches: TemplatePatch[] = fixtures
  .filter((f) => !f.kind)
  .map((f) => ({
    bee: f.bee,
    src: f.src,
    rgba: new Uint8ClampedArray(Buffer.from(f.rgbaB64, 'base64')),
  }));
const synthcomps = fixtures.filter((f) => f.kind === 'synthcomp');
const templates = buildTemplatesFromPatches(patches);

/** Wraps a 32x32 patch in a 32x32 image so samplePatch at ch=32/0.72 is identity. */
const CH = 32 / 0.72;
function patchImage(rgba: Uint8ClampedArray): RgbaImage {
  return { width: 32, height: 32, data: rgba };
}

describe('recognizeCore fixtures', () => {
  test('all 56 templates + 14 synthcomp fixtures decode to 32x32 RGBA covering 46 bees', () => {
    expect(patches.length).toBe(56);
    expect(new Set(patches.map((p) => p.bee)).size).toBe(46);
    expect(synthcomps.length).toBe(14);
    for (const f of fixtures) expect(Buffer.from(f.rgbaB64, 'base64').length).toBe(32 * 32 * 4);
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

  test('area-average sampling: 8x downscale matches analytic footprint mean and beats point bilinear', () => {
    // 256x256 checkerboard-ish pattern: 8x8 blocks alternating 40/200 plus a
    // 1px white (255) grid line at every multiple of 8.
    const W = 256;
    const H = 256;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = x % 8 === 0 || y % 8 === 0 ? 255 : (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0 ? 40 : 200;
        const o = (y * W + x) * 4;
        data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = 255;
      }
    }
    const img: RgbaImage = { width: W, height: H, data };
    const ch = 256 / 0.60; // V4 large-cell crop: srcSize = 256, step = 8 exactly
    const out = samplePatch(img, 128, 128, ch, 0, 0);
    // Output pixel (16,16) covers source [128,136) x [128,136]: block base 40
    // plus 15 grid-line pixels (8 + 8 - 1 overlap) raised to 255.
    const analytic = 40 + (15 * (255 - 40)) / 64;
    const area = out[(16 * 32 + 16) * 4];
    // Legacy point-bilinear taps (131.5, 131.5) -> 2x2 taps all inside the block.
    const bilinear = 40;
    console.log(`area sampling: area=${area.toFixed(2)} analytic=${analytic.toFixed(2)} bilinear=${bilinear}`);
    expect(Math.abs(area - analytic)).toBeLessThan(1);
    expect(Math.abs(area - bilinear)).toBeGreaterThan(20);
  });

  test('area-average sampling golden: 160px synthetic cell scores >= old bilinear', () => {
    // Build a 160px synthetic cell: solid box + dark ellipse face + white rect digits.
    const S = 160;
    const data = new Uint8ClampedArray(S * S * 4);
    const box: [number, number, number] = [193, 215, 199];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        let rgb = box;
        // Dark ellipse face centred at (80, 74), radii (34, 40).
        const ex = (x - 80) / 34;
        const ey = (y - 74) / 40;
        if (ex * ex + ey * ey <= 1) rgb = [32, 30, 38];
        // White eye/digit rectangles.
        if ((x >= 62 && x < 72 && y >= 58 && y < 70) || (x >= 88 && x < 98 && y >= 58 && y < 70)) {
          rgb = [245, 245, 240];
        }
        if (x >= 26 && x < 48 && y >= 112 && y < 138) rgb = [250, 250, 245];
        const o = (y * S + x) * 4;
        data[o] = rgb[0]; data[o + 1] = rgb[1]; data[o + 2] = rgb[2]; data[o + 3] = 255;
      }
    }
    const img: RgbaImage = { width: S, height: S, data };
    const ch = S / 0.60; // V4 large-cell crop: srcSize = 160, step = 5
    const ideal = downscaleRgba(img, 32, 32).data;
    const tpls = buildTemplatesFromPatches([
      { bee: 'Basic', src: 9001, rgba: new Uint8ClampedArray(ideal) },
      { bee: 'Precise', src: 9002, rgba: patches.find((p) => p.bee === 'Precise' && p.src < 1000)!.rgba },
      { bee: 'Vector', src: 9003, rgba: patches.find((p) => p.bee === 'Vector' && p.src < 1000)!.rgba },
      { bee: 'Honey', src: 9004, rgba: patches.find((p) => p.bee === 'Honey' && p.src < 1000)!.rgba },
    ]);
    const tpl = tpls[0];
    // Zero-shift full-score formula (W_RGB/W_EDGE/W_COLOR + colour similarity).
    // V4 masks the upper-left digit ROI for ch>=50, matching recognizePatchCore.
    const scoreOf = (rgba: Uint8ClampedArray): number => {
      const d = descriptorFromRgba(rgba, true);
      let rgb = 0, edge = 0;
      for (let i = 0; i < d.rgb.length; i++) rgb += d.rgb[i] * tpl.rgb[i];
      for (let i = 0; i < d.edge.length; i++) edge += d.edge[i] * tpl.edge[i];
      const inter = (a: Float32Array, b: Float32Array, off: number, len: number): number => {
        let s = 0;
        for (let i = 0; i < len; i++) s += Math.min(a[off + i], b[off + i]);
        return s;
      };
      const h = (inter(d.hist, tpl.hist, 0, 12) + inter(d.hist, tpl.hist, 12, 4) + inter(d.hist, tpl.hist, 16, 5)) / 3;
      const boxSim = Math.max(0, 1 - Math.hypot(...d.box.map((c, i) => c - tpl.box[i])) * 1.35);
      const meanSim = Math.max(0, 1 - Math.hypot(...d.mean.map((c, i) => c - tpl.mean[i])) * 1.6);
      const col = 0.55 * h + 0.27 * boxSim + 0.18 * meanSim;
      return 0.6 * rgb + 0.26 * edge + 0.14 * col;
    };
    // Legacy point-bilinear sampler (2x2 taps) for the same cell.
    const oldBilinear = (im: RgbaImage, cx: number, cy: number, c: number, fx: number, fy: number): Uint8ClampedArray => {
      const out = new Uint8ClampedArray(32 * 32 * 4);
      const srcSize = 0.60 * c; // same V4 large-cell crop as samplePatch
      const x0 = cx + fx * c - srcSize / 2;
      const y0 = cy + fy * c - srcSize / 2;
      const step = srcSize / 32;
      for (let y = 0; y < 32; y++) {
        const sy = y0 + (y + 0.5) * step - 0.5;
        const y1 = Math.floor(sy), wy = sy - y1;
        for (let x = 0; x < 32; x++) {
          const sx = x0 + (x + 0.5) * step - 0.5;
          const x1 = Math.floor(sx), wx = sx - x1;
          let r = 0, g = 0, b = 0;
          for (let dy = 0; dy <= 1; dy++) {
            const yy = y1 + dy;
            if (yy < 0 || yy >= im.height) continue;
            for (let dx = 0; dx <= 1; dx++) {
              const xx = x1 + dx;
              if (xx < 0 || xx >= im.width) continue;
              const w = (dy ? wy : 1 - wy) * (dx ? wx : 1 - wx);
              const o = (yy * im.width + xx) * 4;
              r += im.data[o] * w; g += im.data[o + 1] * w; b += im.data[o + 2] * w;
            }
          }
          const o = (y * 32 + x) * 4;
          out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
        }
      }
      return out;
    };
    const areaScore = scoreOf(samplePatch(img, 80, 80, ch, 0, 0));
    const bilinearScore = scoreOf(oldBilinear(img, 80, 80, ch, 0, 0));
    const rec = recognizePatchCore(img, 80, 80, ch, tpls);
    console.log(`golden 160px cell: area=${areaScore.toFixed(4)} bilinear=${bilinearScore.toFixed(4)} rec=${rec.score.toFixed(4)} top1=${rec.top[0]?.bee}`);
    expect(rec.top[0]?.bee).toBe('Basic');
    expect(areaScore).toBeGreaterThanOrEqual(bilinearScore);
    expect(rec.score).toBeGreaterThanOrEqual(bilinearScore);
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
      // Conservative empty gate: flat fill is empty unless a bee scores >= 0.55.
      if (r.status === 'empty') {
        expect(r.bee).toBeNull();
        expect(r.empty).toBe(true);
        expect(r.score).toBeLessThan(0.55);
      } else {
        expect(r.score).toBeGreaterThanOrEqual(0.55);
      }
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

  test('empty detection recalibration: JPEG-noisy solid fills vs pale bee', () => {
    // Deterministic gaussian noise (Box-Muller + LCG), sigma=6/255 plus a
    // slight vertical gradient (+/-3/255), approximating JPEG-compressed empty
    // slots. Dark fills are still excluded by the darkFrac guard.
    const makeRand = (seed: number): (() => number) => {
      let s = seed >>> 0;
      return () => {
        s = (Math.imul(1664525, s) + 1013904223) >>> 0;
        return s / 4294967296;
      };
    };
    const gauss = (rand: () => number): number =>
      Math.sqrt(-2 * Math.log(Math.max(1e-9, rand()))) * Math.cos(2 * Math.PI * rand());
    const addNoise = (rgba: Uint8ClampedArray, seed: number, fill = false): Uint8ClampedArray => {
      const rand = makeRand(seed);
      const out = new Uint8ClampedArray(rgba);
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          const o = (y * 32 + x) * 4;
          const grad = (y / 31 - 0.5) * 6;
          for (let c = 0; c < 3; c++) {
            const base = fill ? rgba[c] : rgba[o + c];
            out[o + c] = base + grad + gauss(rand) * 6;
          }
          out[o + 3] = 255;
        }
      }
      return out;
    };
    const solid = (rgb: [number, number, number]): Uint8ClampedArray => {
      const out = new Uint8ClampedArray(32 * 32 * 4);
      for (let i = 0; i < 32 * 32; i++) {
        out[i * 4] = rgb[0]; out[i * 4 + 1] = rgb[1]; out[i * 4 + 2] = rgb[2]; out[i * 4 + 3] = 255;
      }
      return out;
    };

    let noisyMaxEdge = 0;
    let noisyMaxDev = 0;
    let noisyMaxDark = 0;
    let minTplEdge = Infinity;
    let minNoisyTplEdge = Infinity;
    for (let i = 0; i < patches.length; i++) {
      const box = descriptorFromRgba(patches[i].rgba).box.map((c) => Math.round(c * 255)) as [number, number, number];
      const lum = (0.299 * box[0] + 0.587 * box[1] + 0.114 * box[2]) / 255;
      if (lum >= 0.4) {
        for (let s = 0; s < 5; s++) {
          const m = emptyMetricsFromRgba(addNoise(solid(box), 10000 * i + s, true));
          noisyMaxEdge = Math.max(noisyMaxEdge, m.edgeInner);
          noisyMaxDev = Math.max(noisyMaxDev, m.colorDev);
          noisyMaxDark = Math.max(noisyMaxDark, m.darkFrac);
          expect(isPatchEmpty(m)).toBe(true);
        }
      }
      minTplEdge = Math.min(minTplEdge, emptyMetricsFromRgba(patches[i].rgba).edgeInner);
      minNoisyTplEdge = Math.min(minNoisyTplEdge, emptyMetricsFromRgba(addNoise(patches[i].rgba, 5000 + i)).edgeInner);
    }

    // Lightest template by innerMean luminance, with the same noise: must not
    // be mistaken for an empty slot (pale-bee override / edge guard).
    const pale = patches.reduce((best, p) => {
      const d = descriptorFromRgba(p.rgba);
      const l = 0.299 * d.innerMean[0] + 0.587 * d.innerMean[1] + 0.114 * d.innerMean[2];
      const bl = 0.299 * best.d.innerMean[0] + 0.587 * best.d.innerMean[1] + 0.114 * best.d.innerMean[2];
      return l > bl ? { p, d } : best;
    }, { p: patches[0], d: descriptorFromRgba(patches[0].rgba) });
    const paleNoisy = addNoise(pale.p.rgba, 777);
    const paleMetrics = emptyMetricsFromRgba(paleNoisy);
    const paleRec = recognizePatchCore(patchImage(paleNoisy), 16, 16, CH, templates);
    console.log(
      `empty recalibration: noisy-empty max edge=${noisyMaxEdge.toFixed(4)} dev=${noisyMaxDev.toFixed(4)} dark=${noisyMaxDark.toFixed(4)}; ` +
      `template min edge=${minTplEdge.toFixed(4)} (noisy ${minNoisyTplEdge.toFixed(4)}); EMPTY_EDGE_MAX=${EMPTY_EDGE_MAX}; ` +
      `pale=${pale.p.bee}/${pale.p.src} score=${paleRec.score.toFixed(4)}`,
    );
    expect(noisyMaxEdge).toBeLessThan(EMPTY_EDGE_MAX);
    expect(minTplEdge).toBeGreaterThan(EMPTY_EDGE_MAX);
    expect(minNoisyTplEdge).toBeGreaterThan(EMPTY_EDGE_MAX);
    expect(noisyMaxDev).toBeLessThan(EMPTY_COLOR_DEV_MAX);
    expect(noisyMaxDark).toBeLessThan(EMPTY_DARK_FRAC_MAX);
    expect(isPatchEmpty(paleMetrics)).toBe(false);
    expect(paleRec.status).not.toBe('empty');
    expect(paleRec.empty).toBe(false);
    expect(paleRec.score).toBeGreaterThanOrEqual(0.85);
  });
  test('conservative empty gate: flat fill is empty only when best < 0.55', () => {
    for (const p of patches.slice(0, 12)) {
      const box = descriptorFromRgba(p.rgba).box.map((c) => Math.round(c * 255)) as [number, number, number];
      const flat = new Uint8ClampedArray(32 * 32 * 4);
      for (let i = 0; i < 32 * 32; i++) {
        flat[i * 4] = box[0]; flat[i * 4 + 1] = box[1]; flat[i * 4 + 2] = box[2]; flat[i * 4 + 3] = 255;
      }
      expect(isPatchEmpty(emptyMetricsFromRgba(flat))).toBe(true);
      const r = recognizePatchCore(patchImage(flat), 16, 16, CH, templates);
      if (r.status === 'empty') expect(r.score).toBeLessThan(0.55);
      else expect(r.score).toBeGreaterThanOrEqual(0.55);
    }
  });

  test('perspectiveWarnCore flags row-spacing distortion and caps ok to check', () => {
    const W = 400;
    const H = 400;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      data[i * 4] = 200; data[i * 4 + 1] = 160; data[i * 4 + 2] = 40; data[i * 4 + 3] = 255;
    }
    // Non-gold icon blobs with strongly shrinking row spacing (perspective).
    const rows = 10;
    const g: GridParams = { cx: 60, cy: 350, cw: 40, ch: 37 };
    for (let row = 0; row < rows; row++) {
      const yy = Math.round(350 - row * (50 - row * 3.5));
      for (let col = 0; col < 5; col++) {
        const xx = Math.round(60 + col * 40);
        for (let dy = -6; dy <= 6; dy++) {
          for (let dx = -6; dx <= 6; dx++) {
            const x = xx + dx;
            const y = yy + dy;
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            const o = (y * W + x) * 4;
            data[o] = 40; data[o + 1] = 90; data[o + 2] = 180; data[o + 3] = 255;
          }
        }
      }
    }
    const img: RgbaImage = { width: W, height: H, data };
    const warn = perspectiveWarnCore(img, g, rows);
    expect(warn.flagged).toBe(true);
    expect(warn.residual).toBeGreaterThan(0.45);
    const recs = recognizeCellsCore(img, g, rows * 5, templates);
    expect(recs.every((r) => r.perspectiveFlagged === true)).toBe(true);
    expect(recs.every((r) => r.status !== 'ok')).toBe(true);
    const emptyImg: RgbaImage = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
    expect(perspectiveWarnCore(emptyImg, g, rows).flagged).toBe(false);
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

  test('synthcomp -> real-crop transfer characterization (leave-one-out)', () => {
    // Classify each synthesized face composite against the FULL template set.
    // Bees whose real anchor was quarantined (Bear, Bumble) have no real
    // template to transfer to, so only the 12 real-anchored bees measure
    // face-composite -> real-crop transfer honestly.
    const realBees = new Set(patches.filter((p) => p.src < SYNTH_SRC_BASE).map((p) => p.bee));
    const results: string[] = [];
    let hits = 0;
    let total = 0;
    for (const f of synthcomps) {
      const rgba = new Uint8ClampedArray(Buffer.from(f.rgbaB64, 'base64'));
      const r = recognizePatchCore(patchImage(rgba), 16, 16, CH, templates);
      const top1 = r.top[0]?.bee ?? '-';
      const realAnchored = realBees.has(f.bee);
      const hit = top1 === f.bee;
      if (realAnchored) {
        total++;
        if (hit) hits++;
      }
      results.push(`${f.bee}${realAnchored ? '' : '(quarantined)'}=${top1}${hit ? '' : ' MISS'}`);
    }
    const allHits = results.filter((s) => !s.includes('MISS')).length;
    console.log(
      `synthcomp transfer (real-anchored)=${hits}/${total}, all=${allHits}/14: ${results.join(', ')}`,
    );
    expect(synthcomps.length).toBe(14);
    expect(total).toBe(12);
    // Characterization floor: measured hits minus 1 (no threshold fudging).
    // Real-anchored transfer is 8/12 (all 14: 9/14); failures: Tadpole,
    // Riley, Basic, Digital (and quarantined Bumble vs its own synth template).
    expect(hits).toBeGreaterThanOrEqual(7);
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

  test('autoDetectGridWithDiagnosticsCore scores recognition hypotheses and refines', () => {
    const W = 600;
    const H = 600;
    const data = new Uint8ClampedArray(W * H * 4);
    // Gold background (hive frame) with dark gaps so gold CCs form one blob.
    for (let i = 0; i < W * H; i++) {
      data[i * 4] = 200;
      data[i * 4 + 1] = 160;
      data[i * 4 + 2] = 40;
      data[i * 4 + 3] = 255;
    }
    const trueGrid: GridParams = { cx: 130, cy: 100, cw: 40, ch: 37 };
    const rows = 10;
    for (let i = 0; i < rows * 5; i++) {
      const { x, y } = cellCenter(i, rows, trueGrid);
      const rgba = patches[i % patches.length].rgba;
      const half = 16;
      for (let py = -half; py < half; py++) {
        for (let px = -half; px < half; px++) {
          const dx = Math.round(x + px);
          const dy = Math.round(y + py);
          if (dx < 0 || dy < 0 || dx >= W || dy >= H) continue;
          const so = ((py + half) * 32 + (px + half)) * 4;
          const do_ = (dy * W + dx) * 4;
          data[do_] = rgba[so];
          data[do_ + 1] = rgba[so + 1];
          data[do_ + 2] = rgba[so + 2];
          data[do_ + 3] = 255;
        }
      }
    }
    const img: RgbaImage = { width: W, height: H, data };
    const diag = autoDetectGridWithDiagnosticsCore(img, rows, templates);
    for (const v of [diag.grid.cx, diag.grid.cy, diag.grid.cw, diag.grid.ch, diag.meanMargin, diag.meanColorSim]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(diag.rows).toBe(rows);
    expect(diag.grid.cw / diag.grid.ch).toBeGreaterThan(0.85);
    expect(diag.grid.cw / diag.grid.ch).toBeLessThan(1.3);
    expect(autoDetectGridCore(img, rows, templates).cw).toBe(diag.grid.cw);
    const empty = autoDetectGridWithDiagnosticsCore({ width: 0, height: 0, data: new Uint8ClampedArray(0) }, rows, templates);
    expect(empty.fellBack).toBe(true);
    expect(empty.lowConfidence).toBe(true);
    expect(empty.grid.cw).toBe(defaultGrid(1000, 600, rows).cw);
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
  alpha = 1,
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
      img.data[o] = img.data[o] * (1 - alpha) + patch[s] * alpha;
      img.data[o + 1] = img.data[o + 1] * (1 - alpha) + patch[s + 1] * alpha;
      img.data[o + 2] = img.data[o + 2] * (1 - alpha) + patch[s + 2] * alpha;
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


describe('leave-one-out synth -> real transfer', () => {
  test('real patches match their own synthcomp as sole template for that bee', () => {
    // Proper LOO: remove X's real entries and add X's synthcomp fixture as
    // X's only template, then classify all of X's real patches. This is the
    // honest proxy for real in-game crops vs synthesized templates.
    const realBees = [...new Set(patches.filter((p) => p.src < SYNTH_SRC_BASE).map((p) => p.bee))].sort();
    let hits = 0;
    let total = 0;
    const perBee: string[] = [];
    for (const bee of realBees) {
      const sc = synthcomps.find((f) => f.bee === bee)!;
      const own = patches.filter((p) => p.bee === bee && p.src < SYNTH_SRC_BASE);
      const loo = [
        ...patches.filter((p) => !(p.bee === bee && p.src < SYNTH_SRC_BASE)),
        { bee, src: sc.src, rgba: new Uint8ClampedArray(Buffer.from(sc.rgbaB64, 'base64')) },
      ];
      const looTemplates = buildTemplatesFromPatches(loo);
      let beeHits = 0;
      for (const p of own) {
        const r = recognizePatchCore(patchImage(p.rgba), 16, 16, CH, looTemplates);
        if (r.bee === bee) beeHits++;
      }
      hits += beeHits;
      total += own.length;
      perBee.push(`${bee}:${beeHits}/${own.length}`);
    }
    console.log(`LOO synth->real: ${hits}/${total}: ${perBee.join(', ')}`);
    expect(realBees.length).toBe(12);
    expect(total).toBe(22);
    // Characterization floor: measured 19/22 after PRUNE_TOP_K=24 (16/22 at 14).
    expect(hits).toBeGreaterThanOrEqual(19);
  });
});

describe('per-bee pruning and synth box downweighting', () => {
  test('per-bee pruning prevents a multi-template bee from crowding out other bees', () => {
    const query = patches.find((p) => p.bee === 'Basic' && p.src < 1000)!;
    const vector = patches.find((p) => p.bee === 'Vector' && p.src < 1000)!;
    // 20 Vector templates with slightly varied box colours + the true Basic
    // template. Template-level top-14 pruning would keep only Vector copies;
    // per-bee pruning keeps Basic among the 14 BEES and scores it fully.
    const tpls = buildTemplatesFromPatches([
      ...Array.from({ length: 20 }, (_, i) => ({
        bee: 'Vector',
        src: i,
        rgba: new Uint8ClampedArray(vector.rgba).map((v, j) => (j % 4 < 3 ? Math.min(255, v + i) : v)),
      })),
      { bee: 'Basic', src: query.src, rgba: query.rgba },
    ]);
    const r = recognizePatchCore(patchImage(query.rgba), 16, 16, CH, tpls);
    console.log(`per-bee pruning: top1=${r.top[0]?.bee} score=${r.score.toFixed(4)} scoresLen=${r.scores?.length}`);
    expect(r.top[0]?.bee).toBe('Basic');
    expect(r.scores?.length).toBe(46);
  });

  test('synth templates skip the box mismatch penalty in colorCheckForBeeCore', () => {
    const synthBee = patches.find((p) => p.src >= SYNTH_SRC_BASE)!;
    const tpls = buildTemplatesFromPatches([synthBee]);
    // Same face silhouette on a deliberately different box colour: boxSim
    // drops, beeSim stays high.
    const box = descriptorFromRgba(synthBee.rgba).box.map((c) => Math.round(c * 255));
    const shifted = new Uint8ClampedArray(synthBee.rgba);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        if (x < 4 || x >= 28) {
          const o = (y * 32 + x) * 4;
          shifted[o] = 255 - box[0];
          shifted[o + 1] = 255 - box[1];
          shifted[o + 2] = 255 - box[2];
        }
      }
    }
    const synthCheck = colorCheckForBeeCore(patchImage(shifted), 16, 16, CH, synthBee.bee, tpls)!;
    const realBee = patches.find((p) => p.bee === 'Basic' && p.src < 1000)!;
    const realCheck = colorCheckForBeeCore(patchImage(realBee.rgba), 16, 16, CH, 'Basic', buildTemplatesFromPatches([realBee]))!;
    console.log(
      `colorCheck: synth beeSim=${synthCheck.beeSim.toFixed(3)} boxSim=${synthCheck.boxSim.toFixed(3)} colorSim=${synthCheck.colorSim.toFixed(3)}; real colorSim=${realCheck.colorSim.toFixed(3)}`,
    );
    expect(synthCheck.boxSim).toBeLessThan(0.5);
    expect(synthCheck.colorSim).toBeCloseTo(synthCheck.beeSim, 6);
    expect(realCheck.colorSim).toBeCloseTo(Math.min(realCheck.beeSim, realCheck.boxSim), 6);
  });
});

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
        if (recs[i].status === 'empty') expect(recs[i].bee).toBeNull();
        else expect(recs[i].score).toBeGreaterThanOrEqual(0.55);
        continue;
      }
      total++;
      if (recs[i].top[0]?.bee === expected[i]) correct++;
      else misses.push(`slot${i}:${expected[i]}->${recs[i].top[0]?.bee ?? '-'}`);
    }
    console.log(`synthetic hive top1=${correct}/${total} misses=${misses.join(', ')}`);
    expect(correct / total).toBeGreaterThanOrEqual(0.9);
    expect(recs[occludedIdx].top[0]?.bee).toBe('Vector');
    for (const i of emptyChecks) {
      expect(recs[i].status === 'empty' || recs[i].score >= 0.55).toBe(true);
    }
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
    expect(realTotal).toBe(22);
    expect(real).toBe(realTotal);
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

describe('hive-wide EM gating and pruned-score floor', () => {
  test('pruned bees carry a floor below the lowest evaluated full score and never win argmax', () => {
    const ch = 64;
    const rows = 5;
    const { img, grid } = hiveImage(rows, ch);
    const p = patches.find((x) => x.bee === 'Honey' && x.src < 1000)!;
    const { x, y } = cellCenter(7, rows, grid);
    pastePatch(img, p.rgba, x, y, ch);
    const r = recognizePatchCore(img, x, y, ch, templates);
    const sc = r.scores!;
    const evaluated = new Set(r.top.map((s) => s.bee));
    const minEval = Math.min(...Array.from(evaluated).map((bee) => sc[BEE_IDS.indexOf(bee)]));
    for (let b = 0; b < BEE_IDS.length; b++) {
      if (!evaluated.has(BEE_IDS[b])) expect(sc[b]).toBeLessThanOrEqual(minEval - 0.0005);
    }
    const argmax = Array.from(sc).indexOf(Math.max(...sc));
    expect(evaluated.has(BEE_IDS[argmax])).toBe(true);
  });

  test('patch-ok cells are frozen against a strongly skewed hive-wide prior', () => {
    const ch = 64;
    const rows = 5;
    const size = rows * 5;
    const { img, grid } = hiveImage(rows, ch);
    const dominant = patches.find((x) => x.bee === 'Vector' && x.src < 1000)!;
    const target = patches.find((x) => x.bee === 'Honey' && x.src < 1000)!;
    const frozenIdx = 12;
    for (let i = 0; i < size; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      pastePatch(img, (i === frozenIdx ? target : dominant).rgba, x, y, ch);
    }
    const { x, y } = cellCenter(frozenIdx, rows, grid);
    const patch = recognizePatchCore(img, x, y, ch, templates);
    expect(patch.status).toBe('ok');
    expect(patch.score).toBeGreaterThanOrEqual(OK_SCORE);
    const recs = recognizeCellsCore(img, grid, size, templates);
    expect(recs[frozenIdx].bee).toBe(patch.bee);
    expect(recs[frozenIdx].status).toBe('ok');
    expect(recs[frozenIdx].score).toBeCloseTo(patch.score, 6);
  });

  test('pairwise EM prior swing is capped at EM_MAX_DELTA', () => {
    const ch = 64;
    const rows = 5;
    const size = rows * 5;
    const { img, grid } = hiveImage(rows, ch);
    const dominant = patches.find((x) => x.bee === 'Vector' && x.src < 1000)!;
    const rare = patches.find((x) => x.bee === 'Hasty' && x.src < 1000)!;
    const clearIdx = 17;
    for (let i = 0; i < size; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      pastePatch(img, (i === clearIdx ? rare : dominant).rgba, x, y, ch);
    }
    const { x, y } = cellCenter(clearIdx, rows, grid);
    const patch = recognizePatchCore(img, x, y, ch, templates);
    expect((patch.top[0]?.score ?? 0) - (patch.top[1]?.score ?? 0)).toBeGreaterThan(0.10);
    const recs = recognizeCellsCore(img, grid, size, templates);
    const adj = recs[clearIdx].scores!;
    const raw = patch.scores!;
    let minSwing = Infinity;
    let maxSwing = -Infinity;
    for (let b = 0; b < BEE_IDS.length; b++) {
      const swing = adj[b] - raw[b];
      if (swing < minSwing) minSwing = swing;
      if (swing > maxSwing) maxSwing = swing;
    }
    expect(maxSwing - minSwing).toBeLessThanOrEqual(EM_MAX_DELTA + 1e-6);
    expect(EM_OK_SCORE).toBeCloseTo(OK_SCORE - EM_MAX_DELTA, 6);
  });

  test('EM-changed winners are capped at check (no EM-only ok promotions)', () => {
    // V4's 0.60*ch crop at ch>=80 makes the ambiguous Hasty/Vector composite a
    // patch 'none', which hive-wide EM promotes to Vector at 'check' only.
    const ch = 80;
    const rows = 5;
    const size = rows * 5;
    const { img, grid } = hiveImage(rows, ch);
    const dominant = patches.find((x) => x.bee === 'Vector' && x.src < 1000)!;
    const rare = patches.find((x) => x.bee === 'Hasty' && x.src < 1000)!;
    for (let i = 0; i < size; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      pastePatch(img, dominant.rgba, x, y, ch);
    }
    // Ambiguous cell: Hasty upper face + Vector lower face, so the patch
    // winner is a weak 'check' and the hive-wide prior promotes Vector.
    const idx = 23;
    const { x, y } = cellCenter(idx, rows, grid);
    solidFill(img, x - grid.cw * 0.5, y - grid.ch * 0.5, x + grid.cw * 0.5, y + grid.ch * 0.5, [205, 205, 195]);
    pastePatch(img, rare.rgba, x, y, ch);
    pastePatch(img, dominant.rgba, x, y, ch, [12, 32]);
    const patchAmbiguous = recognizePatchCore(img, x, y, ch, templates);
    expect(patchAmbiguous.status).not.toBe('ok');
    const recs = recognizeCellsCore(img, grid, size, templates);
    expect(recs[idx].bee).not.toBe(patchAmbiguous.bee);
    expect(recs[idx].status).not.toBe('ok');
    let changed = 0;
    for (let i = 0; i < size; i++) {
      const { x: px, y: py } = cellCenter(i, rows, grid);
      const patch = recognizePatchCore(img, px, py, ch, templates);
      const margin = (patch.top[0]?.score ?? 0) - (patch.top[1]?.score ?? 0);
      const frozen = patch.status === 'ok' && patch.score >= OK_SCORE && margin >= OK_MARGIN;
      if (!frozen && recs[i].bee !== patch.bee) {
        changed++;
        expect(recs[i].status).not.toBe('ok');
      }
    }
    expect(changed).toBeGreaterThan(0);
  });
});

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
    expect(giftedProbFromFeatures(giftedRingFeatures(img, grid, fullIdx[0], 0, rows), GIFTED_MIN_CH - 1)).toBe(0);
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
    // Digit strokes in the upper-left strip: bright bars with a dark outline.
    const paintDigit = (idx: number, rgb: [number, number, number]): void => {
      const { x: cx, y: cy } = cellCenter(idx, rows, grid);
      const put = (x: number, y: number, c: [number, number, number]): void => {
        if (x < 0 || x >= img.width || y < 0 || y >= img.height) return;
        const o = (y * img.width + x) * 4;
        img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
      };
      const x0 = Math.round(cx - 0.45 * cw);
      const y0 = Math.round(cy - 0.38 * ch);
      const w = Math.round(0.28 * cw);
      const h = Math.round(0.42 * ch);
      for (let dy = -2; dy <= h + 2; dy++) {
        for (let dx = -2; dx <= w + 2; dx++) {
          put(x0 + dx, y0 + dy, [20, 20, 25]);
        }
      }
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          // A simple "7" glyph: top bar + right vertical stroke.
          if (dy < Math.max(2, Math.round(h * 0.18)) || dx >= Math.round(w * 0.6)) put(x0 + dx, y0 + dy, rgb);
        }
      }
    };
    paintDigit(0, [255, 255, 255]);
    paintDigit(1, [232, 58, 54]);
    paintDigit(2, [79, 184, 240]);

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
    expect(hRed?.confidence).toBeGreaterThanOrEqual(0.70);
    expect(hCyan?.group).toBe('Movespeed');
    expect(hCyan?.confidence).toBeGreaterThanOrEqual(0.70);
    expect(mutationProbFromFeatures({ ...fWhite, brightCount: 2 })).toBe(0);
  });
});
describe('F02 hive-wide containment (QR-01 / QR-03)', () => {
  test('QR-01: EM prior never boosts a bee above its patch score and pairwise swing <= EM_MAX_DELTA', () => {
    const ch = 64;
    const rows = 10;
    const size = rows * 5;
    const { img, grid } = hiveImage(rows, ch);
    const dominant = patches.find((x) => x.bee === 'Vector' && x.src < 1000)!;
    const rare = patches.find((x) => x.bee === 'Hasty' && x.src < 1000)!;
    const other = patches.find((x) => x.bee === 'Honey' && x.src < 1000)!;
    const rareIdx = 17;
    for (let i = 0; i < size; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      if (i === rareIdx) {
        // Rare bee Hasty wins with a clear margin but score < OK_SCORE,
        // so the cell is not frozen and EM applies its prior to it.
        pastePatch(img, rare.rgba, x, y, ch, [0, 14]);
      } else if (i === 23) {
        pastePatch(img, other.rgba, x, y, ch, [0, 20]);
        pastePatch(img, dominant.rgba, x, y, ch, [20, 32]);
      } else {
        // Non-frozen ambiguous cells keep the soft posterior dominated by Vector.
        pastePatch(img, dominant.rgba, x, y, ch, [0, 20]);
        pastePatch(img, other.rgba, x, y, ch, [20, 32]);
      }
    }
    const { x, y } = cellCenter(rareIdx, rows, grid);
    const patch = recognizePatchCore(img, x, y, ch, templates);
    expect(patch.bee).toBe('Hasty');
    expect(patch.status).toBe('check');
    expect((patch.top[0]?.score ?? 0) - (patch.top[1]?.score ?? 0)).toBeGreaterThan(0.10);
    const recs = recognizeCellsCore(img, grid, size, templates);
    const adj = recs[rareIdx].scores!;
    let minSwing = Infinity;
    let maxSwing = -Infinity;
    for (let b = 0; b < BEE_IDS.length; b++) {
      const swing = adj[b] - patch.scores![b];
      if (swing < minSwing) minSwing = swing;
      if (swing > maxSwing) maxSwing = swing;
    }
    // Old one-sided clamp allowed +0.208 for Vector (pairwise swing 0.268).
    expect(maxSwing).toBeLessThanOrEqual(1e-6);
    expect(maxSwing - minSwing).toBeLessThanOrEqual(EM_MAX_DELTA + 1e-6);
  });

  test('QR-03a: maskedNcc masks the intended worst fraction on quantized/tied residuals', () => {
    const clean = patches.find((p) => p.bee === 'Vector' && p.src < 1000)!.rgba;
    const quantized = new Uint8ClampedArray(clean);
    // A small 6x10 occlusion block (60/1024 = 5.9%) with all other pixels
    // exactly equal: strict > thr masks only 60 pixels (near the 0.05 floor)
    // instead of the intended ~30% worst-residual fraction.
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 10; x++) {
        const o = (y * 32 + x) * 4;
        quantized[o] = 255; quantized[o + 1] = 0; quantized[o + 2] = 0;
      }
    }
    const m = maskedNcc(quantized, clean)!;
    expect(m).not.toBeNull();
    expect(m.maskedFrac).toBeGreaterThanOrEqual(0.28);
    expect(m.maskedFrac).toBeLessThanOrEqual(0.32);
    expect(m.score).toBeGreaterThan(0.8);
  });

  test('QR-03b: masked rescoring rejects low-margin flips but keeps decisive flips', () => {
    const ch = 64;
    const rows = 5;
    const size = rows * 5;
    const vector = patches.find((p) => p.bee === 'Vector' && p.src < 1000)!;
    const honey = patches.find((p) => p.bee === 'Honey' && p.src < 1000)!;
    const riley = patches.find((p) => p.bee === 'Riley' && p.src < 1000)!;
    const build = (
      first: typeof vector,
      second: typeof vector,
      split: number,
      alpha: number,
    ): { img: ReturnType<typeof hiveImage>['img']; grid: ReturnType<typeof hiveImage>['grid'] } => {
      const { img, grid } = hiveImage(rows, ch);
      for (let i = 0; i < size; i++) {
        const { x, y } = cellCenter(i, rows, grid);
        pastePatch(img, first.rgba, x, y, ch, [0, split], alpha);
        pastePatch(img, second.rgba, x, y, ch, [split, 32], alpha);
      }
      return { img, grid };
    };
    // V4's extended digit masking (ch=64) turns Honey top + Riley bottom into
    // decisive flips, while Vector top + Riley bottom at alpha 0.5 produces 5
    // low-margin masked rescoring flips (verified with MASKED_FLIP_MARGIN=0)
    // that the 0.010 gate rejects.
    const weak = build(vector, riley, 20, 0.5);
    const weakTrace: import('./recognizeCore').CellStageTrace[] = [];
    recognizeCellsCore(weak.img, weak.grid, size, templates, weakTrace);
    // Old unconditional acceptance flipped 5 cells here with a post-blend
    // margin of 0.0013; the margin gate rejects all such flips.
    // M was lowered from OK_MARGIN (0.035) to 0.010 because 0.035 regressed
    // the 59-label corpus baseline (33/59 -> 32/59) and 313-label corpus
    // (90/313 -> 89/313 with worse ok-precision); 0.010 is the largest margin
    // preserving baseline accuracy on both corpora (33/59, 90/313).
    expect(MASKED_FLIP_MARGIN).toBe(0.010);
    expect(MASKED_FLIP_MARGIN).toBeLessThan(OK_MARGIN);
    for (const t of weakTrace) expect(t.masked).toBe(t.patch);

    // Honey top + Vector bottom at alpha 0.5 produces decisive (>0.06) flips.
    const strong = build(honey, vector, 20, 0.5);
    const strongTrace: import('./recognizeCore').CellStageTrace[] = [];
    recognizeCellsCore(strong.img, strong.grid, size, templates, strongTrace);
    expect(strongTrace.some((t) => t.patch !== t.masked)).toBe(true);
  });
});

describe('F02 cluster-tie consistency (QR-02)', () => {
  const assertCarriedFields = (r: import('./recognizeCore').CellRecognition): void => {
    if (r.bee === null) {
      expect(r.colorSim).toBeUndefined();
      expect(r.status === 'none' || r.status === 'empty').toBe(true);
      return;
    }
    const bi = BEE_IDS.indexOf(r.bee);
    expect(bi).toBeGreaterThanOrEqual(0);
    expect(r.top[0]?.bee).toBe(r.bee);
    expect(r.top[0]?.score).toBe(r.score);
    expect(r.scores?.[bi]).toBe(r.score);
    expect(r.colorSim).toBe(r.top[0]?.colorSim);
  };

  test('tie updates score/scores/colorSim/top consistently and blocks transitive chaining', () => {
    const len = 32 * 32 * 4;
    const v0 = new Float32Array(len);
    v0[0] = 1;
    const v1 = new Float32Array(len);
    v1[0] = 0.95; v1[1] = Math.sqrt(1 - 0.95 * 0.95);
    const v2 = new Float32Array(len);
    v2[0] = 0.95 * 0.95; v2[1] = 0.95 * Math.sqrt(1 - 0.95 * 0.95);
    v2[2] = Math.sqrt(1 - 0.95 * 0.95);
    // dot(v0,v1)=0.95, dot(v1,v2)=0.95, dot(v0,v2)=0.9025 < CLUSTER_COS_MIN
    const vi = BEE_IDS.indexOf('Vector');
    const hi = BEE_IDS.indexOf('Honey');
    const pi = BEE_IDS.indexOf('Precise');
    const mk = (bee: string | null, status: 'ok' | 'check'): import('./recognizeCore').CellRecognition => {
      const scores = new Float64Array(BEE_IDS.length).fill(0.1);
      scores[vi] = bee === 'Vector' ? 0.9 : 0.7;
      scores[hi] = 0.75;
      scores[pi] = 0.6;
      return {
        bee,
        score: bee === 'Vector' ? 0.9 : 0.75,
        status,
        top: bee === 'Vector'
          ? [{ bee: 'Vector', score: 0.9, source: 'game', colorSim: 0.8 }]
          : [
              { bee: 'Honey', score: 0.75, source: 'game', colorSim: 0.5 },
              { bee: 'Vector', score: 0.7, source: 'game', colorSim: 0.4 },
              { bee: 'Precise', score: 0.6, source: 'game', colorSim: 0.3 },
            ],
        colorSim: bee === 'Vector' ? 0.8 : 0.5,
        scores,
      };
    };
    const recs = [
      mk('Vector', 'ok'),
      mk('Honey', 'check'),
      mk('Honey', 'check'),
    ];
    tieVisualClusters(recs, [v0, v1, v2], [true, false, false]);
    expect(recs[1].bee).toBe('Vector');
    expect(recs[1].score).toBe(0.7);
    expect(recs[1].colorSim).toBe(0.4);
    expect(recs[1].status).toBe('check');
    // Cell 2 is only transitively similar via cell 1: no tie.
    expect(recs[2].bee).toBe('Honey');
    for (const r of recs) assertCarriedFields(r);
  });

  test('final carried fields always correspond to final bee across a synthetic hive', () => {
    const ch = 64;
    const rows = 5;
    const size = rows * 5;
    const { img, grid } = hiveImage(rows, ch);
    const vector = patches.find((p) => p.bee === 'Vector' && p.src < 1000)!;
    const honey = patches.find((p) => p.bee === 'Honey' && p.src < 1000)!;
    for (let i = 0; i < size; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      pastePatch(img, (i % 3 === 0 ? honey : vector).rgba, x, y, ch, i % 5 === 4 ? [0, 14] : undefined);
    }
    const recs = recognizeCellsCore(img, grid, size, templates);
    for (const r of recs) assertCarriedFields(r);
  });
});

describe('F05 patch scoring and pruning (QR-04 / QR-05)', () => {
  test('QR-04: per-bee fine shift refines the runner-up around its own coarse optimum', () => {
    const ch = 64;
    const vector = patches.find((p) => p.bee === 'Vector' && p.src < 1000)!;
    const bubble = patches.find((p) => p.bee === 'Bubble' && p.src < 1000)!;
    const { img, grid } = hiveImage(5, ch);
    const { x, y } = cellCenter(0, 5, grid);
    // Vector at zero shift, Bubble at a +0.03ch fine offset (0.6 alpha).
    pastePatch(img, vector.rgba, x, y, ch);
    const fine = hiveImage(5, ch);
    pastePatch(fine.img, bubble.rgba, x + 0.03 * ch, y, ch);
    for (let i = 0; i < img.data.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        img.data[i + c] = img.data[i + c] * 0.4 + fine.img.data[i + c] * 0.6;
      }
    }
    const r = recognizePatchCore(img, x, y, ch, templates);
    const vb = BEE_IDS.indexOf('Vector');
    const bb = BEE_IDS.indexOf('Bubble');
    // With fine shift only on the global winner, Bubble stays at its coarse
    // score (0.6238) and ties Vector; per-bee refinement lifts it to 0.7488.
    expect(r.scores![bb]).toBeGreaterThan(r.scores![vb] + 0.05);
    expect(r.bee).toBe('Bubble');
  });

  test('QR-05: empty template set returns an explicit sentinel, never fabricated zero scores', () => {
    const ch = 64;
    const vector = patches.find((p) => p.bee === 'Vector' && p.src < 1000)!;
    const { img, grid } = hiveImage(5, ch);
    const { x, y } = cellCenter(0, 5, grid);
    pastePatch(img, vector.rgba, x, y, ch);
    const r = recognizePatchCore(img, x, y, ch, []);
    expect(r.bee).toBeNull();
    expect(r.status === 'none' || r.status === 'empty').toBe(true);
    expect(r.top).toEqual([]);
    expect(r.score).toBe(-1);
    expect(r.scores).toBeDefined();
    for (const s of r.scores!) expect(s).toBe(-1);
  });
});

describe('F06 descriptor construction (QR-10 / R7 / R9)', () => {
  test('digit ROI masking neutralizes upper-left strokes without touching unmasked descriptors', () => {
    const rgba = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < 32 * 32; i++) {
      const o = i * 4;
      rgba[o] = 180; rgba[o + 1] = 200; rgba[o + 2] = 160; rgba[o + 3] = 255;
    }
    // White level-digit strokes with dark outline inside the upper-left ROI.
    for (let y = 2; y < 9; y++) {
      for (let x = 2; x < 10; x++) {
        const o = (y * 32 + x) * 4;
        const digit = (x === 3 || x === 7 || (y === 4 && x >= 3 && x <= 7));
        rgba[o] = digit ? 250 : 20;
        rgba[o + 1] = digit ? 250 : 20;
        rgba[o + 2] = digit ? 245 : 20;
      }
    }
    // A dark feature outside the ROI keeps the Sobel edge vector non-degenerate.
    for (let y = 20; y < 25; y++) {
      for (let x = 20; x < 25; x++) {
        const o = (y * 32 + x) * 4;
        rgba[o] = 30; rgba[o + 1] = 30; rgba[o + 2] = 30;
      }
    }
    const plain = descriptorFromRgba(rgba);
    const masked = descriptorFromRgba(rgba, true);
    // Unmasked path is bit-identical to the default call.
    expect(Array.from(descriptorFromRgba(rgba, false).rgb)).toEqual(Array.from(plain.rgb));
    // Masked ROI contributes zero to RGB and Sobel edge vectors.
    for (let y = 0; y < 12; y++) {
      for (let x = 0; x < 14; x++) {
        const i = y * 32 + x;
        expect(masked.rgb[i * 3]).toBe(0);
        expect(masked.rgb[i * 3 + 1]).toBe(0);
        expect(masked.rgb[i * 3 + 2]).toBe(0);
        expect(masked.edge[i]).toBe(0);
      }
    }
    // Both descriptors remain L2-normalized; box colour is unaffected.
    const norm = (v: Float32Array): number => Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    expect(norm(masked.rgb)).toBeCloseTo(1, 5);
    expect(norm(masked.edge)).toBeCloseTo(1, 5);
    // Box colour shifts slightly because the ROI overlaps the left box strip.
    for (let c = 0; c < 3; c++) expect(masked.box[c]).toBeCloseTo(plain.box[c], 2);
    expect(Array.from(masked.rgb)).not.toEqual(Array.from(plain.rgb));
  });

  test('per-size adaptation tightens the sampled crop for small and large cells', () => {
    const W = 200;
    const H = 200;
    const data = new Uint8ClampedArray(W * H * 4);
    // Vertical boundary at x=90 distinguishes 0.68*ch from 0.72*ch at ch=30.
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        data[o] = x < 90 ? 255 : 0;
        data[o + 1] = 128;
        data[o + 2] = 64;
        data[o + 3] = 255;
      }
    }
    const img: RgbaImage = { width: W, height: H, data };
    const small = samplePatch(img, 100, 100, 30, 0, 0);
    // 0.68*30/2 = 10.2 -> output x=2 centre at 90.89375: bilinear taps x=90
    // (weight 0.106) and x=91 (0) -> ~27. The former 0.72*30 crop centres at
    // 90.3875 -> ~156.
    expect(small[(16 * 32 + 2) * 4]).toBeLessThan(50);
    // Mid cells keep the 0.72*ch crop: 0.72*64/2 = 23.04 -> x=2 at 79.84 < 90 -> 255.
    const mid = samplePatch(img, 100, 100, 64, 0, 0);
    expect(mid[(16 * 32 + 2) * 4]).toBe(255);
  });

  test('V4 crop factors pin 0.68 (ch<=40), 0.72 (40<ch<80) and 0.60 (ch>=80)', () => {
    const W = 200, H = 200;
    const data = new Uint8ClampedArray(W * H * 4);
    // Horizontal ramp: output red channel encodes the sampled source x.
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        data[o] = x; data[o + 1] = 128; data[o + 2] = 64; data[o + 3] = 255;
      }
    }
    const img: RgbaImage = { width: W, height: H, data };
    // x0 = 100 - factor*ch/2; first output pixel's source x reveals the factor.
    expect(samplePatch(img, 100, 100, 30, 0, 0)[0]).toBe(90);  // 0.68*30/2 = 10.2
    expect(samplePatch(img, 100, 100, 64, 0, 0)[0]).toBe(77);  // 0.72*64/2 = 23.04
    expect(samplePatch(img, 100, 100, 100, 0, 0)[0]).toBe(70); // 0.60*100/2 = 30
    expect(samplePatch(img, 100, 100, 120, 0, 0)[0]).toBe(64); // 0.60*120/2 = 36
  });

  test('V4 digit ROI masking extends to large cells (50<=ch<=1000)', () => {
    const W = 200, H = 200;
    const make = (ch: number, stroke: boolean): RgbaImage => {
      const data = new Uint8ClampedArray(W * H * 4);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4;
          data[o] = 180; data[o + 1] = 200; data[o + 2] = 160; data[o + 3] = 255;
        }
      }
      if (stroke) {
        const srcSize = (ch <= 40 ? 0.68 : ch >= 80 ? 0.60 : 0.72) * ch;
        const x0 = 100 - srcSize / 2, y0 = 100 - srcSize / 2, step = srcSize / 32;
        for (let py = 2; py < 9; py++) {
          for (let px = 2; px < 10; px++) {
            const digit = px === 3 || px === 7 || (py === 4 && px >= 3 && px <= 7);
            const tx = Math.floor(x0 + (px + 0.5) * step);
            const ty = Math.floor(y0 + (py + 0.5) * step);
            const o = (ty * W + tx) * 4;
            data[o] = digit ? 250 : 20;
            data[o + 1] = digit ? 250 : 20;
            data[o + 2] = digit ? 245 : 20;
          }
        }
      }
      return { width: W, height: H, data };
    };
    // Below the mask band (ch=30) upper-left digit strokes perturb the score.
    const smallClean = recognizePatchCore(make(30, false), 100, 100, 30, templates);
    const smallStroke = recognizePatchCore(make(30, true), 100, 100, 30, templates);
    expect(smallStroke.top[0].score).not.toBeCloseTo(smallClean.top[0].score, 3);
    // At ch=55, 64, 100 and 120 the ROI is neutralized: identical top-1 score.
    for (const ch of [55, 64, 100, 120]) {
      const clean = recognizePatchCore(make(ch, false), 100, 100, ch, templates);
      const stroke = recognizePatchCore(make(ch, true), 100, 100, ch, templates);
      expect(stroke.top[0].score).toBe(clean.top[0].score);
      expect(stroke.top[0].bee).toBe(clean.top[0].bee);
    }
  });
});

describe('F07 head guards (QR-11 / QR-12)', () => {
  test('gifted/mutation/empty heads never emit NaN on degenerate inputs', () => {
    const img: RgbaImage = { width: 200, height: 200, data: new Uint8ClampedArray(200 * 200 * 4).fill(120) };
    const nanGrid: GridParams = { cx: NaN, cy: NaN, cw: NaN, ch: NaN };
    const zeroGrid: GridParams = { cx: 100, cy: 100, cw: 0, ch: 0 };
    for (const g of [nanGrid, zeroGrid]) {
      const gf = giftedRingFeatures(img, g, 0, NaN, 10);
      expect(Object.values(gf).every(Number.isFinite)).toBe(true);
      expect(giftedProbFromFeatures(gf, g.ch)).toBe(0);
      const mf = mutationFeatures(img, g, 0, 10);
      expect(mf.brightCount).toBe(0);
      expect(mf.hintGroup).toBeNull();
      expect(mutationProbFromFeatures(mf)).toBe(0);
      expect(mutationHintFromFeatures(mf, NaN)).toBeNull();
      const pw = perspectiveWarnCore(img, g, 10);
      expect(pw.flagged).toBe(false);
      expect(Number.isFinite(pw.residual) && Number.isFinite(pw.rowChGradient)).toBe(true);
    }
    expect(giftedProbFromFeatures({
      goldFrac: NaN, continuity: 0, bloom: 0, symmetry: 0, relativeGold: 0, borderNonGoldFrac: 0,
    }, 64)).toBe(0);
    expect(giftedProbFromFeatures({
      goldFrac: 1, continuity: 1, bloom: 1, symmetry: 1, relativeGold: 1, borderNonGoldFrac: 0,
    }, NaN)).toBe(0);
    expect(giftedProbFromFeatures({
      goldFrac: 1, continuity: 1, bloom: 1, symmetry: 1, relativeGold: 1, borderNonGoldFrac: 0,
    }, 64)).toBeGreaterThan(GIFTED_PROB_THRESHOLD);
    expect(isPatchEmpty({ edgeInner: NaN, colorDev: 0, darkFrac: 0 })).toBe(false);
    expect(isPatchEmpty({ edgeInner: 0, colorDev: Infinity, darkFrac: 0 })).toBe(false);
  });

  test('mutation hint confidence is capped below the adapter auto-apply threshold', () => {
    const f = {
      brightCount: 40,
      satFrac: 1,
      meanHue: 0,
      hintGroup: 'Attack',
      hintMargin: 60,
    };
    const hint = mutationHintFromFeatures(f, mutationProbFromFeatures(f));
    expect(hint).not.toBeNull();
    expect(hint!.group).toBe('Attack');
    expect(hint!.confidence).toBe(MUTATION_CONFIDENCE_CAP);
    expect(hint!.confidence).toBeLessThan(MUTATION_HINT_THRESHOLD);
    // Opposite hues cancel: circular mean is undefined, so no spurious red hint.
    expect(mutationHintFromFeatures({ ...f, hintGroup: null, hintMargin: 0 }, 0.9)).toBeNull();
  });

  test('empty-size hive produces finite gifted median and no NaN probabilities', () => {
    const grid: GridParams = { cx: 100, cy: 100, cw: 40, ch: 40 };
    const img: RgbaImage = { width: 200, height: 200, data: new Uint8ClampedArray(200 * 200 * 4).fill(120) };
    const recs = recognizeCellsCore(img, grid, 0, templates);
    expect(recs).toHaveLength(0);
  });
});

describe('F08 core invariants and single-source constants (QR-16 / QR-17)', () => {
  test('RgbaImage length invariant and downscale NaN guards', () => {
    const img: RgbaImage = { width: 4, height: 3, data: new Uint8ClampedArray(4 * 3 * 4) };
    expect(() => assertRgbaImage(img)).not.toThrow();
    expect(() => assertRgbaImage({ width: 4, height: 3, data: new Uint8ClampedArray(10) })).toThrow(RangeError);
    expect(() => assertRgbaImage({ width: 0, height: 3, data: new Uint8ClampedArray(0) })).toThrow(RangeError);
    expect(() => downscaleRgba(img, NaN, 2)).toThrow(RangeError);
    expect(() => downscaleRgba(img, 2, 0)).toThrow(RangeError);
    expect(downscaleRgba(img, 2, 2)).toEqual({ width: 2, height: 2, data: new Uint8ClampedArray(16) });
  });

  test('defaultGrid / clampGrid stay finite on NaN inputs and share CELL_ASPECT', () => {
    const g = defaultGrid(NaN, Infinity, 0);
    expect(Object.values(g).every(Number.isFinite)).toBe(true);
    const c = clampGrid({ cx: NaN, cy: Infinity, cw: NaN, ch: NaN }, 1000, 800);
    expect(Object.values(c).every(Number.isFinite)).toBe(true);
    expect(defaultGrid(1000, 800, 10).cw / defaultGrid(1000, 800, 10).ch).toBeCloseTo(CELL_ASPECT, 10);
  });

  test('chunked core matches sync core exactly, reports real progress and honours abort', async () => {
    const rows = 5, size = 25, ch = 64, cw = ch * CELL_ASPECT;
    const { img, grid } = hiveImage(rows, ch);
    for (let i = 0; i < size; i++) {
      const { x, y } = cellCenter(i, rows, grid);
      drawBox(img, x, y, cw, ch, [150, 170, 180]);
    }
    const sync = recognizeCellsCore(img, grid, size, templates);
    const progress: number[] = [];
    const asyncRecs = await recognizeCellsCoreAsync(img, grid, size, templates, {
      onProgress: (done, total) => { expect(total).toBe(size); progress.push(done); },
      yieldEvery: 3,
    });
    expect(progress).toEqual(Array.from({ length: size }, (_, i) => i + 1));
    expect(asyncRecs.map((r) => [r.bee, r.score, r.status, r.giftedProb, r.mutationProb]))
      .toEqual(sync.map((r) => [r.bee, r.score, r.status, r.giftedProb, r.mutationProb]));
    const ac = new AbortController();
    const partial: number[] = [];
    await expect(recognizeCellsCoreAsync(img, grid, size, templates, {
      signal: ac.signal,
      yieldEvery: 1,
      onProgress: (done) => { partial.push(done); if (done === 2) ac.abort(); },
    })).rejects.toBeInstanceOf(RecognitionAbortedError);
    expect(partial).toEqual([1, 2]);
  });
});
