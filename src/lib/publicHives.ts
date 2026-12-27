import { BEE_BY_ID, BEES, isMutationId, lookupBee } from "../data/bees";
import { BUILT_COMBOS, applyComboToCells } from "./combos";
import { buildDemo } from "./demo";
import {
  HIVE_SIZES,
  cellsForSize,
  cloneCells,
  type Cell,
  type CellData,
} from "./hive";
import { sanitizeCells } from "./storage";
import { deriveHiveColor, getSupabaseHiveApi } from "./supabaseHives";

export interface HiveStats {
  giftedCount: number;
  mutationGroups: string[];
  beeCounts: Record<string, number>;
  redCount: number;
  blueCount: number;
  colorlessCount: number;
}

/** Empty slots are null, matching hive.ts Cell / emptyCells(). */
export interface PublicHive {
  id: string;
  name: string;
  note?: string;
  author?: string;
  size: number;
  cells: Cell[];
  targetCells?: Cell[] | null;
  createdAt: string;
  likes: number;
  dislikes: number;
  source: "seed" | "local" | "remote";
  stats: HiveStats;
  /** Own vote hydrated from server (GET /hives yourVote) or local vote storage. */
  yourVote?: Vote;
}

export interface ListOptions {
  limit?: number;
  offset?: number;
}

export interface HiveFilter extends ListOptions {
  sizes?: number[];
  color?: "red" | "blue" | "mixed" | "colorless";
  bee?: string;
  giftedOnly?: boolean;
  mutation?: string;
  minLikes?: number;
  q?: string;
  sort: "top" | "new";
}

export type Vote = 1 | -1 | 0;

export interface PublishHiveInput {
  name: string;
  note?: string;
  author?: string;
  size: number;
  cells: Cell[];
  targetCells?: Cell[] | null;
}

export interface VoteResult {
  likes: number;
  dislikes: number;
  yourVote: Vote;
}

/** Second argument accepts an AbortSignal (HTTP) or ListOptions (Supabase adapter). */
export interface HiveApi {
  list(
    filter: HiveFilter,
    opts?: AbortSignal | ListOptions,
  ): Promise<PublicHive[]>;
  publish(input: PublishHiveInput): Promise<PublicHive>;
  vote(id: string, vote: Vote): Promise<VoteResult>;
}

/** Typed client-side API errors so the UI can distinguish failure modes. */
export class HiveApiError extends Error {
  constructor(
    message: string,
    readonly kind: "network" | "http" | "auth",
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NetworkError extends HiveApiError {
  constructor(
    message: string,
    readonly reason: "network" | "timeout" = "network",
  ) {
    super(message, "network");
  }
}

export class HttpError extends HiveApiError {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message, "http");
  }
}

export class AuthError extends HiveApiError {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message, "auth");
  }
}

export const REQUEST_TIMEOUT_MS = 10_000;

export function computeHiveStats(cells: readonly Cell[]): HiveStats {
  const beeCounts: Record<string, number> = {};
  const mutations = new Set<string>();
  let giftedCount = 0;
  let redCount = 0;
  let blueCount = 0;
  let colorlessCount = 0;
  for (const c of cells) {
    if (!c) continue;
    if (c.gifted) giftedCount++;
    if (c.mutation) mutations.add(c.mutation);
    beeCounts[c.bee] =
      (Object.hasOwn(beeCounts, c.bee) ? beeCounts[c.bee] : 0) + 1;
    const color = BEE_BY_ID[c.bee]?.color;
    if (color === "Red") redCount++;
    else if (color === "Blue") blueCount++;
    else colorlessCount++;
  }
  return {
    giftedCount,
    mutationGroups: [...mutations].sort(),
    beeCounts,
    redCount,
    blueCount,
    colorlessCount,
  };
}

function isVote(v: unknown): v is Vote {
  return v === 1 || v === -1 || v === 0;
}

function nonNegInt(v: unknown): number | undefined {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0
    ? v
    : undefined;
}

function safeStats(h: PublicHive): HiveStats {
  const s = h.stats;
  if (
    s &&
    typeof s === "object" &&
    typeof s.redCount === "number" &&
    typeof s.blueCount === "number" &&
    typeof s.giftedCount === "number" &&
    Array.isArray(s.mutationGroups) &&
    s.beeCounts &&
    typeof s.beeCounts === "object"
  )
    return s;
  return computeHiveStats(
    Array.isArray(h.cells) ? sanitizeCells(h.cells).slice(0, h.size) : [],
  );
}

/** Canonical color rule shared with supabaseHives.deriveHiveColor / server.hiveColor. */
function matchesColor(
  h: PublicHive,
  color: NonNullable<HiveFilter["color"]>,
): boolean {
  return deriveHiveColor(safeStats(h), h.size) === color;
}

/** Pure filter + sort; also used defensively on HttpApi responses.
 *  limit/offset are server-side paging params and are NOT re-applied here. */
export function applyHiveFilter(
  hives: PublicHive[],
  filter: HiveFilter,
): PublicHive[] {
  const q = typeof filter.q === "string" ? filter.q.trim().toLowerCase() : "";
  const out = hives.filter((h) => {
    if (!h || typeof h !== "object") return false;
    const stats = safeStats(h);
    if (filter.sizes?.length && !filter.sizes.includes(h.size)) return false;
    if (filter.color && !matchesColor(h, filter.color)) return false;
    if (filter.bee && !(stats.beeCounts[filter.bee] > 0)) return false;
    if (filter.giftedOnly && stats.giftedCount === 0) return false;
    if (filter.mutation && !stats.mutationGroups.includes(filter.mutation))
      return false;
    if (filter.minLikes && h.likes < filter.minLikes) return false;
    if (q) {
      const hay = [
        typeof h.name === "string" ? h.name : "",
        typeof h.note === "string" ? h.note : "",
        typeof h.author === "string" ? h.author : "",
        ...Object.keys(stats.beeCounts),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const created = (h: PublicHive) =>
    typeof h.createdAt === "string" ? h.createdAt : "";
  const id = (h: PublicHive) => (typeof h.id === "string" ? h.id : "");
  out.sort((a, b) =>
    filter.sort === "top"
      ? b.likes - b.dislikes - (a.likes - a.dislikes) ||
        created(b).localeCompare(created(a)) ||
        id(a).localeCompare(id(b))
      : created(b).localeCompare(created(a)) || id(a).localeCompare(id(b)),
  );
  return out;
}

/** Runtime guard for every JSON boundary (localStorage + remote responses).
 *  Repairs optional/bounded fields; returns null for structurally invalid hives. */
export function sanitizePublicHive(raw: unknown): PublicHive | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id.trim() || o.id.length > 256)
    return null;
  if (typeof o.name !== "string" || !o.name.trim()) return null;
  const size = o.size;
  if (
    typeof size !== "number" ||
    !(HIVE_SIZES as readonly number[]).includes(size)
  )
    return null;
  const cells = sanitizeCells(o.cells).slice(0, size);
  const createdAt =
    typeof o.createdAt === "string" && !Number.isNaN(Date.parse(o.createdAt))
      ? o.createdAt
      : new Date(0).toISOString();
  const likes = nonNegInt(o.likes);
  const dislikes = nonNegInt(o.dislikes);
  const note =
    typeof o.note === "string" && o.note.trim()
      ? o.note.trim().slice(0, 1000)
      : undefined;
  const author =
    typeof o.author === "string" && o.author.trim()
      ? o.author.trim().slice(0, 40)
      : undefined;
  const targetCells =
    o.targetCells == null ? null : sanitizeCells(o.targetCells).slice(0, size);
  const source =
    o.source === "seed" || o.source === "local" || o.source === "remote"
      ? o.source
      : "remote";
  const yourVote = isVote(o.yourVote) ? o.yourVote : undefined;
  return {
    id: o.id,
    name: o.name.trim().slice(0, 80),
    ...(note ? { note } : {}),
    ...(author ? { author } : {}),
    size,
    cells,
    targetCells,
    createdAt,
    likes: likes ?? 0,
    dislikes: dislikes ?? 0,
    source,
    // Never trust server/persisted stats: always derive from sanitized cells.
    stats: computeHiveStats(cells),
    ...(yourVote !== undefined ? { yourVote } : {}),
  };
}

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function shuffled<T>(arr: T[], rng: () => number): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

interface SeedSpec {
  id: string;
  code: string | null;
  size: number;
  color: NonNullable<HiveFilter["color"]>;
  author: string;
  note: string;
}

const SEED_SPECS: SeedSpec[] = [
  {
    id: "seed-demo",
    code: null,
    size: 50,
    color: "mixed",
    author: "HiveSwap",
    note: "Demo swap plan",
  },
  {
    id: "seed-hc301",
    code: "HC301",
    size: 50,
    color: "mixed",
    author: "HiveSwap",
    note: "Starter 50-slot build",
  },
  {
    id: "seed-hc303",
    code: "HC303",
    size: 50,
    color: "red",
    author: "HiveSwap",
    note: "Red-focused build",
  },
  {
    id: "seed-hc307",
    code: "HC307",
    size: 40,
    color: "blue",
    author: "HiveSwap",
    note: "Blue-focused 40-slot build",
  },
  {
    id: "seed-hc311",
    code: "HC311",
    size: 50,
    color: "blue",
    author: "HiveSwap",
    note: "Energy mutation build",
  },
  {
    id: "seed-hc325",
    code: "HC325",
    size: 35,
    color: "mixed",
    author: "HiveSwap",
    note: "Compact 35-slot build",
  },
  {
    id: "seed-hc369",
    code: "HC369",
    size: 40,
    color: "red",
    author: "HiveSwap",
    note: "Attack mutation build",
  },
  {
    id: "seed-hc368",
    code: "HC368",
    size: 35,
    color: "blue",
    author: "HiveSwap",
    note: "Convert Rate mutation build",
  },
  {
    id: "seed-hc405",
    code: "HC405",
    size: 50,
    color: "mixed",
    author: "HiveSwap",
    note: "Critical Chance mutation build",
  },
  {
    id: "seed-hc339",
    code: "HC339",
    size: 40,
    color: "blue",
    author: "HiveSwap",
    note: "Ability Rate mutation build",
  },
  {
    id: "seed-hc314",
    code: "HC314",
    size: 45,
    color: "mixed",
    author: "HiveSwap",
    note: "Rare bees build",
  },
  {
    id: "seed-hc316",
    code: "HC316",
    size: 50,
    color: "mixed",
    author: "HiveSwap",
    note: "Legendary bees build",
  },
];

let seedCache: PublicHive[] | null = null;

/** 12 deterministic suggested hives derived from the demo hive and repo combos. */
export function seedPublicHives(): PublicHive[] {
  if (seedCache) return seedCache.map(cloneSeed);
  const demo = buildDemo();
  const byCode = new Map(BUILT_COMBOS.map((b) => [b.combo.code, b]));
  const seeds: PublicHive[] = SEED_SPECS.map((spec, i) => {
    const rng = makeRng(hash32(spec.id));
    let cells: Cell[];
    let targetCells: Cell[] | null = null;
    let name: string;
    if (spec.code === null) {
      cells = demo.current;
      targetCells = demo.target;
      name = "Demo suggested build";
    } else {
      const built = byCode.get(spec.code);
      const pool = shuffled(demo.current, rng);
      let base: CellData[] = [];
      for (let j = 0; j < spec.size; j++) {
        const c = pool.length ? pool[j % pool.length]! : null;
        base.push({
          bee: c?.bee ?? "Basic",
          gifted: j % 9 === 0,
          mutation: null,
        });
      }
      if (spec.color !== "mixed") {
        const want = { red: "Red", blue: "Blue", colorless: "None" }[
          spec.color
        ];
        const tinted = shuffled(
          BEES.filter((b) => b.color === want),
          rng,
        );
        base = base.map((c, j) =>
          j % 3 === 0 || !tinted.length
            ? c
            : {
                bee: tinted[j % tinted.length].id,
                gifted: c.gifted,
                mutation: null,
              },
        );
      }
      let stamped = null;
      if (built) stamped = applyComboToCells(base, built.combo, spec.size);
      cells = (stamped ? stamped.cells : base).slice(0, spec.size);
      name = built ? built.combo.name + " suggested build" : spec.id;
    }
    const h = hash32(spec.id + "|votes");
    return {
      id: spec.id,
      name,
      note: spec.note,
      author: spec.author,
      size: spec.size,
      cells,
      targetCells,
      createdAt: new Date(Date.UTC(2026, 11, 1 + i, 12)).toISOString(),
      likes: 3 + (h % 57),
      dislikes: h % 7,
      source: "seed",
      stats: computeHiveStats(cells),
    };
  });
  seedCache = seeds;
  return seeds.map(cloneSeed);
}

function cloneSeed(h: PublicHive): PublicHive {
  const cells = cloneCells(h.cells).slice(0, h.size);
  return {
    ...h,
    cells,
    targetCells: h.targetCells
      ? cloneCells(h.targetCells).slice(0, h.size)
      : null,
    stats: computeHiveStats(cells),
  };
}

export const PUBLIC_HIVES_KEY = "hiveswap.publicHives.v1";
export const VOTER_TOKEN_KEY = "hiveswap.voterToken.v1";

export interface KVStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const memoryKV = new Map<string, string>();
const fallbackStorage: KVStorage = {
  getItem: (k) => memoryKV.get(k) ?? null,
  setItem: (k, v) => {
    memoryKV.set(k, v);
  },
};

function defaultStorage(): KVStorage {
  return typeof localStorage !== "undefined" ? localStorage : fallbackStorage;
}

/** CSPRNG-only voter token: randomUUID primary, getRandomValues fallback. */
export function newVoterToken(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  if (c?.randomUUID) return c.randomUUID();
  if (c?.getRandomValues) {
    const bytes = c.getRandomValues(new Uint8Array(16));
    let hex = "v-";
    for (const b of bytes) hex += b.toString(16).padStart(2, "0");
    return hex;
  }
  throw new Error("Secure random source unavailable");
}

const VOTER_TOKEN_RE =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|v-[0-9a-f]{32})$/i;

export function isValidVoterToken(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 256 &&
    VOTER_TOKEN_RE.test(value)
  );
}

let blockedToken: string | null = null;

/** Forget the in-memory fallback identity so the next call mints a fresh token. */
export function clearVoterTokenCache(): void {
  blockedToken = null;
}

export function getVoterToken(): string {
  try {
    const store = defaultStorage();
    const existing = store.getItem(VOTER_TOKEN_KEY);
    if (isValidVoterToken(existing)) return existing;
    if (isValidVoterToken(blockedToken)) return blockedToken;
    const token = newVoterToken();
    try {
      store.setItem(VOTER_TOKEN_KEY, token);
    } catch {
      blockedToken = token;
    }
    return token;
  } catch {
    return (blockedToken ??= newVoterToken());
  }
}

interface LocalPublished {
  id: string;
  name: string;
  note?: string;
  author?: string;
  size: number;
  cells: Cell[];
  targetCells?: Cell[] | null;
  createdAt: string;
}

interface LocalData {
  published: LocalPublished[];
  votes: Record<string, Vote>;
  seededBase: Record<string, { likes: number; dislikes: number }>;
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Runtime guard for the localStorage payload: skips malformed entries, repairs fields. */
export function sanitizeLocalData(raw: unknown): LocalData {
  const o =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const published: LocalPublished[] = [];
  if (Array.isArray(o.published)) {
    for (const entry of o.published) {
      const h = sanitizePublicHive(
        entry && typeof entry === "object"
          ? { ...(entry as Record<string, unknown>), source: "local" }
          : null,
      );
      if (!h) continue;
      published.push({
        id: h.id,
        name: h.name,
        ...(h.note ? { note: h.note } : {}),
        ...(h.author ? { author: h.author } : {}),
        size: h.size,
        cells: h.cells,
        targetCells: h.targetCells,
        createdAt: h.createdAt,
      });
    }
  }
  const votes: Record<string, Vote> = {};
  if (o.votes && typeof o.votes === "object" && !Array.isArray(o.votes)) {
    for (const [k, v] of Object.entries(o.votes)) {
      if (k && !UNSAFE_KEYS.has(k) && isVote(v)) votes[k] = v;
    }
  }
  const seededBase: LocalData["seededBase"] = {};
  if (
    o.seededBase &&
    typeof o.seededBase === "object" &&
    !Array.isArray(o.seededBase)
  ) {
    for (const [k, v] of Object.entries(o.seededBase)) {
      if (!k || UNSAFE_KEYS.has(k) || !v || typeof v !== "object") continue;
      const entry = v as Record<string, unknown>;
      const likes = nonNegInt(entry.likes);
      const dislikes = nonNegInt(entry.dislikes);
      if (likes !== undefined && dislikes !== undefined)
        seededBase[k] = { likes, dislikes };
    }
  }
  return { published, votes, seededBase };
}

function hydrate(
  h: PublicHive | LocalPublished,
  vote: Vote,
  base = { likes: 0, dislikes: 0 },
): PublicHive {
  const cells = sanitizeCells(h.cells).slice(0, h.size);
  return {
    ...h,
    source: "source" in h ? h.source : "local",
    likes: base.likes + (vote === 1 ? 1 : 0),
    dislikes: base.dislikes + (vote === -1 ? 1 : 0),
    cells,
    targetCells: h.targetCells
      ? sanitizeCells(h.targetCells).slice(0, h.size)
      : null,
    stats: computeHiveStats(cells),
    yourVote: vote,
  };
}

/** Shared publish validator mirroring server rules (server/server.ts validateHiveInput). */
export function validatePublishInput(
  input: PublishHiveInput,
): PublishHiveInput {
  if (!input || typeof input !== "object")
    throw new HttpError(400, "Invalid publish input");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80)
    throw new HttpError(400, "name must be 1..80 characters");
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > 1000)
    throw new HttpError(400, "note must be at most 1000 characters");
  const author = typeof input.author === "string" ? input.author.trim() : "";
  if (author.length > 40)
    throw new HttpError(400, "author must be at most 40 characters");
  const size = input.size;
  if (
    typeof size !== "number" ||
    !(HIVE_SIZES as readonly number[]).includes(size)
  ) {
    throw new HttpError(400, "size must be one of " + HIVE_SIZES.join(", "));
  }
  const cells = cellsForSize(
    Array.isArray(input.cells) ? input.cells : [],
    size,
  );
  validatePublishCells(cells, "cells");
  const targetCells =
    input.targetCells == null
      ? null
      : cellsForSize(
          Array.isArray(input.targetCells) ? input.targetCells : [],
          size,
        );
  if (targetCells) validatePublishCells(targetCells, "targetCells");
  return {
    name,
    ...(note ? { note } : {}),
    ...(author ? { author } : {}),
    size,
    cells,
    ...(targetCells ? { targetCells } : {}),
  };
}

function validatePublishCells(cells: readonly Cell[], field: string): void {
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (!c) continue;
    if (typeof c.bee !== "string" || !lookupBee(c.bee)) {
      throw new HttpError(400, field + "[" + i + "].bee is not a known bee id");
    }
    if (typeof c.gifted !== "boolean") {
      throw new HttpError(400, field + "[" + i + "].gifted must be a boolean");
    }
    if (
      c.mutation != null &&
      (typeof c.mutation !== "string" || !isMutationId(c.mutation))
    ) {
      throw new HttpError(
        400,
        field + "[" + i + "].mutation is not a known mutation group",
      );
    }
  }
}

/** localStorage adapter: seeds are read-only, local publishes + votes persist. */
export class LocalHiveApi implements HiveApi {
  private storage: KVStorage;

  constructor(storage: KVStorage = defaultStorage()) {
    this.storage = storage;
  }

  private load(): { data: LocalData; hives: PublicHive[] } {
    const seeds = seedPublicHives();
    const seededBase: LocalData["seededBase"] = {};
    for (const s of seeds)
      seededBase[s.id] = { likes: s.likes, dislikes: s.dislikes };
    let raw: unknown = {};
    try {
      raw = JSON.parse(this.storage.getItem(PUBLIC_HIVES_KEY) ?? "{}");
    } catch {
      // Corrupt payload: start clean.
    }
    const clean = sanitizeLocalData(raw);
    const base: LocalData["seededBase"] = {
      ...seededBase,
      ...clean.seededBase,
    };
    const hives = [
      ...seeds.map((s) =>
        hydrate(s, clean.votes[s.id] ?? 0, base[s.id] ?? seededBase[s.id]),
      ),
      ...clean.published.map((p) => hydrate(p, clean.votes[p.id] ?? 0)),
    ];
    return {
      data: {
        published: clean.published,
        votes: clean.votes,
        seededBase: base,
      },
      hives,
    };
  }

  private save(data: LocalData): void {
    try {
      this.storage.setItem(PUBLIC_HIVES_KEY, JSON.stringify(data));
    } catch {
      // localStorage unavailable / full — keep working in memory for this call.
      console.warn(
        "[publicHives] Could not persist local hives; changes last for this session only",
      );
    }
  }

  async list(filter: HiveFilter): Promise<PublicHive[]> {
    return applyHiveFilter(this.load().hives, filter);
  }

  async publish(input: PublishHiveInput): Promise<PublicHive> {
    const clean = validatePublishInput(input);
    const { data } = this.load();
    const entry: LocalPublished = {
      id: "local-" + newVoterToken(),
      ...clean,
      createdAt: new Date().toISOString(),
    };
    data.published.push(entry);
    this.save(data);
    return hydrate(entry, 0);
  }

  async vote(id: string, vote: Vote): Promise<VoteResult> {
    if (!isVote(vote)) throw new HttpError(400, "Invalid vote");
    const { data, hives } = this.load();
    if (!hives.some((h) => h.id === id))
      throw new HttpError(404, "Hive not found");
    const base = data.seededBase[id] ?? { likes: 0, dislikes: 0 };
    if (vote === 0) delete data.votes[id];
    else data.votes[id] = vote;
    this.save(data);
    return {
      likes: base.likes + (vote === 1 ? 1 : 0),
      dislikes: base.dislikes + (vote === -1 ? 1 : 0),
      yourVote: vote,
    };
  }
}

function parseRetryAfter(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const seconds = Number(raw.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(raw);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return undefined;
}

/** HTTPS-only (localhost may use http); rejects credentials, query and hash. */
export function validateApiBaseUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const local =
    u.hostname === "localhost" ||
    u.hostname === "127.0.0.1" ||
    u.hostname === "[::1]";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local))
    return null;
  if (u.username || u.password || u.search || u.hash) return null;
  return u.origin + u.pathname.replace(/\/+$/, "");
}

/** HTTP adapter implementing the public hives contract (see docs/public-hives-api.md). */
export class HttpHiveApi implements HiveApi {
  private readonly baseUrl: string;
  private readonly votes = new Map<string, Vote>();

  constructor(
    baseUrl: string,
    private token: string,
  ) {
    const valid = validateApiBaseUrl(baseUrl);
    if (!valid) throw new Error("Invalid API base URL");
    this.baseUrl = valid;
  }

  /** Cached votes hydrated from server yourVote on list, updated on vote/publish. */
  getYourVotes(): Record<string, Vote> {
    return Object.fromEntries(this.votes);
  }

  private async req<T>(
    path: string,
    init?: RequestInit,
    signal?: AbortSignal,
  ): Promise<T> {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const headers = new Headers(init?.headers);
    headers.set("X-Voter-Token", this.token);
    let res: Response;
    try {
      res = await fetch(this.baseUrl + path, {
        ...init,
        headers,
        signal: combined,
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err instanceof DOMException && err.name === "TimeoutError") {
        throw new NetworkError("Request timed out after 10s", "timeout");
      }
      throw new NetworkError(
        "Network or CORS error: " +
          (err instanceof Error ? err.message : "fetch failed"),
      );
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const serverError =
        body && typeof body === "object"
          ? (body as { error?: unknown }).error
          : undefined;
      const message =
        typeof serverError === "string" && serverError
          ? serverError
          : "HTTP " + res.status;
      if (res.status === 401 || res.status === 403)
        throw new AuthError(message, res.status);
      throw new HttpError(
        res.status,
        message,
        res.status === 429
          ? parseRetryAfter(res.headers.get("Retry-After"))
          : undefined,
      );
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(res.status, "Invalid JSON response");
    }
    return body as T;
  }

  async list(filter: HiveFilter, signal?: AbortSignal): Promise<PublicHive[]> {
    const p = new URLSearchParams();
    for (const s of filter.sizes ?? []) p.append("size", String(s));
    if (filter.color) p.set("color", filter.color);
    if (filter.bee) p.set("bee", filter.bee);
    if (filter.giftedOnly) p.set("giftedOnly", "1");
    if (filter.mutation) p.set("mutation", filter.mutation);
    if (filter.minLikes) p.set("minLikes", String(filter.minLikes));
    if (filter.q) p.set("q", filter.q);
    if (filter.limit !== undefined) p.set("limit", String(filter.limit));
    if (filter.offset !== undefined) p.set("offset", String(filter.offset));
    p.set("sort", filter.sort);
    const data = await this.req<{ hives?: unknown }>(
      "/hives?" + p.toString(),
      undefined,
      signal,
    );
    if (!Array.isArray(data.hives))
      throw new HttpError(502, "Invalid hives payload");
    const hives: PublicHive[] = [];
    for (const raw of data.hives) {
      const h = sanitizePublicHive(raw);
      if (!h) continue;
      const vote = h.yourVote ?? this.votes.get(h.id);
      if (vote !== undefined) {
        h.yourVote = vote;
        this.votes.set(h.id, vote);
      }
      hives.push(h);
    }
    return applyHiveFilter(hives, filter);
  }

  async publish(input: PublishHiveInput): Promise<PublicHive> {
    const clean = validatePublishInput(input);
    const data = await this.req<{ hive?: unknown }>("/hives", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(clean),
    });
    const h = sanitizePublicHive(data.hive);
    if (!h) throw new HttpError(502, "Invalid publish response");
    if (h.yourVote !== undefined) this.votes.set(h.id, h.yourVote);
    return h;
  }

  async vote(id: string, vote: Vote): Promise<VoteResult> {
    if (!isVote(vote)) throw new HttpError(400, "Invalid vote");
    const data = await this.req<{
      likes?: unknown;
      dislikes?: unknown;
      yourVote?: unknown;
    }>("/hives/" + encodeURIComponent(id) + "/vote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: this.token, vote }),
    });
    const likes = nonNegInt(data.likes);
    const dislikes = nonNegInt(data.dislikes);
    if (
      likes === undefined ||
      dislikes === undefined ||
      !isVote(data.yourVote)
    ) {
      throw new HttpError(502, "Invalid vote response");
    }
    this.votes.set(id, data.yourVote);
    return { likes, dislikes, yourVote: data.yourVote };
  }
}

let localSingleton: LocalHiveApi | null = null;
let httpSingleton: { base: string; api: HttpHiveApi } | null = null;

export function getLocalHiveApi(): LocalHiveApi {
  return (localSingleton ??= new LocalHiveApi());
}

/** Supabase when both config values exist; else validated HTTP base -> cached adapter, else local. */
export function getHiveApi(): HiveApi {
  const supabase = getSupabaseHiveApi();
  if (supabase) return supabase;
  const w =
    typeof window !== "undefined"
      ? (window as unknown as Record<string, unknown>)
      : undefined;
  const raw =
    w?.["__HIVESWAP_API_URL__"] || import.meta.env?.VITE_HIVESWAP_API_URL || "";
  if (!raw) return getLocalHiveApi();
  const base = validateApiBaseUrl(raw);
  if (!base) {
    console.warn(
      "[publicHives] Invalid API URL; falling back to local mode:",
      raw,
    );
    return getLocalHiveApi();
  }
  if (httpSingleton?.base === base) return httpSingleton.api;
  httpSingleton = { base, api: new HttpHiveApi(base, getVoterToken()) };
  return httpSingleton.api;
}
