import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { HttpError, type AppOptions, type RequestServer } from "./types.ts";

export const DEFAULT_RATE_LIMIT_MAX = 30;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_GET_RATE_LIMIT_MAX = 120;
export const DEFAULT_DELETE_RATE_LIMIT_MAX = 5;
export const DEFAULT_PUBLISH_QUOTA_PER_DAY = 50;
export const DEFAULT_MAX_RATE_BUCKETS = 10_000;
export const MIN_ADMIN_TOKEN_LENGTH = 32;

const SWEEP_INTERVAL_MS = 60_000;
export const ALLOWED_CORS_METHODS = new Set(["GET", "POST", "OPTIONS"]);
export const ALLOWED_CORS_HEADERS = new Set(["content-type", "x-voter-token"]);

interface RateBucket {
  tokens: number;
  updatedAt: number;
}

export interface CorsConfig {
  allowedOrigins: ReadonlySet<string>;
  /** Wildcard is honoured only outside production. */
  wildcard: boolean;
  prod: boolean;
}

const isProduction = (): boolean =>
  process.env.NODE_ENV === "production" || process.env.BUN_ENV === "production";

export function envInt(name: string, fallback: number, min: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= min ? n : fallback;
}

export function envPositiveInt(name: string, fallback: number): number {
  return envInt(name, fallback, 1);
}

export function resolveCors(options: AppOptions): CorsConfig {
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

export function corsHeaders(
  req: Request,
  cors: CorsConfig,
): Record<string, string> {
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

export function securityHeaders(): Record<string, string> {
  return {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "cache-control": "no-store",
    "cross-origin-resource-policy": "same-origin",
    "permissions-policy": "geolocation=(), microphone=(), camera=()",
  };
}

export function json(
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
export function clientIp(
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
export function createRateLimiter(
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
export function createDailyQuota(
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

export async function voterHash(token: string, ip: string): Promise<string> {
  // Length-prefix avoids delimiter collisions between token and ip.
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token.length + ":" + token + "|" + ip),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Timing-safe admin token comparison; hashed to equal-length digests. */
export function verifyAdminToken(req: Request): void {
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
}

export const isLoopback = (host: string): boolean =>
  host === "127.0.0.1" || host === "::1" || host === "localhost";

const PUBLIC_BIND_ERROR =
  "ALLOWED_ORIGIN must be set when binding to a public interface";
const WEAK_ADMIN_ERROR =
  "ADMIN_TOKEN must be at least " + MIN_ADMIN_TOKEN_LENGTH + " characters";

/** Fail-closed startup guards for public binds and weak admin tokens. */
export function assertStartupConfig(host: string): void {
  const cors = resolveCors({});
  if (!isLoopback(host) && !cors.wildcard && cors.allowedOrigins.size === 0)
    throw new Error(PUBLIC_BIND_ERROR);
  const adminToken = process.env.ADMIN_TOKEN;
  if (adminToken && adminToken.length < MIN_ADMIN_TOKEN_LENGTH)
    throw new Error(WEAK_ADMIN_ERROR);
}
