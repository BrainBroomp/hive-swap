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
    // Object.hasOwn guards against inherited keys like "__proto__" / "constructor".
    if (typeof bee !== 'string' || !Object.hasOwn(BEE_BY_ID, bee)) continue;
    const gifted = !!(c as { gifted?: unknown }).gifted;
    const mutRaw = (c as { mutation?: unknown }).mutation;
    const mutation = typeof mutRaw === 'string' && Object.hasOwn(MUTATION_BY_ID, mutRaw) ? mutRaw : null;
    out[i] = { bee, gifted, mutation };
  }
  return out;
}

/** Version 1 payload: { v: 1, size, current, target }. */
function sanitizeV1(raw: unknown): PersistedState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const size = typeof o.size === 'number' && (HIVE_SIZES as readonly number[]).includes(o.size) ? o.size : 50;
  return { size, current: sanitizeCells(o.current), target: sanitizeCells(o.target) };
}

/**
 * Pure parser for a persisted JSON string. Dispatches on `v`:
 *  - v === 1 (or missing `v` for legacy unversioned saves) → sanitizeV1
 *  - any other version (e.g. a future v: 2) → null (caller starts empty)
 *  - malformed JSON / non-object → null
 */
export function parsePersisted(raw: string | null): PersistedState | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const version = (parsed as { v?: unknown }).v;
  if (version !== undefined && version !== 1) return null;
  return sanitizeV1(parsed);
}

export function loadPersisted(): PersistedState | null {
  try {
    return parsePersisted(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Returns true when written, false when localStorage is unavailable or full. */
export function savePersisted(state: PersistedState): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, ...state }));
    return true;
  } catch {
    // localStorage may be unavailable (private mode / file restrictions) — app still works.
    return false;
  }
}
