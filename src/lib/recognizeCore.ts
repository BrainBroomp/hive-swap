/**
 * Pure RGBA recognizer core: no DOM, canvas, Image or window.
 * All geometry, descriptors, scoring and grid math operate on row-major RGBA
 * buffers so they can be exercised headlessly (bun:test) and shared by any
 * host that can produce pixels.
 */

import { BEES } from '../data/bees';
import { GAME_MUTATION_COLORS } from './beeVisual';
import { cellCenter, hexPoints } from './hive';
import type { Cell } from './hive';

/** Canonical 46-bee ids, in the order used by score vectors. */
export const BEE_IDS: readonly string[] = BEES.map((b) => b.id);
const BEE_INDEX = new Map<string, number>(BEE_IDS.map((id, i) => [id, i]));

export const N = 32;
/** Width / height ratio of one hex cell (single source for core and adapter). */
export const CELL_ASPECT = 1.0814;
const NPIX = N * N;
const HUE_BINS = 12;
const SAT_BINS = 4;
const VAL_BINS = 5;
const HIST_LEN = HUE_BINS + SAT_BINS + VAL_BINS;

/** Row-major RGBA image (4 bytes per pixel). */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** A decoded 32x32 RGBA template patch. */
export interface TemplatePatch {
  bee: string;
  src: number;
  rgba: Uint8ClampedArray;
}

/** Visual patch descriptor: structure (RGB + Sobel edges) and colour (histogram, box & mean colour). */
export interface PatchDesc {
  rgb: Float32Array;
  edge: Float32Array;
  hist: Float32Array;
  /** Hue/sat/value histogram of the inner icon area only (bee colours, no box). */
  innerHist: Float32Array;
  box: [number, number, number];
  mean: [number, number, number];
  innerMean: [number, number, number];
}

export interface GameTemplate extends PatchDesc {
  bee: string;
  src: number;
  /** Decoded 32x32 RGBA patch, kept for masked residual rescoring. */
  rgba?: Uint8ClampedArray;
}

export interface Suggestion {
  bee: string;
  score: number;
  source: 'game' | 'shape';
  /** Colour similarity (bee colours + box colour) for game templates, 0..1. */
  colorSim?: number;
}

export interface CellRecognition {
  bee: string | null;
  score: number;
  status: 'ok' | 'check' | 'none' | 'empty';
  top: Suggestion[];
  /** Best colour similarity (histogram + box colour) for the winning bee, 0..1. */
  colorSim?: number;
  /** True when the cell looks like an empty (solid-fill) hive slot. */
  empty?: boolean;
  /**
   * Score vector aligned to BEE_IDS (BEES order, 46 entries).
   * Evaluated (top-PRUNE_TOP_K bees, all their templates) carry the full
   * shift-searched score; pruned bees carry min(full scores) - PRUNED_EPS so
   * an unevaluated bee can never win the hive-wide argmax or EM prior.
   */
  scores?: Float64Array;
  /** Probability of a gifted gold hex ring, 0..1 (hive-wide inference). */
  giftedProb?: number;
  /** Probability that the lower-left digit is a mutation, 0..1. */
  mutationProb?: number;
  /** Nearest mutation group by hue and its confidence, when likely mutated. */
  mutationHint?: { group: string; confidence: number };
  /** True when the hive grid shows perspective / row-spacing distortion. */
  perspectiveFlagged?: boolean;
}

/** Colour-check thresholds: >= OK means matching, < MID means clearly different. */
export const COLOR_OK = 0.68;
export const COLOR_MID = 0.5;

export type ColorBucket = 'match' | 'mid' | 'bad';

export interface ColorCheck {
  /** Bee colour seen in the screenshot (inner icon area, RGB 0..255). */
  cropBee: [number, number, number];
  /** Bee colour expected from the reference templates of the chosen bee (RGB 0..255). */
  expectedBee: [number, number, number];
  /** Box (cell/rarity background) colour seen in the screenshot (RGB 0..255). */
  cropBox: [number, number, number];
  /** Box colour expected from the reference templates of the chosen bee (RGB 0..255). */
  expectedBox: [number, number, number];
  /** Colour similarity of the bee itself: inner hue/sat/value histogram + mean colour, 0..1. */
  beeSim: number;
  /** Colour similarity of the box around the bee, 0..1. */
  boxSim: number;
  /** Overall colour match 0..1 — the weaker of the two, because both parts must match. */
  colorSim: number;
}

export interface GridParams {
  /** Natural-image x of the centre of column 0. */
  cx: number;
  /** Natural-image y of the centre of the top row in even columns (0, 2, 4). */
  cy: number;
  /** Horizontal distance between column centres. */
  cw: number;
  /** Vertical distance between row centres. */
  ch: number;
}

export interface RecognitionSummary {
  ok: number;
  check: number;
  none: number;
  /** Subset of none: cells detected as empty slots. */
  empty: number;
}

// --------------------------------------------------------------- descriptors

/** Sobel edge magnitude of grayscale pixels, mean-centered and L2-normalized.
 *  When mask is provided, excluded pixels are zeroed and normalization uses
 *  only the valid pixels (QR-10 / R7 digit-ROI input masking). */
function edgeVectorFromGray(gray: Float32Array, mask?: Uint8Array): Float32Array {
  const mag = new Float32Array(NPIX);
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      const gx =
        -gray[i - N - 1] - 2 * gray[i - 1] - gray[i + N - 1] + gray[i - N + 1] + 2 * gray[i + 1] + gray[i + N + 1];
      const gy =
        -gray[i - N - 1] - 2 * gray[i - N] - gray[i - N + 1] + gray[i + N - 1] + 2 * gray[i + N] + gray[i + N + 1];
      mag[i] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  let mean = 0;
  let count = 0;
  for (let i = 0; i < NPIX; i++) {
    if (mask && mask[i]) continue;
    mean += mag[i];
    count++;
  }
  mean /= count || NPIX;
  let norm = 0;
  for (let i = 0; i < NPIX; i++) {
    if (mask && mask[i]) {
      mag[i] = 0;
      continue;
    }
    mag[i] -= mean;
    norm += mag[i] * mag[i];
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < NPIX; i++) mag[i] /= norm;
  return mag;
}

function normalizeHist(hist: Float32Array, offset: number, len: number): void {
  let sum = 0;
  for (let i = 0; i < len; i++) sum += hist[offset + i];
  if (sum > 0) for (let i = 0; i < len; i++) hist[offset + i] /= sum;
}

/** Upper-left level-digit ROI in 32x32 patch coordinates (QR-10 / R7). */
const DIGIT_ROI_X = 14;
const DIGIT_ROI_Y = 12;
/** Cell-height band where level digits dominate the 0.72*ch crop (QR-10 / R9a).
 *  LOO/B proxies use clean 32px crops (ch=32/0.72) and large synthetic cells
 *  (ch>=64) have enough resolution that masking them loses 2 LOO patches and
 *  perturbs calibrated synthetic-hive tests; small cells (ch<=40) use the
 *  tighter crop instead. */
const DIGIT_MASK_MIN_CH = 50;
const DIGIT_MASK_MAX_CH = 60;

/**
 * Builds RGB / edge / colour descriptors from a 32x32 RGBA patch.
 * Exact port of the former descriptorFromCanvas (canvas getImageData -> same math).
 * When maskRoi is true, the upper-left level-digit ROI is neutralized to the
 * box background and excluded from all descriptor sums (input masking).
 */
export function descriptorFromRgba(patch32: Uint8ClampedArray | Uint8Array, maskRoi = false): PatchDesc {
  const data = patch32;
  const mask = new Uint8Array(NPIX);
  let valid = NPIX;
  if (maskRoi) {
    for (let y = 0; y < DIGIT_ROI_Y; y++) {
      for (let x = 0; x < DIGIT_ROI_X; x++) {
        mask[y * N + x] = 1;
        valid--;
      }
    }
  }
  const rgb = new Float32Array(NPIX * 3);
  const gray = new Float32Array(NPIX);
  const hist = new Float32Array(HIST_LEN);
  const innerHist = new Float32Array(HIST_LEN);
  let meanR = 0;
  let meanG = 0;
  let meanB = 0;
  let innerR = 0;
  let innerG = 0;
  let innerB = 0;
  let innerCount = 0;
  // Box (cell background) colour: sampled from the left/right edges of the
  // crop at mid-height, where the hex cell background peeks out around the
  // bee. Brighter pixels win (dark outlines and shadows are down-weighted).
  let boxR = 0;
  let boxG = 0;
  let boxB = 0;
  let boxW = 0;

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (mask[i]) continue;
      const o = i * 4;
      const r = data[o] / 255;
      const g = data[o + 1] / 255;
      const b = data[o + 2] / 255;
      rgb[i * 3] = r;
      rgb[i * 3 + 1] = g;
      rgb[i * 3 + 2] = b;
      meanR += r;
      meanG += g;
      meanB += b;
      gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;

      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      const v = max;
      const s = max > 0 ? d / max : 0;
      // Value histogram (all pixels).
      const vb = v < 0.2 ? 0 : v < 0.4 ? 1 : v < 0.6 ? 2 : v < 0.8 ? 3 : 4;
      hist[HUE_BINS + SAT_BINS + vb] += 1;
      // Saturation histogram.
      const sb = s < 0.15 ? 0 : s < 0.35 ? 1 : s < 0.6 ? 2 : 3;
      hist[HUE_BINS + sb] += 1;
      // Hue histogram for saturated pixels only.
      let hb = -1;
      if (d > 0.02) {
        let h: number;
        if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        else if (max === g) h = ((b - r) / d + 2) / 6;
        else h = ((r - g) / d + 4) / 6;
        hb = Math.min(HUE_BINS - 1, Math.floor(h * HUE_BINS));
        hist[hb] += s * v;
      }
      // Inner area (central 20x20 px of the 32x32 patch) = the bee icon itself,
      // without the coloured cell ("box") edges around it.
      if (x >= 6 && x < N - 6 && y >= 6 && y < N - 6) {
        innerR += r;
        innerG += g;
        innerB += b;
        innerCount++;
        innerHist[HUE_BINS + SAT_BINS + vb] += 1;
        innerHist[HUE_BINS + sb] += 1;
        if (hb >= 0) innerHist[hb] += s * v;
      }

      const edge = (x < 4 || x >= N - 4) && y >= 8 && y <= 26;
      if (edge) {
        const bw = 0.05 + v * v;
        boxR += r * bw;
        boxG += g * bw;
        boxB += b * bw;
        boxW += bw;
      }
    }
  }

  // Neutralize masked ROI pixels to the box background so Sobel produces no
  // artificial edges at the ROI boundary, then normalize over valid pixels.
  const boxR0 = boxR / (boxW || 1);
  const boxG0 = boxG / (boxW || 1);
  const boxB0 = boxB / (boxW || 1);
  const boxGray = 0.299 * boxR0 + 0.587 * boxG0 + 0.114 * boxB0;
  for (let i = 0; i < NPIX; i++) {
    if (!mask[i]) continue;
    rgb[i * 3] = boxR0;
    rgb[i * 3 + 1] = boxG0;
    rgb[i * 3 + 2] = boxB0;
    gray[i] = boxGray;
  }
  // Mean-center + L2-normalize the RGB vector.
  const mean = (meanR + meanG + meanB) / (valid * 3);
  let norm = 0;
  for (let i = 0; i < NPIX; i++) {
    if (mask[i]) {
      rgb[i * 3] = 0;
      rgb[i * 3 + 1] = 0;
      rgb[i * 3 + 2] = 0;
      continue;
    }
    for (let c = 0; c < 3; c++) {
      rgb[i * 3 + c] -= mean;
      norm += rgb[i * 3 + c] ** 2;
    }
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < rgb.length; i++) rgb[i] /= norm;

  normalizeHist(hist, 0, HUE_BINS);
  normalizeHist(hist, HUE_BINS, SAT_BINS);
  normalizeHist(hist, HUE_BINS + SAT_BINS, VAL_BINS);
  normalizeHist(innerHist, 0, HUE_BINS);
  normalizeHist(innerHist, HUE_BINS, SAT_BINS);
  normalizeHist(innerHist, HUE_BINS + SAT_BINS, VAL_BINS);

  return {
    rgb,
    edge: edgeVectorFromGray(gray, maskRoi ? mask : undefined),
    hist,
    innerHist,
    box: [boxR0, boxG0, boxB0],
    mean: [meanR / valid, meanG / valid, meanB / valid],
    innerMean: [innerR / (innerCount || 1), innerG / (innerCount || 1), innerB / (innerCount || 1)],
  };
}

/** Bilinear sampling is used only for near-1:1 crops; larger downscales use area averaging. */
const AREA_BILINEAR_MAX_STEP = 1.2;
/**
 * Maximum number of source samples along one axis of an output pixel's box
 * footprint. Production screenshots downscale ~4-6x (footprint side <= 8), so
 * this is exact in practice; for even larger steps the footprint is subsampled
 * with a uniform stride of ceil(side / AREA_MAX_FOOTPRINT) to bound cost.
 */
const AREA_MAX_FOOTPRINT = 8;

/**
 * Extracts a 0.72*ch square centred at (cx + fx*ch, cy + fy*ch) and resamples
 * it to 32x32 RGBA (alpha ignored -> 255).
 *
 * For step <= 1.2 (near-1:1 crops, including the 32x32 template patches) uses
 * 2x2 bilinear interpolation, matching the former canvas drawImage smoothing
 * exactly on integer-aligned crops. For larger downscales (production cells are
 * typically 4-6x larger than the 32x32 descriptor) uses an area-average box
 * filter over each output pixel's footprint rectangle in source pixels; point
 * bilinear sampling aliases high-frequency detail (faces, digits, box edges)
 * on those downscales. Footprints are clamped to the image bounds, and out-of-
 * bounds samples are transparent black (matching drawImage on a cleared canvas).
 */
export function samplePatch(
  img: RgbaImage,
  cx: number,
  cy: number,
  ch: number,
  fx: number,
  fy: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(NPIX * 4);
  // Per-size adaptation (QR-10 / R9a): small cells (ch <= 40) sample a tighter
  // 0.68*ch crop so the level digits and gold bevel occupy less of the 32x32
  // descriptor; measured +2 on the 313-label corpus with no per-image regression.
  const srcSize = (ch <= 40 ? 0.68 : 0.72) * ch;
  const x0 = cx + fx * ch - srcSize / 2;
  const y0 = cy + fy * ch - srcSize / 2;
  const step = srcSize / N;
  const { width: W, height: H, data } = img;

  if (step > AREA_BILINEAR_MAX_STEP) {
    // Precompute clamped row/col footprint bounds + strides once per call.
    // Pixel centres are rounded to the nearest source index, so the footprint
    // side is ~= step (exact for integer steps such as 5 or 8) rather than
    // step+1, and no partial-pixel weights are needed.
    const rows: { y0: number; y1: number; stride: number }[] = new Array(N);
    for (let y = 0; y < N; y++) {
      const a = Math.max(0, Math.min(H, Math.round(y0 + y * step)));
      const b = Math.max(a, Math.min(H, Math.round(y0 + (y + 1) * step)));
      rows[y] = { y0: a, y1: b, stride: Math.max(1, Math.ceil((b - a) / AREA_MAX_FOOTPRINT)) };
    }
    const cols: { x0: number; x1: number; stride: number }[] = new Array(N);
    for (let x = 0; x < N; x++) {
      const a = Math.max(0, Math.min(W, Math.round(x0 + x * step)));
      const b = Math.max(a, Math.min(W, Math.round(x0 + (x + 1) * step)));
      cols[x] = { x0: a, x1: b, stride: Math.max(1, Math.ceil((b - a) / AREA_MAX_FOOTPRINT)) };
    }
    for (let y = 0; y < N; y++) {
      const ry = rows[y];
      for (let x = 0; x < N; x++) {
        const cxr = cols[x];
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let yy = ry.y0; yy < ry.y1; yy += ry.stride) {
          for (let xx = cxr.x0; xx < cxr.x1; xx += cxr.stride) {
            const o = (yy * W + xx) * 4;
            r += data[o];
            g += data[o + 1];
            b += data[o + 2];
            count++;
          }
        }
        const o = (y * N + x) * 4;
        out[o] = count ? r / count : 0;
        out[o + 1] = count ? g / count : 0;
        out[o + 2] = count ? b / count : 0;
        out[o + 3] = 255;
      }
    }
    return out;
  }

  for (let y = 0; y < N; y++) {
    const sy = y0 + (y + 0.5) * step - 0.5;
    const y1 = Math.floor(sy);
    const wy = sy - y1;
    for (let x = 0; x < N; x++) {
      const sx = x0 + (x + 0.5) * step - 0.5;
      const x1 = Math.floor(sx);
      const wx = sx - x1;
      let r = 0;
      let g = 0;
      let b = 0;
      // Out-of-bounds samples are transparent black, matching drawImage on a
      // cleared canvas (alpha is ignored downstream -> 255).
      for (let dy = 0; dy <= 1; dy++) {
        const yy = y1 + dy;
        if (yy < 0 || yy >= H) continue;
        const wyRow = dy ? wy : 1 - wy;
        for (let dx = 0; dx <= 1; dx++) {
          const xx = x1 + dx;
          if (xx < 0 || xx >= W) continue;
          const w = wyRow * (dx ? wx : 1 - wx);
          const o = (yy * W + xx) * 4;
          r += data[o] * w;
          g += data[o + 1] * w;
          b += data[o + 2] * w;
        }
      }
      const o = (y * N + x) * 4;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  }
  return out;
}

export function buildTemplatesFromPatches(patches: TemplatePatch[]): GameTemplate[] {
  return patches.map((p) => ({ bee: p.bee, src: p.src, rgba: p.rgba, ...descriptorFromRgba(p.rgba) }));
}

/** Robust box colour: trimmed median of left/right strips, excluding near-white
 *  digit pixels and gold hex-border pixels. Internal to cheapBeeScores. */
function robustBoxFromRgba(patch32: Uint8ClampedArray | Uint8Array): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let y = 8; y <= 26; y++) {
    for (const x of [0, 1, 2, 3, N - 4, N - 3, N - 2, N - 1]) {
      const o = (y * N + x) * 4;
      const r = patch32[o], g = patch32[o + 1], b = patch32[o + 2];
      if (isGold(r, g, b)) continue;
      const max = Math.max(r, g, b);
      const s = max > 0 ? (max - Math.min(r, g, b)) / max : 0;
      if (max / 255 > 0.92 && s < 0.15) continue;
      rs.push(r / 255); gs.push(g / 255); bs.push(b / 255);
    }
  }
  if (!rs.length) return [0.5, 0.5, 0.5];
  const trimmedMedian = (vals: number[]): number => {
    vals.sort((a, b) => a - b);
    const lo = Math.floor(vals.length * 0.1);
    const hi = Math.ceil(vals.length * 0.9);
    return vals[Math.floor((lo + hi) / 2)];
  };
  return [trimmedMedian(rs), trimmedMedian(gs), trimmedMedian(bs)];
}

export interface CheapBeeScores {
  /** Inner-histogram-only score per bee (0..1). */
  inner: Float64Array;
  /** Robust-box-only similarity per bee (0..1). */
  box: Float64Array;
}

/** Per-bee cheap scores used by the pruning pre-filter; exported for diagnostics. */
export function cheapBeeScores(
  img: RgbaImage,
  cx: number,
  cy: number,
  ch: number,
  templates: GameTemplate[],
): CheapBeeScores {
  const center = descriptorFromRgba(samplePatch(img, cx, cy, ch, 0, 0), ch >= DIGIT_MASK_MIN_CH && ch <= DIGIT_MASK_MAX_CH);
  const robustBox = robustBoxFromRgba(samplePatch(img, cx, cy, ch, 0, 0));
  const inner = new Float64Array(BEE_IDS.length);
  const box = new Float64Array(BEE_IDS.length);
  for (const tpl of templates) {
    const bi = BEE_INDEX.get(tpl.bee);
    if (bi === undefined) continue;
    const ih = histIntersection(center.innerHist, tpl.innerHist);
    const bd = Math.hypot(robustBox[0] - tpl.box[0], robustBox[1] - tpl.box[1], robustBox[2] - tpl.box[2]);
    const bs = Math.max(0, 1 - bd * 1.35);
    if (ih > inner[bi]) inner[bi] = ih;
    if (bs > box[bi]) box[bi] = bs;
  }
  return { inner, box };
}

/** 1-based cheap rank of a label bee by inner, robust box and union ranking. */
export function cheapRankOfLabel(
  c: CheapBeeScores,
  bee: string,
): { inner: number; box: number; union: number } {
  const rank = (arr: Float64Array): number => {
    const target = arr[BEE_INDEX.get(bee) ?? -1] ?? -1;
    let r = 1;
    for (let b = 0; b < arr.length; b++) if (arr[b] > target) r++;
    return r;
  };
  const inner = rank(c.inner);
  const box = rank(c.box);
  const union = Math.min(inner, box);
  return { inner, box, union };
}

// --------------------------------------------------------------- scoring
/** Weights of the three similarity components. */
const W_RGB = 0.6;
const W_EDGE = 0.26;
const W_COLOR = 0.14;
/** A template must beat the runner-up by this margin to count as confident. */
export const OK_SCORE = 0.68;
export const OK_MARGIN = 0.035;
const MIN_SCORE = 0.4;
/** Hive-wide EM: score adjustment = score + LAMBDA_EM * log(pi[b]).
 *  log(pi) is roughly -1..-4 for 46 bees, so 0.06 shifts scores by a few
 *  hundredths (small relative to the 0..1 score scale, enough to break ties
 *  toward frequent bees without overriding a clear visual match). */
export const LAMBDA_EM = 0.06;
/** Maximum pairwise EM prior swing (log-pi ratio clamp), ~1.7x OK_MARGIN.
 *  No bee may gain more than EM_MAX_DELTA over another from the prior alone. */
export const EM_MAX_DELTA = 0.06;
/** Final hive-wide status thresholds, applied to the EM-adjusted top-1 score.
 *  With the log-pi ratio clamped, the worst-case prior penalty is -EM_MAX_DELTA,
 *  so raw OK_SCORE / MIN_SCORE are offset by that constant to preserve the
 *  original confidence semantics. */
export const EM_OK_SCORE = OK_SCORE - EM_MAX_DELTA;
export const EM_OK_MARGIN = OK_MARGIN;
const EM_MIN_SCORE = MIN_SCORE - EM_MAX_DELTA;
/** Small epsilon below the minimum evaluated full score for pruned bees. */
const PRUNED_EPS = 0.001;
const EM_ALPHA = 0.5;
const EM_ROUNDS = 3;
const EM_TEMP = 0.04;
/** Cosine threshold for visual cluster tying (identical/near-identical cells). */
export const CLUSTER_COS_MIN = 0.92;
/** Masked rescoring: weight of the full score vs the outlier-masked NCC. */
const MASKED_FULL_W = 0.7;
/** Only ambiguous patch-only cells get outlier-masked rescoring; clear wins
 *  (margin > 0.10) are left untouched to avoid scale-distortion flips. */
const MASKED_MARGIN_MAX = 0.10;
const MASKED_WORST_FRAC = 0.3;
const MASKED_MAX_FRAC = 0.45;
/** Minimum post-blend margin for a masked winner to replace the patch winner.
 *  Masked NCC drops W_COLOR=0.14 and mean-centres RGB per channel rather than
 *  with a single scalar mean (qa01 C3), so small gains are blend-scale noise
 *  rather than evidence. Calibrated by A/B on both the 59- and 313-label
 *  corpora: 0.010 (≈0.07·W_COLOR, ~0.29·OK_MARGIN) is the largest margin that
 *  preserves the baseline top1 on both corpora (33/59, 90/313) and ok-precision
 *  ≥75% on the 59-label corpus, while containing near-zero-net stage flips
 *  (qa25 R3 / qa26 §1.5). Larger margins (≥0.015; landed 0.035) regress a
 *  labeled cell on 59, and M=0.10 cut flips to 97 on the pre-F03 fixtures
 *  only at 29/59 / 66.7% ok-precision (190 flips / 32/59 on current fixtures)
 *  — flips<150 is mutually exclusive with baseline accuracy inside F02 scope
 *  and is dispositioned upstream. */
export const MASKED_FLIP_MARGIN = 0.010;

function histIntersection(a: Float32Array, b: Float32Array): number {
  let hue = 0;
  let sat = 0;
  let val = 0;
  for (let i = 0; i < HUE_BINS; i++) hue += Math.min(a[i], b[i]);
  for (let i = 0; i < SAT_BINS; i++) sat += Math.min(a[HUE_BINS + i], b[HUE_BINS + i]);
  for (let i = 0; i < VAL_BINS; i++) val += Math.min(a[HUE_BINS + SAT_BINS + i], b[HUE_BINS + SAT_BINS + i]);
  return (hue + sat + val) / 3;
}

function colorSimilarity(p: PatchDesc, t: PatchDesc): number {
  const h = histIntersection(p.hist, t.hist);
  const boxDist = Math.sqrt(
    (p.box[0] - t.box[0]) ** 2 + (p.box[1] - t.box[1]) ** 2 + (p.box[2] - t.box[2]) ** 2,
  );
  const meanDist = Math.sqrt(
    (p.mean[0] - t.mean[0]) ** 2 + (p.mean[1] - t.mean[1]) ** 2 + (p.mean[2] - t.mean[2]) ** 2,
  );
  const boxSim = Math.max(0, 1 - boxDist * 1.35);
  const meanSim = Math.max(0, 1 - meanDist * 1.6);
  return 0.55 * h + 0.27 * boxSim + 0.18 * meanSim;
}

/** Colour similarity of the bee itself: inner icon histogram + inner mean colour. */
function beeColorSimilarity(p: PatchDesc, t: PatchDesc): number {
  let h = 0;
  for (let i = 0; i < HUE_BINS; i++) h += Math.min(p.innerHist[i], t.innerHist[i]);
  for (let i = 0; i < SAT_BINS; i++) h += Math.min(p.innerHist[HUE_BINS + i], t.innerHist[HUE_BINS + i]);
  for (let i = 0; i < VAL_BINS; i++) h += Math.min(p.innerHist[HUE_BINS + SAT_BINS + i], t.innerHist[HUE_BINS + SAT_BINS + i]);
  h /= 3;
  const meanDist = Math.sqrt(
    (p.innerMean[0] - t.innerMean[0]) ** 2 +
      (p.innerMean[1] - t.innerMean[1]) ** 2 +
      (p.innerMean[2] - t.innerMean[2]) ** 2,
  );
  return 0.6 * h + 0.4 * Math.max(0, 1 - meanDist * 1.6);
}

/** Colour similarity of the box (cell/rarity background) around the bee. */
function boxColorSimilarity(p: PatchDesc, t: PatchDesc): number {
  const boxDist = Math.sqrt(
    (p.box[0] - t.box[0]) ** 2 + (p.box[1] - t.box[1]) ** 2 + (p.box[2] - t.box[2]) ** 2,
  );
  return Math.max(0, 1 - boxDist * 1.35);
}

function dot(a: Float32Array, b: Float32Array, len: number): number {
  let s = 0;
  for (let i = 0; i < len; i++) s += a[i] * b[i];
  return s;
}

/** Coarse offset search grid (fractions of cell height): 5x5, step 0.06 over [-0.12, 0.12]. */
const COARSE_SHIFTS = [-0.12, -0.06, 0, 0.06, 0.12];
/** Fine refinement around each candidate bee's coarse winner: 3x3 at +/-0.03. */
const FINE_OFFSETS = [-0.03, 0, 0.03];
/** Per-bee fine shift is bounded to the top 3 coarse bees within this score
 *  window of the global winner (QR-04 / R5); wider windows regress LOO
 *  (19/22 -> 18/22) while this bound improves 313-label corpus 90 -> 92/313
 *  and keeps ms/cell below baseline. */
const FINE_TOP_BEES = 3;
const FINE_WINDOW = 0.02;
/** Colour-only shifts for colorCheckForBeeCore (3x3). */
const EDGE_SHIFTS = [-0.042, 0, 0.042];
/** Bees kept after per-bee cheap box-colour + inner-histogram pruning. */
const PRUNE_TOP_K = 24;
/** Templates with src >= SYNTH_SRC_BASE are synthesized (matching gen_templates.py). */
export const SYNTH_SRC_BASE = 1000;
const isSynthTemplate = (t: { src: number }): boolean => t.src >= SYNTH_SRC_BASE;
/** Empty-cell thresholds, calibrated on JPEG-noisy solid fills (sigma=6/255,
 *  slight vertical gradient) vs all 56 templates: noisy-empty max edge ~= 0.079,
 *  template min edge ~= 0.099, so 0.088 leaves ~0.009 / ~0.011 margins. */
export const EMPTY_EDGE_MAX = 0.088;
export const EMPTY_COLOR_DEV_MAX = 0.02;
export const EMPTY_DARK_FRAC_MAX = 0.06;
/** A pale bee on an empty-looking background can still be a real bee. */
/** Conservative empty gate: a flat-fill cell is empty unless a bee scores >= 0.55. */
const PALE_BEE_SCORE_MIN = 0.55;

export interface EmptyMetrics {
  /** Mean raw Sobel magnitude in the central 20x20 (before normalization). */
  edgeInner: number;
  /** Euclidean distance between inner mean colour and box colour (0..1 RGB). */
  colorDev: number;
  /** Fraction of inner pixels with luminance < 0.35. */
  darkFrac: number;
}

/** Raw (un-normalized) edge/colour statistics of a 32x32 patch for empty-slot detection. */
export function emptyMetricsFromRgba(patch32: Uint8ClampedArray | Uint8Array, desc?: PatchDesc): EmptyMetrics {
  const d = desc ?? descriptorFromRgba(patch32);
  const gray = new Float32Array(NPIX);
  let dark = 0;
  let innerCount = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4;
      const lum = (0.299 * patch32[o] + 0.587 * patch32[o + 1] + 0.114 * patch32[o + 2]) / 255;
      gray[y * N + x] = lum;
      if (x >= 6 && x < N - 6 && y >= 6 && y < N - 6) {
        innerCount++;
        if (lum < 0.35) dark++;
      }
    }
  }
  let sum = 0;
  let count = 0;
  for (let y = 6; y < N - 6; y++) {
    for (let x = 6; x < N - 6; x++) {
      const i = y * N + x;
      const gx =
        -gray[i - N - 1] - 2 * gray[i - 1] - gray[i + N - 1] + gray[i - N + 1] + 2 * gray[i + 1] + gray[i + N + 1];
      const gy =
        -gray[i - N - 1] - 2 * gray[i - N] - gray[i - N + 1] + gray[i + N - 1] + 2 * gray[i + N] + gray[i + N + 1];
      sum += Math.hypot(gx, gy);
      count++;
    }
  }
  return {
    edgeInner: count > 0 ? sum / count : 0,
    colorDev: Math.hypot(d.innerMean[0] - d.box[0], d.innerMean[1] - d.box[1], d.innerMean[2] - d.box[2]),
    darkFrac: innerCount > 0 ? dark / innerCount : 0,
  };
}

export function isPatchEmpty(m: EmptyMetrics): boolean {
  if (!Number.isFinite(m.edgeInner) || !Number.isFinite(m.colorDev) || !Number.isFinite(m.darkFrac)) return false;
  return m.edgeInner < EMPTY_EDGE_MAX && m.colorDev < EMPTY_COLOR_DEV_MAX && m.darkFrac < EMPTY_DARK_FRAC_MAX;
}

/**
 * Recognizes the bee in one hive cell of an RGBA screenshot.
 * Uses a per-bee cheap centre-crop box/inner-histogram pre-filter to keep the
 * top PRUNE_TOP_K bees (all their templates fully scored), a 5x5 coarse shift
 * search, and a bounded 3x3 fine refinement around each of the top-3 coarse
 * bees' own best shift (QR-04). Three complementary signals are
 * combined: pixel structure (RGB NCC), edge structure (Sobel NCC) and colour
 * (hue/saturation/value histogram + box and mean colour).
 * Flat solid-fill crops are reported as empty unless a bee matches very strongly
 * (pale-bee safety).
 */
export function recognizePatchCore(
  img: RgbaImage,
  cx: number,
  cy: number,
  ch: number,
  templates: GameTemplate[],
): CellRecognition {
  // Explicit no-template handling (QR-05 / C5): never fabricate zero scores
  // for unevaluated bees; return a finite out-of-range sentinel instead.
  if (!templates.length) {
    const centerRgba0 = samplePatch(img, cx, cy, ch, 0, 0);
    const empty0 = isPatchEmpty(emptyMetricsFromRgba(centerRgba0));
    return {
      bee: null,
      score: -1,
      status: empty0 ? 'empty' : 'none',
      top: [],
      empty: empty0,
      scores: new Float64Array(BEE_IDS.length).fill(-1),
    };
  }
  // Centre crop drives both empty detection and cheap template pruning.
  const centerRgba = samplePatch(img, cx, cy, ch, 0, 0);
  const center = descriptorFromRgba(centerRgba);
  const empty = isPatchEmpty(emptyMetricsFromRgba(centerRgba, center));

  // Skin-robust pruning: robust box colour (trimmed median excluding digits
  // and gold borders) + union ranking of top-16 inner-histogram bees and
  // top-8 robust-box bees. Under gold-bevel / combo skins where no template
  // box matches (max boxSim < 0.5), fall back to inner-only ranking.
  const { inner, box } = cheapBeeScores(img, cx, cy, ch, templates);
  const order = (arr: Float64Array): number[] =>
    Array.from({ length: BEE_IDS.length }, (_, b) => b).sort((a, b) => arr[b] - arr[a]);
  const maxBox = Math.max(...box);
  const keptBees = new Set<number>();
  if (maxBox < 0.35) {
    // Gold-bevel / combo skin: no template box matches, rank by inner colours.
    for (const b of order(inner).slice(0, PRUNE_TOP_K)) keptBees.add(b);
  } else {
    const cheap = new Float64Array(BEE_IDS.length);
    for (const tpl of templates) {
      const bs = boxColorSimilarity(center, tpl);
      const ih = histIntersection(center.innerHist, tpl.innerHist);
      const c = isSynthTemplate(tpl) ? 0.7 * ih + 0.3 * bs : 0.5 * (bs + ih);
      const bi = BEE_INDEX.get(tpl.bee);
      if (bi !== undefined && c > cheap[bi]) cheap[bi] = c;
    }
    for (const b of order(cheap).slice(0, PRUNE_TOP_K)) keptBees.add(b);
  }
  const ranked = templates.filter((tpl) => keptBees.has(BEE_INDEX.get(tpl.bee) ?? -1));

  const scores = new Float64Array(BEE_IDS.length);
  const gameScores = new Map<string, number>();
  const gameColor = new Map<string, number>();
  const beeBest = new Map<string, { tpl: GameTemplate; fx: number; fy: number; score: number; color: number }>();
  const record = (bee: string, score: number, color: number, tpl?: GameTemplate, fx = 0, fy = 0): void => {
    const prev = gameScores.get(bee);
    if (prev === undefined || score > prev) {
      gameScores.set(bee, score);
      gameColor.set(bee, color);
      if (tpl) beeBest.set(bee, { tpl, fx, fy, score, color });
    }
  };

  let winner: { tpl: GameTemplate; fx: number; fy: number; score: number; color: number } | null = null;
  for (const fy of COARSE_SHIFTS) {
    for (const fx of COARSE_SHIFTS) {
      const p = descriptorFromRgba(samplePatch(img, cx, cy, ch, fx, fy), ch >= DIGIT_MASK_MIN_CH && ch <= DIGIT_MASK_MAX_CH);
      for (const tpl of ranked) {
        const rgb = dot(p.rgb, tpl.rgb, NPIX * 3);
        const edge = dot(p.edge, tpl.edge, NPIX);
        const col = colorSimilarity(p, tpl);
        const s = W_RGB * rgb + W_EDGE * edge + W_COLOR * col;
        record(tpl.bee, s, col, tpl, fx, fy);
        if (!winner || s > winner.score) winner = { tpl, fx, fy, score: s, color: col };
      }
    }
  }

  // Per-bee fine shift for the top-3 coarse bees (QR-04 / R5): each bee
  // refines its own best coarse shift, so margins and the EM matrix compare
  // like with like. Bounded to FINE_TOP_BEES within FINE_WINDOW of winner.
  if (winner) {
    const topBees = [...beeBest.values()]
      .sort((a, b) => b.score - a.score)
      .filter((b) => b.score >= winner.score - FINE_WINDOW)
      .slice(0, FINE_TOP_BEES);
    for (const base of topBees) {
      for (const dy of FINE_OFFSETS) {
        for (const dx of FINE_OFFSETS) {
          const fx = base.fx + dx;
          const fy = base.fy + dy;
          const p = descriptorFromRgba(samplePatch(img, cx, cy, ch, fx, fy), ch >= DIGIT_MASK_MIN_CH && ch <= DIGIT_MASK_MAX_CH);
          const rgb = dot(p.rgb, base.tpl.rgb, NPIX * 3);
          const edge = dot(p.edge, base.tpl.edge, NPIX);
          const col = colorSimilarity(p, base.tpl);
          const s = W_RGB * rgb + W_EDGE * edge + W_COLOR * col;
          record(base.tpl.bee, s, col);
        }
      }
    }
  }

  // Pruned bees get a floor below the lowest evaluated full score: cheap
  // scores are on a different scale (cheap - 0.05 could exceed 0.95 and beat
  // every real full score in the hive-wide EM matrix).
  let minFull = Infinity;
  for (const g of gameScores.values()) if (g < minFull) minFull = g;
  const prunedScore = Number.isFinite(minFull) ? minFull - PRUNED_EPS : 0;
  scores.fill(prunedScore);
  const all: Suggestion[] = [];
  for (const [bee, g] of gameScores) {
    const bi = BEE_INDEX.get(bee);
    if (bi !== undefined) scores[bi] = g;
    all.push({ bee, score: g, source: 'game', colorSim: gameColor.get(bee) });
  }
  all.sort((a, b) => b.score - a.score);
  const top = all.slice(0, 4);
  const best = top[0];
  const second = top[1];
  if (empty && (!best || best.score < PALE_BEE_SCORE_MIN)) {
    return { bee: null, score: best?.score ?? 0, status: 'empty', top: top.slice(0, 3), empty: true, scores };
  }
  if (!best || best.score < MIN_SCORE) {
    return { bee: null, score: best?.score ?? 0, status: 'none', top: top.slice(0, 3), empty: false, scores };
  }
  const ok = best.score >= OK_SCORE && (!second || best.score - second.score >= OK_MARGIN);
  return {
    bee: best.bee,
    score: best.score,
    status: ok ? 'ok' : 'check',
    top: top.slice(0, 3),
    colorSim: gameColor.get(best.bee),
    empty: false,
    scores,
  };
}

/**
 * Outlier-masked RGB + edge NCC between a 32x32 patch and a template patch.
 * Residuals are the per-pixel L1 RGB difference; the worst MASKED_WORST_FRAC
 * pixels (occlusions, beequips, mutation digits) are excluded from a second
 * mean-centered NCC. Returns null when masking is degenerate or too large.
 */
export function maskedNcc(
  patchRgba: Uint8ClampedArray | Uint8Array,
  tplRgba: Uint8ClampedArray | Uint8Array,
): { score: number; maskedFrac: number } | null {
  const res = new Float64Array(NPIX);
  for (let i = 0; i < NPIX; i++) {
    const o = i * 4;
    res[i] =
      Math.abs(patchRgba[o] - tplRgba[o]) +
      Math.abs(patchRgba[o + 1] - tplRgba[o + 1]) +
      Math.abs(patchRgba[o + 2] - tplRgba[o + 2]);
  }
  // Select the worst MASKED_WORST_FRAC residuals by rank (ties broken by
  // index) instead of a strict threshold: on flat/quantized patches many
  // residuals equal the cutoff, so a threshold masks only a handful of pixels
  // yet still blends at full weight (qa01 C3). Packing res[i]*NPIX+i keeps a
  // single typed-array sort and an exact index recovery.
  const ranked = new Float64Array(NPIX);
  for (let i = 0; i < NPIX; i++) ranked[i] = res[i] * NPIX + i;
  ranked.sort();
  const mask = new Uint8Array(NPIX);
  const masked = Math.round(NPIX * MASKED_WORST_FRAC);
  for (let k = NPIX - masked; k < NPIX; k++) mask[ranked[k] % NPIX] = 1;
  const maskedFrac = masked / NPIX;
  if (maskedFrac < 0.05 || maskedFrac > MASKED_MAX_FRAC) return null;

  let pr = 0, pg = 0, pb = 0, tr = 0, tg = 0, tb = 0;
  const gp = new Float32Array(NPIX);
  const gt = new Float32Array(NPIX);
  for (let i = 0; i < NPIX; i++) {
    const o = i * 4;
    gp[i] = (0.299 * patchRgba[o] + 0.587 * patchRgba[o + 1] + 0.114 * patchRgba[o + 2]) / 255;
    gt[i] = (0.299 * tplRgba[o] + 0.587 * tplRgba[o + 1] + 0.114 * tplRgba[o + 2]) / 255;
    if (!mask[i]) {
      pr += patchRgba[o] / 255; pg += patchRgba[o + 1] / 255; pb += patchRgba[o + 2] / 255;
      tr += tplRgba[o] / 255; tg += tplRgba[o + 1] / 255; tb += tplRgba[o + 2] / 255;
    }
  }
  const cnt = NPIX - masked;
  const pm = [pr / cnt, pg / cnt, pb / cnt];
  const tm = [tr / cnt, tg / cnt, tb / cnt];
  let num = 0, np = 0, nt = 0;
  for (let i = 0; i < NPIX; i++) {
    if (mask[i]) continue;
    const o = i * 4;
    const a0 = patchRgba[o] / 255 - pm[0], a1 = patchRgba[o + 1] / 255 - pm[1], a2 = patchRgba[o + 2] / 255 - pm[2];
    const b0 = tplRgba[o] / 255 - tm[0], b1 = tplRgba[o + 1] / 255 - tm[1], b2 = tplRgba[o + 2] / 255 - tm[2];
    num += a0 * b0 + a1 * b1 + a2 * b2;
    np += a0 * a0 + a1 * a1 + a2 * a2;
    nt += b0 * b0 + b1 * b1 + b2 * b2;
  }
  const rgb = num / (Math.sqrt(np * nt) || 1);

  // Sobel magnitudes on the full patches, mean-centred and normalized over
  // unmasked pixels only (masked pixels contribute neither mean nor norm).
  const magP = new Float32Array(NPIX);
  const magT = new Float32Array(NPIX);
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      const gxP = -gp[i - N - 1] - 2 * gp[i - 1] - gp[i + N - 1] + gp[i - N + 1] + 2 * gp[i + 1] + gp[i + N + 1];
      const gyP = -gp[i - N - 1] - 2 * gp[i - N] - gp[i - N + 1] + gp[i + N - 1] + 2 * gp[i + N] + gp[i + N + 1];
      const gxT = -gt[i - N - 1] - 2 * gt[i - 1] - gt[i + N - 1] + gt[i - N + 1] + 2 * gt[i + 1] + gt[i + N + 1];
      const gyT = -gt[i - N - 1] - 2 * gt[i - N] - gt[i - N + 1] + gt[i + N - 1] + 2 * gt[i + N] + gt[i + N + 1];
      magP[i] = Math.hypot(gxP, gyP);
      magT[i] = Math.hypot(gxT, gyT);
    }
  }
  let mp = 0, mt = 0;
  for (let i = 0; i < NPIX; i++) if (!mask[i]) { mp += magP[i]; mt += magT[i]; }
  mp /= cnt; mt /= cnt;
  let en = 0, ep = 0, et = 0;
  for (let i = 0; i < NPIX; i++) {
    if (mask[i]) continue;
    const a = magP[i] - mp, b = magT[i] - mt;
    en += a * b; ep += a * a; et += b * b;
  }
  const edge = en / (Math.sqrt(ep * et) || 1);
  return { score: (W_RGB * rgb + W_EDGE * edge) / (W_RGB + W_EDGE), maskedFrac };
}

/** Best (coarse + fine) shift of a single bee's templates, with RGBA patches. */
function bestShiftForBee(
  img: RgbaImage,
  cx: number,
  cy: number,
  ch: number,
  bee: string,
  templates: GameTemplate[],
): { fx: number; fy: number; patchRgba: Uint8ClampedArray; tplRgba: Uint8ClampedArray } | null {
  const tpls = templates.filter((t) => t.bee === bee && t.rgba);
  if (!tpls.length) return null;
  let best: { fx: number; fy: number; patchRgba: Uint8ClampedArray; tplRgba: Uint8ClampedArray; score: number } | null = null;
  const evalShift = (fx: number, fy: number): void => {
    const patchRgba = samplePatch(img, cx, cy, ch, fx, fy);
    const p = descriptorFromRgba(patchRgba);
    for (const tpl of tpls) {
      const s =
        W_RGB * dot(p.rgb, tpl.rgb, NPIX * 3) +
        W_EDGE * dot(p.edge, tpl.edge, NPIX) +
        W_COLOR * colorSimilarity(p, tpl);
      if (!best || s > best.score) best = { fx, fy, patchRgba, tplRgba: tpl.rgba!, score: s };
    }
  };
  for (const fy of COARSE_SHIFTS) for (const fx of COARSE_SHIFTS) evalShift(fx, fy);
  const base = best!;
  for (const dy of FINE_OFFSETS) for (const dx of FINE_OFFSETS) evalShift(base.fx + dx, base.fy + dy);
  return best;
}

/** Masked rescoring of the top-3 bees per cell; writes blended scores back. */
function maskedRescoreTop3(
  rec: CellRecognition,
  scores: Float64Array,
  img: RgbaImage,
  cx: number,
  cy: number,
  ch: number,
  templates: GameTemplate[],
): void {
  const orig = Float64Array.from(scores);
  const cand = Float64Array.from(scores);
  for (const s of rec.top.slice(0, 3)) {
    const bi = BEE_INDEX.get(s.bee);
    if (bi === undefined) continue;
    const shift = bestShiftForBee(img, cx, cy, ch, s.bee, templates);
    if (!shift) continue;
    const m = maskedNcc(shift.patchRgba, shift.tplRgba);
    if (!m) continue;
    // Clamp NCC to [0,1]: negative RGB NCC must not lower a score arbitrarily
    // (qa01 C3).
    cand[bi] = MASKED_FULL_W * orig[bi] + (1 - MASKED_FULL_W) * Math.max(0, Math.min(1, m.score));
  }
  const patchBi = rec.bee ? BEE_INDEX.get(rec.bee) : undefined;
  let winner = -1;
  for (let b = 0; b < BEE_IDS.length; b++) if (winner < 0 || cand[b] > cand[winner]) winner = b;
  // Contain churn: only adopt a masked winner that beats the patch winner by
  // MASKED_FLIP_MARGIN; otherwise keep the patch scores untouched.
  if (patchBi !== undefined && winner >= 0 && winner !== patchBi &&
      cand[winner] - cand[patchBi] < MASKED_FLIP_MARGIN) return;
  scores.set(cand);
  for (const s of rec.top.slice(0, 3)) {
    const bi = BEE_INDEX.get(s.bee);
    if (bi !== undefined) s.score = cand[bi];
  }
  if (patchBi !== undefined) rec.score = cand[patchBi];
}

export function colorCheckBucket(beeSim: number, boxSim: number): ColorBucket {
  if (beeSim >= COLOR_OK && boxSim >= COLOR_OK) return 'match';
  if (beeSim < COLOR_MID || boxSim < COLOR_MID) return 'bad';
  return 'mid';
}

/**
 * Compares the colours of a screenshot cell with the reference templates of a
 * specific bee, checking two things separately:
 *  - the bee itself (inner icon area: hue/sat/value histogram + mean colour);
 *  - its box, i.e. the coloured cell around the bee that encodes rarity
 *    (sampled from the left/right edge strips of the crop).
 */
export function colorCheckForBeeCore(
  img: RgbaImage,
  cx: number,
  cy: number,
  ch: number,
  bee: string,
  templates: GameTemplate[],
): ColorCheck | null {
  const tpls = templates.filter((t) => t.bee === bee);
  if (!tpls.length) return null;
  // Best over the central shifts only (colour barely depends on the shift).
  let bestRank = -1;
  let bestBee = 0;
  let bestBox = 0;
  let bestSynth = false;
  let cropBee: [number, number, number] = [0, 0, 0];
  let expBee: [number, number, number] = [0, 0, 0];
  let cropBox: [number, number, number] = [0, 0, 0];
  let expBox: [number, number, number] = [0, 0, 0];
  for (const fy of EDGE_SHIFTS) {
    for (const fx of EDGE_SHIFTS) {
      const p = descriptorFromRgba(samplePatch(img, cx, cy, ch, fx, fy), ch >= DIGIT_MASK_MIN_CH && ch <= DIGIT_MASK_MAX_CH);
      for (const t of tpls) {
        const beeSim = beeColorSimilarity(p, t);
        const boxSim = boxColorSimilarity(p, t);
        const rank = 0.5 * beeSim + 0.5 * boxSim;
        if (rank > bestRank) {
          bestRank = rank;
          bestBee = beeSim;
          bestBox = boxSim;
          bestSynth = isSynthTemplate(t);
          cropBee = p.innerMean;
          expBee = t.innerMean;
          cropBox = p.box;
          expBox = t.box;
        }
      }
    }
  }
  const to255 = (c: [number, number, number]): [number, number, number] => [
    Math.round(c[0] * 255),
    Math.round(c[1] * 255),
    Math.round(c[2] * 255),
  ];
  return {
    cropBee: to255(cropBee),
    expectedBee: to255(expBee),
    cropBox: to255(cropBox),
    expectedBox: to255(expBox),
    beeSim: bestBee,
    boxSim: bestBox,
    // Synthesized templates use an estimated cluster box colour, so a box
    // mismatch should not veto an otherwise matching bee face: overall
    // colorSim is beeSim alone. beeSim/boxSim remain populated for inspection.
    colorSim: bestSynth ? bestBee : Math.min(bestBee, bestBox),
  };
}

// --------------------------------------------------------------- gifted ring & mutation digit

export interface GiftedRingFeatures {
  /** Fraction of hex-perimeter samples that are bright gold above the inner box. */
  goldFrac: number;
  /** Fraction of the 6 hex edges with >= 60% gold samples. */
  continuity: number;
  /** Mean V just outside the ring (0.06ch) minus mean V further out (0.22ch). */
  bloom: number;
  /** minEdgeGold / maxEdgeGold (0 when no edge has gold). */
  symmetry: number;
  /** goldFrac minus the hive-wide median goldFrac (0 for single-cell calls). */
  relativeGold: number;
  /** Fraction of ring samples that are saturated non-gold (combo outline). */
  borderNonGoldFrac: number;
}

/** Logistic weights of the gifted-ring classifier (documented heuristic):
 *  relativeGold dominates so a hive whose hex borders are all gold does not
 *  trigger false positives; goldFrac/continuity/symmetry reward a complete,
 *  evenly lit ring; bloom rewards the gifted glow. */
const GIFTED_WEIGHTS = {
  goldFrac: 3.0,
  continuity: 1.5,
  symmetry: 1.0,
  relativeGold: 4.0,
  bloom: 1.5,
} as const;
const GIFTED_BIAS = -5.5;
/** Minimum cell height for the ring classifier; below this, prob is 0. */
export const GIFTED_MIN_CH = 28;
/** Adapter threshold for setting Cell.gifted = true. */
export const GIFTED_PROB_THRESHOLD = 0.85;
const RING_GOLD_H_MIN = 32;
const RING_GOLD_H_MAX = 68;
const RING_RADII = [0.95, 1.0, 1.05];
/** Suppress gifted when a saturated non-gold border dominates (combo outline). */
const BORDER_NON_GOLD_MAX = 0.55;
/** Hive median goldFrac above this indicates a gold-bevel skin. */
const GOLD_BEVEL_MEDIAN_MIN = 0.45;

function logistic(z: number): number {
  if (!Number.isFinite(z)) return 0;
  return 1 / (1 + Math.exp(-z));
}

/** HSV of an RGB triple (r,g,b in 0..255); h in degrees 0..360, s,v in 0..1. */
function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rr = r / 255, gg = g / 255, bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rr) h = ((gg - bb) / d + (gg < bb ? 6 : 0)) * 60;
    else if (max === gg) h = ((bb - rr) / d + 2) * 60;
    else h = ((rr - gg) / d + 4) * 60;
  }
  return { h, s: max > 0 ? d / max : 0, v: max };
}

/** Nearest-pixel RGB sample (out-of-bounds is black). */
function sampleRgb(img: RgbaImage, x: number, y: number): [number, number, number] {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= img.width || iy < 0 || iy >= img.height) return [0, 0, 0];
  const o = (iy * img.width + ix) * 4;
  return [img.data[o], img.data[o + 1], img.data[o + 2]];
}

function ringRawFeatures(
  img: RgbaImage,
  grid: GridParams,
  idx: number,
  rows = 10,
): Omit<GiftedRingFeatures, 'relativeGold'> {
  if (
    !Number.isFinite(grid.cw) || !Number.isFinite(grid.ch) ||
    grid.cw <= 0 || grid.ch <= 0 || !Number.isFinite(rows) || rows <= 0 ||
    !Number.isFinite(img.width) || !Number.isFinite(img.height)
  ) return { goldFrac: 0, continuity: 0, bloom: 0, symmetry: 0, borderNonGoldFrac: 0 };
  const { x: cx, y: cy } = cellCenter(idx, rows, grid);
  const ch = grid.ch;
  // Scale sample count with the perimeter so small cells are sampled densely
  // enough while large cells stay bounded.
  const samplesPerEdge = Math.max(8, Math.min(32, Math.round(ch * 0.4)));
  let best: Omit<GiftedRingFeatures, 'relativeGold'> = {
    goldFrac: 0, continuity: 0, bloom: 0, symmetry: 0, borderNonGoldFrac: 0,
  };
  for (const radius of RING_RADII) {
    const pts = hexPoints(cx, cy, grid.cw * 1.03 * radius, ch * 1.03 * radius)
      .split(' ')
      .map((pair) => pair.split(',').map(Number) as [number, number]);
    const edgeGold: number[] = [];
    let totalGold = 0;
    let nonGold = 0;
    let bloomSum = 0;
    let samples = 0;
    for (let e = 0; e < 6; e++) {
      const [ax, ay] = pts[e];
      const [bx, by] = pts[(e + 1) % 6];
      let gold = 0;
      for (let k = 0; k < samplesPerEdge; k++) {
        const t = (k + 0.5) / samplesPerEdge;
        const px = ax + (bx - ax) * t;
        const py = ay + (by - ay) * t;
        const dx = cx - px;
        const dy = cy - py;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const [r, g, b] = sampleRgb(img, px, py);
        const hsv = rgbToHsv(r, g, b);
        const inner = sampleRgb(img, px + ux * 0.18 * ch, py + uy * 0.18 * ch);
        const innerV = rgbToHsv(inner[0], inner[1], inner[2]).v;
        if (
          hsv.h >= RING_GOLD_H_MIN && hsv.h <= RING_GOLD_H_MAX &&
          hsv.s > 0.5 && hsv.v > 0.7 && hsv.v > innerV + 0.08
        ) gold++;
        else if (hsv.s > 0.45 && hsv.v > 0.45 && (hsv.h < RING_GOLD_H_MIN || hsv.h > RING_GOLD_H_MAX)) nonGold++;
        const near = sampleRgb(img, px - ux * 0.06 * ch, py - uy * 0.06 * ch);
        const far = sampleRgb(img, px - ux * 0.22 * ch, py - uy * 0.22 * ch);
        bloomSum += rgbToHsv(near[0], near[1], near[2]).v - rgbToHsv(far[0], far[1], far[2]).v;
        samples++;
      }
      edgeGold.push(gold / samplesPerEdge);
      totalGold += gold;
    }
    const goldFrac = totalGold / samples;
    if (goldFrac > best.goldFrac) {
      const maxEdge = Math.max(...edgeGold);
      const minEdge = Math.min(...edgeGold);
      best = {
        goldFrac,
        continuity: edgeGold.filter((v) => v >= 0.6).length / 6,
        bloom: bloomSum / samples,
        symmetry: maxEdge > 0 ? minEdge / maxEdge : 0,
        borderNonGoldFrac: nonGold / samples,
      };
    }
  }
  return best;
}

/**
 * Samples the gifted gold hex ring of one cell at native resolution.
 * The perimeter follows hexPoints(cellCenter, cw*1.03, ch*1.03), 24 points per
 * edge; a sample is gold when HSV H in [32,68], S>0.5, V>0.7 and its V exceeds
 * the box sampled 0.18ch inward by >0.08. relativeGold is goldFrac minus the
 * hive median (pass 0 for single-cell calls).
 */
export function giftedRingFeatures(
  img: RgbaImage,
  grid: GridParams,
  idx: number,
  medianGoldFrac = 0,
  rows = 10,
): GiftedRingFeatures {
  const raw = ringRawFeatures(img, grid, idx, rows);
  return { ...raw, relativeGold: Number.isFinite(medianGoldFrac) ? raw.goldFrac - medianGoldFrac : 0 };
}

/** Logistic gifted probability from ring features; resolution guard ch<28 -> 0. */
export function giftedProbFromFeatures(f: GiftedRingFeatures, ch: number): number {
  if (
    !Number.isFinite(ch) || ch < GIFTED_MIN_CH ||
    !Number.isFinite(f.goldFrac) || !Number.isFinite(f.continuity) ||
    !Number.isFinite(f.symmetry) || !Number.isFinite(f.relativeGold) ||
    !Number.isFinite(f.bloom) || !Number.isFinite(f.borderNonGoldFrac) ||
    f.borderNonGoldFrac > BORDER_NON_GOLD_MAX
  ) return 0;
  const z =
    GIFTED_BIAS +
    GIFTED_WEIGHTS.goldFrac * f.goldFrac +
    GIFTED_WEIGHTS.continuity * f.continuity +
    GIFTED_WEIGHTS.symmetry * f.symmetry +
    GIFTED_WEIGHTS.relativeGold * f.relativeGold +
    GIFTED_WEIGHTS.bloom * Math.max(-0.2, Math.min(0.4, f.bloom));
  return logistic(z);
}

export interface MutationFeatures {
  brightCount: number;
  /** Fraction of bright ROI pixels with S > 0.35. */
  satFrac: number;
  /** Circular mean hue (degrees) of saturated bright pixels, or -1 if none. */
  meanHue: number;
  /** Nearest mutation group by hue, or null when no saturated bright pixels. */
  hintGroup: string | null;
  /** Angular distance to the 2nd nearest group minus the 1st (degrees). */
  hintMargin: number;
}

export interface MutationHint {
  group: string;
  confidence: number;
}

function hueOfHex(hex: string): number {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return -1;
  const n = parseInt(hex.slice(1), 16);
  return rgbToHsv((n >> 16) & 255, (n >> 8) & 255, n & 255).h;
}

/** Mutation digit colours from GAME_MUTATION_COLORS, mapped to hue angles. */
const MUTATION_HUES: { group: string; hue: number }[] = Object.entries(GAME_MUTATION_COLORS)
  .map(([group, hex]) => ({ group, hue: hueOfHex(hex) }))
  .filter((m) => m.hue >= 0);

function hueDistance(a: number, b: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 180;
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

/** Adapter threshold for setting Cell.mutation from mutationHint. */
export const MUTATION_HINT_THRESHOLD = 0.75;
/** Precision-derived cap on emitted hint confidence (QR-11 / F07).
 *  On the 37 named / 276 null mutation labels, conf>=0.75 yielded 1 exact
 *  group out of 4 auto-applied hints (25% precision), and even conf>=0.95
 *  stayed at 1/3 — no threshold supports automatic group writes. Capping
 *  below the adapter threshold keeps the hint visible in review UI while
 *  preventing unverified auto-apply; integration should also raise
 *  MUTATION_HINT_THRESHOLD until a group-level feature exists. */
export const MUTATION_CONFIDENCE_CAP = 0.70;

/**
 * Samples the upper-left digit strip of one cell:
 * x in [cx-0.55cw, cx-0.05cw], y in [cy-0.45ch, cy+0.20ch].
 * Only bright pixels adjacent to a dark outline (digit strokes) count, and
 * satFrac / meanHue are computed over those stroke pixels only — white level
 * digits then give low satFrac while coloured mutation digits give high satFrac.
 */
export function mutationFeatures(img: RgbaImage, grid: GridParams, idx: number, rows = 10): MutationFeatures {
  const empty: MutationFeatures = { brightCount: 0, satFrac: 0, meanHue: -1, hintGroup: null, hintMargin: 0 };
  if (
    !Number.isFinite(grid.cw) || !Number.isFinite(grid.ch) ||
    grid.cw <= 0 || grid.ch <= 0 || !Number.isFinite(rows) || rows <= 0 ||
    !Number.isFinite(img.width) || !Number.isFinite(img.height)
  ) return empty;
  const { x: cx, y: cy } = cellCenter(idx, rows, grid);
  const x0 = Math.max(0, Math.floor(cx - 0.55 * grid.cw));
  const x1 = Math.min(img.width - 1, Math.ceil(cx - 0.05 * grid.cw));
  const y0 = Math.max(0, Math.floor(cy - 0.45 * grid.ch));
  const y1 = Math.min(img.height - 1, Math.ceil(cy + 0.20 * grid.ch));
  if (x1 < x0 || y1 < y0) return empty;
  const { width: W, height: H, data } = img;
  const isDark = (x: number, y: number): boolean => {
    if (x < 0 || x >= W || y < 0 || y >= H) return false;
    const o = (y * W + x) * 4;
    const r = data[o] / 255, g = data[o + 1] / 255, b = data[o + 2] / 255;
    const v = Math.max(r, g, b);
    const s = v > 0 ? (v - Math.min(r, g, b)) / v : 0;
    // Digit outlines are near-black neutral; coloured face outlines (dark red
    // claws, blue dots) are saturated and must not count as digit strokes.
    return v < 0.42 && s < 0.45;
  };
  // Exclude the gold/coloured hex perimeter (which is also a bright line
  // between dark outlines) with a small inset from the hex boundary.
  const insideHex = (x: number, y: number): boolean => {
    const dy = Math.abs(y - cy) / grid.ch;
    const dx = Math.abs(x - cx) / grid.cw;
    return dy <= 0.46 && dx <= 0.46 * (1 - dy);
  };
  // A digit stroke is a bright line sandwiched between dark outline pixels on
  // opposite sides (within 3px); cell borders and box backgrounds have dark on
  // only one side and are excluded.
  const dirs: [number, number][] = [[1, 0], [0, 1], [1, 1], [1, -1]];
  const sandwiched = (x: number, y: number): boolean => {
    for (const [dx, dy] of dirs) {
      let a = false;
      let b = false;
      for (let d = 1; d <= 2; d++) {
        if (isDark(x + dx * d, y + dy * d)) a = true;
        if (isDark(x - dx * d, y - dy * d)) b = true;
      }
      if (a && b) return true;
    }
    return false;
  };
  let brightCount = 0;
  let satCount = 0;
  let sinSum = 0;
  let cosSum = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const o = (y * W + x) * 4;
      const { h, s, v } = rgbToHsv(data[o], data[o + 1], data[o + 2]);
      if (v <= 0.65 || !insideHex(x, y)) continue;
      if (!sandwiched(x, y)) continue;
      brightCount++;
      if (s > 0.35) {
        satCount++;
        const rad = (h * Math.PI) / 180;
        sinSum += Math.sin(rad);
        cosSum += Math.cos(rad);
      }
    }
  }
  const satFrac = brightCount > 0 ? satCount / brightCount : 0;
  // Circular mean is undefined when opposite hues cancel (resultant ~0);
  // requiring coherence avoids a spurious hue-0 (red) hint from mixed strokes.
  const coherence = satCount > 0 ? Math.hypot(sinSum, cosSum) / satCount : 0;
  const meanHue = satCount > 0 && coherence >= 0.3
    ? ((Math.atan2(sinSum, cosSum) * 180) / Math.PI + 360) % 360
    : -1;
  let hintGroup: string | null = null;
  let hintMargin = 0;
  if (meanHue >= 0 && MUTATION_HUES.length >= 2) {
    const ranked = MUTATION_HUES.map((m) => ({ group: m.group, d: hueDistance(meanHue, m.hue) }))
      .sort((a, b) => a.d - b.d);
    hintGroup = ranked[0].group;
    hintMargin = ranked[1].d - ranked[0].d;
  }
  return { brightCount, satFrac, meanHue, hintGroup, hintMargin };
}

/** Logistic mutation probability: smooth in brightCount (no hard step at 8);
 *  brightCount < 4 means unknown -> 0. */
export function mutationProbFromFeatures(f: MutationFeatures): number {
  if (!Number.isFinite(f.brightCount) || !Number.isFinite(f.satFrac) || f.brightCount < 4) return 0;
  const countTerm = Math.max(-2.0, Math.min(0.8, -2.0 + (f.brightCount - 4) * 0.7));
  return logistic(-4.0 + 9.0 * f.satFrac + countTerm);
}

/** Hint confidence = mutatedProb * clamp(margin / 30deg, 0, 1). */
export function mutationHintFromFeatures(f: MutationFeatures, prob: number): MutationHint | null {
  if (!Number.isFinite(prob) || prob <= 0 || !f.hintGroup || !Number.isFinite(f.hintMargin)) return null;
  return {
    group: f.hintGroup,
    confidence: Math.min(MUTATION_CONFIDENCE_CAP, prob * Math.max(0, Math.min(1, f.hintMargin / 30))),
  };
}
// --------------------------------------------------------------- hive-wide inference

/** Concatenated 0.7*RGB + 0.3*edge descriptor, L2-normalized, for cluster tying. */
function clusterVector(d: PatchDesc): Float32Array {
  const v = new Float32Array(NPIX * 4);
  for (let i = 0; i < NPIX * 3; i++) v[i] = 0.7 * d.rgb[i];
  for (let i = 0; i < NPIX; i++) v[NPIX * 3 + i] = 0.3 * d.edge[i];
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i] * v[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}

/**
 * Recognizes all cells of a hive with hive-wide inference:
 *  1. per-cell score matrix over all 46 bees (cheap score for pruned bees,
 *     full shift-searched score for evaluated bees);
 *  2. outlier-masked RGB+edge rescoring of each cell's top-3 bees;
 *  3. 3 rounds of EM with a smoothed frequency prior pi (alpha=0.5) and
 *     adjusted = score + clamp(LAMBDA_EM * (log(pi[b]) - maxLogPi), -EM_MAX_DELTA, 0);
 *     patch-only ok cells are frozen (no masked rescoring or EM change), and
 *     EM-changed winners are capped at 'check' (no EM-only ok promotions);
 *  4. conservative visual cluster tying: cells with descriptor cosine > 0.92
 *     are unioned; a 'check' cell in a cluster with a patch-ok anchor adopts
 *     the anchor bee if it is already in the cell's top-3 (status stays 'check').
 * Fully deterministic (no RNG).
 */
export interface CellStageTrace {
  patch: string | null;
  masked: string | null;
  em: string | null;
  final: string | null;
  frozen: boolean;
}

export interface PerspectiveWarning {
  flagged: boolean;
  /** Median per-row icon-centroid residual in ch units. */
  residual: number;
  /** Relative change in row spacing from top to bottom of the hive. */
  rowChGradient: number;
}

/** Conservative perspective / distortion detector from icon-centroid row
 *  spacing and lattice residuals. No rectification is performed: flagged hives
 *  only cap confident 'ok' cells to 'check' and surface the additive warning. */
export function perspectiveWarnCore(img: RgbaImage, grid: GridParams, rows: number): PerspectiveWarning {
  const W = img.width;
  const H = img.height;
  if (
    !Number.isFinite(W) || !Number.isFinite(H) || W <= 0 || H <= 0 ||
    !Number.isFinite(grid.cw) || !Number.isFinite(grid.ch) ||
    grid.cw <= 0 || grid.ch <= 0 || !Number.isFinite(grid.cy) ||
    !Number.isFinite(rows) || rows <= 0
  ) return { flagged: false, residual: 0, rowChGradient: 0 };
  const sw = 480;
  const sh = Math.max(1, Math.round((H / W) * sw));
  const small = downscaleRgba(img, sw, sh);
  const data = small.data;
  const k = sw / W;
  const gold = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    if (isGold(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])) gold[i] = 1;
  }
  const rowY: number[] = [];
  for (let row = 0; row < rows; row++) {
    let sy = 0;
    let count = 0;
    for (let col = 0; col < 5; col++) {
      const { x, y } = cellCenter(row * 5 + col, rows, grid);
      const ex = x * k;
      const ey = y * k;
      const hw = grid.cw * k * 0.62;
      const hh = grid.ch * k * 0.44;
      const x0 = Math.max(0, Math.floor(ex - hw));
      const x1 = Math.min(sw - 1, Math.ceil(ex + hw));
      const y0 = Math.max(0, Math.floor(ey - hh));
      const y1 = Math.min(sh - 1, Math.ceil(ey + hh));
      let sum = 0;
      let wy = 0;
      let tot = 0;
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          tot++;
          if (gold[yy * sw + xx]) continue;
          const dx = (xx - ex) / hw;
          const dy = (yy - ey) / hh;
          const w = Math.max(0.25, 1 - 0.5 * (dx * dx + dy * dy));
          sum += w;
          wy += w * yy;
        }
      }
      if (!tot || sum / tot < 0.04 || sum / tot > 0.8) continue;
      sy += wy / sum;
      count++;
    }
    if (count) rowY.push(sy / count / k);
  }
  const spacings: number[] = [];
  for (let i = 1; i < rowY.length; i++) spacings.push(rowY[i - 1] - rowY[i]);
  const n = spacings.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += i;
    sy += spacings[i];
    sxx += i * i;
    sxy += i * spacings[i];
  }
  const denom = n * sxx - sx * sx;
  const slope = n > 2 && denom !== 0 ? (n * sxy - sx * sy) / denom : 0;
  const mean = spacings.reduce((a, b) => a + b, 0) / (n || 1);
  const rowChGradient = Math.abs(slope) * Math.max(0, n - 1) / Math.max(1, Math.abs(mean));
  const residuals = rowY.map((y, i) => Math.abs(y - (grid.cy + (rows - 1 - i) * grid.ch)) / grid.ch);
  residuals.sort((a, b) => a - b);
  const residual = residuals[Math.floor(residuals.length / 2)] ?? 0;
  const finite = Number.isFinite(rowChGradient) && Number.isFinite(residual);
  return { flagged: finite && (rowChGradient > 0.3 || residual > 0.45), residual: finite ? residual : 0, rowChGradient: finite ? rowChGradient : 0 };
}

/**
 * Conservative visual cluster tying (union-find with union-by-rank).
 * A 'check' cell adopts a frozen anchor's bee only when its descriptor is
 * directly similar to that anchor (prevents transitive A~B, B~C, A≁C chains)
 * and the anchor bee is already in its top-3. Every carried field (score,
 * scores, colorSim, top) is updated to match the final bee (qa01 C2; qa25 R10).
 */
export function tieVisualClusters(
  recs: CellRecognition[],
  vectors: (Float32Array | null)[],
  frozen: boolean[],
): void {
  const size = recs.length;
  const parent = Array.from({ length: size }, (_, i) => i);
  const rank = new Uint8Array(size);
  const find = (a: number): number => {
    while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; }
    return a;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a), rb = find(b);
    if (ra === rb) return;
    if (rank[ra] < rank[rb]) parent[ra] = rb;
    else if (rank[ra] > rank[rb]) parent[rb] = ra;
    else { parent[rb] = ra; rank[ra]++; }
  };
  for (let i = 0; i < size; i++) {
    const vi = vectors[i];
    if (!vi) continue;
    for (let j = i + 1; j < size; j++) {
      const vj = vectors[j];
      if (!vj) continue;
      if (dot(vi, vj, vi.length) > CLUSTER_COS_MIN) union(i, j);
    }
  }
  const clusters = new Map<number, number[]>();
  for (let i = 0; i < size; i++) {
    if (!vectors[i]) continue;
    const root = find(i);
    const list = clusters.get(root);
    if (list) list.push(i); else clusters.set(root, [i]);
  }
  for (const list of clusters.values()) {
    const anchors = list.filter((i) => frozen[i] && recs[i].status === 'ok' && recs[i].bee);
    if (!anchors.length) continue;
    const tally = new Map<string, number>();
    for (const i of anchors) tally.set(recs[i].bee!, (tally.get(recs[i].bee!) ?? 0) + 1);
    let anchorBee = recs[anchors[0]].bee!;
    let bestCount = 0;
    for (const [bee, n] of tally) {
      if (n > bestCount) { bestCount = n; anchorBee = bee; }
    }
    const rep = anchors.find((i) => recs[i].bee === anchorBee)!;
    const vRep = vectors[rep];
    const anchorBi = BEE_INDEX.get(anchorBee);
    for (const i of list) {
      const r = recs[i];
      if (r.status !== 'check' || r.bee === anchorBee) continue;
      if (!vRep || !vectors[i] || dot(vectors[i], vRep, vRep.length) <= CLUSTER_COS_MIN) continue;
      const entry = r.top.slice(0, 3).find((s) => s.bee === anchorBee);
      if (!entry || anchorBi === undefined) continue;
      const tiedScore = r.scores?.[anchorBi] ?? entry.score;
      r.bee = anchorBee; // status stays 'check'
      r.score = tiedScore;
      r.colorSim = entry.colorSim;
      r.top = [
        { bee: anchorBee, score: tiedScore, source: entry.source, colorSim: entry.colorSim },
        ...r.top.filter((s) => s.bee !== anchorBee),
      ];
    }
  }
}

/** Raised by the chunked core when an AbortSignal cancels recognition. */
export class RecognitionAbortedError extends Error {
  constructor() {
    super('Recognition aborted');
    this.name = 'AbortError';
  }
}

interface HiveWorkState {
  rows: number;
  size: number;
  recs: CellRecognition[];
  scores: Float64Array[];
  vectors: (Float32Array | null)[];
  frozen: boolean[];
  patchBee: (string | null)[];
}

function initHiveWork(size: number): HiveWorkState {
  return {
    rows: Math.round(size / 5),
    size,
    recs: new Array(size),
    scores: new Array(size),
    vectors: new Array(size).fill(null),
    frozen: new Array(size).fill(false),
    patchBee: new Array(size).fill(null),
  };
}

/** One cell's patch + masked rescoring + cluster vector (shared by sync/async). */
function prepareHiveCell(
  st: HiveWorkState,
  img: RgbaImage,
  grid: GridParams,
  i: number,
  templates: GameTemplate[],
  trace?: CellStageTrace[],
): void {
  const { x, y } = cellCenter(i, st.rows, grid);
  const r = recognizePatchCore(img, x, y, grid.ch, templates);
  const sc = r.scores ? Float64Array.from(r.scores) : new Float64Array(BEE_IDS.length).fill(-1);
  st.scores[i] = sc;
  st.recs[i] = r;
  st.patchBee[i] = r.bee;
  const margin = (r.top[0]?.score ?? 0) - (r.top[1]?.score ?? 0);
  // High-confidence patch-only ok cells are frozen: hive-wide inference may
  // not change their bee, and they are the only valid cluster-tie anchors.
  st.frozen[i] = r.status === 'ok' && r.score >= OK_SCORE && margin >= OK_MARGIN;
  if (r.status !== 'empty' && !r.empty) {
    const pMargin = (r.top[0]?.score ?? 0) - (r.top[1]?.score ?? 0);
    if (!st.frozen[i] && pMargin <= MASKED_MARGIN_MAX) maskedRescoreTop3(r, sc, img, x, y, grid.ch, templates);
    st.vectors[i] = clusterVector(descriptorFromRgba(samplePatch(img, x, y, grid.ch, 0, 0), grid.ch >= DIGIT_MASK_MIN_CH && grid.ch <= DIGIT_MASK_MAX_CH));
  }
  if (trace) {
    let mb = -1;
    if (r.status !== 'empty' && !r.empty) {
      for (let b = 0; b < BEE_IDS.length; b++) if (mb < 0 || sc[b] > sc[mb]) mb = b;
    }
    trace[i] = { patch: st.patchBee[i], masked: mb >= 0 ? BEE_IDS[mb] : null, em: null, final: null, frozen: st.frozen[i] };
  }
}

/** EM frequency prior + final adjusted top-1/status (shared by sync/async). */
function applyEmFinal(st: HiveWorkState, trace?: CellStageTrace[]): void {
  const { recs, scores, frozen, patchBee, size } = st;
  // --- EM frequency prior -------------------------------------------------
  const nb = BEE_IDS.length;
  const counts = new Float64Array(nb);
  let labeled = 0;
  for (const r of recs) {
    if (r.status === 'empty' || r.empty || !r.bee) continue;
    const bi = BEE_INDEX.get(r.bee);
    if (bi !== undefined) { counts[bi] += 1; labeled++; }
  }
  const prior = (c: Float64Array, total: number): Float64Array => {
    const p = new Float64Array(nb);
    for (let b = 0; b < nb; b++) p[b] = (c[b] + EM_ALPHA) / (total + EM_ALPHA * nb);
    return p;
  };
  let pi = prior(counts, labeled);
  const adjusted: Float64Array[] = new Array(size);
  for (let round = 0; round < EM_ROUNDS; round++) {
    const soft = new Float64Array(nb);
    for (let i = 0; i < size; i++) {
      const adj = new Float64Array(nb);
      if (recs[i].status === 'empty' || recs[i].empty || frozen[i]) {
        adjusted[i] = frozen[i] ? Float64Array.from(scores[i]) : adj;
        continue;
      }
      // Clamp the log-pi ratio relative to the hive's most frequent bee
      // (maxLogPi) to [-EM_MAX_DELTA, 0]: no bee may gain over another by more
      // than EM_MAX_DELTA from the prior alone, and no bee is boosted above its
      // patch/masked score (qa01 C1; contract at EM_MAX_DELTA / :1306).
      let center = -Infinity;
      for (let b = 0; b < nb; b++) if (pi[b] > 0) center = Math.max(center, Math.log(pi[b]));
      let max = -Infinity;
      for (let b = 0; b < nb; b++) {
        const swing = Math.min(0, Math.max(-EM_MAX_DELTA, LAMBDA_EM * (Math.log(pi[b]) - center)));
        adj[b] = scores[i][b] + swing;
        if (adj[b] > max) max = adj[b];
      }
      adjusted[i] = adj;
      // Soft posterior counts (temperature EM_TEMP) keep near-ties informative.
      for (let b = 0; b < nb; b++) soft[b] += Math.exp((adj[b] - max) / EM_TEMP);
    }
    let softTotal = 0;
    for (let b = 0; b < nb; b++) softTotal += soft[b];
    pi = prior(soft, softTotal);
  }

  // Final adjusted top-1 / status, preserving colourSim from the raw match.
  for (let i = 0; i < size; i++) {
    const r = recs[i];
    if (r.status === 'empty' || r.empty || frozen[i]) {
      if (trace) trace[i].em = r.bee;
      continue;
    }
    const adj = adjusted[i];
    let b1 = -1, b2 = -1;
    for (let b = 0; b < nb; b++) {
      if (b1 < 0 || adj[b] > adj[b1]) { b2 = b1; b1 = b; }
      else if (b2 < 0 || adj[b] > adj[b2]) b2 = b;
    }
    const s1 = b1 >= 0 ? adj[b1] : 0;
    const s2 = b2 >= 0 ? adj[b2] : 0;
    const colorByBee = new Map<string, number | undefined>();
    for (const t of r.top) colorByBee.set(t.bee, t.colorSim);
    const order = Array.from({ length: nb }, (_, b) => b).sort((a, b) => adj[a] - adj[b]);
    r.top = order.slice(-3).reverse().map((b) => ({
      bee: BEE_IDS[b],
      score: adj[b],
      source: 'game' as const,
      colorSim: colorByBee.get(BEE_IDS[b]),
    }));
    r.score = s1;
    r.bee = s1 >= EM_MIN_SCORE && b1 >= 0 ? BEE_IDS[b1] : null;
    const emChanged = r.bee !== patchBee[i];
    r.status = s1 < EM_MIN_SCORE ? 'none'
      : (s1 >= EM_OK_SCORE && s1 - s2 >= EM_OK_MARGIN && !emChanged ? 'ok' : 'check');
    r.colorSim = r.bee ? colorByBee.get(r.bee) : undefined;
    r.empty = false;
    r.scores = adj;
    if (trace) trace[i].em = r.bee;
  }
}

/** Cluster tying, gifted/mutation heads and perspective warning (shared). */
function applyHeads(
  st: HiveWorkState,
  img: RgbaImage,
  grid: GridParams,
  trace?: CellStageTrace[],
): void {
  const { recs, vectors, frozen, size, rows } = st;
  // --- Visual cluster tying (union-find) ----------------------------------
  tieVisualClusters(recs, vectors, frozen);

  // --- Gifted ring + mutation digit classifiers --------------------------
  const goldFracs = new Array<number>(size);
  for (let i = 0; i < size; i++) goldFracs[i] = ringRawFeatures(img, grid, i, rows).goldFrac;
  const sortedGold = Float64Array.from(goldFracs).sort();
  const medianGold = size === 0 ? 0 : size % 2
    ? sortedGold[Math.floor(size / 2)]
    : (sortedGold[size / 2 - 1] + sortedGold[size / 2]) / 2;
  // Gold-bevel skins raise every hex border so relativeGold collapses; split
  // the hive distribution bimodally and treat the brighter minority as gifted.
  let bimodalThreshold = medianGold;
  if (medianGold >= GOLD_BEVEL_MEDIAN_MIN && size >= 10) {
    let lo = sortedGold[0];
    let hi = sortedGold[size - 1];
    for (let it = 0; it < 12; it++) {
      const split = (lo + hi) / 2;
      let ls = 0, ln = 0, hs = 0, hn = 0;
      for (const v of goldFracs) {
        if (v < split) { ls += v; ln++; } else { hs += v; hn++; }
      }
      if (!ln || !hn) break;
      lo = ls / ln;
      hi = hs / hn;
    }
    const gap = hi - lo;
    const minority = Math.min(
      goldFracs.filter((v) => v >= (lo + hi) / 2).length,
      goldFracs.filter((v) => v < (lo + hi) / 2).length,
    ) / size;
    if (gap >= 0.08 && minority <= 0.45) bimodalThreshold = (lo + hi) / 2;
  }
  for (let i = 0; i < size; i++) {
    const r = recs[i];
    const gf = giftedRingFeatures(img, grid, i, medianGold, rows);
    const rel = medianGold >= GOLD_BEVEL_MEDIAN_MIN ? gf.goldFrac - bimodalThreshold : gf.relativeGold;
    r.giftedProb = giftedProbFromFeatures({ ...gf, relativeGold: rel }, grid.ch);
    const mf = mutationFeatures(img, grid, i, rows);
    r.mutationProb = mutationProbFromFeatures(mf);
    r.mutationHint = mutationHintFromFeatures(mf, r.mutationProb) ?? undefined;
  }

  // --- Conservative perspective warning (no rectification) ---------------
  const pw = perspectiveWarnCore(img, grid, rows);
  if (pw.flagged) {
    for (const r of recs) {
      r.perspectiveFlagged = true;
      if (r.status === 'ok') r.status = 'check';
    }
  }

  if (trace) for (let i = 0; i < size; i++) trace[i].final = recs[i].bee;
}

/** Synchronous hive-wide inference (identical phases to the async variant). */
export function recognizeCellsCore(
  img: RgbaImage,
  grid: GridParams,
  size: number,
  templates: GameTemplate[],
  trace?: CellStageTrace[],
): CellRecognition[] {
  const st = initHiveWork(size);
  for (let i = 0; i < size; i++) prepareHiveCell(st, img, grid, i, templates, trace);
  applyEmFinal(st, trace);
  applyHeads(st, img, grid, trace);
  return st.recs;
}

export interface ChunkedCoreOptions {
  signal?: AbortSignal;
  /** Called with real completed cell count (0..size) during patch evaluation. */
  onProgress?: (done: number, total: number) => void;
  /** Cells between event-loop yields (default 2). */
  yieldEvery?: number;
}

/** Chunked main-thread hive-wide inference: yields to the UI and honours abort
 *  at cell boundaries. Produces byte-identical results to recognizeCellsCore. */
export async function recognizeCellsCoreAsync(
  img: RgbaImage,
  grid: GridParams,
  size: number,
  templates: GameTemplate[],
  options: ChunkedCoreOptions = {},
  trace?: CellStageTrace[],
): Promise<CellRecognition[]> {
  const { signal, onProgress, yieldEvery = 2 } = options;
  const yieldToUi = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  if (signal?.aborted) throw new RecognitionAbortedError();
  const st = initHiveWork(size);
  for (let i = 0; i < size; i++) {
    if (signal?.aborted) throw new RecognitionAbortedError();
    prepareHiveCell(st, img, grid, i, templates, trace);
    if (onProgress) onProgress(i + 1, size);
    if (i % Math.max(1, yieldEvery) === yieldEvery - 1) await yieldToUi();
  }
  if (signal?.aborted) throw new RecognitionAbortedError();
  applyEmFinal(st, trace);
  applyHeads(st, img, grid, trace);
  if (signal?.aborted) throw new RecognitionAbortedError();
  return st.recs;
}

// --------------------------------------------------------------- grid math

/**
 * Default grid covering the middle of a full game screenshot: the hive takes
 * most of the screen height below the top HUD (~13% margin), centred in width.
 */
export function defaultGrid(width: number, height: number, rows: number): GridParams {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const r = Number.isFinite(rows) && rows > 0 ? rows : 10;
  const ch = (h * 0.836) / (r + 0.5);
  const cw = ch * CELL_ASPECT;
  const cx = w * 0.5 - 2 * cw;
  const cy = h * 0.128 + ch;
  return { cx, cy, cw, ch };
}

export function clampGrid(g: GridParams, width: number, height: number, maxCwFrac = 0.12): GridParams {
  const w = Number.isFinite(width) && width > 0 ? width : 1;
  const h = Number.isFinite(height) && height > 0 ? height : 1;
  const frac = Number.isFinite(maxCwFrac) && maxCwFrac > 0 ? maxCwFrac : 0.12;
  const cw = Math.max(w * 0.02, Math.min(w * frac, Number.isFinite(g.cw) ? g.cw : w * frac));
  const ch = Math.max(h * 0.03, Math.min(h * 0.2, Number.isFinite(g.ch) ? g.ch : h * 0.2));
  const cx = Math.max(-w * 0.2, Math.min(w * 1.2, Number.isFinite(g.cx) ? g.cx : w * 0.5));
  const cy = Math.max(-h * 0.2, Math.min(h * 1.2, Number.isFinite(g.cy) ? g.cy : h * 0.5));
  return { cx, cy, cw, ch };
}

export function isGold(r: number, g: number, b: number): boolean {
  return r > 120 && g > 65 && b < 140 && r - b > 55 && g - b > 25 && r >= g * 0.8;
}

/** Enforces the RgbaImage length invariant (QR-17). */
export function assertRgbaImage(img: RgbaImage): void {
  if (
    !Number.isInteger(img.width) || !Number.isInteger(img.height) ||
    img.width <= 0 || img.height <= 0 ||
    !img.data || img.data.length !== img.width * img.height * 4
  ) throw new RangeError('RgbaImage data length must equal width * height * 4');
}

/** Simple area-average downscale of an RGBA image to (dw, dh). */
export function downscaleRgba(img: RgbaImage, dw: number, dh: number): RgbaImage {
  assertRgbaImage(img);
  if (!Number.isInteger(dw) || !Number.isInteger(dh) || dw <= 0 || dh <= 0) {
    throw new RangeError('downscaleRgba: target dimensions must be positive integers');
  }
  const { width: sw, height: sh, data: src } = img;
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const sy0 = Math.floor((y * sh) / dh);
    const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const sx0 = Math.floor((x * sw) / dw);
      const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * sw) / dw));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const o = (sy * sw + sx) * 4;
          r += src[o];
          g += src[o + 1];
          b += src[o + 2];
          a += src[o + 3];
          count++;
        }
      }
      const o = (y * dw + x) * 4;
      out[o] = r / count;
      out[o + 1] = g / count;
      out[o + 2] = b / count;
      out[o + 3] = a / count;
    }
  }
  return { width: dw, height: dh, data: out };
}

/**
 * Refines a rough grid by locating the icon (non-gold) blob in every cell and
 * fitting the hex grid (cx, cy, cw, ch) to the blob centroids with a robust
 * least-squares regression. Exported for future calibration ("Snap") buttons.
 */
/** Internal refinement that also reports the final inlier observation count. */
function refineGridByIconsWithCountCore(
  img: RgbaImage,
  rows: number,
  init: GridParams,
): { grid: GridParams; inliers: number } {
  const W = img.width;
  const H = img.height;
  if (!W || !H) return { grid: init, inliers: 0 };
  const sw = 480;
  const sh = Math.max(1, Math.round((H / W) * sw));
  const small = downscaleRgba(img, sw, sh);
  const data = small.data;
  const gold = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    if (isGold(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])) gold[i] = 1;
  }
  const k = sw / W; // scale: natural -> working image
  const size = rows * 5;
  const halfWBase = 0.62; // window half-size in cw units
  const halfHBase = 0.44; // window half-size in ch units

  interface Obs {
    idx: number;
    col: number;
    row: number;
    u: number;
    v: number;
  }
  const observe = (g: GridParams): Obs[] => {
    const obs: Obs[] = [];
    for (let idx = 0; idx < size; idx++) {
      const col = idx % 5;
      const row = Math.floor(idx / 5);
      const ex = (g.cx + col * g.cw) * k;
      const ey = (g.cy + (rows - 1 - row) * g.ch - (col % 2 === 1 ? g.ch / 2 : 0)) * k;
      const halfW = g.cw * k * halfWBase;
      const halfH = g.ch * k * halfHBase;
      const x0 = Math.max(0, Math.floor(ex - halfW));
      const x1 = Math.min(sw - 1, Math.ceil(ex + halfW));
      const y0 = Math.max(0, Math.floor(ey - halfH));
      const y1 = Math.min(sh - 1, Math.ceil(ey + halfH));
      let sum = 0;
      let sx = 0;
      let sy = 0;
      let tot = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          tot++;
          if (gold[y * sw + x]) continue;
          // Weight pixels near the centre a bit more (less neighbour leakage).
          const dx = (x - ex) / halfW;
          const dy = (y - ey) / halfH;
          const w = Math.max(0.25, 1 - 0.5 * (dx * dx + dy * dy));
          sum += w;
          sx += w * x;
          sy += w * y;
        }
      }
      if (!tot) continue;
      const frac = sum / tot;
      if (frac < 0.04 || frac > 0.8) continue; // empty cell or unusable region
      obs.push({ idx, col, row, u: sx / sum, v: sy / sum });
    }
    return obs;
  };

  /**
   * Robust least squares for u = cx + col*cw and
   * v = cy + (rows-1-row - 0.5*(col%2))*ch.
   */
  const fit = (observations: Obs[], start: GridParams): GridParams | null => {
    let cx = start.cx;
    let cw = start.cw;
    let cy = start.cy;
    let ch = start.ch;
    let inliers = observations;
    for (let pass = 0; pass < 3; pass++) {
      const n = inliers.length;
      if (!n) return null;
      let sC = 0;
      let sCC = 0;
      let sU = 0;
      let sCU = 0;
      let sR = 0;
      let sRR = 0;
      let sV = 0;
      let sRV = 0;
      for (const o of inliers) {
        const yy = rows - 1 - o.row - (o.col % 2 === 1 ? 0.5 : 0);
        sC += o.col;
        sCC += o.col * o.col;
        sU += o.u;
        sCU += o.col * o.u;
        sR += yy;
        sRR += yy * yy;
        sV += o.v;
        sRV += yy * o.v;
      }
      const detJ = n * sCC - sC * sC;
      const detR = n * sRR - sR * sR;
      if (Math.abs(detJ) < 1e-6 || Math.abs(detR) < 1e-6) return null;
      const ncx = ((sU * sCC - sC * sCU) / detJ) / k;
      const ncw = ((n * sCU - sC * sU) / detJ) / k;
      const ncy = ((sV * sRR - sR * sRV) / detR) / k;
      const nch = ((n * sRV - sR * sV) / detR) / k;
      // Sanity: reject wild fits.
      if (!(ncw > 0.02 * W && ncw < 0.12 * W && nch > 0.03 * H && nch < 0.2 * H)) return null;
      if (!(ncw / nch > 0.85 && ncw / nch < 1.3)) return null;
      cx = ncx;
      cw = ncw;
      cy = ncy;
      ch = nch;
      // Recompute residuals and drop outliers (icons shifted by beequips/frames).
      const res = observations.map((o) => {
        const yy = rows - 1 - o.row - (o.col % 2 === 1 ? 0.5 : 0);
        const du = o.u - (cx + o.col * cw) * k;
        const dv = o.v - (cy + yy * ch) * k;
        return { o, d: Math.hypot(du, dv) };
      });
      const ds = res.map((r) => r.d).sort((a, b) => a - b);
      const med = ds[Math.floor(ds.length / 2)] || 0;
      const limit = Math.max(2.2, med * 2.6);
      inliers = res.filter((r) => r.d <= limit).map((r) => r.o);
    }
    return { cx, cy, cw, ch };
  };

  // Two passes: the second one re-centres the measuring windows on the fitted
  // grid so clipping at window edges does not bias the centroids.
  let cur = init;
  let obs0 = observe(cur);
  if (obs0.length < Math.max(8, rows * 2)) return { grid: init, inliers: obs0.length };
  let fitted: GridParams | null = null;
  for (let round = 0; round < 2; round++) {
    fitted = fit(obs0, cur);
    if (!fitted) break;
    cur = fitted;
    obs0 = observe(cur);
  }
  if (!fitted) return { grid: init, inliers: obs0.length };
  return { grid: clampGrid(fitted, W, H), inliers: obs0.length };
}

/** Public refinement (same signature as before); returns only the grid. */
export function refineGridByIconsCore(img: RgbaImage, rows: number, init: GridParams): GridParams {
  return refineGridByIconsWithCountCore(img, rows, init).grid;
}

/**
 * Finds the main honeycomb in a full screenshot by locating gold pixels,
 * dilating them into one connected region and choosing the region whose shape
 * matches a 5 x rows hive. Returns a grid fitted to its bounding box and then
 * snapped to the icon centres of the cells.
 */
export interface GridDetectionDiagnostics {
  grid: GridParams;
  rows: number;
  /** Best candidate's mean relative top1-top2 cheap margin. */
  meanMargin: number;
  /** Best candidate's mean winner colour similarity. */
  meanColorSim: number;
  /** Recognition score used to rank hypotheses (includes row prior / penalties). */
  score: number;
  /** True when the best candidate was rejected in favour of defaultGrid. */
  fellBack: boolean;
  lowConfidence: boolean;
}

/** Gold-CC shape hypotheses for one row count, ordered by shape score. */
function goldCcGridCandidatesCore(
  img: RgbaImage,
  rows: number,
): { rough: GridParams; shapeScore: number }[] {
  const W = img.width;
  const H = img.height;
  if (!W || !H) return [];
  const sw = 240;
  const sh = Math.max(1, Math.round((H / W) * sw));
  const small = downscaleRgba(img, sw, sh);
  const data = small.data;
  const mask = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    if (isGold(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])) mask[i] = 1;
  }
  // Dilate once (8-neighbourhood) to bridge cell borders and icon holes.
  const cur = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (!mask[y * sw + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= sh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= sw) continue;
          cur[yy * sw + xx] = 1;
        }
      }
    }
  }
  // Connected components (4-neighbourhood BFS).
  const seen = new Uint8Array(sw * sh);
  const comps: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    area: number;
    rowGold: Int32Array;
    colGold: Int32Array;
  }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < sw * sh; start++) {
    if (!cur[start] || seen[start]) continue;
    let x0 = sw;
    let y0 = sh;
    let x1 = 0;
    let y1 = 0;
    let area = 0;
    const rowGold = new Int32Array(sh);
    const colGold = new Int32Array(sw);
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % sw;
      const y = (p - x) / sw;
      area++;
      if (mask[p]) {
        rowGold[y]++;
        colGold[x]++;
      }
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && cur[p - 1] && !seen[p - 1]) {
        seen[p - 1] = 1;
        stack.push(p - 1);
      }
      if (x < sw - 1 && cur[p + 1] && !seen[p + 1]) {
        seen[p + 1] = 1;
        stack.push(p + 1);
      }
      if (y > 0 && cur[p - sw] && !seen[p - sw]) {
        seen[p - sw] = 1;
        stack.push(p - sw);
      }
      if (y < sh - 1 && cur[p + sw] && !seen[p + sw]) {
        seen[p + sw] = 1;
        stack.push(p + sw);
      }
    }
    comps.push({ x0, y0, x1, y1, area, rowGold, colGold });
  }
  const targetAspect = 5.767 / (rows + 0.5);
  const minArea = sw * sh * 0.015;
  const shapeCands: { c: (typeof comps)[number]; score: number }[] = [];
  for (const c of comps) {
    if (c.area < minArea) continue;
    const w = c.x1 - c.x0 + 1;
    const h = c.y1 - c.y0 + 1;
    const aspect = w / h;
    const touchesSide = c.x0 <= 1 || c.x1 >= sw - 2;
    const ratio = aspect / targetAspect;
    if (ratio < 0.62 || ratio > 1.55) continue;
    let score = c.area * Math.exp(-Math.abs(Math.log(ratio)) * 1.2);
    if (touchesSide) score *= 0.25;
    shapeCands.push({ c, score });
  }
  shapeCands.sort((a, b) => b.score - a.score);

  const sx = W / sw;
  const sy = H / sh;
  const out: { rough: GridParams; shapeScore: number }[] = [];
  for (const cand of shapeCands.slice(0, 3)) {
    const c = cand.c;
    const wC = c.x1 - c.x0 + 1;
    const hC = c.y1 - c.y0 + 1;
    // Trim low-coverage border rows/columns (golden HUD pieces, ground, etc.).
    const rowThr = Math.max(2, wC * 0.25);
    const colThr = Math.max(2, hC * 0.2);
    let ty0 = c.y0;
    let ty1 = c.y1;
    let tx0 = c.x0;
    let tx1 = c.x1;
    while (ty0 < ty1 && c.rowGold[ty0] < rowThr) ty0++;
    while (ty1 > ty0 && c.rowGold[ty1] < rowThr) ty1--;
    while (tx0 < tx1 && c.colGold[tx0] < colThr) tx0++;
    while (tx1 > tx0 && c.colGold[tx1] < colThr) tx1--;
    if (tx1 - tx0 < wC * 0.5 || ty1 - ty0 < hC * 0.6) {
      tx0 = c.x0;
      tx1 = c.x1;
      ty0 = c.y0;
      ty1 = c.y1;
    }
    const bx0 = tx0 * sx;
    const bx1 = (tx1 + 1) * sx;
    const by0 = ty0 * sy;
    const by1 = (ty1 + 1) * sy;
    const chH = (by1 - by0) / (rows + 0.5);
    const cwW = (bx1 - bx0) / 5.3333;
    let ch = chH;
    let cw = cwW;
    // If one dimension looks implausible, derive both from the other one.
    if (!(cw / ch > 0.85 && cw / ch < 1.3)) {
      ch = (chH + cwW / CELL_ASPECT) / 2;
      cw = ch * CELL_ASPECT;
    }
    out.push({ rough: { cx: bx0 + 0.667 * cw, cy: by0 + ch, cw, ch }, shapeScore: cand.score });
  }
  return out;
}

/** Cheap recognition score of a candidate grid (every 2nd cell, no shift search):
 *  mean patch score plus scale-normalized top1-top2 margin. */
function scoreGridCheap(
  img: RgbaImage,
  g: GridParams,
  rows: number,
  templates: GameTemplate[],
): { score: number; meanMargin: number; meanColorSim: number } {
  let scoreSum = 0;
  let marginSum = 0;
  let n = 0;
  for (let i = 0; i < rows * 5; i += 2) {
    const { x, y } = cellCenter(i, rows, g);
    const r = recognizePatchCore(img, x, y, g.ch, templates);
    const s1 = r.top[0]?.score ?? 0;
    const s2 = r.top[1]?.score ?? 0;
    scoreSum += r.score;
    marginSum += (s1 - s2) / Math.max(0.4, s1);
    n++;
  }
  const meanScore = scoreSum / (n || 1);
  const meanMargin = marginSum / (n || 1);
  // Row prior: 10-row (50-cell) hives dominate; penalise CC scale variants
  // so oversized/undersized cells cannot win on raw score alone.
  const rowPrior = rows === 10 || rows === 9 ? 0.1 : 0;
  return { score: meanScore + 0.5 * meanMargin + rowPrior, meanMargin, meanColorSim: meanScore };
}

/** Minimum mean relative cheap margin for a confident auto grid. */
const AUTO_MIN_MARGIN = 0.035;

/** Recognition-scored grid hypotheses with icon-centroid shift refinement. */
export function autoDetectGridWithDiagnosticsCore(
  img: RgbaImage,
  rows: number,
  templates?: GameTemplate[],
): GridDetectionDiagnostics {
  const W = img.width;
  const H = img.height;
  if (!W || !H) {
    return { grid: defaultGrid(1000, 600, rows), rows, meanMargin: 0, meanColorSim: 0, score: -1, fellBack: true, lowConfidence: true };
  }
  const roughs = goldCcGridCandidatesCore(img, rows);
  if (!templates || !roughs.length) {
    // Shape-only path: no template-based confidence was measured, and with no
    // gold CC candidates the shape detector falls back to the default grid.
    // Report that honestly instead of claiming a confident non-fallback result
    // (and avoid recomputing goldCcGridCandidatesCore via autoDetectGridCore).
    const grid = !templates
      ? autoDetectGridCore(img, rows)
      : refineGridByIconsCore(img, rows, defaultGrid(W, H, rows));
    const d = defaultGrid(W, H, rows);
    const nearDefault = Math.abs(grid.cx - d.cx) < 2 && Math.abs(grid.cy - d.cy) < 2 &&
      Math.abs(grid.cw - d.cw) < 2 && Math.abs(grid.ch - d.ch) < 2;
    return {
      grid,
      rows,
      meanMargin: 0,
      meanColorSim: 0,
      score: -1,
      fellBack: !roughs.length || nearDefault,
      lowConfidence: true,
    };
  }
  // Scale variants around the top CC hypotheses plus the default grid.
  const hypotheses: { g: GridParams; penalty: number }[] = [{ g: defaultGrid(W, H, rows), penalty: 0.25 }];
  for (const { rough } of roughs.slice(0, 2)) {
    const base = refineGridByIconsWithCountCore(img, rows, rough).grid;
    for (const scale of [0.5, 1, 2]) {
      hypotheses.push({
        g: clampGrid({ cx: base.cx, cy: base.cy, cw: base.cw * scale, ch: base.ch * scale }, W, H, 0.25),
        penalty: 0.25 * Math.abs(Math.log(scale)),
      });
    }
  }
  const scored = hypotheses.map(({ g, penalty }) => {
    const s = scoreGridCheap(img, g, rows, templates);
    return { g, penalty, ...s, score: s.score - penalty };
  });
  scored.sort((a, b) => b.score - a.score);
  // Shift refinement: icon-centroid least squares on the top 2 hypotheses.
  let best = scored[0];
  for (const cand of scored.slice(0, 2)) {
    const { grid } = refineGridByIconsWithCountCore(img, rows, cand.g);
    const s = scoreGridCheap(img, grid, rows, templates);
    const combined = s.score - cand.penalty;
    if (combined > best.score) best = { g: grid, penalty: cand.penalty, ...s, score: combined };
  }
  const d = defaultGrid(W, H, rows);
  const nearDefault = Math.abs(best.g.cx - d.cx) < 2 && Math.abs(best.g.cy - d.cy) < 2 &&
    Math.abs(best.g.cw - d.cw) < 2 && Math.abs(best.g.ch - d.ch) < 2;
  const lowConfidence = best.meanMargin < AUTO_MIN_MARGIN;
  const fellBack = lowConfidence && !nearDefault;
  return {
    grid: fellBack ? d : best.g,
    rows,
    meanMargin: best.meanMargin,
    meanColorSim: best.meanColorSim,
    score: best.score,
    fellBack,
    lowConfidence,
  };
}

/**
 * Finds the main honeycomb in a full screenshot by locating gold pixels,
 * dilating them into one connected region and choosing the region whose shape
 * matches a 5 x rows hive. Returns a grid fitted to its bounding box and then
 * snapped to the icon centres of the cells. When templates are supplied,
 * hypotheses are ranked by cheap recognition score instead of inlier count.
 */
export function autoDetectGridCore(img: RgbaImage, rows: number, templates?: GameTemplate[]): GridParams {
  if (templates) return autoDetectGridWithDiagnosticsCore(img, rows, templates).grid;
  const W = img.width;
  const H = img.height;
  if (!W || !H) return defaultGrid(1000, 600, rows);
  const roughs = goldCcGridCandidatesCore(img, rows);
  if (!roughs.length) return refineGridByIconsCore(img, rows, defaultGrid(W, H, rows));
  let bestGrid: GridParams | null = null;
  let bestInliers = -1;
  let bestScore = -Infinity;
  for (const { rough, shapeScore } of roughs) {
    const { grid, inliers } = refineGridByIconsWithCountCore(img, rows, rough);
    if (inliers > bestInliers || (inliers === bestInliers && shapeScore > bestScore)) {
      bestGrid = grid;
      bestInliers = inliers;
      bestScore = shapeScore;
    }
  }
  return bestGrid!;
}


export function summarizeRecognition(
  recs: (CellRecognition | null)[],
  edited: (Cell | null)[],
  size: number,
): RecognitionSummary {
  let ok = 0;
  let check = 0;
  let none = 0;
  let empty = 0;
  for (let i = 0; i < size; i++) {
    const r = recs[i];
    // Classify by recognition status: an auto-applied edited cell for a 'check'
    // rec is still unresolved and must be counted as check, not confident ok.
    if (r?.status === 'empty') {
      none++;
      // Empty counts as none for backwards compatibility; reported separately too.
      empty++;
    } else if (r?.status === 'none' || (r && !r.bee)) {
      none++;
    } else if (r?.status === 'ok') {
      ok++;
    } else if (r) {
      check++;
    } else if (edited[i]) {
      ok++;
    } else {
      none++;
    }
  }
  return { ok, check, none, empty };
}