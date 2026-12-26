# HiveSwap public hives API (reference backend)

Single-file [Bun](https://bun.sh) + `bun:sqlite` server for publishing and voting on
public / suggested hives. No external services, no accounts, one `.db` file.

## Run locally

```bash
# With the repo dev shell (Bun 1.5.0)
nix develop --command bun run server/server.ts
# or plain bun
bun run server/server.ts
# or
bun run server
```

Default listen address: `http://0.0.0.0:8787`, DB at `./hives.db`.
Run tests with `nix develop --command bun test server/server.test.ts`.

## Environment variables

| Var              | Default      | Meaning                                                                                                             |
| ---------------- | ------------ | ------------------------------------------------------------------------------------------------------------------- |
| `PORT`           | `8787`       | Listen port                                                                                                         |
| `HOST`           | `0.0.0.0`    | Listen hostname                                                                                                     |
| `DB_PATH`        | `./hives.db` | SQLite file path (created automatically; `WAL` mode, `foreign_keys = ON`)                                           |
| `ADMIN_TOKEN`    | unset        | Secret required in `X-Admin-Token` for `DELETE /hives/:id`. **Unset = deletion disabled (403).**                    |
| `ALLOWED_ORIGIN` | `*`          | Value of `Access-Control-Allow-Origin`. Set to your GH Pages origin in production, e.g. `https://<user>.github.io`. |

## API contract

All responses are JSON (`{error: string}` on errors), with CORS headers
`Access-Control-Allow-Origin`, `Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS`,
`Access-Control-Allow-Headers: Content-Type, X-Admin-Token`. `OPTIONS` preflight returns `204`.

| Method & path          | Body / params                                       | Response                      |
| ---------------------- | --------------------------------------------------- | ----------------------------- |
| `GET /health`          | —                                                   | `{ok: true}`                  |
| `GET /hives`           | query filters below                                 | `{hives: PublicHive[]}`       |
| `POST /hives`          | `{name, note?, author?, size, cells, targetCells?}` | `{hive: PublicHive}` (200)    |
| `POST /hives/:id/vote` | `{token, vote: 1 \| -1 \| 0}`                       | `{likes, dislikes, yourVote}` |
| `DELETE /hives/:id`    | header `X-Admin-Token`                              | `{ok: true}`                  |

`PublicHive`: `{id, name, note, author, size, cells, targetCells, createdAt, likes, dislikes}`.
`id` is a UUID, `createdAt` an ISO-8601 UTC timestamp, `likes`/`dislikes` start at `0`.
`cells` and `targetCells` are `(CellData | null)[]` where `null` is an empty hive slot and
`CellData` is `{bee: string, gifted: boolean, mutation: string | null}`. Arrays always have
length `=== size`; `targetCells` itself is `null` when omitted. `createdAt` is strictly
increasing per server instance so `sort=new` is deterministic even for same-millisecond publishes.

### Validation (`POST /hives`)

- `name`: required string, trimmed, 1..80 chars; `note`: ≤1000 chars (default `""`);
  `author`: ≤40 chars (default `""`).
- `size`: one of `25, 30, 35, 40, 45, 50`.
- `cells`: array of exactly `size` slots; `targetCells` (when present and non-null) uses the
  same validation. Each slot is either `null` (empty hive slot, preserved verbatim in responses)
  or a cell object: `bee` must be a known bee id from `src/data/bees.ts` (≤40 chars),
  `gifted` defaults to `false` and is coerced with `Boolean()`, `mutation` is `null` or a
  string ≤40 chars (blank string normalizes to `null`). Any other entry (number, `{}`,
  `{bee: 123}`, unknown bee id, …) is rejected with `400`.
- Request body cap: **256 KB** (`413` when `Content-Length` or streamed bytes exceed it).
- Errors: `400` validation / `404` unknown hive or route / `405` wrong method /
  `413` body too large / `429` rate limit / `403` admin auth.

### Filters (`GET /hives`)

All filters are combinable; `bee`, `giftedOnly`, `mutation` and `color` apply to `cells`
(the current hive), not `targetCells`.

- `size=<int>` — exact hive size (may be repeated, e.g. `size=25&size=30`, to match any of several sizes).
- `bee=<id>` — any cell with `cell.bee == id`.
- `giftedOnly=1` (or `true`) — at least one gifted cell.
- `mutation=<name>` — any cell with `cell.mutation == name`.
- `minLikes=<int>` — `likes >= minLikes`.
- `q=<text>` — case-insensitive substring match on `name`, `note`, `author`, or any non-null
  cell's `bee` id (SQL `LIKE` prefilter over `name`/`note`/`author`/`cells_json` with
  `%`/`_`/`\` escaped, followed by exact JS matching so mutation text never causes false hits).
- `color=<red|blue|colorless|mixed>` — aliases `white`, `none` map to `colorless`.
- `sort=top|new` (default `top`): `top` = `(likes - dislikes)` desc, then `createdAt` desc;
  `new` = `createdAt` desc.
- `limit` default `50`, max `200` (clamped); `offset` default `0`.

**Color rule** (canonical, matches the client's `matchesColor`): bee colors come from `BEE_BY_ID`
in `src/data/bees.ts` (`Red`, `Blue`, `None` or unknown → `red`, `blue`, `colorless`); empty
slots are ignored. Let `tolerance = max(2, floor(size * 0.15))`.

- `colorless` if `red == 0 && blue == 0`;
- `mixed` if `red + blue > 0 && |red - blue| <= tolerance`;
- `red` if `red > blue`, else `blue`.

Examples for `size=25` (tolerance `3`): 14 red / 11 blue → `mixed`; 14 red / 10 blue / 1
colorless → `red`; 5 red / 4 blue / 16 colorless → `mixed`; all `Basic` or all empty → `colorless`.

### Voting

`POST /hives/:id/vote` with `{token, vote}` where `vote` is `1` (like), `-1` (dislike), or `0`
(retract). `token` is a client-generated random string (1..256 chars). Voter identity is
`sha256(token + '|' + clientIp)` hex, where `clientIp` is the first `X-Forwarded-For` entry
or `'local'`. The update runs in an immediate SQLite transaction: repeating the same vote is
idempotent, switching `1 ↔ -1` moves both counts, and `0` deletes the vote row. Unknown hive → `404`.

### Deletion

`DELETE /hives/:id` requires `X-Admin-Token` equal to `ADMIN_TOKEN`. If `ADMIN_TOKEN` is unset,
deletion is always `403`. Deleting a hive cascades to its votes (`ON DELETE CASCADE`).

## Security and anonymity model

- No accounts, emails, passwords, or cookies. The browser keeps a random `token` in
  `localStorage`; the server never sees the raw token persisted — only its SHA-256 hash
  combined with the client IP.
- This is **soft** abuse dampening, not strong identity: clearing localStorage or changing IP
  yields a new voter. Do not expose `ADMIN_TOKEN` to the browser; only use it from the VPS.
- Behind a reverse proxy, make sure the proxy sets `X-Forwarded-For` (and does not blindly
  trust client-supplied values from the public internet), otherwise per-IP rate limits and
  vote separation can be bypassed.
- Rate limit: in-memory per-IP token bucket, **30 POSTs per minute per IP** (covers both
  `POST /hives` and `POST /hives/:id/vote`), refilling continuously at 0.5 tokens/s,
  bucket capacity 30. Exceeding it returns `429 {error: ...}`. Buckets reset on process restart.
- Set `ALLOWED_ORIGIN` to the exact frontend origin in production (default `*` is convenient
  for local development).

## Deploy on a rented VPS

1. Install Bun (e.g. `curl -fsSL https://bun.sh/install | bash`) and copy `server/server.ts`
   plus `src/data/bees.ts` (the server imports the bee list from there) to `/opt/hiveswap/`.
2. Create a dedicated user and data dir:

   ```bash
   sudo useradd --system --home-dir /var/lib/hiveswap --create-home hiveswap
   sudo mkdir -p /var/lib/hiveswap && sudo chown hiveswap:hiveswap /var/lib/hiveswap
   ```

3. `/etc/systemd/system/hiveswap-api.service`:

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
   Environment=ADMIN_TOKEN=replace-with-a-long-random-secret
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

4. Reverse proxy (Caddy example; Nginx equivalent works too) — terminate TLS, forward to
   `127.0.0.1:8787`, and set `X-Forwarded-For` so rate limits and voter hashes use the real IP:

   ```caddyfile
   api.example.com {
     reverse_proxy 127.0.0.1:8787
   }
   ```

   Caddy sets `X-Forwarded-For` automatically. With Nginx use
   `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`.
   Keep `HOST=127.0.0.1` so the API is only reachable through the TLS proxy.

5. Backups: copy `/var/lib/hiveswap/hives.db` (and `-wal`/`-shm` if the server is running,
   or stop the service first / use `sqlite3 .backup`). A simple cron:

   ```bash
   systemctl stop hiveswap-api
   cp /var/lib/hiveswap/hives.db /var/backups/hiveswap-$(date +%F).db
   systemctl start hiveswap-api
   ```

## Enable in the client

The frontend build reads `__HIVESWAP_API_URL__` (Vite `define`). Set it at build time to the
deployed API origin (no trailing slash), e.g.:

```bash
VITE_HIVESWAP_API_URL=https://api.example.com bun run build
```

or add a `define` entry in `vite.config.ts` for `__HIVESWAP_API_URL__` pointing at that env var.
When unset/empty, the client stays in local-only mode. See `docs/public-hives-api.md` for the
client-side integration contract.
