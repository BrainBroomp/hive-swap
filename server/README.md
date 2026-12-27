# HiveSwap public hives API (reference backend)

Modular [Bun](https://bun.sh) + `bun:sqlite` server (`server.ts` composition entry plus `store.ts`, `security.ts`, `validation.ts`, `types.ts`) for publishing and voting on
public / suggested hives. No external services, no accounts, one `.db` file.

> **Deployment note:** production Explore uses the hosted Supabase backend; this
> Bun server is the reference / self-host path. Keep it hardened when exposing it.

## Run locally

```bash
bun run server/server.ts
# or
bun run server
```

Default listen address: `http://127.0.0.1:8787`, DB at `./hives.db`.
Run tests with `bun test server/server.test.ts`.

## Environment variables

| Var                      | Default      | Meaning                                                                                                                  |
| ------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `PORT`                   | `8787`       | Listen port                                                                                                              |
| `HOST`                   | `127.0.0.1`  | Listen hostname; binding to a public interface requires `ALLOWED_ORIGIN`                                                 |
| `DB_PATH`                | `./hives.db` | SQLite file path (created automatically; `WAL`, `foreign_keys = ON`, `busy_timeout = 5000`)                              |
| `ADMIN_TOKEN`            | unset        | Secret (≥32 chars) required in `X-Admin-Token` for `DELETE /hives/:id`. **Unset or weak = deletion disabled (403).**     |
| `ALLOWED_ORIGIN`         | unset        | Comma-separated exact browser origins (e.g. `https://<user>.github.io`). **Unset in production = CORS fails closed.**    |
| `TRUSTED_PROXY_HOPS`     | `0`          | Number of rightmost `X-Forwarded-For` hops written by trusted proxies. `0` ignores XFF and uses `server.requestIP(req)`. |
| `NODE_ENV` / `BUN_ENV`   | unset        | `production` disables wildcard CORS and enforces `ADMIN_TOKEN` strength at startup                                       |
| `PUBLISH_RATE_LIMIT_MAX` | `30`         | Max `POST /hives` per minute per IP                                                                                      |
| `VOTE_RATE_LIMIT_MAX`    | `30`         | Max `POST /hives/:id/vote` per minute per IP                                                                             |
| `GET_RATE_LIMIT_MAX`     | `120`        | Max `GET /hives` per minute per IP                                                                                       |
| `DELETE_RATE_LIMIT_MAX`  | `5`          | Max `DELETE /hives/:id` per minute per IP                                                                                |
| `PUBLISH_QUOTA_PER_DAY`  | `50`         | Max hives published per IP per UTC day (in-memory; no IP is persisted)                                                   |
| `MAX_HIVES`              | `100000`     | Hard cap on total rows in `hives`                                                                                        |

All rate limits can also be set via `AppOptions` in `createApp(dbPath, options)`
(`rateLimitMax`, `rateLimitWindowMs`, `publishRateLimitMax`, `voteRateLimitMax`,
`getRateLimitMax`, `deleteRateLimitMax`, `publishQuotaPerDay`, `maxHives`,
`trustedProxyHops`, `allowedOrigin`, `maxBodyBytes`, `bodyTimeoutMs`, `maxRateBuckets`).

## API contract

All responses are JSON (`{error: string}` on errors — unchanged for client parsing),
with baseline security headers (`X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`,
`Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy`) and `Vary: Origin`.

CORS is **fail-closed in production**: no `Access-Control-Allow-Origin` header is
emitted unless the request `Origin` matches `ALLOWED_ORIGIN`. Wildcard `*` is
allowed only via explicit dev opt-in (`ALLOWED_ORIGIN=*` outside production) and
never carries credential headers. Allowed CORS methods are `GET, POST, OPTIONS`;
allowed headers are `Content-Type, X-Voter-Token`. `X-Admin-Token` is **never**
advertised in browser CORS. `OPTIONS` preflight validates Origin,
`Access-Control-Request-Method` and `Access-Control-Request-Headers`, returning
`204` when allowed and `403 {error: ...}` otherwise.

| Method & path          | Body / params                                       | Response                               |
| ---------------------- | --------------------------------------------------- | -------------------------------------- |
| `GET /health`          | —                                                   | `{ok: true}`                           |
| `GET /hives`           | query filters below; optional `X-Voter-Token`       | `{hives: (PublicHive & {yourVote})[]}` |
| `POST /hives`          | `{name, note?, author?, size, cells, targetCells?}` | `{hive: PublicHive}` (200)             |
| `POST /hives/:id/vote` | `{token, vote: 1 \| -1 \| 0}`                       | `{likes, dislikes, yourVote}`          |
| `DELETE /hives/:id`    | header `X-Admin-Token`                              | `{ok: true}`                           |

`PublicHive`: `{id, name, note, author, size, cells, targetCells, createdAt, likes, dislikes}`.
`GET /hives` additionally includes `yourVote: 0 | 1 | -1` on every hive: `0` when
no valid `X-Voter-Token` header is supplied, otherwise the caller's stored vote
computed from `sha256(token.length + ':' + token + '|' + clientIp)`. The header
must be a non-empty string of at most 256 characters (`400` otherwise).
`id` is a UUID, `createdAt` an ISO-8601 UTC timestamp, `likes`/`dislikes` start at `0`.
`cells` and `targetCells` are `(CellData | null)[]` where `null` is an empty hive slot and
`CellData` is `{bee: string, gifted: boolean, mutation: string | null}`. Arrays always have
length `=== size`; `targetCells` itself is `null` when omitted. `createdAt` is strictly
increasing per server instance (initialized from `MAX(created_at)` at startup) so
`sort=new` is deterministic even for same-millisecond publishes.

### Validation (`POST /hives`)

Server validation is the source of truth; client-side validators mirror these rules and messages.

- `name`: required string, trimmed, 1..80 chars; `note`: ≤1000 chars (default `""`);
  `author`: ≤40 chars (default `""`).
- `size`: one of `25, 30, 35, 40, 45, 50`.
- `cells`: array of exactly `size` slots; `targetCells` (when present and non-null) uses the
  same validation. Each slot is either `null` (empty hive slot, preserved verbatim in responses)
  or a cell object: `bee` must be a known bee id from `src/data/bees.ts` (≤40 chars,
  prototype-safe `lookupBee`), `gifted` defaults to `false` and must be a **strict boolean**
  (no `Boolean()` coercion — `"false"`, `1`, `[]` are rejected with `400`), `mutation` is `null`
  or a string ≤40 chars (blank string normalizes to `null`). Any other entry (number, `{}`,
  `{bee: 123}`, unknown bee id, …) is rejected with `400`.
- Request body cap: **256 KB** (`413` when `Content-Length` or streamed bytes exceed it) and
  **10 s** read deadline (`408` on slow/trickled bodies).
- Errors: `400` validation / malformed path encoding / invalid query params /
  `404` unknown hive or route / `405` wrong method /
  `408` body timeout / `413` body too large / `429` rate limit or quota / `403` admin auth /
  `500` unexpected internal error.

### Filters (`GET /hives`)

All filters are combinable in SQL; `bee`, `giftedOnly`, `mutation` and `color` apply to `cells`
(the current hive), not `targetCells`. `WHERE`, `ORDER BY`, `LIMIT` and `OFFSET` run in SQLite
(using `json_each` for cell predicates and a server-derived `color` column), so only the
requested page (≤200 rows) is deserialized.

- `size=<int>` — exact hive size (may be repeated, max 6 distinct values, e.g. `size=25&size=30`).
- `bee=<id>` — any cell with `cell.bee == id`.
- `giftedOnly=1` (or `true`) — at least one gifted cell.
- `mutation=<name>` — any cell with `cell.mutation == name`.
- `minLikes=<int>` — `likes >= minLikes`.
- `q=<text>` — case-insensitive substring match on `name`, `note`, `author`, or any non-null
  cell's `bee` id (SQL `LIKE` with `%`/`_`/`\` escaped, no JS post-filter needed).
- `color=<red|blue|colorless|mixed>` — aliases `white`, `none` map to `colorless`;
  prototype keys (`constructor`, `__proto__`, …) return `400 unknown color filter`.
- `sort=top|new` (default `top`): `top` = `(likes - dislikes)` desc, then `createdAt` desc,
  then `id` desc; `new` = `createdAt` desc, then `id` desc.
- `limit` default `50`, max `200` (clamped); `offset` default `0` (negative or non-integer → `400`).

**Color rule** (canonical, matches the client's `matchesColor`): bee colors come from
`lookupBee` in `src/data/bees.ts` (`Red`, `Blue`, `None` or unknown → `red`, `blue`, `colorless`);
empty slots are ignored. The server computes and stores `color` from `cells` on insert
(never trusting client `stats`), and backfills it on migration of older DBs. Let
`tolerance = max(2, floor(size * 0.15))`.

- `colorless` if `red == 0 && blue == 0`;
- `mixed` if `red + blue > 0 && |red - blue| <= tolerance`;
- `red` if `red > blue`, else `blue`.

Examples for `size=25` (tolerance `3`): 14 red / 11 blue → `mixed`; 14 red / 10 blue / 1
colorless → `red`; 5 red / 4 blue / 16 colorless → `mixed`; all `Basic` or all empty → `colorless`.

### Voting

`POST /hives/:id/vote` with `{token, vote}` where `vote` is `1` (like), `-1` (dislike), or `0`
(retract) and `token` is a client-generated random string (1..256 chars). Voter identity is
`sha256(token.length + ':' + token + '|' + clientIp)` hex (length-prefixed to avoid delimiter
collisions). The update runs in an immediate SQLite transaction: repeating the same vote is
idempotent, switching `1 ↔ -1` moves both counts, and `0` deletes the vote row. Unknown hive → `404`.

### Deletion

`DELETE /hives/:id` requires `X-Admin-Token` matching `ADMIN_TOKEN` (≥32 chars) using
SHA-256 + `timingSafeEqual`. If `ADMIN_TOKEN` is unset or weak, deletion is always `403`.
Deletion is rate-limited separately (default 5/min/IP) and cascades to votes (`ON DELETE CASCADE`).

## Security and anonymity model

- No accounts, emails, passwords, or cookies. The browser keeps a random `token` in
  `localStorage`; the server never sees the raw token persisted — only its SHA-256 hash
  combined with the client IP.
- This is **soft** abuse dampening, not strong identity: clearing localStorage or changing IP
  yields a new voter. Do not expose `ADMIN_TOKEN` to the browser; only use it from the VPS.
- **IP trust boundary:** `clientIp` always anchors to `server.requestIP(req)`. `X-Forwarded-For`
  is ignored unless `TRUSTED_PROXY_HOPS > 0`, in which case only the rightmost N entries
  (written by trusted proxies) are trusted and the client is `entries[length - N]`. Invalid
  entries or too few hops fail closed to the peer address. Configure the reverse proxy to
  **overwrite** XFF (see below), never append client-supplied values.
- **Rate limits** are separate in-memory per-IP token buckets (publish 30/min, vote 30/min,
  GET 120/min, DELETE 5/min; continuous refill, bounded bucket map with stale sweep + LRU cap).
  Every `429` includes `Retry-After` (seconds) and `{error: string}`. A bounded per-IP daily
  publish quota (50/day) and a catalog cap (`MAX_HIVES`) limit storage growth. Buckets reset on
  process restart.
- **CORS** fails closed in production: set `ALLOWED_ORIGIN` to the exact frontend origin.
  `*` is dev-only and never combined with credential headers; `X-Admin-Token` is excluded.
- **SQLite:** `PRAGMA busy_timeout = 5000`, `WAL`, `foreign_keys = ON`, and migration-safe
  `CREATE INDEX IF NOT EXISTS` indexes on `created_at`, `(likes - dislikes)`, `size`, `likes`,
  `color`. Every statement is parameterized.

## Deploy on a rented VPS

1. Install Bun (e.g. `curl -fsSL https://bun.sh/install | bash`) and copy the `server/` directory
   plus `src/data/bees.ts` (validation imports the bee list from there) to `/opt/hiveswap/`.
2. Create a dedicated user and data dir:

   ```bash
   sudo useradd --system --home-dir /var/lib/hiveswap --create-home hiveswap
   sudo mkdir -p /var/lib/hiveswap && sudo chown hiveswap:hiveswap /var/lib/hiveswap
   ```

3. Generate a strong admin token (`openssl rand -hex 32`) and put it only in the systemd unit
   (`Environment=`, file mode 600), never in the client bundle or repo.
4. `/etc/systemd/system/hiveswap-api.service`:

   ```ini
   [Unit]
   Description=HiveSwap public hives API
   After=network.target

   [Service]
   Type=simple
   User=hiveswap
   WorkingDirectory=/opt/hiveswap
   Environment=PORT=8787
   Environment=HOST=127.0.0.1
   Environment=DB_PATH=/var/lib/hiveswap/hives.db
   Environment=ALLOWED_ORIGIN=https://your-user.github.io
   Environment=TRUSTED_PROXY_HOPS=1
   Environment=NODE_ENV=production
   Environment=ADMIN_TOKEN=replace-with-64-hex-chars-from-openssl-rand-hex-32
   ExecStart=/home/hiveswap/.bun/bin/bun run server/server.ts
   Restart=always
   RestartSec=2
   NoNewPrivileges=true
   ProtectSystem=strict
   ReadWritePaths=/var/lib/hiveswap

   [Install]
   WantedBy=multi-user.target
   ```

   ```bash
   sudo systemctl daemon-reload && sudo systemctl enable --now hiveswap-api
   ```

5. Reverse proxy (Caddy example; Nginx equivalent works too) — terminate TLS, set HSTS and
   request/body/idle timeouts, forward to `127.0.0.1:8787`, and **overwrite** `X-Forwarded-For`
   with the real peer address so spoofed client headers cannot enter the trust chain:

   ```caddyfile
   api.example.com {
     reverse_proxy 127.0.0.1:8787 {
       header_up X-Forwarded-For {remote_host}
     }
     header {
       Strict-Transport-Security "max-age=31536000; includeSubDomains"
     }
   }
   ```

   With Nginx use `proxy_set_header X-Forwarded-For $remote_addr;` (**not**
   `$proxy_add_x_forwarded_for`, which appends to attacker-supplied values).
   Keep `HOST=127.0.0.1` so the API is only reachable through the TLS proxy.
   If you chain multiple trusted proxies, set `TRUSTED_PROXY_HOPS` to the number of
   rightmost XFF entries those proxies write.

6. Backups: stop the service or use `sqlite3 .backup` (never copy only `hives.db` while WAL
   is live). A simple cron:

   ```bash
   systemctl stop hiveswap-api
   cp /var/lib/hiveswap/hives.db /var/backups/hiveswap-$(date +%F).db
   systemctl start hiveswap-api
   ```

## Enable in the client

The frontend reads `window.__HIVESWAP_API_URL__` at runtime or
`import.meta.env.VITE_HIVESWAP_API_URL` at build time (Vite's built-in env handling;
`vite.config.ts` has no `define` entry). Set it at build time to the deployed API origin
(no trailing slash), e.g.:

```bash
VITE_HIVESWAP_API_URL=https://api.example.com bun run build
```

When unset/empty, the client stays in local-only mode. See `docs/public-hives-api.md` for the
client-side integration contract.
