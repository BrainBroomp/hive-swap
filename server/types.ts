import type { Database } from "bun:sqlite";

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

export interface HiveRow {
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

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Seconds to wait before retrying (emitted as Retry-After on 429). */
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}
