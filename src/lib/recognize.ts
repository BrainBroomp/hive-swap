import templatesJson from '../data/templates.json';
import type { Cell } from './hive';
import {
  BEE_IDS,
  CELL_ASPECT,
  COLOR_MID,
  COLOR_OK,
  N,
  autoDetectGridCore,
  autoDetectGridWithDiagnosticsCore,
  buildTemplatesFromPatches,
  clampGrid,
  colorCheckBucket,
  colorCheckForBeeCore,
  defaultGrid,
  GIFTED_PROB_THRESHOLD,
  giftedProbFromFeatures,
  giftedRingFeatures,
  MUTATION_HINT_THRESHOLD,
  mutationFeatures,
  mutationHintFromFeatures,
  mutationProbFromFeatures,
  recognizeCellsCore,
  recognizePatchCore,
  refineGridByIconsCore,
  summarizeRecognition,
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

/** Pinned adapter surface (QR-16): only UI-consumed constants/helpers are re-exported. */
export {
  CELL_ASPECT,
  COLOR_MID,
  COLOR_OK,
  clampGrid,
  colorCheckBucket,
  defaultGrid,
  summarizeRecognition,
};
export type { CellRecognition, ColorBucket, ColorCheck, GridParams, RecognitionSummary, Suggestion };

export interface TemplateEntry {
  bee: string;
  src: number;
  data: string;
}

const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
const PNG_B64_PREFIX = 'data:image/png;base64,';

function readUInt32BE(s: string, o: number): number {
  return ((s.charCodeAt(o) << 24) | (s.charCodeAt(o + 1) << 16) | (s.charCodeAt(o + 2) << 8) | s.charCodeAt(o + 3)) >>> 0;
}

/** Runtime validation of templates.json (QR-15), replacing the blind cast.
 *  Checks shape, bee/src validity, base64 PNG encoding and 32x32 IHDR size. */
export function validateTemplatesJson(raw: unknown): TemplateEntry[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('templates.json: expected a non-empty array');
  }
  const seen = new Set<number>();
  const out: TemplateEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i] as Record<string, unknown> | null;
    const at = (msg: string): Error => new Error(`templates.json[${i}]: ${msg}`);
    if (!t || typeof t !== 'object') throw at('expected object');
    if (typeof t.bee !== 'string' || !BEE_IDS.includes(t.bee)) throw at(`invalid bee ${String(t.bee)}`);
    if (!Number.isInteger(t.src) || (t.src as number) < 0 || seen.has(t.src as number)) {
      throw at(`invalid or duplicate src ${String(t.src)}`);
    }
    if (typeof t.data !== 'string' || !t.data.startsWith(PNG_B64_PREFIX)) {
      throw at('data must be a base64 PNG data URL');
    }
    const b64 = t.data.slice(PNG_B64_PREFIX.length);
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) throw at('invalid base64');
    let png: string;
    try { png = atob(b64); } catch { throw at('undecodable base64'); }
    if (png.length < 24 || png.slice(12, 16) !== 'IHDR') throw at('missing PNG IHDR');
    for (let k = 0; k < PNG_SIG.length; k++) {
      if (png.charCodeAt(k) !== PNG_SIG[k]) throw at('invalid PNG signature');
    }
    if (readUInt32BE(png, 16) !== N || readUInt32BE(png, 20) !== N) {
      throw at(`expected ${N}x${N} PNG`);
    }
    seen.add(t.src as number);
    out.push({ bee: t.bee, src: t.src as number, data: t.data });
  }
  return out;
}

export interface RecognitionOutcome {
  recs: (CellRecognition | null)[];
  edited: (Cell | null)[];
}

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
  for (const t of validateTemplatesJson(templatesJson)) {
    const img = await loadImage(t.data);
    ctx.clearRect(0, 0, N, N);
    ctx.drawImage(img, 0, 0, N, N);
    patches.push({ bee: t.bee, src: t.src, rgba: new Uint8ClampedArray(ctx.getImageData(0, 0, N, N).data) });
  }
  gameTemplates = buildTemplatesFromPatches(patches);
}

export function ensureRecognizerLoaded(): Promise<void> {
  if (!loadPromise) {
    loadPromise = buildTemplates().catch((err) => {
      // A rejected load must not be cached forever: clear state so the next
      // call retries template decoding instead of permanently bricking recognition.
      gameTemplates = [];
      loadPromise = null;
      throw err;
    });
  }
  return loadPromise;
}

/**
 * Recognizes the bee in one hive cell of the screenshot (single-cell mode, no
 * hive-wide EM). Also computes giftedProb / mutationProb / mutationHint using
 * the absolute logistic only (relativeGold = 0, no hive median available).
 */
export function recognizeCell(img: HTMLImageElement, cx: number, cy: number, ch: number): CellRecognition {
  const rgba = rgbaFromImage(img);
  const r = recognizePatchCore(rgba, cx, cy, ch, gameTemplates);
  // rows=1 makes cellCenter(0, 1, grid) === (cx, cy).
  const grid: GridParams = { cx, cy, cw: ch * CELL_ASPECT, ch };
  const gf = giftedRingFeatures(rgba, grid, 0, 0, 1);
  r.giftedProb = giftedProbFromFeatures(gf, ch);
  const mf = mutationFeatures(rgba, grid, 0, 1);
  r.mutationProb = mutationProbFromFeatures(mf);
  r.mutationHint = mutationHintFromFeatures(mf, r.mutationProb) ?? undefined;
  return r;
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
  return autoDetectGridCore(rgbaFromImage(img), rows, gameTemplates);
}

/** Auto grid detection with confidence / fallback diagnostics (additive API). */
export function autoDetectGridWithDiagnostics(img: HTMLImageElement, rows: number) {
  return autoDetectGridWithDiagnosticsCore(rgbaFromImage(img), rows, gameTemplates);
}

/**
 * Refines a rough grid by snapping to the icon centroids of every cell
 * (ImportCalibration Snap button). Uses the cached full-image RGBA snapshot;
 * the core falls back to the input grid when too few icon observations exist.
 */
export function refineGrid(img: HTMLImageElement, rows: number, grid: GridParams): GridParams {
  return refineGridByIconsCore(rgbaFromImage(img), rows, grid);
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
      const gifted = (r.giftedProb ?? 0) >= GIFTED_PROB_THRESHOLD;
      const hint = r.mutationHint;
      const mutation = hint && hint.confidence >= MUTATION_HINT_THRESHOLD ? hint.group : null;
      edited[i] = { bee: r.bee, gifted, mutation };
    }
  }
  return { recs, edited };
}