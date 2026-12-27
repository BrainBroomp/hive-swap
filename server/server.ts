import { Database } from "bun:sqlite";
import {
  assertStartupConfig,
  clientIp,
  corsHeaders,
  ALLOWED_CORS_HEADERS,
  ALLOWED_CORS_METHODS,
  json,
  securityHeaders,
  createDailyQuota,
  createRateLimiter,
  DEFAULT_DELETE_RATE_LIMIT_MAX,
  DEFAULT_GET_RATE_LIMIT_MAX,
  DEFAULT_PUBLISH_QUOTA_PER_DAY,
  DEFAULT_RATE_LIMIT_MAX,
  DEFAULT_RATE_LIMIT_WINDOW_MS,
  envInt,
  envPositiveInt,
  resolveCors,
  voterHash,
} from "./security.ts";
import {
  castVote,
  createTimestampSource,
  deleteHive,
  initDb,
  insertHive,
  listHives,
} from "./store.ts";
import {
  HttpError,
  type App,
  type AppOptions,
  type RequestServer,
} from "./types.ts";
import {
  DEFAULT_BODY_TIMEOUT_MS,
  DEFAULT_MAX_BODY_BYTES,
  safeDecode,
  validateHiveInput,
  validateVoterToken,
} from "./validation.ts";

/**
 * HiveSwap public/suggested hives reference API (Bun + SQLite).
 * Composition root: wiring, routing, error mapping and Bun.serve entry.
 * Storage lives in store.ts, abuse/CORS guards in security.ts, input guards
 * in validation.ts, and shared contracts in types.ts.
 */

export { hiveColor } from "./validation.ts";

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

export type {
  App,
  AppOptions,
  CellData,
  HiveCell,
  HiveColor,
  PublicHive,
  RequestServer,
} from "./types.ts";

export function createApp(dbPath: string, options: AppOptions = {}): App {
  const db = new Database(dbPath);
  initDb(db);
  const nextCreatedAt = createTimestampSource(db);

  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const bodyTimeoutMs = options.bodyTimeoutMs ?? DEFAULT_BODY_TIMEOUT_MS;
  const windowMs = options.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
  const defaultMax = options.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX;
  const maxBuckets = options.maxRateBuckets;
  const trustedProxyHops =
    options.trustedProxyHops ?? envInt("TRUSTED_PROXY_HOPS", 0, 0);
  const maxHives = options.maxHives ?? envPositiveInt("MAX_HIVES", 100_000);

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
          await castVote(db, safeDecode(voteMatch[1]), body, ip),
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
          deleteHive(db, safeDecode(hiveMatch[1]), req),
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

if (import.meta.main) {
  const host = process.env.HOST ?? "127.0.0.1";
  const dbPath = process.env.DB_PATH ?? "./hives.db";
  assertStartupConfig(host);
  const app = createApp(dbPath);
  Bun.serve({
    port: Number(process.env.PORT ?? 8787),
    hostname: host,
    idleTimeout: 15,
    maxRequestBodySize: DEFAULT_MAX_BODY_BYTES,
    fetch: app.fetch.bind(app),
  });
  const url = `http://${host}:${process.env.PORT ?? 8787}`;
  console.log(`HiveSwap public hives API listening on ${url} (db: ${dbPath})`);
}
