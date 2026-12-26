import templatesJson from '../data/templates.json';
import type { Cell } from './hive';
import {
  COLOR_MID,
  COLOR_OK,
  autoDetectGridCore,
  buildTemplatesFromPatches,
  clampGrid,
  colorCheckBucket,
  colorCheckForBeeCore,
  defaultGrid,
  isGold,
  recognizeCellsCore,
  recognizePatchCore,
  summarizeRecognition as summarizeRecognitionCore,
} from './recognizeCore';
import type {
  CellRecognition,
  ColorBucket,
  ColorCheck,
  GameTemplate,
  GridParams,
  RecognitionSummary,
  RgbaImage,
  Suggestion,
  TemplatePatch,
} from './recognizeCore';

export {
  COLOR_MID,
  COLOR_OK,
  recognizeCellsCore,
  clampGrid,
  colorCheckBucket,
  defaultGrid,
  isGold,
  summarizeRecognitionCore as summarizeRecognition,
};
export type { CellRecognition, ColorBucket, ColorCheck, GridParams, RecognitionSummary, Suggestion };

export interface RecognitionOutcome {
  recs: (CellRecognition | null)[];
  edited: (Cell | null)[];
}

const N = 32;
let loadPromise: Promise<void> | null = null;
let gameTemplates: GameTemplate[] = [];
const imageRgbaCache = new WeakMap<HTMLImageElement, RgbaImage>();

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

/** Full-image RGBA snapshot, cached per HTMLImageElement. */
function rgbaFromImage(img: HTMLImageElement): RgbaImage {
  const cached = imageRgbaCache.get(img);
  if (cached) return cached;
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const snapshot: RgbaImage = { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
  imageRgbaCache.set(img, snapshot);
  return snapshot;
}

async function buildTemplates(): Promise<void> {
  const canvas = makeCanvas(N, N);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const patches: TemplatePatch[] = [];
  for (const t of templatesJson as { bee: string; src: number; data: string }[]) {
    const img = await loadImage(t.data);
    ctx.clearRect(0, 0, N, N);
    ctx.drawImage(img, 0, 0, N, N);
    patches.push({ bee: t.bee, src: t.src, rgba: new Uint8ClampedArray(ctx.getImageData(0, 0, N, N).data) });
  }
  gameTemplates = buildTemplatesFromPatches(patches);
}

export function ensureRecognizerLoaded(): Promise<void> {
  if (!loadPromise) loadPromise = buildTemplates();
  return loadPromise;
}

/** Recognizes the bee in one hive cell of the screenshot. */
export function recognizeCell(img: HTMLImageElement, cx: number, cy: number, ch: number): CellRecognition {
  return recognizePatchCore(rgbaFromImage(img), cx, cy, ch, gameTemplates);
}

/**
 * Compares the colours of a screenshot cell with the reference templates of a
 * specific bee (inner icon colours and box/rarity background separately).
 */
export function colorCheckForBee(
  img: HTMLImageElement,
  cx: number,
  cy: number,
  ch: number,
  bee: string,
): ColorCheck | null {
  return colorCheckForBeeCore(rgbaFromImage(img), cx, cy, ch, bee, gameTemplates);
}

/** Finds the main honeycomb in a full screenshot. */
export function autoDetectGrid(img: HTMLImageElement, rows: number): GridParams {
  return autoDetectGridCore(rgbaFromImage(img), rows);
}

/** Recognizes all cells of a grid, yielding to the event loop between rows. */
export async function recognizeGrid(
  img: HTMLImageElement,
  grid: GridParams,
  size: number,
  onProgress?: (done: number, total: number) => void,
): Promise<RecognitionOutcome> {
  await ensureRecognizerLoaded();
  // Hive-wide inference (score matrix, masked rescoring, EM prior, cluster tying)
  // runs in the pure core; yield once so the UI can paint before the heavy pass.
  await new Promise((r) => setTimeout(r, 0));
  const coreRecs = recognizeCellsCore(rgbaFromImage(img), grid, size, gameTemplates);
  const recs: (CellRecognition | null)[] = new Array(50).fill(null);
  for (let idx = 0; idx < size; idx++) {
    recs[idx] = coreRecs[idx];
    if (onProgress) onProgress(idx + 1, size);
    if (idx % 3 === 2) await new Promise((r) => setTimeout(r, 0));
  }
  const edited: (Cell | null)[] = new Array(50).fill(null);
  for (let i = 0; i < size; i++) {
    const r = recs[i];
    // 'empty' and 'none' both leave the slot unedited (null).
    if (r && r.bee && r.status !== 'none' && r.status !== 'empty') {
      edited[i] = { bee: r.bee, gifted: false, mutation: null };
    }
  }
  return { recs, edited };
}