export type HiveId = 'current' | 'target';
export type Tool = 'brush' | 'select' | 'erase';

export interface Brush {
  bee: string | null;
  gifted: boolean;
  mutation: string | null;
}

export interface SelectedCell {
  hive: HiveId;
  idx: number;
}

/** Legacy toast kinds accepted by modal/panel helpers; 'ok' normalizes to 'info'. */
export type ToastKind = 'ok' | 'warn' | 'info' | 'error';

export const DRAG_CELL_MIME = 'application/x-hive-cell';
export const DRAG_BEE_MIME = 'text/x-hive-bee';

export function cellDragPayload(hive: HiveId, idx: number): string {
  return JSON.stringify({ hive, idx });
}

export interface CellDragPayload {
  hive: HiveId;
  idx: number;
}

/** Visual hint for one swap: which two slots exchange bees. */
export interface SwapHint {
  a: number;
  b: number;
  /** 1-based step number. */
  step: number;
  /** Draw the double-headed arrow between the slots (current hive only). */
  showArrow?: boolean;
}
