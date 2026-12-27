import { BEE_BY_ID, MUTATION_BY_ID } from '../data/bees';
import type { Cell } from './hive';
import { HIVE_SIZES, MAX_SIZE, emptyCells } from './hive';

/** Single source of truth for the persisted schema version (key + payload `v`). */
export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = `hiveswap:v${SCHEMA_VERSION}`;
/** Unreadable / unmigratable payloads are copied here instead of being silently wiped. */
export const CORRUPT_BACKUP_PREFIX = `${STORAGE_KEY}:corrupt:`;

export interface PersistedState {
  size: number;
  current: Cell[];
  target: Cell[];
}

export interface ParseResult {
  state: PersistedState | null;
  /** Reason the payload could not be parsed or migrated; null on success. */
  error: string | null;
}

export interface LoadResult {
  state: PersistedState | null;
  /** User-visible notice when a corrupt payload was backed up. */
  notice: string | null;
  backupKey: string | null;
}

function normalizeSize(raw: unknown): number {
  return typeof raw === 'number' && (HIVE_SIZES as readonly number[]).includes(raw) ? raw : 50;
}

/**
 * Canonicalizes a cell array: drops unknown bee/mutation ids (Object.hasOwn is
 * prototype-safe), coerces gifted to boolean, drops unknown fields, and pads or
 * truncates to MAX_SIZE. Used both when loading and BEFORE persisting so an
 * invalid cell can never be written and silently dropped on the next reload.
 */
export function sanitizeCells(raw: unknown): Cell[] {
  const out = emptyCells();
  if (!Array.isArray(raw)) return out;
  for (let i = 0; i < MAX_SIZE; i++) {
    const c: unknown = raw[i];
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

/** Sanitizes a full PersistedState (size + both cell arrays) before serialization. */
export function sanitizePersistedState(state: PersistedState): PersistedState {
  return {
    size: normalizeSize(state.size),
    current: sanitizeCells(state.current),
    target: sanitizeCells(state.target),
  };
}

/** Version 1 payload: { v: 1, size, current, target }. */
function sanitizeV1(raw: unknown): PersistedState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  return { size: normalizeSize(o.size), current: sanitizeCells(o.current), target: sanitizeCells(o.target) };
}

type MigrationStep = (raw: Record<string, unknown>) => Record<string, unknown> | null;

/**
 * Versioned migration chain: key = source version, value produces the next
 * version's shape. v0 = legacy unversioned `{ size, current, target }` → v1
 * adds `v: 1`. Add a step for the current version when bumping SCHEMA_VERSION
 * so existing saves migrate forward instead of being wiped.
 */
const MIGRATIONS: Record<number, MigrationStep> = {
  0: (raw) => ({ ...raw, v: 1 }),
};

/** Migrates a parsed payload from `fromVersion` to SCHEMA_VERSION, then sanitizes it. */
export function migrate(raw: unknown, fromVersion: number): PersistedState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Number.isInteger(fromVersion) || fromVersion < 0 || fromVersion > SCHEMA_VERSION) return null;
  let cur: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  let version = fromVersion;
  while (version < SCHEMA_VERSION) {
    if (!Object.hasOwn(MIGRATIONS, version)) return null;
    const next = MIGRATIONS[version](cur);
    if (!next) return null;
    cur = next;
    version++;
  }
  return sanitizeV1(cur);
}

/**
 * Pure parser for a persisted JSON string. Dispatches on `v`:
 *  - v === SCHEMA_VERSION → migrate() to current + sanitize
 *  - missing `v` (legacy unversioned v0 saves) → migrate(raw, 0)
 *  - any other version (e.g. a future v: 2) → error (caller backs up + starts empty)
 *  - malformed JSON / non-object → error
 */
export function parsePersistedDetailed(raw: string | null): ParseResult {
  if (!raw) return { state: null, error: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: null, error: 'malformed JSON' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { state: null, error: 'non-object payload' };
  }
  const version = (parsed as { v?: unknown }).v;
  if (version === undefined) return { state: migrate(parsed, 0), error: null };
  if (version !== SCHEMA_VERSION) {
    return { state: null, error: `unsupported schema version ${typeof version === 'number' ? version : typeof version}` };
  }
  return { state: migrate(parsed, version), error: null };
}

export function parsePersisted(raw: string | null): PersistedState | null {
  return parsePersistedDetailed(raw).state;
}

let backupSeq = 0;

/** Copies an unreadable payload to a timestamped backup key; returns the key or null. */
export function backupCorruptPayload(raw: string): string | null {
  const key = `${CORRUPT_BACKUP_PREFIX}${Date.now()}-${++backupSeq}`;
  try {
    localStorage.setItem(key, raw);
    return key;
  } catch {
    return null;
  }
}

/** Loads and migrates persisted state, backing up corrupt payloads with a notice. */
export function loadPersistedDetailed(): LoadResult {
  let raw: string | null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return { state: null, notice: null, backupKey: null };
  }
  if (raw === null) return { state: null, notice: null, backupKey: null };
  const { state, error } = parsePersistedDetailed(raw);
  if (!error) return { state, notice: null, backupKey: null };
  const backupKey = backupCorruptPayload(raw);
  const notice = backupKey
    ? `Saved hive data could not be read; a backup was kept at ${backupKey}.`
    : 'Saved hive data could not be read and could not be backed up.';
  return { state: null, notice, backupKey };
}

export function loadPersisted(): PersistedState | null {
  return loadPersistedDetailed().state;
}

/** Returns true when written, false when localStorage is unavailable or full. */
export function savePersisted(state: PersistedState): boolean {
  try {
    const clean = sanitizePersistedState(state);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: SCHEMA_VERSION, ...clean }));
    return true;
  } catch {
    // localStorage may be unavailable (private mode / file restrictions) — app still works.
    return false;
  }
}
