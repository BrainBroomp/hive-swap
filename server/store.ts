import type { Database } from "bun:sqlite";
import { verifyAdminToken, voterHash } from "./security.ts";
import {
  HttpError,
  type HiveCell,
  type HiveRow,
  type PublicHive,
} from "./types.ts";
import {
  hiveColor,
  parseIntParam,
  parseRequiredInt,
  parseColorFilter,
  validateVote,
  validateVoterToken,
  type HiveInput,
} from "./validation.ts";

const MAX_SIZE_FILTERS = 6;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/** Creates tables, pragmas and migration-safe indexes. */
export function initDb(db: Database): void {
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

/** Strictly increasing ISO timestamps make createdAt ordering deterministic. */
export function createTimestampSource(db: Database): () => string {
  let lastCreatedMs = 0;
  const maxCreated = db
    .query("SELECT MAX(created_at) AS max FROM hives")
    .get() as { max: string | null };
  if (maxCreated.max) {
    const parsed = Date.parse(maxCreated.max);
    if (Number.isFinite(parsed)) lastCreatedMs = parsed;
  }
  return (): string => {
    lastCreatedMs = Math.max(Date.now(), lastCreatedMs + 1);
    return new Date(lastCreatedMs).toISOString();
  };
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

function escapeLike(s: string): string {
  return s.replace(/[\\_%]/g, (ch) => "\\" + ch);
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
    where.push("color = ?");
    sqlParams.push(parseColorFilter(colorRaw));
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

export function listHives(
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

export function insertHive(
  db: Database,
  input: HiveInput,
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

export async function castVote(
  db: Database,
  id: string,
  body: Record<string, unknown>,
  ip: string,
): Promise<{ likes: number; dislikes: number; yourVote: number }> {
  const token = validateVoterToken(body.token);
  const vote = validateVote(body.vote);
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

export function deleteHive(
  db: Database,
  id: string,
  req: Request,
): { ok: true } {
  verifyAdminToken(req);
  const info = db.query("DELETE FROM hives WHERE id = ?").run(id);
  if (info.changes === 0) throw new HttpError(404, "Hive not found");
  return { ok: true };
}
