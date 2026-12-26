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

export function cloneCells(cells: Cell[]): Cell[] {
  return cells.map(cloneCell);
}

export function rowsForSize(size: number): number {
  return Math.round(size / COLS);
}

/** 0-based index from 0-based column and row (row 0 = bottom). */
export function idxOf(col: number, row: number): number {
  return row * COLS + col;
}

/** 0-based column / row (row 0 = bottom) from cell index. */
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

export function cellKey(c: Cell): string {
  if (!c) return EMPTY_KEY;
  return `${c.bee}|${c.gifted ? 1 : 0}|${c.mutation ?? ''}`;
}

export function parseKey(key: string): { bee: string; gifted: boolean; mutation: string | null } | null {
  if (key === EMPTY_KEY) return null;
  const [bee, g, mut] = key.split('|');
  return { bee, gifted: g === '1', mutation: mut ? mut : null };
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
