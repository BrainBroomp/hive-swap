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

/** Maximum number of input keys / array items / text lines accepted by the parser. */
export const MAX_ENTRIES = 5000;
/** Cap on retained diagnostic names; totals keep counting past this limit. */
const MAX_DIAGNOSTICS = 200;
/** Cyrillic-aware gifted markers (JS \w / \b are ASCII-only and fail on Russian words). */
const GIFTED_RE = /(★|⭐|\bgifted\b|одар[её]н[а-яё]*|подарочн[а-яё]*)/i;
const GIFTED_RE_GLOBAL = new RegExp(GIFTED_RE.source, 'gi');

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

/**
 * Counts must be non-negative integers <= MAX_SIZE (50).
 * Negatives, floats (never silently floored), scientific notation, huge digit
 * strings and amounts above MAX_SIZE are rejected as badAmount.
 */
function toCount(v: unknown): number | null {
  if (typeof v === 'number') {
    return Number.isInteger(v) && v >= 0 && v <= MAX_SIZE ? v : null;
  }
  if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) && n <= MAX_SIZE ? n : null;
  }
  return null;
}

function isTruthyFlag(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v > 0;
  if (typeof v === 'string') return /^(true|1|yes|gifted|★)$/i.test(v.trim());
  return false;
}

function isPlainMap(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

interface Accumulator {
  entries: Map<string, NatroEntry>;
  unknown: string[];
  badAmount: string[];
  unknownTotal: number;
  badAmountTotal: number;
}

function newAccumulator(): Accumulator {
  return { entries: new Map(), unknown: [], badAmount: [], unknownTotal: 0, badAmountTotal: 0 };
}

function pushUnknown(acc: Accumulator, raw: string): void {
  acc.unknownTotal++;
  if (acc.unknown.length < MAX_DIAGNOSTICS) acc.unknown.push(raw);
}

function pushBadAmount(acc: Accumulator, raw: string): void {
  acc.badAmountTotal++;
  if (acc.badAmount.length < MAX_DIAGNOSTICS) acc.badAmount.push(raw);
}

function addEntry(acc: Accumulator, bee: string, count: number, gifted: boolean): void {
  if (!Number.isFinite(count) || count <= 0) return;
  const key = `${bee}|${gifted ? 1 : 0}`;
  const cur = acc.entries.get(key);
  if (cur) cur.count += count;
  else if (acc.entries.size < MAX_ENTRIES) acc.entries.set(key, { bee, count, gifted });
}

/** Parses one JSON value belonging to a bee key. */
function addJsonValue(acc: Accumulator, rawName: string, value: unknown): void {
  const bee = lookupBee(rawName);
  if (!bee) {
    pushUnknown(acc, rawName);
    return;
  }
  if (typeof value === 'number' || typeof value === 'string') {
    const c = toCount(value);
    if (c === null) pushBadAmount(acc, rawName);
    else addEntry(acc, bee, c, false);
    return;
  }
  if (Array.isArray(value)) {
    // List of instances: [{"gifted": true}, ...] or ["gifted", ...]
    let gifted = 0;
    for (const item of value) {
      if (isPlainMap(item) && isTruthyFlag(item.gifted)) gifted++;
      else if (typeof item === 'string' && isTruthyFlag(item)) gifted++;
    }
    addEntry(acc, bee, value.length - gifted, false);
    addEntry(acc, bee, gifted, true);
    return;
  }
  if (isPlainMap(value)) {
    const rawAmount = value.amount ?? value.count ?? value.quantity ?? value.qty;
    const c = toCount(rawAmount);
    if (c === null) {
      pushBadAmount(acc, rawName);
      return;
    }
    const hasGiftedField = 'gifted' in value;
    if (hasGiftedField) {
      addEntry(acc, bee, c, isTruthyFlag(value.gifted));
    } else if ('amountGifted' in value || 'giftedAmount' in value) {
      const g = toCount(value.amountGifted ?? value.giftedAmount) ?? 0;
      addEntry(acc, bee, Math.max(0, c - g), false);
      addEntry(acc, bee, g, true);
    } else {
      addEntry(acc, bee, c, false);
    }
    return;
  }
  pushBadAmount(acc, rawName);
}

const META_KEYS = new Set([
  'type', 'version', 'v', 'timestamp', 'date', 'name', 'author', 'size', 'slots', 'settings', 'mutations',
]);

function isBeeShapedValue(v: unknown): boolean {
  if (typeof v === 'number') return Number.isFinite(v);
  if (!isPlainMap(v)) return false;
  return (
    'amount' in v || 'count' in v || 'quantity' in v || 'qty' in v ||
    'amountGifted' in v || 'giftedAmount' in v || 'gifted' in v
  );
}

/** Returns false when the input exceeds MAX_ENTRIES (caller reports 'invalid'). */
function parseJsonObject(acc: Accumulator, obj: Record<string, unknown>): boolean {
  // Unwrap common containers only when the wrapper is a plain map.
  let source: Record<string, unknown> = obj;
  if (isPlainMap(obj.bees)) source = obj.bees;
  else if (isPlainMap(obj.hive)) source = obj.hive;
  const keys = Object.keys(source);
  if (keys.length > MAX_ENTRIES) return false;
  for (const k of keys) {
    const v = source[k];
    if (META_KEYS.has(k.toLowerCase())) {
      // Only skip metadata when the value is NOT bee-shaped. An amount/count/qty
      // object (or a number for a bee whose name collides with a meta key) is a
      // bee entry, not metadata.
      const beeShaped = isBeeShapedValue(v) && (typeof v === 'object' || lookupBee(k) !== null);
      if (!beeShaped) continue;
    }
    // {"mutations": ...} without a bee-shaped value is handled by the meta skip above.
    addJsonValue(acc, k, v);
  }
  return true;
}

/** Parses "16 Vector", "Vector x16", "Vector: 16", "Vector 16" or "Vector" (1). */
function parseTextLine(acc: Accumulator, rawLine: string): void {
  let line = rawLine.trim();
  // Comment stripping must not run on JSON-ish lines (it would eat "//" in strings).
  if (!/[{[]/.test(line)) line = line.replace(/\s*(#|\/\/).*$/, '').trim();
  if (!line) return;
  let gifted = false;
  // Gifted markers anywhere on the line (Cyrillic-aware).
  if (GIFTED_RE.test(line)) {
    gifted = true;
    line = line.replace(GIFTED_RE_GLOBAL, ' ').trim();
  }
  // Leading count: "16 Vector" / "16x Vector" / "16 × Vector"
  let m = line.match(/^(\d+)\s*(?:x|×|\*)?\s+(.+)$/i);
  if (m) {
    const bee = lookupBee(m[2]);
    if (bee) addEntry(acc, bee, parseInt(m[1], 10), gifted);
    else pushUnknown(acc, m[2].trim());
    return;
  }
  // Trailing count: "Vector x16", "Vector × 16", "Vector: 16", "Vector 16", "Vector - 16".
  m = line.match(/^(.+?)\s*(?:x|×|\*|:|—|–|-|=)?\s*(\d+)\s*$/i);
  if (m) {
    const bee = lookupBee(m[1]);
    if (bee) addEntry(acc, bee, parseInt(m[2], 10), gifted);
    else pushUnknown(acc, m[1].trim());
    return;
  }
  // Bare name = one bee.
  const bee = lookupBee(line);
  if (bee) addEntry(acc, bee, 1, gifted);
  else pushUnknown(acc, line);
}

interface JsonResult {
  ok: true;
  value: unknown;
  source: string;
}

/** Parses JSON, retrying once with trailing commas removed (lenient). */
function tryParseJson(s: string): JsonResult | null {
  try {
    return { ok: true, value: JSON.parse(s), source: s };
  } catch {
    const lenient = s.replace(/,\s*([}\]])/g, '$1');
    if (lenient === s) return null;
    try {
      return { ok: true, value: JSON.parse(lenient), source: lenient };
    } catch {
      return null;
    }
  }
}

/** Finds balanced {...} / [...] blocks in text, ignoring delimiters inside strings. */
function jsonCandidateBlocks(text: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const open = text[i];
    if (open !== '{' && open !== '[') continue;
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) {
          out.push(text.slice(i, j + 1));
          i = j;
          break;
        }
      }
    }
  }
  return out;
}

/** Tries direct JSON, then balanced JSON blocks embedded in surrounding text. */
function parseJsonText(text: string): JsonResult | null {
  const direct = tryParseJson(text);
  if (direct) return direct;
  for (const block of jsonCandidateBlocks(text)) {
    const res = tryParseJson(block);
    if (res) return res;
  }
  return null;
}

function describeInput(trimmed: string, json: JsonResult | null): 'natro-json' | 'json' | 'text' {
  if (json) return /"type"\s*:\s*"natro"/i.test(json.source) ? 'natro-json' : 'json';
  // Starts with a JSON delimiter but is broken: report 'invalid', not text.
  return /^[{[]/.test(trimmed) ? 'json' : 'text';
}

/**
 * Parses a hive bee list. Supported inputs:
 *  - Natro Macro: Hive Tools → "Export Hive Bee List (for Hive Builder)"
 *    {"type":"natro","vector":{"amount":16,"gifted":false},...}
 *  - Plain JSON: {"Vector": 16, "Precise": {"amount": 8, "gifted": true}}
 *  - JSON surrounded by prose, with optional trailing commas
 *  - Text lines: "16 Vector", "Vector x16", "Vector: 16", "Vector" (+ optional "gifted"/★)
 */
export function parseNatroBeeList(text: string): NatroParseResult {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return { ok: false, entries: [], total: 0, giftedTotal: 0, error: 'empty' };
  const acc = newAccumulator();

  // Try JSON when the input starts with a delimiter or contains a JSON block
  // surrounded by prose (e.g. `Here is my hive: {"type":"natro",...} done`).
  const looksJson = /^[{[]/.test(trimmed) || trimmed.includes('{') || trimmed.includes('[');
  const json = looksJson ? parseJsonText(trimmed) : null;
  const format = describeInput(trimmed, json);

  if (format !== 'text') {
    if (!json) return { ok: false, entries: [], total: 0, giftedTotal: 0, error: 'invalid', format };
    const parsed = json.value;
    if (Array.isArray(parsed)) {
      if (parsed.length > MAX_ENTRIES) {
        return { ok: false, entries: [], total: 0, giftedTotal: 0, error: 'invalid', format };
      }
      for (const item of parsed) {
        if (typeof item === 'string') {
          const bee = lookupBee(item);
          if (bee) addEntry(acc, bee, 1, false);
          else pushUnknown(acc, item);
        } else if (isPlainMap(item)) {
          const name = String(item.bee ?? item.name ?? item.id ?? '');
          const bee = lookupBee(name);
          if (bee) {
            const c = toCount(item.amount ?? 1);
            if (c === null) pushBadAmount(acc, name || '?');
            else addEntry(acc, bee, c, isTruthyFlag(item.gifted));
          } else {
            pushUnknown(acc, name || JSON.stringify(item).slice(0, 24));
          }
        } else {
          pushUnknown(acc, JSON.stringify(item)?.slice(0, 24) ?? '?');
        }
      }
    } else if (isPlainMap(parsed)) {
      if (!parseJsonObject(acc, parsed)) {
        return { ok: false, entries: [], total: 0, giftedTotal: 0, error: 'invalid', format };
      }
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
        const trial = newAccumulator();
        for (const c of chunks) parseTextLine(trial, c);
        if (trial.entries.size > 0 && !trial.unknownTotal && !trial.badAmountTotal) {
          lines.push(...chunks);
          continue;
        }
      }
      lines.push(seg);
    }
    if (lines.length > MAX_ENTRIES) {
      return { ok: false, entries: [], total: 0, giftedTotal: 0, error: 'invalid', format };
    }
    for (const line of lines) parseTextLine(acc, line);
  }

  const entries = [...acc.entries.values()].filter((e) => e.count > 0);
  const total = entries.reduce((s, e) => s + e.count, 0);
  const giftedTotal = entries.reduce((s, e) => s + (e.gifted ? e.count : 0), 0);

  if (acc.unknownTotal) {
    return { ok: false, entries, total, giftedTotal, error: 'unknown', unknown: acc.unknown.slice(0, 6), format };
  }
  if (acc.badAmountTotal) {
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
    if (!Object.hasOwn(BEE_BY_ID, e.bee)) continue;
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
    if (!c || !Object.hasOwn(BEE_BY_ID, c.bee)) continue;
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
