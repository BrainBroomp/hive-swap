import { cellKey, type Cell, type CellData } from '../hive';

/** Canonical CellData factory shared by all suites. */
export const cell = (
  bee: string,
  gifted = false,
  mutation: string | null = null,
): CellData => ({ bee, gifted, mutation });

/** Builds a Cell[] of exactly `size` slots with null holes. */
export const hiveOf = (
  size: number,
  entries: Record<number, Cell> = {},
): Cell[] => Array.from({ length: size }, (_, i) => entries[i] ?? null);

/** Builds a uniform Cell[] of `size` slots. */
export const cellsOf = (
  bee: string,
  size: number,
  gifted = false,
  mutation: string | null = null,
): Cell[] => Array.from({ length: size }, () => cell(bee, gifted, mutation));

/** Counts non-null cells by cellKey. */
export function multiset(cells: readonly Cell[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of cells) {
    if (!c) continue;
    const k = cellKey(c);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

export function sameMultiset(
  a: Map<string, number>,
  b: Map<string, number>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}
