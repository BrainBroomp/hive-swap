# Public Hives API (client contract)

HiveSwap can browse, publish and vote on suggested hive builds. The client ships
with a **localStorage adapter** so the feature works offline with no server;
pointing the app at a compatible HTTP server flips to the HTTP adapter with no
UI changes.

## Data model

```ts
interface CellData {
  bee: string;          // Bee id from src/data/bees.ts
  gifted: boolean;
  mutation: string | null; // Mutation group id or null
}
// A hive cell is CellData | null (null = empty slot, same as hive.ts Cell).
// cells and targetCells always have length === size.

interface HiveStats {
  giftedCount: number;
  mutationGroups: string[];        // distinct non-null groups, sorted
  beeCounts: Record<string, number>;
  redCount: number;                // bee.color === 'Red'
  blueCount: number;               // bee.color === 'Blue'
  colorlessCount: number;          // bee.color === 'None' or unknown
}

interface PublicHive {
  id: string;
  name: string;
  note?: string;
  author?: string;
  size: number;                    // one of 25, 30, 35, 40, 45, 50
  cells: (CellData | null)[];
  targetCells?: (CellData | null)[] | null;
  createdAt: string;               // ISO 8601
  likes: number;
  dislikes: number;
  source: 'seed' | 'local' | 'remote';
  stats: HiveStats;                // derived from cells
}
```

**API-shape note:** the wire format uses `cells: CellData[]` with `null` for
empty slots (matching `hive.ts` `Cell = CellData | null` and `emptyCells()`),
rather than inventing filler bees. Arrays are always exactly `size` long.

## Endpoints

| Method | Path | Body / Query | Response |
| --- | --- | --- | --- |
| GET | `/health` | — | `{ ok: true }` |
| GET | `/hives` | `size=&color=&bee=&giftedOnly=1&mutation=&minLikes=&q=&sort=top\|new&limit=&offset=` | `{ hives: PublicHive[] }` |
| POST | `/hives` | `{ name, note?, author?, size, cells, targetCells? }` | `{ hive: PublicHive }` (server assigns `id`, `createdAt`, `likes = dislikes = 0`, `source: 'remote'`) |
| POST | `/hives/:id/vote` | `{ token, vote: 1 \| -1 \| 0 }` | `{ likes, dislikes, yourVote }` |
| DELETE | `/hives/:id` | header `X-Admin-Token` | `{ ok: true }` |

Errors return `{ error: string }` with HTTP 400 / 404 / 429.

### Filter semantics

- `size` may be repeated for multiple sizes (client sends one `size` per selected chip).
- `color`: dominant color among red/blue/colorless bees when the top count
  exceeds the runner-up by more than 20% (`second < top * 0.8`); otherwise
  `mixed` (same rule as `server/server.ts` `hiveColor`).
- `bee`: exact species id present in `cells` (the UI offers a contains-search select).
- `giftedOnly=1`: `stats.giftedCount > 0`.
- `mutation`: exact mutation group present in `stats.mutationGroups`.
- `minLikes`: `likes >= minLikes`.
- `q`: case-insensitive substring over name, note, author and bee ids.
- `sort`: `top` = net likes (`likes - dislikes`) desc, then `createdAt` desc;
  `new` = `createdAt` desc.

Votes are idempotent per voter token: `1` likes, `-1` dislikes, switching
moves the counts, `0` retracts. The client applies `applyHiveFilter` defensively
to HTTP responses as well.

## Local mode (default)

`getHiveApi()` returns a `LocalHiveApi` singleton when no API base URL is set:

- 12 deterministic **seed** hives derived from `buildDemo()` and repo combos
  (`source: 'seed'`, likes/dislikes hashed from the id). Seeds are read-only;
  votes adjust their counts locally.
- localStorage key `hiveswap.publicHives.v1` stores
  `{ published, votes, seededBase }` — only locally published hives' cells,
  the voter's per-hive votes, and the seed baseline counts.
- localStorage key `hiveswap.voterToken.v1` holds a persistent voter token
  (`crypto.randomUUID()` with fallback).
- Publishing creates a `local-*` hive with `likes = dislikes = 0`; voting
  recomputes counts from the baseline plus the current vote, so repeated or
  switched votes never drift.

## Enabling a remote server

Set the API base URL either at runtime before the app boots:

```html
<script>window.__HIVESWAP_API_URL__ = 'https://your-host';</script>
```

or at build time via `VITE_HIVESWAP_API_URL`. A non-empty base makes
`getHiveApi()` return `HttpHiveApi(base, voterToken)`, which sends the
voter token in the `POST /hives/:id/vote` body. The server implementation
lives in `server/` (owned by a separate lane) and is not bundled into the
static client.
