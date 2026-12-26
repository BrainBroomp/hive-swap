import { BEES, BEE_BY_ID } from '../data/bees';
import type { Cell } from './hive';
import { HIVE_SIZES, MAX_SIZE, emptyCells } from './hive';

export interface NatroEntry {
  bee: string;
  count: number;
  gifted: boolean;
}

export interface NatroParseResult {
  ok: boolean;
  entries: NatroEntry[];
  total: number;
  giftedTotal: number;
  error?: 'empty' | 'invalid' | 'unknown' | 'badAmount' | 'noneFound';
  /** Unknown bee names found in the input (for the error message). */
  unknown?: string[];
  format?: 'natro-json' | 'json' | 'text';
}

/** Normalises a bee name for lookup: "Vector Bee", "vector", "Вектор" → "vector"/"вектор". */
function normalizeName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]/gi, '');
}

const NAME_LOOKUP: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const b of BEES) {
    m.set(normalizeName(b.id), b.id);
    m.set(normalizeName(b.id + 'bee'), b.id);
    m.set(normalizeName(b.id + 'bees'), b.id);
    m.set(normalizeName(b.ru), b.id);
    m.set(normalizeName(b.ru + 'bee'), b.id);
  }
  return m;
})();

export function lookupBee(raw: string): string | null {
  return NAME_LOOKUP.get(normalizeName(raw)) ?? null;
}

function toCount(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, Math.floor(v));
  if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) return parseInt(v, 10);
  return null;
}

function isTruthyFlag(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v > 0;
  if (typeof v === 'string') return /^(true|1|yes|gifted|★)$/i.test(v.trim());
  return false;
}

interface Accumulator {
  entries: Map<string, NatroEntry>;
  unknown: string[];
  badAmount: string[];
}

function addEntry(acc: Accumulator, bee: string, count: number, gifted: boolean): void {
  if (!Number.isFinite(count) || count <= 0) return;
  const key = `${bee}|${gifted ? 1 : 0}`;
  const cur = acc.entries.get(key);
  if (cur) cur.count += count;
  else acc.entries.set(key, { bee, count, gifted });
}

/** Parses one JSON value belonging to a bee key. */
function addJsonValue(acc: Accumulator, rawName: string, value: unknown): void {
  const bee = lookupBee(rawName);
  if (!bee) {
    acc.unknown.push(rawName);
    return;
  }
  if (typeof value === 'number' || typeof value === 'string') {
    const c = toCount(value);
    if (c === null) acc.badAmount.push(rawName);
    else addEntry(acc, bee, c, false);
    return;
  }
  if (Array.isArray(value)) {
    // List of instances: [{"gifted": true}, ...] or ["gifted", ...]
    let gifted = 0;
    for (const item of value) {
      if (item && typeof item === 'object' && isTruthyFlag((item as { gifted?: unknown }).gifted)) gifted++;
      else if (typeof item === 'string' && isTruthyFlag(item)) gifted++;
    }
    addEntry(acc, bee, value.length - gifted, false);
    addEntry(acc, bee, gifted, true);
    return;
  }
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    const rawAmount = o.amount ?? o.count ?? o.quantity ?? o.qty;
    const c = toCount(rawAmount);
    if (c === null) {
      // Maybe the object itself is keyed by amount? give up on this entry.
      acc.badAmount.push(rawName);
      return;
    }
    const hasGiftedField = 'gifted' in o;
    if (hasGiftedField) {
      addEntry(acc, bee, c, isTruthyFlag(o.gifted));
    } else if ('amountGifted' in o || 'giftedAmount' in o) {
      const g = toCount(o.amountGifted ?? o.giftedAmount) ?? 0;
      addEntry(acc, bee, Math.max(0, c - g), false);
      addEntry(acc, bee, g, true);
    } else {
      addEntry(acc, bee, c, false);
    }
    return;
  }
  acc.badAmount.push(rawName);
}

function parseJsonObject(acc: Accumulator, obj: Record<string, unknown>): void {
  // Unwrap common containers: {"type":"natro", ...} keeps bees at top level;
  // {"bees": {...}} / {"hive": {...}} are unwrapped.
  let source: Record<string, unknown> = obj;
  if (obj.bees && typeof obj.bees === 'object' && !Array.isArray(obj.bees)) {
    source = obj.bees as Record<string, unknown>;
  } else if (obj.hive && typeof obj.hive === 'object' && !Array.isArray(obj.hive)) {
    source = obj.hive as Record<string, unknown>;
  }
  const META_KEYS = new Set(['type', 'version', 'v', 'timestamp', 'date', 'name', 'author', 'size', 'slots', 'settings', 'mutations']);
  for (const [k, v] of Object.entries(source)) {
    if (META_KEYS.has(k.toLowerCase())) continue;
    // {"mutations": ...} could also be a map of bee → mutation groups; skip it.
    addJsonValue(acc, k, v);
  }
}

/** Parses "16 Vector", "Vector x16", "Vector: 16", "Vector 16" or "Vector" (1). */
function parseTextLine(acc: Accumulator, rawLine: string): void {
  let line = rawLine;
  // Strip comments.
  line = line.replace(/\s*(#|\/\/).*$/, '').trim();
  if (!line) return;
  let gifted = false;
  // Gifted markers anywhere on the line.
  if (/(★|⭐|\bgifted\b|\bодар[её]н\w*\b|\bподарочн\w*\b)/i.test(line)) {
    gifted = true;
    line = line.replace(/(★|⭐|\bgifted\b|\bодар[её]н\w*\b|\bподарочн\w*\b)/gi, ' ').trim();
  }
  // Leading count: "16 Vector" / "16x Vector" / "16 × Vector"
  let m = line.match(/^(\d+)\s*(?:x|×|\*)?\s+(.+)$/i);
  if (m) {
    const bee = lookupBee(m[2]);
    if (bee) addEntry(acc, bee, parseInt(m[1], 10), gifted);
    else acc.unknown.push(m[2].trim());
    return;
  }
  // Trailing count: "Vector x16", "Vector × 16", "Vector: 16", "Vector 16", "Vector - 16".
  m = line.match(/^(.+?)\s*(?:x|×|\*|:|—|–|-|=)?\s*(\d+)\s*$/i);
  if (m) {
    const bee = lookupBee(m[1]);
    if (bee) addEntry(acc, bee, parseInt(m[2], 10), gifted);
    else acc.unknown.push(m[1].trim());
    return;
  }
  // Bare name = one bee.
  const bee = lookupBee(line);
  if (bee) addEntry(acc, bee, 1, gifted);
  else acc.unknown.push(line);
}

function describeInput(text: string): 'natro-json' | 'json' | 'text' {
  const trimmed = text.trim();
  if (!trimmed) return 'text';
  if (/^[{[]/.test(trimmed)) {
    return /"type"\s*:\s*"natro"/i.test(trimmed) ? 'natro-json' : 'json';
  }
  return 'text';
}

/**
 * Parses a hive bee list. Supported inputs:
 *  - Natro Macro: Hive Tools → "Export Hive Bee List (for Hive Builder)"
 *    {"type":"natro","vector":{"amount":16,"gifted":false},...}
 *  - Plain JSON: {"Vector": 16, "Precise": {"amount": 8, "gifted": true}}
 *  - Text lines: "16 Vector", "Vector x16", "Vector: 16", "Vector" (+ optional "gifted"/★)
 */
export function parseNatroBeeList(text: string): NatroParseResult {
  const trimmed = (text ?? '').trim();
  const acc: Accumulator = { entries: new Map(), unknown: [], badAmount: [] };
  const format = describeInput(trimmed);
  let formatError: 'invalid' | 'empty' | null = null;

  if (!trimmed) {
    return { ok: false, entries: [], total: 0, giftedTotal: 0, error: 'empty' };
  }

  if (format !== 'text') {
    // Try direct JSON, then the outermost {...} block (in case of surrounding text).
    let parsed: unknown = undefined;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      const open = trimmed.indexOf('{');
      const close = trimmed.lastIndexOf('}');
      if (open >= 0 && close > open) {
        try {
          parsed = JSON.parse(trimmed.slice(open, close + 1));
        } catch {
          formatError = 'invalid';
        }
      } else {
        formatError = 'invalid';
      }
    }
    if (formatError) {
      return { ok: false, entries: [], total: 0, giftedTotal: 0, error: formatError, format };
    }
    if (Array.isArray(parsed)) {
      // ["Vector", "Vector", ...] or [{"bee": "Vector", "gifted": true}, ...]
      for (const item of parsed) {
        if (typeof item === 'string') {
          const bee = lookupBee(item);
          if (bee) addEntry(acc, bee, 1, false);
          else acc.unknown.push(item);
        } else if (item && typeof item === 'object') {
          const o = item as Record<string, unknown>;
          const name = String(o.bee ?? o.name ?? o.id ?? '');
          const bee = lookupBee(name);
          if (bee) addEntry(acc, bee, toCount(o.amount ?? 1) ?? 1, isTruthyFlag(o.gifted));
          else acc.unknown.push(name || JSON.stringify(item).slice(0, 24));
        }
      }
    } else if (parsed && typeof parsed === 'object') {
      parseJsonObject(acc, parsed as Record<string, unknown>);
    } else {
      return { ok: false, entries: [], total: 0, giftedTotal: 0, error: 'invalid', format };
    }
  } else {
    // Text format: one item per line, or semicolon/comma separated.
    const rawSegments = trimmed
      .split(/[\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const lines: string[] = [];
    for (const seg of rawSegments) {
      if (seg.includes(',')) {
        const chunks = seg
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);
        // Use comma-separated chunks only if every chunk looks like a valid entry
        // (so "16 Vector, 8 Precise" works while stray commas are kept as-is).
        const trial: Accumulator = { entries: new Map(), unknown: [], badAmount: [] };
        for (const c of chunks) parseTextLine(trial, c);
        if (trial.entries.size > 0 && !trial.unknown.length && !trial.badAmount.length) {
          lines.push(...chunks);
          continue;
        }
      }
      lines.push(seg);
    }
    for (const line of lines) parseTextLine(acc, line);
  }

  const entries = [...acc.entries.values()].filter((e) => e.count > 0);
  const total = entries.reduce((s, e) => s + e.count, 0);
  const giftedTotal = entries.reduce((s, e) => s + (e.gifted ? e.count : 0), 0);

  if (acc.unknown.length) {
    return { ok: false, entries, total, giftedTotal, error: 'unknown', unknown: acc.unknown.slice(0, 6), format };
  }
  if (acc.badAmount.length) {
    return { ok: false, entries, total, giftedTotal, error: 'badAmount', unknown: acc.badAmount.slice(0, 6), format };
  }
  if (!entries.length) {
    return { ok: false, entries, total, giftedTotal, error: 'noneFound', format };
  }
  return { ok: true, entries, total, giftedTotal, format };
}

/** Smallest hive size that fits the bee count (25..50), or null if more than 50 bees. */
export function hiveSizeForTotal(total: number): number | null {
  if (total > MAX_SIZE) return null;
  for (const s of HIVE_SIZES) if (total <= s) return s;
  return null;
}

/**
 * Lays the imported bees out in slot order (slot 1 = bottom-left). Natro Macro
 * exports only counts and giftedness (no slot positions), so the arrangement
 * is deterministic: entries in the order they appear in the list.
 */
export function entriesToCells(entries: NatroEntry[], size: number): Cell[] {
  const cells = emptyCells();
  let idx = 0;
  for (const e of entries) {
    if (!BEE_BY_ID[e.bee]) continue;
    for (let k = 0; k < e.count && idx < size && idx < MAX_SIZE; k++) {
      cells[idx] = { bee: e.bee, gifted: e.gifted, mutation: null };
      idx++;
    }
  }
  return cells;
}

export interface NatroMixedSpecies {
  bee: string;
  /** Bees of this species in the hive. */
  total: number;
  /** How many of them are gifted. */
  gifted: number;
}

export interface NatroExportResult {
  /** Natro Macro's "Export Hive Bee List (for Hive Builder)" JSON, ready for /hive import. */
  json: string;
  /** Species entries in Natro order (gifted is true only when the whole species is gifted). */
  entries: NatroEntry[];
  total: number;
  gifted: number;
  kinds: number;
  /** Species mixing normal and gifted bees (Natro keeps a single gifted flag per species). */
  mixed: NatroMixedSpecies[];
}

/**
 * Serialises a hive into the exact JSON Natro Macro copies to the clipboard via
 * Hive Tools → "Export Hive Bee List (for Hive Builder)":
 *   {"type":"natro","basic":{"amount":2,"gifted":true},"vector":{"amount":16,"gifted":false}}
 * Species are written in Natro's order (the BEES order), with numeric amounts.
 * Natro stores only the count and one gifted flag per species — slot positions
 * and mutations cannot be represented. A species is flagged gifted only when
 * every bee of that species is gifted; mixed species are listed in `mixed`
 * (they are exported as normal so no normal bee is ever reported as gifted).
 */
export function cellsToNatro(cells: Cell[], size: number): NatroExportResult {
  const limit = Math.min(Math.max(0, size), MAX_SIZE);
  const counts = new Map<string, { total: number; gifted: number }>();
  let total = 0;
  let gifted = 0;
  for (let i = 0; i < limit; i++) {
    const c = cells[i];
    if (!c || !BEE_BY_ID[c.bee]) continue;
    const e = counts.get(c.bee) ?? { total: 0, gifted: 0 };
    e.total += 1;
    if (c.gifted) e.gifted += 1;
    counts.set(c.bee, e);
    total += 1;
    if (c.gifted) gifted += 1;
  }
  let json = '{"type":"natro"';
  const entries: NatroEntry[] = [];
  const mixed: NatroMixedSpecies[] = [];
  for (const b of BEES) {
    const e = counts.get(b.id);
    if (!e) continue;
    const allGifted = e.gifted === e.total;
    if (e.gifted > 0 && !allGifted) mixed.push({ bee: b.id, total: e.total, gifted: e.gifted });
    entries.push({ bee: b.id, count: e.total, gifted: allGifted });
    json += `,"${b.id.toLowerCase()}":{"amount":${e.total},"gifted":${allGifted ? 'true' : 'false'}}`;
  }
  json += '}';
  return { json, entries, total, gifted, kinds: entries.length, mixed };
}
