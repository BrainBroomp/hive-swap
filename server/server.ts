import { Database } from "bun:sqlite";
import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { lookupBee } from "../src/data/bees.ts";

/**
 * HiveSwap public/suggested hives reference API (Bun + SQLite).
 *
 * Anonymous model: no accounts. Votes are deduplicated by
 * sha256(token.length + ':' + token + '|' + ip), where token is a
 * client-generated random string kept in localStorage and ip is derived from
 * the trusted socket peer (server.requestIP) plus an explicit trusted-proxy
 * hop count. This is soft abuse dampening, not cryptographic identity.
 */

export interface CellData {
  bee: string;
  gifted: boolean;
  mutation: string | null;
}

/** A hive slot is either filled with bee data or empty (null). */
export type HiveCell = CellData | null;

export interface PublicHive {
  id: string;
  name: string;
  note: string;
  author: string;
  size: number;
  cells: HiveCell[];
  targetCells: HiveCell[] | null;
  createdAt: string;
  likes: number;
  dislikes: number;
  /** Present on GET /hives: 0, 1 or -1 for the supplied X-Voter-Token. */
  yourVote?: number;
}

export type HiveColor = "red" | "blue" | "colorless" | "mixed";

/** Minimal structural subset of Bun.Server used for the trusted IP anchor. */
export interface RequestServer {
  requestIP(req: Request): { address: string } | null;
}

export interface AppOptions {
  /** Default max requests/min/IP for the publish and vote buckets (default 30). */
  rateLimitMax?: number;
  /** Token bucket refill window in ms (default 60000). */
  rateLimitWindowMs?: number;
  /** Separate per-route bucket caps (defaults: publish 30, vote 30, GET 120, DELETE 5). */
  publishRateLimitMax?: number;
  voteRateLimitMax?: number;
  getRateLimitMax?: number;
  deleteRateLimitMax?: number;
  /** Max hives published per IP per UTC day (default 50). */
  publishQuotaPerDay?: number;
  /** Max total rows in the hives table (default 100000). */
  maxHives?: number;
  /** Number of rightmost trusted X-Forwarded-For hops (default 0 = ignore XFF). */
  trustedProxyHops?: number;
  /** Comma-separated allowed browser origins; '*' is dev-only. */
  allowedOrigin?: string;
  /** Max request body size in bytes (default 262144). */
  maxBodyBytes?: number;
  /** Deadline for reading a request body in ms (default 10000). */
  bodyTimeoutMs?: number;
  /** Hard cap on tracked rate-limit buckets (default 10000). */
  maxRateBuckets?: number;
}

export interface App {
  fetch(req: Request, server?: RequestServer): Promise<Response>;
  db: Database;
}

interface HiveRow {
  id: string;
  name: string;
  note: string;
  author: string;
  size: number;
  cells_json: string;
  target_json: string | null;
  likes: number;
  dislikes: number;
  created_at: string;
  color: string;
}

interface RateBucket {
  tokens: number;
  updatedAt: number;
}

interface CorsConfig {
  allowedOrigins: ReadonlySet<string>;
  /** Wildcard is honoured only outside production. */
  wildcard: boolean;
  prod: boolean;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Seconds to wait before retrying (emitted as Retry-After on 429). */
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

const HIVE_SIZES = new Set([25, 30, 35, 40, 45, 50]);
const DEFAULT_MAX_BODY_BYTES = 256 * 1024;
const DEFAULT_BODY_TIMEOUT_MS = 10_000;
const DEFAULT_RATE_LIMIT_MAX = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_GET_RATE_LIMIT_MAX = 120;
const DEFAULT_DELETE_RATE_LIMIT_MAX = 5;
const DEFAULT_PUBLISH_QUOTA_PER_DAY = 50;
const DEFAULT_MAX_HIVES = 100_000;
const DEFAULT_MAX_RATE_BUCKETS = 10_000;
const SWEEP_INTERVAL_MS = 60_000;
const MIN_ADMIN_TOKEN_LENGTH = 32;
const MAX_SIZE_FILTERS = 6;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const MAX_VOTER_TOKEN_LENGTH = 256;

const COLOR_ALIASES: Record<string, HiveColor> = {
  red: "red",
  blue: "blue",
  colorless: "colorless",
  white: "colorless",
  none: "colorless",
  mixed: "mixed",
};

const ALLOWED_CORS_METHODS = new Set(["GET", "POST", "OPTIONS"]);
const ALLOWED_CORS_HEADERS = new Set(["content-type", "x-voter-token"]);

function isProduction(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.BUN_ENV === "production"
  );
}

function envPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : fallback;
}

function envNonNegativeInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 0 ? n : fallback;
}

function resolveCors(options: AppOptions): CorsConfig {
  const raw = options.allowedOrigin ?? process.env.ALLOWED_ORIGIN ?? "";
  const origins = new Set<string>();
  let wildcard = false;
  for (const part of raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (part === "*") {
      wildcard = true;
      continue;
    }
    try {
      const url = new URL(part);
      if (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.origin === part
      ) {
        origins.add(url.origin);
      }
    } catch {
      // Ignore malformed origins (fail closed).
    }
  }
  const prod = isProduction();
  return { allowedOrigins: origins, wildcard: !prod && wildcard, prod };
}

function corsHeaders(req: Request, cors: CorsConfig): Record<string, string> {
  const base = {
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type, X-Voter-Token",
    "access-control-max-age": "600",
    vary: "Origin",
  };
  if (cors.wildcard) return { "access-control-allow-origin": "*", ...base };
  const origin = req.headers.get("origin");
  if (origin && cors.allowedOrigins.has(origin)) {
    return { "access-control-allow-origin": origin, ...base };
  }
  return { vary: "Origin" };
}

function securityHeaders(): Record<string, string> {
  return {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
    "cross-origin-resource-policy": "same-origin",
    "permissions-policy": "geolocation=(), microphone=(), camera=()",
  };
}

function json(
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...securityHeaders(),
      ...headers,
    },
  });
}

/** Normalise an IP literal (IPv4, IPv6, optional port/brackets/zone). */
function normalizeIp(raw: string): string | null {
  let s = raw.trim();
  if (s.startsWith("[") && s.includes("]")) s = s.slice(1, s.indexOf("]"));
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(s))
    s = s.slice(0, s.lastIndexOf(":"));
  const pct = s.indexOf("%");
  if (pct !== -1 && isIP(s.slice(0, pct)) === 6) s = s.slice(0, pct);
  return isIP(s) !== 0 ? s : null;
}

/**
 * Trust anchor is always the socket peer (server.requestIP). XFF is consulted
 * only when trustedProxyHops > 0: the rightmost N entries are written by
 * trusted proxies, so the client is entries[length - N]. Invalid entries or
 * too few hops fail closed to the peer address.
 */
function clientIp(
  req: Request,
  server?: RequestServer,
  trustedProxyHops = 0,
): string {
  const peer = normalizeIp(server?.requestIP(req)?.address ?? "") ?? "unknown";
  if (trustedProxyHops <= 0) return peer;
  const xff = req.headers.get("x-forwarded-for");
  if (!xff) return peer;
  const entries = xff.split(",").map(normalizeIp);
  if (
    entries.some((entry) => entry === null) ||
    entries.length < trustedProxyHops
  ) {
    return peer;
  }
  return entries[entries.length - trustedProxyHops]!;
}

function formatWindow(windowMs: number): string {
  if (windowMs % 60_000 === 0) return windowMs / 60_000 + " min";
  return Math.round(windowMs / 1000) + " s";
}

/** Per-IP token bucket with periodic sweep and a hard LRU bucket cap. */
function createRateLimiter(
  max: number,
  windowMs: number,
  label: string,
  maxBuckets = DEFAULT_MAX_RATE_BUCKETS,
): (ip: string) => void {
  const cap = Math.max(1, maxBuckets);
  const effectiveMax = Math.max(1, max);
  const effectiveWindow = Math.max(1, windowMs);
  const buckets = new Map<string, RateBucket>();
  let lastSweep = Date.now();

  const sweep = (now: number): void => {
    for (const [key, bucket] of buckets) {
      if (
        now - bucket.updatedAt >= effectiveWindow ||
        bucket.tokens >= effectiveMax
      ) {
        buckets.delete(key);
      }
    }
    lastSweep = now;
  };

  return (ip: string): void => {
    const now = Date.now();
    if (
      now - lastSweep >= Math.min(effectiveWindow, SWEEP_INTERVAL_MS) ||
      buckets.size >= cap
    ) {
      sweep(now);
    }
    if (buckets.size >= cap) {
      let oldestKey: string | undefined;
      let oldestAt = Infinity;
      for (const [key, bucket] of buckets) {
        if (bucket.updatedAt < oldestAt) {
          oldestAt = bucket.updatedAt;
          oldestKey = key;
        }
      }
      if (oldestKey !== undefined) buckets.delete(oldestKey);
    }
    const bucket = buckets.get(ip) ?? { tokens: effectiveMax, updatedAt: now };
    bucket.tokens = Math.min(
      effectiveMax,
      bucket.tokens +
        ((now - bucket.updatedAt) * effectiveMax) / effectiveWindow,
    );
    bucket.updatedAt = now;
    buckets.delete(ip);
    buckets.set(ip, bucket);
    if (bucket.tokens < 1) {
      const retryAfter = Math.max(
        1,
        Math.ceil(
          ((1 - bucket.tokens) * effectiveWindow) / effectiveMax / 1000,
        ),
      );
      throw new HttpError(
        429,
        "Rate limit exceeded: at most " +
          effectiveMax +
          " " +
          label +
          " per " +
          formatWindow(effectiveWindow) +
          " per IP",
        retryAfter,
      );
    }
    bucket.tokens -= 1;
  };
}

/** Bounded in-memory UTC-day publish quota (no IP is persisted to SQLite). */
function createDailyQuota(
  maxPerDay: number,
  maxKeys = DEFAULT_MAX_RATE_BUCKETS,
): (ip: string) => void {
  const counts = new Map<string, { day: string; count: number }>();
  return (ip: string): void => {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    if (counts.size >= maxKeys) {
      for (const [key, entry] of counts)
        if (entry.day !== day) counts.delete(key);
      if (counts.size >= maxKeys) {
        const first = counts.keys().next().value;
        if (first !== undefined) counts.delete(first);
      }
    }
    const entry = counts.get(ip);
    const count = entry?.day === day ? entry.count : 0;
    if (count >= maxPerDay) {
      const midnight = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1,
      );
      throw new HttpError(
        429,
        "Publish quota exceeded: at most " +
          maxPerDay +
          " hives per day per IP",
        Math.max(1, Math.ceil((midnight - now.getTime()) / 1000)),
      );
    }
    counts.set(ip, { day, count: count + 1 });
  };
}

async function voterHash(token: string, ip: string): Promise<string> {
  // Length-prefix avoids delimiter collisions between token and ip.
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token.length + ":" + token + "|" + ip),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

function validateVoterToken(token: unknown): string {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > MAX_VOTER_TOKEN_LENGTH
  ) {
    throw new HttpError(
      400,
      "token must be a non-empty string of at most " +
        MAX_VOTER_TOKEN_LENGTH +
        " characters",
    );
  }
  return token;
}

async function readJsonBody(
  req: Request,
  maxBytes: number,
  timeoutMs: number,
): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, "Request body too large (max 256KB)");
  }
  if (!req.body) throw new HttpError(400, "Missing JSON body");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => {
        timedOut = true;
        void reader.cancel();
        reject(new HttpError(408, "Request body timeout"));
      },
      Math.max(1, timeoutMs),
    );
  });
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (timedOut) throw new HttpError(408, "Request body timeout");
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new HttpError(413, "Request body too large (max 256KB)");
      }
      chunks.push(value);
    }
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  const joined = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at += chunk.byteLength;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(joined));
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "Expected a JSON object");
  }
  return parsed as Record<string, unknown>;
}

function optionalString(value: unknown, field: string, max: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string")
    throw new HttpError(400, field + " must be a string");
  const trimmed = value.trim();
  if (trimmed.length > max)
    throw new HttpError(400, field + " must be at most " + max + " characters");
  return trimmed;
}

function validateCells(
  value: unknown,
  size: number,
  field: string,
): HiveCell[] {
  if (!Array.isArray(value) || value.length !== size) {
    throw new HttpError(
      400,
      field + " must be an array of exactly " + size + " cells",
    );
  }
  return value.map((raw, i): HiveCell => {
    if (raw === null) return null; // empty hive slot
    if (typeof raw !== "object" || Array.isArray(raw)) {
      throw new HttpError(
        400,
        field + "[" + i + "] must be null or a cell object",
      );
    }
    const cell = raw as Record<string, unknown>;
    if (
      typeof cell.bee !== "string" ||
      cell.bee.length === 0 ||
      cell.bee.length > 40 ||
      !lookupBee(cell.bee)
    ) {
      throw new HttpError(400, field + "[" + i + "].bee is not a known bee id");
    }
    let gifted = false;
    if (cell.gifted !== undefined && cell.gifted !== null) {
      if (typeof cell.gifted !== "boolean") {
        throw new HttpError(
          400,
          field + "[" + i + "].gifted must be a boolean",
        );
      }
      gifted = cell.gifted;
    }
    let mutation: string | null = null;
    if (cell.mutation !== undefined && cell.mutation !== null) {
      if (typeof cell.mutation !== "string" || cell.mutation.length > 40) {
        throw new HttpError(
          400,
          field +
            "[" +
            i +
            "].mutation must be null or a string of at most 40 characters",
        );
      }
      const trimmed = cell.mutation.trim();
      mutation = trimmed.length > 0 ? trimmed : null;
    }
    return { bee: cell.bee, gifted, mutation };
  });
}

function validateHiveInput(body: Record<string, unknown>): {
  name: string;
  note: string;
  author: string;
  size: number;
  cells: HiveCell[];
  targetCells: HiveCell[] | null;
} {
  if (typeof body.name !== "string")
    throw new HttpError(400, "name must be a string");
  const name = body.name.trim();
  if (name.length < 1 || name.length > 80)
    throw new HttpError(400, "name must be 1..80 characters");
  const note = optionalString(body.note, "note", 1000);
  const author = optionalString(body.author, "author", 40);
  const size = body.size;
  if (typeof size !== "number" || !HIVE_SIZES.has(size)) {
    throw new HttpError(400, "size must be one of 25, 30, 35, 40, 45, 50");
  }
  const cells = validateCells(body.cells, size, "cells");
  const targetCells =
    body.targetCells === undefined || body.targetCells === null
      ? null
      : validateCells(body.targetCells, size, "targetCells");
  return { name, note, author, size, cells, targetCells };
}

function toPublicHive(row: HiveRow): PublicHive {
  return {
    id: row.id,
    name: row.name,
    note: row.note,
    author: row.author,
    size: row.size,
    cells: JSON.parse(row.cells_json) as HiveCell[],
    targetCells: row.target_json
      ? (JSON.parse(row.target_json) as HiveCell[])
      : null,
    createdAt: row.created_at,
    likes: row.likes,
    dislikes: row.dislikes,
  };
}

/**
 * Canonical color rule (matches the client's matchesColor / computeHiveStats):
 * count Red / Blue bees among non-null cells (bee color from lookupBee; None or
 * unknown = colorless). tolerance = max(2, floor(size * 0.15)).
 * - colorless: red === 0 && blue === 0
 * - mixed: red + blue > 0 && |red - blue| <= tolerance
 * - red: red > blue; otherwise blue.
 * Accepted color filter values: red, blue, colorless (aliases: white, none), mixed.
 */
export function hiveColor(
  cells: readonly HiveCell[],
  size = cells.length,
): HiveColor {
  let red = 0;
  let blue = 0;
  for (const cell of cells) {
    if (!cell) continue;
    const color = lookupBee(cell.bee)?.color;
    if (color === "Red") red += 1;
    else if (color === "Blue") blue += 1;
  }
  if (red === 0 && blue === 0) return "colorless";
  const tolerance = Math.max(2, Math.floor(size * 0.15));
  if (Math.abs(red - blue) <= tolerance) return "mixed";
  return red > blue ? "red" : "blue";
}

function escapeLike(s: string): string {
  return s.replace(/[\\_%]/g, (ch) => "\\" + ch);
}

function parseIntParam(raw: string | null, field: string): number | null {
  if (raw === null) return null;
  return parseRequiredInt(raw, field);
}

function parseRequiredInt(raw: string, field: string): number {
  if (!/^-?\d+$/.test(raw))
    throw new HttpError(400, field + " must be an integer");
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new HttpError(400, field + " must be an integer");
  }
  return value;
}

interface ListQuery {
  sql: string;
  params: (string | number)[];
}

/** Builds a fully server-side filtered, ordered and paged SQL query. */
function buildListQuery(params: URLSearchParams): ListQuery {
  const where: string[] = [];
  const sqlParams: (string | number)[] = [];

  const sizesRaw = params.getAll("size");
  if (sizesRaw.length > MAX_SIZE_FILTERS) {
    throw new HttpError(
      400,
      "at most " + MAX_SIZE_FILTERS + " size filters allowed",
    );
  }
  const sizes = [
    ...new Set(sizesRaw.map((raw) => parseRequiredInt(raw, "size"))),
  ];
  if (sizes.length > 0) {
    where.push("size IN (" + sizes.map(() => "?").join(", ") + ")");
    sqlParams.push(...sizes);
  }
  const minLikes = parseIntParam(params.get("minLikes"), "minLikes");
  if (minLikes !== null) {
    if (minLikes < 0) throw new HttpError(400, "minLikes must be >= 0");
    where.push("likes >= ?");
    sqlParams.push(minLikes);
  }
  const q = params.get("q")?.trim().toLowerCase() ?? "";
  if (q) {
    const like = "%" + escapeLike(q) + "%";
    // Exact semantics: name/note/author or a non-null cell bee id substring.
    where.push(
      "(lower(name) LIKE ? ESCAPE '\\' OR lower(note) LIKE ? ESCAPE '\\' OR lower(author) LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM json_each(hives.cells_json) WHERE lower(json_extract(value, '$.bee')) LIKE ? ESCAPE '\\'))",
    );
    sqlParams.push(like, like, like, like);
  }
  const bee = params.get("bee");
  if (bee) {
    where.push(
      "EXISTS (SELECT 1 FROM json_each(hives.cells_json) WHERE json_extract(value, '$.bee') = ?)",
    );
    sqlParams.push(bee);
  }
  if (params.get("giftedOnly") === "1" || params.get("giftedOnly") === "true") {
    where.push(
      "EXISTS (SELECT 1 FROM json_each(hives.cells_json) WHERE json_extract(value, '$.gifted') = 1)",
    );
  }
  const mutation = params.get("mutation");
  if (mutation) {
    where.push(
      "EXISTS (SELECT 1 FROM json_each(hives.cells_json) WHERE json_extract(value, '$.mutation') = ?)",
    );
    sqlParams.push(mutation);
  }
  const colorRaw = params.get("color");
  if (colorRaw) {
    const key = colorRaw.toLowerCase();
    if (!Object.hasOwn(COLOR_ALIASES, key)) {
      throw new HttpError(400, "unknown color filter");
    }
    where.push("color = ?");
    sqlParams.push(COLOR_ALIASES[key]);
  }

  const sort = params.get("sort") ?? "top";
  if (sort !== "top" && sort !== "new") {
    throw new HttpError(400, "sort must be top or new");
  }
  const limitRaw = parseIntParam(params.get("limit"), "limit");
  const offsetRaw = parseIntParam(params.get("offset"), "offset");
  const limit =
    limitRaw === null
      ? DEFAULT_LIMIT
      : Math.min(Math.max(limitRaw, 0), MAX_LIMIT);
  const offset = offsetRaw === null ? 0 : offsetRaw;
  if (offset < 0) throw new HttpError(400, "offset must be >= 0");

  const order =
    sort === "top"
      ? "ORDER BY (likes - dislikes) DESC, created_at DESC, id DESC"
      : "ORDER BY created_at DESC, id DESC";
  const sql =
    "SELECT * FROM hives" +
    (where.length ? " WHERE " + where.join(" AND ") : "") +
    " " +
    order +
    " LIMIT ? OFFSET ?";
  return { sql, params: [...sqlParams, limit, offset] };
}

function listHives(
  db: Database,
  params: URLSearchParams,
  voterHashHex: string | null,
): PublicHive[] {
  const query = buildListQuery(params);
  const hives = (db.query(query.sql).all(...query.params) as HiveRow[]).map(
    (row) => ({ ...toPublicHive(row), yourVote: 0 }),
  );
  if (voterHashHex && hives.length > 0) {
    const placeholders = hives.map(() => "?").join(", ");
    const votes = db
      .query(
        "SELECT hive_id, vote FROM votes WHERE voter_hash = ? AND hive_id IN (" +
          placeholders +
          ")",
      )
      .all(voterHashHex, ...hives.map((h) => h.id)) as Array<{
      hive_id: string;
      vote: number;
    }>;
    const byId = new Map(votes.map((v) => [v.hive_id, v.vote]));
    for (const hive of hives) hive.yourVote = byId.get(hive.id) ?? 0;
  }
  return hives;
}

function insertHive(
  db: Database,
  input: ReturnType<typeof validateHiveInput>,
  nextCreatedAt: () => string,
  maxHives: number | null,
): PublicHive {
  if (maxHives !== null) {
    const full = db
      .query("SELECT 1 FROM hives LIMIT 1 OFFSET ?")
      .get(maxHives - 1);
    if (full) throw new HttpError(429, "Hive catalog is full", 3600);
  }
  const id = crypto.randomUUID();
  const createdAt = nextCreatedAt();
  const color = hiveColor(input.cells, input.size);
  db.query(
    "INSERT INTO hives (id, name, note, author, size, cells_json, target_json, likes, dislikes, created_at, color) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)",
  ).run(
    id,
    input.name,
    input.note,
    input.author,
    input.size,
    JSON.stringify(input.cells),
    input.targetCells === null ? null : JSON.stringify(input.targetCells),
    createdAt,
    color,
  );
  return {
    id,
    name: input.name,
    note: input.note,
    author: input.author,
    size: input.size,
    cells: input.cells,
    targetCells: input.targetCells,
    createdAt,
    likes: 0,
    dislikes: 0,
  };
}

async function castVote(
  db: Database,
  id: string,
  body: Record<string, unknown>,
  ip: string,
): Promise<{ likes: number; dislikes: number; yourVote: number }> {
  const token = validateVoterToken(body.token);
  const vote = body.vote;
  if (vote !== 1 && vote !== -1 && vote !== 0)
    throw new HttpError(400, "vote must be 1, -1, or 0");
  const hash = await voterHash(token, ip);

  return db
    .transaction(() => {
      const hive = db
        .query("SELECT likes, dislikes FROM hives WHERE id = ?")
        .get(id) as { likes: number; dislikes: number } | undefined;
      if (!hive) throw new HttpError(404, "Hive not found");
      const prev = db
        .query("SELECT vote FROM votes WHERE hive_id = ? AND voter_hash = ?")
        .get(id, hash) as { vote: number } | undefined;
      const oldVote = prev?.vote ?? 0;
      const dLikes = (vote === 1 ? 1 : 0) - (oldVote === 1 ? 1 : 0);
      const dDislikes = (vote === -1 ? 1 : 0) - (oldVote === -1 ? 1 : 0);
      if (dLikes !== 0 || dDislikes !== 0) {
        db.query(
          "UPDATE hives SET likes = likes + ?, dislikes = dislikes + ? WHERE id = ?",
        ).run(dLikes, dDislikes, id);
      }
      if (vote === 0) {
        db.query("DELETE FROM votes WHERE hive_id = ? AND voter_hash = ?").run(
          id,
          hash,
        );
      } else {
        db.query(
          "INSERT INTO votes (hive_id, voter_hash, vote) VALUES (?, ?, ?) ON CONFLICT(hive_id, voter_hash) DO UPDATE SET vote = excluded.vote",
        ).run(id, hash, vote);
      }
      const updated = db
        .query("SELECT likes, dislikes FROM hives WHERE id = ?")
        .get(id) as {
        likes: number;
        dislikes: number;
      };
      return {
        likes: updated.likes,
        dislikes: updated.dislikes,
        yourVote: vote,
      };
    })
    .immediate();
}

function deleteHive(db: Database, id: string, req: Request): { ok: true } {
  const adminToken = process.env.ADMIN_TOKEN;
  if (!adminToken) {
    throw new HttpError(403, "Admin deletion disabled: ADMIN_TOKEN is not set");
  }
  if (adminToken.length < MIN_ADMIN_TOKEN_LENGTH) {
    throw new HttpError(
      403,
      "Admin deletion disabled: ADMIN_TOKEN must be at least " +
        MIN_ADMIN_TOKEN_LENGTH +
        " characters",
    );
  }
  const provided = req.headers.get("x-admin-token") ?? "";
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(adminToken).digest();
  if (!timingSafeEqual(a, b)) throw new HttpError(403, "Forbidden");
  const info = db.query("DELETE FROM hives WHERE id = ?").run(id);
  if (info.changes === 0) throw new HttpError(404, "Hive not found");
  return { ok: true };
}

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, "Invalid URL encoding");
  }
}

/** Creates tables, pragmas and migration-safe indexes. */
function initDb(db: Database): void {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS hives (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      size INTEGER NOT NULL,
      cells_json TEXT NOT NULL,
      target_json TEXT,
      likes INTEGER NOT NULL DEFAULT 0,
      dislikes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT 'colorless'
    );
    CREATE TABLE IF NOT EXISTS votes (
      hive_id TEXT NOT NULL REFERENCES hives(id) ON DELETE CASCADE,
      voter_hash TEXT NOT NULL,
      vote INTEGER NOT NULL CHECK (vote IN (-1, 0, 1)),
      PRIMARY KEY (hive_id, voter_hash)
    );
    CREATE INDEX IF NOT EXISTS idx_hives_created_at ON hives(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_hives_top ON hives((likes - dislikes) DESC, created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_hives_size ON hives(size);
    CREATE INDEX IF NOT EXISTS idx_hives_likes ON hives(likes);
  `);

  // Migrate pre-existing DBs without a canonical color column, then backfill
  // from cells (never from client-supplied stats).
  const columns = db.query("PRAGMA table_info(hives)").all() as Array<{
    name: string;
  }>;
  if (!columns.some((col) => col.name === "color")) {
    db.exec(
      "ALTER TABLE hives ADD COLUMN color TEXT NOT NULL DEFAULT 'colorless'",
    );
    const rows = db
      .query("SELECT id, size, cells_json FROM hives")
      .all() as Array<{ id: string; size: number; cells_json: string }>;
    const update = db.query("UPDATE hives SET color = ? WHERE id = ?");
    for (const row of rows) {
      update.run(
        hiveColor(JSON.parse(row.cells_json) as HiveCell[], row.size),
        row.id,
      );
    }
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_hives_color ON hives(color)");
}

export function createApp(dbPath: string, options: AppOptions = {}): App {
  const db = new Database(dbPath);
  initDb(db);

  // Strictly increasing ISO timestamps make createdAt ordering deterministic
  // even when several hives are published within the same millisecond.
  let lastCreatedMs = 0;
  const maxCreated = db
    .query("SELECT MAX(created_at) AS max FROM hives")
    .get() as { max: string | null };
  if (maxCreated.max) {
    const parsed = Date.parse(maxCreated.max);
    if (Number.isFinite(parsed)) lastCreatedMs = parsed;
  }
  const nextCreatedAt = (): string => {
    lastCreatedMs = Math.max(Date.now(), lastCreatedMs + 1);
    return new Date(lastCreatedMs).toISOString();
  };

  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const bodyTimeoutMs = options.bodyTimeoutMs ?? DEFAULT_BODY_TIMEOUT_MS;
  const windowMs = options.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
  const defaultMax = options.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX;
  const maxBuckets = options.maxRateBuckets ?? DEFAULT_MAX_RATE_BUCKETS;
  const trustedProxyHops =
    options.trustedProxyHops ?? envNonNegativeInt("TRUSTED_PROXY_HOPS", 0);
  const maxHives =
    options.maxHives ?? envPositiveInt("MAX_HIVES", DEFAULT_MAX_HIVES);

  const checkPublish = createRateLimiter(
    options.publishRateLimitMax ??
      envPositiveInt("PUBLISH_RATE_LIMIT_MAX", defaultMax),
    windowMs,
    "publish requests",
    maxBuckets,
  );
  const checkVote = createRateLimiter(
    options.voteRateLimitMax ??
      envPositiveInt("VOTE_RATE_LIMIT_MAX", defaultMax),
    windowMs,
    "vote requests",
    maxBuckets,
  );
  const checkGet = createRateLimiter(
    options.getRateLimitMax ??
      envPositiveInt("GET_RATE_LIMIT_MAX", DEFAULT_GET_RATE_LIMIT_MAX),
    windowMs,
    "GET requests",
    maxBuckets,
  );
  const checkDelete = createRateLimiter(
    options.deleteRateLimitMax ??
      envPositiveInt("DELETE_RATE_LIMIT_MAX", DEFAULT_DELETE_RATE_LIMIT_MAX),
    windowMs,
    "DELETE requests",
    maxBuckets,
  );
  const checkPublishQuota = createDailyQuota(
    options.publishQuotaPerDay ??
      envPositiveInt("PUBLISH_QUOTA_PER_DAY", DEFAULT_PUBLISH_QUOTA_PER_DAY),
  );

  const fetch = async (
    req: Request,
    server?: RequestServer,
  ): Promise<Response> => {
    const cors = resolveCors(options);
    const corsForReq = () => corsHeaders(req, cors);
    try {
      if (req.method === "OPTIONS") {
        const origin = req.headers.get("origin");
        if (!cors.wildcard && !(origin && cors.allowedOrigins.has(origin))) {
          return json({ error: "Origin not allowed" }, 403, {
            vary: "Origin",
          });
        }
        const method = req.headers
          .get("access-control-request-method")
          ?.toUpperCase();
        if (method && !ALLOWED_CORS_METHODS.has(method)) {
          return json(
            { error: "Method not allowed by CORS" },
            403,
            corsForReq(),
          );
        }
        const requested = req.headers.get("access-control-request-headers");
        if (
          requested &&
          requested
            .split(",")
            .map((h) => h.trim().toLowerCase())
            .filter(Boolean)
            .some((h) => !ALLOWED_CORS_HEADERS.has(h))
        ) {
          return json(
            { error: "Header not allowed by CORS" },
            403,
            corsForReq(),
          );
        }
        return new Response(null, {
          status: 204,
          headers: { ...securityHeaders(), ...corsForReq() },
        });
      }
      const url = new URL(req.url);
      const path = url.pathname;
      const ip = clientIp(req, server, trustedProxyHops);

      if (path === "/health") {
        if (req.method !== "GET")
          throw new HttpError(405, "Method not allowed");
        return json({ ok: true }, 200, corsForReq());
      }
      if (path === "/hives") {
        if (req.method === "GET") {
          checkGet(ip);
          const voterToken = req.headers.get("x-voter-token");
          const hash =
            voterToken === null
              ? null
              : await voterHash(validateVoterToken(voterToken), ip);
          return json(
            { hives: listHives(db, url.searchParams, hash) },
            200,
            corsForReq(),
          );
        }
        if (req.method === "POST") {
          checkPublish(ip);
          const body = await readJsonBody(req, maxBodyBytes, bodyTimeoutMs);
          const input = validateHiveInput(body);
          checkPublishQuota(ip);
          return json(
            { hive: insertHive(db, input, nextCreatedAt, maxHives) },
            200,
            corsForReq(),
          );
        }
        throw new HttpError(405, "Method not allowed");
      }
      const voteMatch = /^\/hives\/([^/]+)\/vote$/.exec(path);
      if (voteMatch) {
        if (req.method !== "POST")
          throw new HttpError(405, "Method not allowed");
        checkVote(ip);
        const body = await readJsonBody(req, maxBodyBytes, bodyTimeoutMs);
        return json(
          await castVote(db, safeDecode(voteMatch[1]!), body, ip),
          200,
          corsForReq(),
        );
      }
      const hiveMatch = /^\/hives\/([^/]+)$/.exec(path);
      if (hiveMatch) {
        if (req.method !== "DELETE")
          throw new HttpError(405, "Method not allowed");
        checkDelete(ip);
        return json(
          deleteHive(db, safeDecode(hiveMatch[1]!), req),
          200,
          corsForReq(),
        );
      }
      throw new HttpError(404, "Not found");
    } catch (err) {
      if (err instanceof HttpError) {
        const retry: Record<string, string> =
          err.retryAfter !== undefined
            ? { "retry-after": String(Math.max(1, Math.ceil(err.retryAfter))) }
            : {};
        return json({ error: err.message }, err.status, {
          ...corsForReq(),
          ...retry,
        });
      }
      console.error("[hives-api]", err);
      return json({ error: "Internal server error" }, 500, corsForReq());
    }
  };

  return { fetch, db };
}

function isLoopback(host: string): boolean {
  return host === "127.0.0.1" || host === "::1" || host === "localhost";
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? "127.0.0.1";
  const dbPath = process.env.DB_PATH ?? "./hives.db";
  const cors = resolveCors({});
  if (!isLoopback(host) && !cors.wildcard && cors.allowedOrigins.size === 0) {
    throw new Error(
      "ALLOWED_ORIGIN must be set when binding to a public interface",
    );
  }
  if (
    process.env.ADMIN_TOKEN &&
    process.env.ADMIN_TOKEN.length < MIN_ADMIN_TOKEN_LENGTH
  ) {
    throw new Error(
      "ADMIN_TOKEN must be at least " + MIN_ADMIN_TOKEN_LENGTH + " characters",
    );
  }
  const app = createApp(dbPath);
  Bun.serve({
    port,
    hostname: host,
    idleTimeout: 15,
    maxRequestBodySize: DEFAULT_MAX_BODY_BYTES,
    fetch: app.fetch.bind(app),
  });
  console.log(
    "HiveSwap public hives API listening on http://" +
      host +
      ":" +
      port +
      " (db: " +
      dbPath +
      ")",
  );
}
