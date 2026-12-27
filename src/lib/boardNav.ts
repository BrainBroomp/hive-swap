/** Pure keyboard-navigation index math for HiveBoard (extracted verbatim). */

import { COLS, colRow } from "./hive";

/** Clamp a focus index into [0, size - 1] (keeps the grid Tab-reachable after shrink). */
export function clampFocusIdx(idx: number, size: number): number {
  return Math.max(0, Math.min(size - 1, idx));
}

/**
 * Next focus index for a navigation key, or null for non-navigation keys
 * (Enter/Space/Delete/etc. are handled by the board shell).
 * Row 0 is the bottom row, so ArrowUp increments the row index.
 */
export function nextFocusIdx(
  current: number,
  key: string,
  size: number,
  rows: number,
): number | null {
  const { col, row } = colRow(current);
  switch (key) {
    case "ArrowLeft":
      return row * COLS + Math.max(0, col - 1);
    case "ArrowRight":
      return row * COLS + Math.min(COLS - 1, col + 1);
    case "ArrowUp":
      return Math.min(size - 1, Math.min(rows - 1, row + 1) * COLS + col);
    case "ArrowDown":
      return Math.max(0, row - 1) * COLS + col;
    case "Home":
      return row * COLS;
    case "End":
      return Math.min(size - 1, row * COLS + COLS - 1);
    default:
      return null;
  }
}
