import type { Cell } from './hive';
import { HIVE_SIZES, MAX_SIZE, cellKey, cloneCell, cloneCells, emptyCells, rowsForSize } from './hive';
import type { PersistedState } from './storage';
import type { HiveId } from './uiTypes';

export const HISTORY_LIMIT = 60;

export interface Snapshot {
  size: number;
  current: Cell[];
  target: Cell[];
}

export interface HivesState extends Snapshot {
  past: Snapshot[];
  future: Snapshot[];
}

export interface DemoCells {
  current: Cell[];
  target: Cell[];
}

/**
 * Whole-state undo/redo for both hives.
 *
 * `swap` uses global slot indices: 0..49 = current hive, 50..99 = target hive
 * (see cellSlot / slotHive / slotIndex). This encodes the exact drag semantics
 * of the app: same-hive drag swaps the two cells; cross-hive drag copies
 * the source cell (a) into the destination slot (b) without touching the source.
 */
export type HivesAction =
  | { type: 'edit'; hive: HiveId; idx: number; cell: Cell }
  | { type: 'setCells'; hive: HiveId; cells: Cell[] }
  | { type: 'importCells'; hive: HiveId; cells: Cell[]; size?: number }
  | { type: 'giftAll'; hive: HiveId }
  | { type: 'clearHive'; hive: HiveId }
  | { type: 'clearCell'; hive: HiveId; idx: number }
  | { type: 'swap'; a: number; b: number }
  | { type: 'copyCurrentToTarget' }
  | { type: 'setSize'; size: number }
  | { type: 'applySuggestedHive'; hive: { size: number; cells: Cell[] }; mode: 'current' | 'target' }
  | { type: 'loadDemo'; cells: DemoCells; size?: number }
  | { type: 'loadDemo'; current: Cell[]; target: Cell[]; size?: number }
  | { type: 'resetAll' }
  | { type: 'undo' }
  | { type: 'redo' };

export function cellSlot(hive: HiveId, idx: number): number {
  return (hive === 'target' ? MAX_SIZE : 0) + idx;
}

export function slotHive(slot: number): HiveId {
  return slot >= MAX_SIZE ? 'target' : 'current';
}

export function slotIndex(slot: number): number {
  return slot % MAX_SIZE;
}

/**
 * Hidden-slot invariant: slots `state.size .. MAX_SIZE - 1` are not rendered or
 * counted, but are deliberately preserved across `setSize` so shrinking and
 * re-expanding a hive restores them (pinned by hives.test.ts). `validIdx`
 * therefore bounds to MAX_SIZE rather than state.size: `edit`/`clearCell` can
 * address hidden slots, while visible-hive bulk operations (`giftAll`) iterate
 * only `i < state.size` and intentionally leave hidden cells' gifted flags
 * untouched. Hidden cells are never cleared by `setSize`.
 */
function validIdx(idx: number): boolean {
  return Number.isInteger(idx) && idx >= 0 && idx < MAX_SIZE;
}

function normalizeSize(size: number): number {
  rowsForSize(size); // throws RangeError for sizes outside HIVE_SIZES
  return size;
}

export function snapshotOf(state: Snapshot): Snapshot {
  return { size: state.size, current: cloneCells(state.current), target: cloneCells(state.target) };
}

function pushSnapshot(past: Snapshot[], snap: Snapshot): Snapshot[] {
  return [...past.slice(-(HISTORY_LIMIT - 1)), snap];
}

/** Canonical equality of the user-visible snapshot (size + every cell). */
function sameSnapshot(a: Snapshot, b: Snapshot): boolean {
  if (a.size !== b.size) return false;
  for (let i = 0; i < MAX_SIZE; i++) {
    if (cellKey(a.current[i]) !== cellKey(b.current[i])) return false;
    if (cellKey(a.target[i]) !== cellKey(b.target[i])) return false;
  }
  return true;
}

/**
 * Single commit point for all state-changing actions. Returns the identical
 * state reference when the resulting snapshot is canonically equal to the
 * current one, so no-op dispatches never push a duplicate undo snapshot or
 * clear the redo stack (covers setCells, clearHive, copyCurrentToTarget,
 * resetAll, loadDemo, importCells, and identical-cell same-/cross-hive swaps).
 */
function commit(state: HivesState, next: Snapshot): HivesState {
  if (sameSnapshot(state, next)) return state;
  return {
    size: next.size,
    current: cloneCells(next.current),
    target: cloneCells(next.target),
    past: pushSnapshot(state.past, snapshotOf(state)),
    future: [],
  };
}

function withHive(state: HivesState, hive: HiveId, cells: Cell[], size = state.size): HivesState {
  return commit(state, {
    size,
    current: hive === 'current' ? cells : state.current,
    target: hive === 'target' ? cells : state.target,
  });
}

export function initHives(persisted?: PersistedState | null): HivesState {
  const size = persisted && (HIVE_SIZES as readonly number[]).includes(persisted.size) ? persisted.size : 50;
  return {
    size,
    current: cloneCells(persisted?.current ?? emptyCells()),
    target: cloneCells(persisted?.target ?? emptyCells()),
    past: [],
    future: [],
  };
}

/**
 * Load a suggested hive into one slot, validating its size before any state change.
 *
 * Called as a single store dispatch (no separate setSize + setCells dispatch
 * pair remains on the store path). Its history semantics are intentionally
 * pinned by loadSuggested.test.ts: when the size changes, two snapshots are
 * pushed to `past` (one for the size step, one for the cells step); otherwise
 * one. Throws RangeError for sizes outside HIVE_SIZES without mutating `state`.
 */
export function applySuggestedHive(
  state: HivesState,
  hive: { size: number; cells: Cell[] },
  mode: 'current' | 'target',
): HivesState {
  const size = normalizeSize(hive.size);
  let next = state;
  if (size !== next.size) next = hivesReducer(next, { type: 'setSize', size });
  return hivesReducer(next, { type: 'setCells', hive: mode, cells: hive.cells });
}

export function hivesReducer(state: HivesState, action: HivesAction): HivesState {
  switch (action.type) {
    case 'edit': {
      if (!validIdx(action.idx)) return state;
      const prev = state[action.hive];
      const cell = cloneCell(action.cell);
      if (cellKey(prev[action.idx]) === cellKey(cell)) return state;
      const next = prev.slice();
      next[action.idx] = cell;
      return withHive(state, action.hive, next);
    }
    case 'setCells':
      return withHive(state, action.hive, cloneCells(action.cells));
    case 'importCells': {
      const size = normalizeSize(action.size ?? state.size);
      return withHive(state, action.hive, cloneCells(action.cells), size);
    }
    case 'giftAll': {
      const prev = state[action.hive];
      let filled = 0;
      let gifted = 0;
      for (let i = 0; i < state.size; i++) {
        if (prev[i]) {
          filled++;
          if (prev[i]!.gifted) gifted++;
        }
      }
      if (filled === 0) return state;
      const makeGifted = gifted < filled;
      const next = prev.map((c, i) => (i < state.size && c ? { ...c, gifted: makeGifted } : c));
      return withHive(state, action.hive, next);
    }
    case 'clearHive':
      return withHive(state, action.hive, emptyCells());
    case 'clearCell': {
      if (!validIdx(action.idx)) return state;
      const prev = state[action.hive];
      if (!prev[action.idx]) return state;
      const next = prev.slice();
      next[action.idx] = null;
      return withHive(state, action.hive, next);
    }
    case 'swap': {
      const { a, b } = action;
      if (
        a === b ||
        !Number.isInteger(a) ||
        !Number.isInteger(b) ||
        a < 0 ||
        b < 0 ||
        a >= 2 * MAX_SIZE ||
        b >= 2 * MAX_SIZE
      ) {
        return state;
      }
      const ha = slotHive(a);
      const ia = slotIndex(a);
      const hb = slotHive(b);
      const ib = slotIndex(b);
      if (ha === hb) {
        const prev = state[ha];
        const next = prev.slice();
        const tmp = next[ia] ?? null;
        next[ia] = next[ib] ?? null;
        next[ib] = tmp;
        return withHive(state, ha, next);
      }
      // Cross-hive drag copies the source cell into the destination slot; source is unchanged.
      const srcCell = state[ha][ia] ?? null;
      if (!srcCell) return state;
      const dest = state[hb].slice();
      dest[ib] = cloneCell(srcCell);
      return withHive(state, hb, dest);
    }
    case 'copyCurrentToTarget':
      return commit(state, { size: state.size, current: state.current, target: cloneCells(state.current) });
    case 'setSize': {
      const size = normalizeSize(action.size);
      if (size === state.size) return state;
      return commit(state, { size, current: state.current, target: state.target });
    }
    case 'applySuggestedHive':
      return applySuggestedHive(state, action.hive, action.mode);
    case 'loadDemo': {
      const cells = 'cells' in action ? action.cells : { current: action.current, target: action.target };
      const size = normalizeSize(action.size ?? 50);
      return commit(state, { size, current: cloneCells(cells.current), target: cloneCells(cells.target) });
    }
    case 'resetAll':
      return commit(state, { size: 50, current: emptyCells(), target: emptyCells() });
    case 'undo': {
      if (!state.past.length) return state;
      const prev = state.past[state.past.length - 1];
      return {
        size: prev.size,
        current: cloneCells(prev.current),
        target: cloneCells(prev.target),
        past: state.past.slice(0, -1),
        future: [...state.future.slice(-(HISTORY_LIMIT - 1)), snapshotOf(state)],
      };
    }
    case 'redo': {
      if (!state.future.length) return state;
      const next = state.future[state.future.length - 1];
      return {
        size: next.size,
        current: cloneCells(next.current),
        target: cloneCells(next.target),
        past: pushSnapshot(state.past, snapshotOf(state)),
        future: state.future.slice(0, -1),
      };
    }
    default:
      return state;
  }
}
