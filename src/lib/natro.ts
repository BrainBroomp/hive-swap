import { BEES, BEE_BY_ID } from "../data/bees";
import type { Cell } from "./hive";
import { HIVE_SIZES, MAX_SIZE, emptyCells } from "./hive";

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
  error?: "empty" | "invalid" | "unknown" | "badAmount" | "noneFound";
  /** Up to 6 diagnostic names, plus a final "+N more" summary when truncated. */
  unknown?: string[];
  /** Exact number of unknown bee names found (may exceed unknown.length). */
  unknownTotal?: number;
  /** Exact number of rejected amounts found (reported via `unknown`). */
  badAmountTotal?: number;
  format?: "natro-json" | "json" | "text";
}

/** Maximum number of input keys / array items / text lines accepted by the parser. */
export const MAX_ENTRIES = 5000;
/** Number of diagnostic names retained before summarising the remainder. */
const MAX_SHOWN_DIAGNOSTICS = 6;
/** Bound on delimiter-scanning work for pathological pastes (O(n) instead of O(n^2)). */
const MAX_SCAN_STEPS = 1_000_000;
const MAX_CANDIDATE_BLOCKS = 64;
/** Cyrillic-aware gifted markers (JS \w / \b are ASCII-only and fail on Russian words). */
const GIFTED_RE =
  /(★|⭐|\bgift(?:ed)?(?:bees?)?\b|одар[её]н[а-яё]*|подарочн[а-яё]*)/i;
const GIFTED_RE_GLOBAL = new RegExp(GIFTED_RE.source, "gi");

/** Normalises a bee name for lookup: "Vector Bee", "vector", "Вектор" → "vector"/"вектор". */
function normalizeName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]/gi, "");
}

const NAME_LOOKUP: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const b of BEES) {
    m.set(normalizeName(b.id), b.id);
    m.set(normalizeName(b.id + "bee"), b.id);
    m.set(normalizeName(b.id + "bees"), b.id);
    m.set(normalizeName(b.ru), b.id);
    m.set(normalizeName(b.ru + "bee"), b.id);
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
  if (typeof v === "number") {
    return Number.isInteger(v) && v >= 0 && v <= MAX_SIZE ? v : null;
  }
  if (typeof v === "string" && /^\s*\d+\s*$/.test(v)) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) && n <= MAX_SIZE ? n : null;
  }
  return null;
}

/** Shared gifted-marker test for text lines, JSON string flags and JSON keys. */
function isGiftedMarker(s: string): boolean {
  return GIFTED_RE.test(s) || /^(true|1|yes)$/i.test(s.trim());
}

function isTruthyFlag(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v > 0;
  if (typeof v === "string") return isGiftedMarker(v);
  return false;
}

function isPlainMap(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function shortJson(v: unknown): string {
  return JSON.stringify(v)?.slice(0, 24) ?? "?";
}

interface Accumulator {
  entries: Map<string, NatroEntry>;
  unknown: string[];
  badAmount: string[];
  unknownTotal: number;
  badAmountTotal: number;
}

function newAccumulator(): Accumulator {
  return {
    entries: new Map(),
    unknown: [],
    badAmount: [],
    unknownTotal: 0,
    badAmountTotal: 0,
  };
}

function pushUnknown(acc: Accumulator, raw: string): void {
  acc.unknownTotal++;
  if (acc.unknown.length < MAX_SHOWN_DIAGNOSTICS) acc.unknown.push(raw);
}

function pushBadAmount(acc: Accumulator, raw: string): void {
  acc.badAmountTotal++;
  if (acc.badAmount.length < MAX_SHOWN_DIAGNOSTICS) acc.badAmount.push(raw);
}

/** Single count gate for every path (text, JSON, arrays, amountGifted). */
function addEntry(
  acc: Accumulator,
  bee: string,
  count: unknown,
  gifted: boolean,
  label = bee,
): void {
  const c = toCount(count);
  if (c === null) {
    pushBadAmount(acc, label);
    return;
  }
  if (c === 0) return;
  // At most 46 species x 2 gifted states, so the map never needs an entry cap.
  const key = `${bee}|${gifted ? 1 : 0}`;
  const cur = acc.entries.get(key);
  if (cur) cur.count += c;
  else acc.entries.set(key, { bee, count: c, gifted });
}

/** Parses one JSON value belonging to a bee key. */
function addJsonValue(acc: Accumulator, rawName: string, value: unknown): void {
  const bee = lookupBee(rawName);
  if (!bee) {
    pushUnknown(acc, rawName);
    return;
  }
  if (typeof value === "number" || typeof value === "string") {
    addEntry(acc, bee, value, false, rawName);
    return;
  }
  if (Array.isArray(value)) {
    // List of instances: [{"gifted": true}, ...] or ["подарочная", ...].
    // Its length is this species' count and must pass toCount before iterating.
    if (toCount(value.length) === null) {
      pushBadAmount(acc, rawName);
      return;
    }
    let normal = 0;
    let gifted = 0;
    for (const item of value) {
      if (isPlainMap(item)) {
        const c = toCount(item.amount ?? 1);
        if (c === null) pushBadAmount(acc, rawName);
        else if (isTruthyFlag(item.gifted)) gifted += c;
        else normal += c;
      } else if (typeof item === "string") {
        if (isGiftedMarker(item)) gifted += 1;
        else if (lookupBee(item) === bee) normal += 1;
        else pushUnknown(acc, item.slice(0, 24));
      } else {
        pushUnknown(acc, shortJson(item));
      }
    }
    addEntry(acc, bee, normal, false, rawName);
    addEntry(acc, bee, gifted, true, rawName);
    return;
  }
  if (isPlainMap(value)) {
    const rawAmount =
      value.amount ?? value.count ?? value.quantity ?? value.qty;
    const c = toCount(rawAmount);
    if (c === null) {
      pushBadAmount(acc, rawName);
      return;
    }
    const giftedKey = Object.keys(value).find(
      (k) => GIFTED_RE.test(k) && isTruthyFlag(value[k]),
    );
    if (giftedKey) {
      addEntry(acc, bee, c, true);
    } else if ("amountGifted" in value || "giftedAmount" in value) {
      const g = toCount(value.amountGifted ?? value.giftedAmount);
      if (g === null) {
        pushBadAmount(acc, rawName);
        return;
      }
      const gifted = Math.min(g, c);
      addEntry(acc, bee, c - gifted, false);
      addEntry(acc, bee, gifted, true);
    } else {
      addEntry(acc, bee, c, false);
    }
    return;
  }
  pushBadAmount(acc, rawName);
}

const META_KEYS = new Set([
  "type",
  "version",
  "v",
  "timestamp",
  "date",
  "name",
  "author",
  "size",
  "slots",
  "settings",
  "mutations",
]);

/** Only amount/count-shaped objects can be bee entries, not boolean/config metadata. */
function isBeeShapedValue(v: unknown): boolean {
  if (!isPlainMap(v)) return false;
  return (
    "amount" in v ||
    "count" in v ||
    "quantity" in v ||
    "qty" in v ||
    "amountGifted" in v ||
    "giftedAmount" in v
  );
}

/** Returns false when the input exceeds MAX_ENTRIES (caller reports 'invalid'). */
function parseJsonObject(
  acc: Accumulator,
  obj: Record<string, unknown>,
): boolean {
  // Unwrap common containers only when the wrapper is a plain map.
  let source: Record<string, unknown> = obj;
  if (isPlainMap(obj.bees)) source = obj.bees;
  else if (isPlainMap(obj.hive)) source = obj.hive;
  const keys = Object.keys(source);
  if (keys.length > MAX_ENTRIES) return false;
  for (const k of keys) {
    if (META_KEYS.has(k.toLowerCase()) && !isBeeShapedValue(source[k]))
      continue;
    addJsonValue(acc, k, source[k]);
  }
  return true;
}

/** Parses one item of a top-level JSON array. */
function addTopLevelItem(acc: Accumulator, item: unknown): void {
  if (typeof item === "string") {
    parseTextLine(acc, item);
    return;
  }
  if (isPlainMap(item)) {
    const raw = item.bee ?? item.name ?? item.id;
    const name =
      typeof raw === "string"
        ? raw
        : typeof raw === "number" || typeof raw === "boolean"
          ? String(raw)
          : "";
    const bee = lookupBee(name);
    if (bee)
      addEntry(
        acc,
        bee,
        item.amount ?? 1,
        isTruthyFlag(item.gifted),
        name || "?",
      );
    else pushUnknown(acc, name || shortJson(item));
    return;
  }
  pushUnknown(acc, shortJson(item));
}

/** Parses "16 Vector", "Vector x16", "Vector: 16", "Vector 16" or "Vector" (1). */
function parseTextLine(acc: Accumulator, rawLine: string): void {
  let line = rawLine.trim();
  // Strip trailing comments only (whitespace before # or // keeps URLs intact).
  line = line.replace(/\s+(?:#|\/\/).*$/, "").trim();
  if (!line) return;
  let gifted = false;
  // Gifted markers anywhere on the line (Cyrillic-aware).
  if (GIFTED_RE.test(line)) {
    gifted = true;
    line = line.replace(GIFTED_RE_GLOBAL, " ").trim();
  }
  if (!line) {
    pushUnknown(acc, rawLine.trim());
    return;
  }
  // Leading count: "16 Vector" / "16x Vector" / "16 × Vector"
  let m = line.match(/^(\d+)\s*(?:x|×|\*)?\s+(.+)$/i);
  if (m) {
    const bee = lookupBee(m[2]);
    if (bee) addEntry(acc, bee, m[1], gifted);
    else pushUnknown(acc, m[2].trim());
    return;
  }
  // Trailing count: "Vector x16", "Vector × 16", "Vector: 16", "Vector 16", "Vector - 16".
  m = line.match(/^([^\d].*?)\s*(?:x|×|\*|:|—|–|-|=)?\s*(\d+)\s*$/i);
  if (m) {
    const bee = lookupBee(m[1]);
    if (bee) addEntry(acc, bee, m[2], gifted);
    else pushUnknown(acc, m[1].trim());
    return;
  }
  // Bare name = one bee.
  const bee = lookupBee(line);
  if (bee) addEntry(acc, bee, 1, gifted);
  else pushUnknown(acc, line);
}

interface JsonResult {
  value: Record<string, unknown> | unknown[];
  source: string;
}

/** Parses a JSON object/array, retrying once with trailing commas removed (lenient). */
function tryParseJson(s: string): JsonResult | null {
  const accept = (raw: string): JsonResult | null => {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) || isPlainMap(value)
      ? { value, source: raw }
      : null;
  };
  try {
    return accept(s);
  } catch {
    const lenient = s.replace(/,\s*([}\]])/g, "$1");
    if (lenient === s) return null;
    try {
      return accept(lenient);
    } catch {
      return null;
    }
  }
}

/** Finds the matching close delimiter for an opener at `start`, respecting strings. */
function findBlockEnd(text: string, start: number): number {
  const open = text[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let j = start; j < text.length; j++) {
    const ch = text[j];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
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
      if (depth === 0) return j;
    }
  }
  return -1;
}

/** True when any {/[ delimiter is unclosed or mismatched outside strings. */
function hasUnbalancedDelimiters(text: string): boolean {
  let steps = 0;
  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    if (++steps > MAX_SCAN_STEPS) return true;
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
    else if (ch === "}" || ch === "]") {
      if (stack.pop() !== ch) return true;
    }
  }
  return stack.length > 0;
}

/** Finds balanced {...} / [...] blocks in text, ignoring delimiters inside strings. */
function jsonCandidateBlocks(text: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length && out.length < MAX_CANDIDATE_BLOCKS; i++) {
    if (text[i] !== "{" && text[i] !== "[") continue;
    const end = findBlockEnd(text, i);
    if (end === -1) break;
    out.push(text.slice(i, end + 1));
    i = end;
  }
  return out;
}

/** Prefers Natro exports and bee-key blocks over incidental JSON in surrounding prose. */
function scoreJsonCandidate(
  value: Record<string, unknown> | unknown[],
): number {
  if (Array.isArray(value)) {
    return value.some((item) => isPlainMap(item) || typeof item === "string")
      ? 2
      : 0;
  }
  if (typeof value.type === "string" && value.type.toLowerCase() === "natro")
    return 4;
  const source = isPlainMap(value.bees)
    ? value.bees
    : isPlainMap(value.hive)
      ? value.hive
      : value;
  return Object.keys(source).some((k) => lookupBee(k) !== null) ? 3 : 0;
}

/** Tries direct JSON, then the best balanced JSON block embedded in surrounding text. */
function parseJsonText(text: string): JsonResult | null {
  const direct = tryParseJson(text);
  if (direct) return direct;
  // A truncated JSON root must not be satisfied by an inner balanced fragment.
  if (hasUnbalancedDelimiters(text)) return null;
  let best: JsonResult | null = null;
  let bestScore = -1;
  for (const block of jsonCandidateBlocks(text)) {
    const res = tryParseJson(block);
    if (!res) continue;
    const score = scoreJsonCandidate(res.value);
    if (score > bestScore) {
      best = res;
      bestScore = score;
    }
  }
  return best;
}

function describeInput(
  trimmed: string,
  json: JsonResult | null,
): "natro-json" | "json" | "text" {
  if (json)
    return /"type"\s*:\s*"natro"/i.test(json.source) ? "natro-json" : "json";
  // Starts with a JSON delimiter but is broken: report 'invalid', not text.
  return /^[{[]/.test(trimmed) ? "json" : "text";
}

/** Builds the diagnostic list, appending "+N more" when names were truncated. */
function diagnosticNames(acc: Accumulator): string[] {
  const names = acc.unknownTotal ? acc.unknown : acc.badAmount;
  const total = acc.unknownTotal ? acc.unknownTotal : acc.badAmountTotal;
  if (total > names.length) names.push(`+${total - names.length} more`);
  return names;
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
  const trimmed = (text ?? "").trim();
  if (!trimmed)
    return { ok: false, entries: [], total: 0, giftedTotal: 0, error: "empty" };
  const acc = newAccumulator();

  // Try JSON when the input starts with a delimiter or contains a JSON block
  // surrounded by prose (e.g. `Here is my hive: {"type":"natro",...} done`).
  const looksJson =
    /^[{[]/.test(trimmed) || trimmed.includes("{") || trimmed.includes("[");
  const json = looksJson ? parseJsonText(trimmed) : null;
  const format = describeInput(trimmed, json);

  if (format !== "text") {
    if (!json)
      return {
        ok: false,
        entries: [],
        total: 0,
        giftedTotal: 0,
        error: "invalid",
        format,
      };
    const parsed = json.value;
    if (Array.isArray(parsed)) {
      if (parsed.length > MAX_ENTRIES) {
        return {
          ok: false,
          entries: [],
          total: 0,
          giftedTotal: 0,
          error: "invalid",
          format,
        };
      }
      for (const item of parsed) addTopLevelItem(acc, item);
    } else if (!parseJsonObject(acc, parsed)) {
      return {
        ok: false,
        entries: [],
        total: 0,
        giftedTotal: 0,
        error: "invalid",
        format,
      };
    }
  } else {
    // Text format: one item per line, semicolon or comma separated.
    const rawSegments = trimmed
      .split(/[\n;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const lines: string[] = [];
    for (const seg of rawSegments) {
      if (seg.includes(","))
        lines.push(
          ...seg
            .split(",")
            .map((c) => c.trim())
            .filter(Boolean),
        );
      else lines.push(seg);
    }
    if (lines.length > MAX_ENTRIES) {
      return {
        ok: false,
        entries: [],
        total: 0,
        giftedTotal: 0,
        error: "invalid",
        format,
      };
    }
    for (const line of lines) parseTextLine(acc, line);
  }

  const entries = [...acc.entries.values()].filter((e) => e.count > 0);
  const total = entries.reduce((s, e) => s + e.count, 0);
  const giftedTotal = entries.reduce((s, e) => s + (e.gifted ? e.count : 0), 0);
  const diagnostics = {
    unknownTotal: acc.unknownTotal,
    badAmountTotal: acc.badAmountTotal,
  };

  if (acc.unknownTotal) {
    return {
      ok: false,
      entries,
      total,
      giftedTotal,
      error: "unknown",
      unknown: diagnosticNames(acc),
      ...diagnostics,
      format,
    };
  }
  if (acc.badAmountTotal) {
    return {
      ok: false,
      entries,
      total,
      giftedTotal,
      error: "badAmount",
      unknown: diagnosticNames(acc),
      ...diagnostics,
      format,
    };
  }
  if (!entries.length) {
    return {
      ok: false,
      entries,
      total,
      giftedTotal,
      error: "noneFound",
      ...diagnostics,
      format,
    };
  }
  return { ok: true, entries, total, giftedTotal, ...diagnostics, format };
}

/** Smallest hive size that fits the bee count (25..50), or null if more than 50 bees. */
export function hiveSizeForTotal(total: number): number | null {
  if (total > MAX_SIZE) return null;
  return HIVE_SIZES.find((s) => total <= s) ?? MAX_SIZE;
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

interface HiveBeeCounts {
  counts: Map<string, { total: number; gifted: number }>;
  total: number;
  gifted: number;
}

/** Aggregates valid bee cells up to `size` (local helper; dedup with F15's countHiveBees later). */
function countHiveBees(cells: Cell[], size: number): HiveBeeCounts {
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
  return { counts, total, gifted };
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
  const { counts, total, gifted } = countHiveBees(cells, size);
  let json = '{"type":"natro"';
  const entries: NatroEntry[] = [];
  const mixed: NatroMixedSpecies[] = [];
  for (const b of BEES) {
    const e = counts.get(b.id);
    if (!e) continue;
    const allGifted = e.gifted === e.total;
    if (e.gifted > 0 && !allGifted)
      mixed.push({ bee: b.id, total: e.total, gifted: e.gifted });
    entries.push({ bee: b.id, count: e.total, gifted: allGifted });
    json += `,"${b.id.toLowerCase()}":{"amount":${e.total},"gifted":${allGifted ? "true" : "false"}}`;
  }
  json += "}";
  return { json, entries, total, gifted, kinds: entries.length, mixed };
}
