import templatesJson from '../data/templates.json';
import fallbackJson from '../data/fallback.json';
import { BEE_BY_ID } from '../data/bees';
import { cellCenter } from './hive';
import type { Cell } from './hive';

const N = 32;
const NPIX = N * N;
const HUE_BINS = 12;
const SAT_BINS = 4;
const VAL_BINS = 5;
const HIST_LEN = HUE_BINS + SAT_BINS + VAL_BINS;

/** Visual patch descriptor: structure (RGB + Sobel edges) and colour (histogram, box & mean colour). */
interface PatchDesc {
  rgb: Float32Array;
  edge: Float32Array;
  hist: Float32Array;
  /** Hue/sat/value histogram of the inner icon area only (bee colours, no box). */
  innerHist: Float32Array;
  box: [number, number, number];
  mean: [number, number, number];
  innerMean: [number, number, number];
}

interface GameTemplate extends PatchDesc {
  bee: string;
  src: number;
}

interface ShapeTemplate {
  bee: string;
  edge: Float32Array;
}

let loadPromise: Promise<void> | null = null;
let gameTemplates: GameTemplate[] = [];
let shapeTemplates: ShapeTemplate[] = [];
const beesWithGameTemplates = new Set<string>();

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image decode failed'));
    img.src = src;
  });
}

/** Sobel edge magnitude of grayscale pixels, mean-centered and L2-normalized. */
function edgeVectorFromGray(gray: Float32Array): Float32Array {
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
  for (let i = 0; i < NPIX; i++) mean += mag[i];
  mean /= NPIX;
  let norm = 0;
  for (let i = 0; i < NPIX; i++) {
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

/**
 * Builds RGB / edge / colour descriptors from the pixels currently drawn on a
 * 32x32 canvas.
 */
function descriptorFromCanvas(ctx: CanvasRenderingContext2D): PatchDesc {
  const data = ctx.getImageData(0, 0, N, N).data;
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
        const w = 0.05 + v * v;
        boxR += r * w;
        boxG += g * w;
        boxB += b * w;
        boxW += w;
      }
    }
  }

  // Mean-center + L2-normalize the RGB vector.
  let mean = (meanR + meanG + meanB) / (NPIX * 3);
  let norm = 0;
  for (let i = 0; i < rgb.length; i++) {
    rgb[i] -= mean;
    norm += rgb[i] * rgb[i];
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
    edge: edgeVectorFromGray(gray),
    hist,
    innerHist,
    box: [boxR / (boxW || 1), boxG / (boxW || 1), boxB / (boxW || 1)],
    mean: [meanR / NPIX, meanG / NPIX, meanB / NPIX],
    innerMean: [innerR / (innerCount || 1), innerG / (innerCount || 1), innerB / (innerCount || 1)],
  };
}

function edgeFromAlphaCanvas(ctx: CanvasRenderingContext2D): Float32Array {
  const data = ctx.getImageData(0, 0, N, N).data;
  const alpha = new Float32Array(NPIX);
  for (let i = 0; i < NPIX; i++) alpha[i] = data[i * 4 + 3] / 255;
  return edgeVectorFromGray(alpha);
}

async function buildTemplates(): Promise<void> {
  const canvas = makeCanvas(N, N);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  // Game-face templates (real 2026 Hive View screenshot crops).
  for (const t of templatesJson as { bee: string; src: number; data: string }[]) {
    const img = await loadImage(t.data);
    ctx.clearRect(0, 0, N, N);
    ctx.drawImage(img, 0, 0, N, N);
    gameTemplates.push({ bee: t.bee, src: t.src, ...descriptorFromCanvas(ctx) });
    beesWithGameTemplates.add(t.bee);
  }
  // Shape fallback templates: BSS Tools glyphs, alpha edges.
  for (const f of fallbackJson as { bee: string; data: string }[]) {
    const img = await loadImage(f.data);
    ctx.clearRect(0, 0, N, N);
    ctx.drawImage(img, 0, 0, N, N);
    shapeTemplates.push({ bee: f.bee, edge: edgeFromAlphaCanvas(ctx) });
  }
}

export function ensureRecognizerLoaded(): Promise<void> {
  if (!loadPromise) loadPromise = buildTemplates();
  return loadPromise;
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
  status: 'ok' | 'check' | 'none';
  top: Suggestion[];
  /** Best colour similarity (histogram + box colour) for the winning bee, 0..1. */
  colorSim?: number;
}

// --------------------------------------------------------------- scoring
/** Weights of the three similarity components. */
const W_RGB = 0.6;
const W_EDGE = 0.26;
const W_COLOR = 0.14;
/** A template must beat the runner-up by this margin to count as confident. */
const OK_SCORE = 0.68;
const OK_MARGIN = 0.035;
const MIN_SCORE = 0.4;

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

/** Offset search grid (fractions of cell height). */
const SHIFT_FRACTIONS = [-0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12];
/** Edge-only search grid used for the shape fallback (cheaper). */
const EDGE_SHIFTS = [-0.042, 0, 0.042];

function drawPatch(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  cx: number,
  cy: number,
  ch: number,
  fx: number,
  fy: number,
): void {
  const srcSize = 0.72 * ch;
  ctx.clearRect(0, 0, N, N);
  ctx.drawImage(
    img,
    cx + fx * ch - srcSize / 2,
    cy + fy * ch - srcSize / 2,
    srcSize,
    srcSize,
    0,
    0,
    N,
    N,
  );
}

/**
 * Recognizes the bee in one hive cell of the screenshot.
 * Stage 1 compares the crop with real in-game icon templates across small
 * shifts using three complementary signals: pixel structure (RGB NCC), edge
 * structure (Sobel NCC) and colour (hue/saturation/value histogram + box and
 * mean colour). Edge and colour terms stop flat "smiley on yellow" icons such
 * as Honey or Bumble from correlating with every bright cell.
 * Stage 2 uses edge-shape similarity against BSS Tools glyphs for bees that
 * have no in-game template yet (always low confidence).
 */
export function recognizeCell(img: HTMLImageElement, cx: number, cy: number, ch: number): CellRecognition {
  const canvas = makeCanvas(N, N);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const patches: PatchDesc[] = [];
  for (const fy of SHIFT_FRACTIONS) {
    for (const fx of SHIFT_FRACTIONS) {
      drawPatch(ctx, img, cx, cy, ch, fx, fy);
      patches.push(descriptorFromCanvas(ctx));
    }
  }

  const gameScores = new Map<string, number>();
  const gameColor = new Map<string, number>();
  for (const tpl of gameTemplates) {
    let best = -1;
    let bestColor = 0;
    for (const p of patches) {
      const rgb = dot(p.rgb, tpl.rgb, NPIX * 3);
      const edge = dot(p.edge, tpl.edge, NPIX);
      const col = colorSimilarity(p, tpl);
      const s = W_RGB * rgb + W_EDGE * edge + W_COLOR * col;
      if (s > best) {
        best = s;
        bestColor = col;
      }
    }
    const prev = gameScores.get(tpl.bee);
    if (prev === undefined || best > prev) {
      gameScores.set(tpl.bee, best);
      gameColor.set(tpl.bee, bestColor);
    }
  }

  // Shape fallback (only for bees without real in-game templates).
  const edgePatches: PatchDesc[] = [];
  for (const fy of EDGE_SHIFTS) {
    for (const fx of EDGE_SHIFTS) {
      drawPatch(ctx, img, cx, cy, ch, fx, fy);
      edgePatches.push(descriptorFromCanvas(ctx));
    }
  }
  const shapeScores = new Map<string, number>();
  for (const tpl of shapeTemplates) {
    if (beesWithGameTemplates.has(tpl.bee)) continue;
    let best = -1;
    for (const p of edgePatches) {
      const s = dot(p.edge, tpl.edge, NPIX);
      if (s > best) best = s;
    }
    // Shape fallback is deliberately capped below the confident threshold.
    shapeScores.set(tpl.bee, Math.max(0, best) * 0.62);
  }

  const all: Suggestion[] = [];
  for (const bee of Object.keys(BEE_BY_ID)) {
    const g = gameScores.get(bee);
    const s = shapeScores.get(bee);
    if (g !== undefined) all.push({ bee, score: g, source: 'game', colorSim: gameColor.get(bee) });
    else if (s !== undefined) all.push({ bee, score: s, source: 'shape' });
  }
  all.sort((a, b) => b.score - a.score);
  const top = all.slice(0, 4);
  const best = top[0];
  const second = top[1];
  if (!best || best.score < MIN_SCORE) {
    return { bee: null, score: best?.score ?? 0, status: 'none', top: top.slice(0, 3) };
  }
  const ok =
    best.source === 'game' && best.score >= OK_SCORE && (!second || best.score - second.score >= OK_MARGIN);
  return {
    bee: best.bee,
    score: best.score,
    status: ok ? 'ok' : 'check',
    top: top.slice(0, 3),
    colorSim: best.source === 'game' ? gameColor.get(best.bee) : undefined,
  };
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

/** Overall verdict for a colour check: both parts must be OK, either clearly off => bad. */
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
 * Used by the review step to show whether the chosen bee matches by colour and
 * to flag cells where a beequip or a wrong pick breaks the colours.
 */
export function colorCheckForBee(img: HTMLImageElement, cx: number, cy: number, ch: number, bee: string): ColorCheck | null {
  const tpls = gameTemplates.filter((t) => t.bee === bee);
  if (!tpls.length) return null;
  const canvas = makeCanvas(N, N);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  // Best over the central shifts only (colour barely depends on the shift).
  let bestRank = -1;
  let bestBee = 0;
  let bestBox = 0;
  let cropBee: [number, number, number] = [0, 0, 0];
  let expBee: [number, number, number] = [0, 0, 0];
  let cropBox: [number, number, number] = [0, 0, 0];
  let expBox: [number, number, number] = [0, 0, 0];
  for (const fy of EDGE_SHIFTS) {
    for (const fx of EDGE_SHIFTS) {
      drawPatch(ctx, img, cx, cy, ch, fx, fy);
      const p = descriptorFromCanvas(ctx);
      for (const t of tpls) {
        const beeSim = beeColorSimilarity(p, t);
        const boxSim = boxColorSimilarity(p, t);
        const rank = 0.5 * beeSim + 0.5 * boxSim;
        if (rank > bestRank) {
          bestRank = rank;
          bestBee = beeSim;
          bestBox = boxSim;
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
    colorSim: Math.min(bestBee, bestBox),
  };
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

/**
 * Default grid covering the middle of a full game screenshot: the hive takes
 * most of the screen height below the top HUD (~13% margin), centred in width.
 * Used as a starting point when colour detection fails, and by the
 * "Center of image" button.
 */
export function defaultGrid(width: number, height: number, rows: number): GridParams {
  const ch = (height * 0.836) / (rows + 0.5);
  const cw = ch * 1.0814;
  const cx = width * 0.5 - 2 * cw;
  const cy = height * 0.128 + ch;
  return { cx, cy, cw, ch };
}

export function clampGrid(g: GridParams, width: number, height: number): GridParams {
  const cw = Math.max(width * 0.02, Math.min(width * 0.12, g.cw));
  const ch = Math.max(height * 0.03, Math.min(height * 0.2, g.ch));
  const cx = Math.max(-width * 0.2, Math.min(width * 1.2, g.cx));
  const cy = Math.max(-height * 0.2, Math.min(height * 1.2, g.cy));
  return { cx, cy, cw, ch };
}

export function isGold(r: number, g: number, b: number): boolean {
  return r > 120 && g > 65 && b < 140 && r - b > 55 && g - b > 25 && r >= g * 0.8;
}

/**
 * Refines a rough grid by locating the icon (non-gold) blob in every cell and
 * fitting the hex grid (cx, cy, cw, ch) to the blob centroids with a robust
 * least-squares regression. Icons are drawn in the centre of each cell, so the
 * fit snaps the grid to real cell centres even if the gold bounding box is
 * inflated by glow / dilation / neighbouring scenery.
 */
function refineGridByIcons(img: HTMLImageElement, rows: number, init: GridParams): GridParams {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  if (!W || !H) return init;
  const sw = 480;
  const sh = Math.round((H / W) * sw);
  const canvas = makeCanvas(sw, sh);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, sw, sh);
  const data = ctx.getImageData(0, 0, sw, sh).data;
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
  if (obs0.length < Math.max(8, rows * 2)) return init;
  let fitted: GridParams | null = null;
  for (let round = 0; round < 2; round++) {
    fitted = fit(obs0, cur);
    if (!fitted) break;
    cur = fitted;
    obs0 = observe(cur);
  }
  if (!fitted) return init;
  return clampGrid(fitted, W, H);
}

/**
 * Finds the main honeycomb in a full screenshot by locating gold pixels,
 * dilating them into one connected region and choosing the region whose shape
 * matches a 5 x rows hive. Returns a grid fitted to its bounding box and then
 * snapped to the icon centres of the cells.
 */
export function autoDetectGrid(img: HTMLImageElement, rows: number): GridParams {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  if (!W || !H) return defaultGrid(1000, 600, rows);
  const sw = 240;
  const sh = Math.max(1, Math.round((H / W) * sw));
  const canvas = makeCanvas(sw, sh);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, sw, sh);
  const data = ctx.getImageData(0, 0, sw, sh).data;
  const mask = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    if (isGold(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])) mask[i] = 1;
  }
  // Dilate once (8-neighbourhood) to bridge cell borders and icon holes.
  // More passes would merge the hive with neighbouring hives, golden HUD
  // elements and scenery, so the outline is trimmed by coverage afterwards.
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
  // Connected components (4-neighbourhood BFS). For every component we also
  // remember how many original (non-dilated) gold pixels sit in each row and
  // column, to trim HUD/scenery tails sticking to the hive outline.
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
  let best: { c: (typeof comps)[number]; score: number } | null = null;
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
    if (!best || score > best.score) best = { c, score };
  }
  if (!best) return refineGridByIcons(img, rows, defaultGrid(W, H, rows));

  const sx = W / sw;
  const sy = H / sh;
  const c = best.c;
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
  const bw = bx1 - bx0;
  const bh = by1 - by0;
  const chH = bh / (rows + 0.5);
  const cwW = bw / 5.3333;
  let ch = chH;
  let cw = cwW;
  // If one dimension looks implausible, derive both from the other one.
  if (!(cw / ch > 0.85 && cw / ch < 1.3)) {
    ch = (chH + cwW / 1.0814) / 2;
    cw = ch * 1.0814;
  }
  const rough: GridParams = {
    cx: bx0 + 0.667 * cw,
    cy: by0 + ch,
    cw,
    ch,
  };
  return refineGridByIcons(img, rows, rough);
}

export interface RecognitionOutcome {
  recs: (CellRecognition | null)[];
  edited: (Cell | null)[];
}

export interface RecognitionSummary {
  ok: number;
  check: number;
  none: number;
}

export function summarizeRecognition(recs: (CellRecognition | null)[], edited: (Cell | null)[], size: number): RecognitionSummary {
  let ok = 0;
  let check = 0;
  let none = 0;
  for (let i = 0; i < size; i++) {
    if (edited[i]) {
      ok++;
      continue;
    }
    const r = recs[i];
    if (!r || r.status === 'none' || !r.bee) none++;
    else if (r.status === 'ok') ok++;
    else check++;
  }
  return { ok, check, none };
}

/** Recognizes all cells of a grid, yielding to the event loop between rows. */
export async function recognizeGrid(
  img: HTMLImageElement,
  grid: GridParams,
  size: number,
  onProgress?: (done: number, total: number) => void,
): Promise<RecognitionOutcome> {
  await ensureRecognizerLoaded();
  const rows = Math.round(size / 5);
  const recs: (CellRecognition | null)[] = new Array(50).fill(null);
  for (let idx = 0; idx < size; idx++) {
    const { x, y } = cellCenter(idx, rows, grid);
    recs[idx] = recognizeCell(img, x, y, grid.ch);
    if (onProgress) onProgress(idx + 1, size);
    if (idx % 3 === 2) await new Promise((r) => setTimeout(r, 0));
  }
  const edited: (Cell | null)[] = new Array(50).fill(null);
  for (let i = 0; i < size; i++) {
    const r = recs[i];
    if (r && r.bee && r.status !== 'none') edited[i] = { bee: r.bee, gifted: false, mutation: null };
  }
  return { recs, edited };
}
