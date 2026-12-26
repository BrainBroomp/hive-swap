import { BEE_BY_ID, MUTATION_BY_ID } from '../data/bees';
import type { Cell } from './hive';
import { HIVE_SIZES, MAX_SIZE, emptyCells } from './hive';

export const STORAGE_KEY = 'hiveswap:v1';

export interface PersistedState {
  size: number;
  current: Cell[];
  target: Cell[];
}

function sanitizeCells(raw: unknown): Cell[] {
  const out = emptyCells();
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < MAX_SIZE; i++) {
    const c = raw[i];
    if (!c || typeof c !== 'object') continue;
    const bee = (c as { bee?: unknown }).bee;
    if (typeof bee !== 'string' || !BEE_BY_ID[bee]) continue;
    const gifted = !!(c as { gifted?: unknown }).gifted;
    const mutRaw = (c as { mutation?: unknown }).mutation;
    const mutation = typeof mutRaw === 'string' && MUTATION_BY_ID[mutRaw] ? mutRaw : null;
    out[i] = { bee, gifted, mutation };
  }
  return out;
}

export function loadPersisted(): PersistedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const size = typeof parsed.size === 'number' && (HIVE_SIZES as readonly number[]).includes(parsed.size) ? parsed.size : 50;
    return {
      size,
      current: sanitizeCells(parsed.current),
      target: sanitizeCells(parsed.target),
    };
  } catch {
    return null;
  }
}

export function savePersisted(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, ...state }));
  } catch {
    // localStorage may be unavailable (private mode / file restrictions) — app still works.
  }
}
