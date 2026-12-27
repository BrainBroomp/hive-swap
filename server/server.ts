import { Database } from "bun:sqlite";
import { BEE_BY_ID } from "../src/data/bees.ts";

/**
 * HiveSwap public/suggested hives reference API (Bun + SQLite).
 *
 * Anonymous model: no accounts. Votes are deduplicated by sha256(token + '|' + ip),
 * where token is a client-generated random string kept in localStorage.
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
}

export type HiveColor = "red" | "blue" | "colorless" | "mixed";

export interface AppOptions {
  /** Max POSTs per minute per IP (default 30). */
  rateLimitMax?: number;
  /** Token bucket refill window in ms (default 60000). */
  rateLimitWindowMs?: number;
  /** Max request body size in bytes (default 262144). */
  maxBodyBytes?: number;
}

export interface App {
  fetch(req: Request): Promise<Response>;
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
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const HIVE_SIZES = new Set([25, 30, 35, 40, 45, 50]);
const BEE_IDS = new Set(Object.keys(BEE_BY_ID));
const DEFAULT_MAX_BODY_BYTES = 256 * 1024;
const DEFAULT_RATE_LIMIT_MAX = 30;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const COLOR_ALIASES: Record<string, HiveColor> = {
  red: "red",
  blue: "blue",
  colorless: "colorless",
  white: "colorless",
  none: "colorless",
  mixed: "mixed",
};

function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": process.env.ALLOWED_ORIGIN || "*",
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "access-control-allow-headers": "Content-Type, X-Admin-Token",
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...corsHeaders(),
    },
  });
}

/** First X-Forwarded-For entry (set by reverse proxy), else 'local'. */
function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  return (xff ? xff.split(",")[0]?.trim() : "") || "local";
}

function createRateLimiter(
  max: number,
  windowMs: number,
): (ip: string) => void {
  const buckets = new Map<string, { tokens: number; updatedAt: number }>();
  return (ip: string): void => {
    const now = Date.now();
    const bucket = buckets.get(ip) ?? { tokens: max, updatedAt: now };
    bucket.tokens = Math.min(
      max,
      bucket.tokens + ((now - bucket.updatedAt) * max) / windowMs,
    );
    bucket.updatedAt = now;
    if (bucket.tokens < 1) {
      throw new HttpError(
        429,
        "Rate limit exceeded: at most " + max + " POSTs per minute per IP",
      );
    }
    bucket.tokens -= 1;
    buckets.set(ip, bucket);
  };
}

async function voterHash(token: string, ip: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token + "|" + ip),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function readJsonBody(
  req: Request,
  maxBytes: number,
): Promise<Record<string, unknown>> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(413, "Request body too large (max 256KB)");
  }
  if (!req.body) throw new HttpError(400, "Missing JSON body");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, "Request body too large (max 256KB)");
    }
    chunks.push(value);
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
      !BEE_IDS.has(cell.bee)
    ) {
      throw new HttpError(400, field + "[" + i + "].bee is not a known bee id");
    }
    const gifted =
      cell.gifted === undefined || cell.gifted === null
        ? false
        : Boolean(cell.gifted);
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
 * count Red / Blue bees among non-null cells (bee color from BEE_BY_ID; None or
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
    const color = BEE_BY_ID[cell.bee]?.color;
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
  if (raw === null || raw === "") return null;
  if (!/^-?\d+$/.test(raw))
    throw new HttpError(400, field + " must be an integer");
  return Number(raw);
}

function listHives(db: Database, params: URLSearchParams): PublicHive[] {
  const where: string[] = [];
  const sqlParams: (string | number)[] = [];

  // Single `size` is an exact match; repeated `size` params select any of them.
  const sizes = params.getAll("size").map((raw) => parseIntParam(raw, "size"));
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
    // SQL prefilter; cells_json LIKE matches bee id substrings without a new column.
    // JS refinement below removes false positives from other JSON fields.
    where.push(
      "(lower(name) LIKE ? ESCAPE '\\' OR lower(note) LIKE ? ESCAPE '\\' OR lower(author) LIKE ? ESCAPE '\\' OR lower(cells_json) LIKE ? ESCAPE '\\')",
    );
    sqlParams.push(like, like, like, '%"bee":"%' + escapeLike(q) + "%");
  }

  const sql =
    "SELECT * FROM hives" +
    (where.length ? " WHERE " + where.join(" AND ") : "");
  let hives = (db.query(sql).all(...sqlParams) as HiveRow[]).map(toPublicHive);

  if (q) {
    hives = hives.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        h.note.toLowerCase().includes(q) ||
        h.author.toLowerCase().includes(q) ||
        h.cells.some((c) => c !== null && c.bee.toLowerCase().includes(q)),
    );
  }
  const bee = params.get("bee");
  if (bee)
    hives = hives.filter((h) =>
      h.cells.some((c) => c !== null && c.bee === bee),
    );
  if (params.get("giftedOnly") === "1" || params.get("giftedOnly") === "true") {
    hives = hives.filter((h) => h.cells.some((c) => c !== null && c.gifted));
  }
  const mutation = params.get("mutation");
  if (mutation)
    hives = hives.filter((h) =>
      h.cells.some((c) => c !== null && c.mutation === mutation),
    );
  const colorRaw = params.get("color");
  if (colorRaw) {
    const color = COLOR_ALIASES[colorRaw.toLowerCase()];
    if (!color) throw new HttpError(400, "unknown color filter: " + colorRaw);
    hives = hives.filter((h) => hiveColor(h.cells, h.size) === color);
  }

  const sort = params.get("sort") ?? "top";
  if (sort !== "top" && sort !== "new")
    throw new HttpError(400, "sort must be top or new");
  hives.sort((a, b) => {
    if (sort === "top") {
      const scoreA = a.likes - a.dislikes;
      const scoreB = b.likes - b.dislikes;
      if (scoreA !== scoreB) return scoreB - scoreA;
    }
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });

  const limitRaw = parseIntParam(params.get("limit"), "limit");
  const offsetRaw = parseIntParam(params.get("offset"), "offset");
  const limit =
    limitRaw === null
      ? DEFAULT_LIMIT
      : Math.min(Math.max(limitRaw, 0), MAX_LIMIT);
  const offset = offsetRaw === null ? 0 : offsetRaw;
  if (offset < 0) throw new HttpError(400, "offset must be >= 0");
  return hives.slice(offset, offset + limit);
}

function insertHive(
  db: Database,
  input: ReturnType<typeof validateHiveInput>,
  nextCreatedAt: () => string,
): PublicHive {
  const id = crypto.randomUUID();
  const createdAt = nextCreatedAt();
  db.query(
    "INSERT INTO hives (id, name, note, author, size, cells_json, target_json, likes, dislikes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?)",
  ).run(
    id,
    input.name,
    input.note,
    input.author,
    input.size,
    JSON.stringify(input.cells),
    input.targetCells === null ? null : JSON.stringify(input.targetCells),
    createdAt,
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
  const token = body.token;
  if (typeof token !== "string" || token.length === 0 || token.length > 256) {
    throw new HttpError(
      400,
      "token must be a non-empty string of at most 256 characters",
    );
  }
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
  if (!adminToken)
    throw new HttpError(403, "Admin deletion disabled: ADMIN_TOKEN is not set");
  if (req.headers.get("x-admin-token") !== adminToken)
    throw new HttpError(403, "Forbidden");
  const info = db.query("DELETE FROM hives WHERE id = ?").run(id);
  if (info.changes === 0) throw new HttpError(404, "Hive not found");
  return { ok: true };
}

export function createApp(dbPath: string, options: AppOptions = {}): App {
  const db = new Database(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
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
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS votes (
      hive_id TEXT NOT NULL REFERENCES hives(id) ON DELETE CASCADE,
      voter_hash TEXT NOT NULL,
      vote INTEGER NOT NULL CHECK (vote IN (-1, 0, 1)),
      PRIMARY KEY (hive_id, voter_hash)
    );
    CREATE INDEX IF NOT EXISTS idx_hives_created_at ON hives(created_at DESC);
  `);

  // Strictly increasing ISO timestamps make createdAt ordering deterministic
  // even when several hives are published within the same millisecond.
  let lastCreatedMs = 0;
  const nextCreatedAt = (): string => {
    lastCreatedMs = Math.max(Date.now(), lastCreatedMs + 1);
    return new Date(lastCreatedMs).toISOString();
  };

  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const checkRateLimit = createRateLimiter(
    options.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX,
    options.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS,
  );

  const fetch = async (req: Request): Promise<Response> => {
    try {
      if (req.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders() });
      }
      const url = new URL(req.url);
      const path = url.pathname;
      const ip = clientIp(req);

      if (path === "/health") {
        if (req.method !== "GET")
          throw new HttpError(405, "Method not allowed");
        return json({ ok: true });
      }
      if (path === "/hives") {
        if (req.method === "GET")
          return json({ hives: listHives(db, url.searchParams) });
        if (req.method === "POST") {
          checkRateLimit(ip);
          const body = await readJsonBody(req, maxBodyBytes);
          return json({
            hive: insertHive(db, validateHiveInput(body), nextCreatedAt),
          });
        }
        throw new HttpError(405, "Method not allowed");
      }
      const voteMatch = /^\/hives\/([^/]+)\/vote$/.exec(path);
      if (voteMatch) {
        if (req.method !== "POST")
          throw new HttpError(405, "Method not allowed");
        checkRateLimit(ip);
        const body = await readJsonBody(req, maxBodyBytes);
        return json(
          await castVote(db, decodeURIComponent(voteMatch[1]), body, ip),
        );
      }
      const hiveMatch = /^\/hives\/([^/]+)$/.exec(path);
      if (hiveMatch) {
        if (req.method !== "DELETE")
          throw new HttpError(405, "Method not allowed");
        return json(deleteHive(db, decodeURIComponent(hiveMatch[1]), req));
      }
      throw new HttpError(404, "Not found");
    } catch (err) {
      if (err instanceof HttpError)
        return json({ error: err.message }, err.status);
      console.error("[hives-api]", err);
      return json({ error: "Internal server error" }, 500);
    }
  };

  return { fetch, db };
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? "0.0.0.0";
  const dbPath = process.env.DB_PATH ?? "./hives.db";
  const app = createApp(dbPath);
  Bun.serve({ port, hostname: host, fetch: app.fetch.bind(app) });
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
