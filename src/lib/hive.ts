export interface CellData {
  bee: string;
  gifted: boolean;
  /** Mutation group id (e.g. "Attack"), or null if none / unknown. */
  mutation: string | null;
}

export type Cell = CellData | null;

export const COLS = 5;
export const MAX_ROWS = 10;
export const MAX_SIZE = 50;
export const HIVE_SIZES = [25, 30, 35, 40, 45, 50] as const;
export type HiveSize = (typeof HIVE_SIZES)[number];

export const EMPTY_KEY = '__empty__';

export function emptyCells(): Cell[] {
  return new Array<Cell>(MAX_SIZE).fill(null);
}

export function cloneCell(c: Cell): Cell {
  return c ? { bee: c.bee, gifted: c.gifted, mutation: c.mutation } : null;
}

/** Clones a cell array, normalising its length to MAX_SIZE (pad nulls, truncate extras). */
export function cloneCells(cells: Cell[]): Cell[] {
  return cellsForSize(cells, MAX_SIZE);
}

/**
 * Returns a fresh, deep-cloned Cell[] of exactly `size` slots for the HTTP
 * publish boundary: the active prefix [0, size) is kept, the hidden tail above
 * `size` is dropped, and short arrays are padded with nulls. Unlike cloneCells
 * (which always normalises to MAX_SIZE = 50), this satisfies the server's
 * `cells.length === size` contract. Throws RangeError for unsupported sizes.
 */
export function cellsForSize(cells: readonly Cell[], size: number): Cell[] {
  rowsForSize(size);
  const out = new Array<Cell>(size).fill(null);
  const limit = Math.min(cells.length, size);
  for (let i = 0; i < limit; i++) out[i] = cloneCell(cells[i]);
  return out;
}

/** Number of rows for a supported hive size (multiple of COLS in HIVE_SIZES). */
export function rowsForSize(size: number): number {
  if (!(HIVE_SIZES as readonly number[]).includes(size) || size % COLS !== 0) {
    throw new RangeError(`rowsForSize: expected one of ${HIVE_SIZES.join(', ')}, got ${size}`);
  }
  return size / COLS;
}

/**
 * 0-based index from 0-based column and row (row 0 = bottom).
 * Assumes 0 <= col < COLS and 0 <= row < MAX_ROWS (no runtime bounds check).
 */
export function idxOf(col: number, row: number): number {
  return row * COLS + col;
}

/**
 * 0-based column / row (row 0 = bottom) from cell index.
 * Assumes 0 <= idx < MAX_SIZE (no runtime bounds check).
 */
export function colRow(idx: number): { col: number; row: number } {
  return { col: idx % COLS, row: Math.floor(idx / COLS) };
}

/** Human friendly slot number (1-based): slot 1 = bottom-left. */
export function slotNumber(idx: number): number {
  return idx + 1;
}

/** Human readable position, e.g. "column 3, row 8". */
export function slotPositionRu(idx: number): string {
  const { col, row } = colRow(idx);
  return `столбец ${col + 1}, ряд ${row + 1}`;
}

/**
 * Collision-proof cell identity: a JSON triple [bee, gifted, mutation].
 * Bee names and mutation ids may contain '|', so the legacy 'bee|g|mut' format
 * could collide; a JSON array can never equal EMPTY_KEY ('__empty__').
 */
export function cellKey(c: Cell): string {
  if (!c) return EMPTY_KEY;
  return JSON.stringify([c.bee, c.gifted ? 1 : 0, c.mutation ?? null]);
}

/** Parses a key produced by cellKey, with backward compatibility for legacy 'bee|g|mut'. */
export function parseKey(key: string): { bee: string; gifted: boolean; mutation: string | null } | null {
  if (key === EMPTY_KEY) return null;
  try {
    const parsed: unknown = JSON.parse(key);
    const mut: unknown = Array.isArray(parsed) ? parsed[2] : undefined;
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      typeof parsed[0] === 'string' &&
      (parsed[1] === 0 || parsed[1] === 1) &&
      (mut === null || typeof mut === 'string')
    ) {
      return { bee: parsed[0], gifted: parsed[1] === 1, mutation: mut };
    }
  } catch {
    // Legacy format below.
  }
  if (key.includes('|')) {
    const [bee, g, ...rest] = key.split('|');
    if (bee) return { bee, gifted: g === '1', mutation: rest.join('|') || null };
  }
  return null;
}

export function sameCell(a: Cell, b: Cell): boolean {
  return cellKey(a) === cellKey(b);
}

export function countBees(cells: Cell[], size: number): number {
  let n = 0;
  for (let i = 0; i < size; i++) if (cells[i]) n++;
  return n;
}

/**
 * Hexagon grid geometry used consistently by the board renderer and the
 * screenshot importer calibration. Units are "base pixels" for the board, or
 * image pixels for the importer.
 *
 * Cell width W = dx / 0.75, cell height H = dy. Odd columns (1, 3) are shifted
 * up by H / 2, exactly like the in-game honeycomb.
 */
export function cellCenter(
  idx: number,
  rows: number,
  grid: { cx: number; cy: number; cw: number; ch: number },
): { x: number; y: number } {
  const { col, row } = colRow(idx);
  const x = grid.cx + col * grid.cw;
  const y = grid.cy + (rows - 1 - row) * grid.ch - (col % 2 === 1 ? grid.ch / 2 : 0);
  return { x, y };
}

export function hexPoints(cx: number, cy: number, w: number, h: number): string {
  const hw = w / 2;
  const hh = h / 2;
  const q = w / 4;
  return [
    [cx - q, cy - hh],
    [cx + q, cy - hh],
    [cx + hw, cy],
    [cx + q, cy + hh],
    [cx - q, cy + hh],
    [cx - hw, cy],
  ]
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ');
}
