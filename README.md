[English](README.md) · [Русский](README.ru.md)

# HiveSwap

**HiveSwap** is a free, offline-first browser app for **Bee Swarm Simulator** built for the **Hive Combos** update (December 25, 2026). It tells you the **minimum number of Slot-Swapper uses** needed to turn your current hive into your target hive — and exactly which slots to swap. The **M2 Dark Studio** interface keeps both hives, active combo outlines and the swap plan on one screen.

![HiveSwap planner with the demo hive and swap plan](docs/screenshots/en/planner.jpg)

## What it can do

- **Exact-flag swap solver.** Pick a hive size from 25 to 50 slots, fill in your current hive and your target hive, and HiveSwap computes the minimum number of Slot-Swapper uses with an exact branch-and-bound maximum-cycle-packing search. When the exact search completes, the result is marked **Minimum · exact target**; if the time/state budget is hit, you still get a valid plan clearly labelled **Valid plan · may not be minimal**. If the two hives have different bee sets, HiveSwap reports the missing and extra bees instead of inventing an impossible plan.
- **Visual swap hints and step player.** Hover over or click any step of the plan: both slots light up on both hives — cyan **A** and rose **B** — with an arrow showing the exchange and matching A/B letters in the step list. Step through the swaps or press Play to replay them in order.
- **Combo board outlines.** Active Hive Combos are outlined directly on both hive boards in their combo colors, so you can see which shapes light up now and which ones the target will activate.
- **204 Hive Combos with honest step plans.** Browse the full catalog with filters for size, gifted, mutations and availability from your bees. Every card shows its shape, effect and a **buildable** label that distinguishes combos ready right now, combos reachable by gifting or mutating bees you already own (with a step-by-step plan: gift with a Star Treat, apply a mutation, obtain a missing bee), and combos that need new bees. **Combos from my bees** shows only what you can assemble without adding or removing a single bee.
- **Screenshot import with review.** Load a full Hive View screenshot (or paste it from the clipboard): HiveSwap aligns a grid to the cells, recognizes the bees with confidence levels and suggestions (including empty slots), and lets you review and fix every cell before applying. During review you can filter slots by number or bee name in English or Russian, by rarity, gifted status or mutation; step through slots with ‹ › or Alt+←/→; keep only uncertain cells; and search the 46-bee picker by name or rarity (`/` jumps to search, Enter places the first match). The bee's own color and its rarity box are checked separately so beequips or wrong picks are flagged.
- **Natro Macro import and export.** Paste or open the bee list exported from Natro Macro's Hive Builder (JSON or plain text like `16 Vector`), preview the parsed bees, and apply them to either hive. Export any hive in Natro Macro's own format (`{"type":"natro",...}`) — copy it or download it as a `.json` file — with an honest note that Natro stores only counts and a gifted flag, not slot positions or mutations.
- **Hive builder.** A palette of all 46 bees, brush / select / eraser tools, drag-and-drop, gifted ★ and mutation groups, whole-state undo/redo, and a one-click **Gift all** button for each hive.
- **Explore suggested hives.** Browse community hive builds with filters for size, color, bee, gifted status, mutation, likes and search. Works out of the box in **local mode** with built-in seed cards and browser-local publishing/votes; an optional HTTP API server (`bun run server`) can be enabled for shared remote data.
- **English and Russian.** Full EN/RU interface, switchable anytime with the EN / RU buttons in the header.
- **Private and offline by default.** Everything runs in your browser: hives stay in local storage, screenshots are never uploaded, and the app is built as a single offline HTML file. If you opt into the remote Explore API (`bun run server`), Explore hive cards and votes are shared with that server; your own hives and screenshots still stay local.

| Swap plan (demo loaded)                       | Combos catalog                                    | Explore suggested hives                     |
| --------------------------------------------- | ------------------------------------------------- | ------------------------------------------- |
| ![Swap plan](docs/screenshots/en/planner.jpg) | ![Combos catalog](docs/screenshots/en/combos.jpg) | ![Explore](docs/screenshots/en/explore.jpg) |

| Screenshot guide                                          | Recognition review                                           | Natro import                                   | Natro export                                          |
| --------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- | ----------------------------------------------------- |
| ![Screenshot guide](docs/screenshots/en/import-guide.jpg) | ![Recognition review](docs/screenshots/en/import-review.jpg) | ![Natro import](docs/screenshots/en/natro.jpg) | ![Natro export](docs/screenshots/en/natro-export.jpg) |

Russian UI screenshots of the planner, combos catalog and Explore are in [`docs/screenshots/ru/`](docs/screenshots/ru/); the README in Russian is [here](README.ru.md).

## Development

### Prerequisites

- **Bun 1.5.0** — install from [bun.sh](https://bun.sh) or the [oven-sh/bun v1.5.0 release](https://github.com/oven-sh/bun/releases/tag/bun-v1.5.0). The version is pinned with `packageManager: bun@1.5.0` in `package.json` (and `bun.lock`); CI uses `bun ci --frozen-lockfile`.
- **Python 3** is only needed for the asset and fixture generator scripts described below.

### Commands

| Command                                   | Purpose                                                                                                                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun install` / `bun ci`                  | Install dependencies from `bun.lock` (`bun ci --frozen-lockfile` in CI)                                                                                                            |
| `bun run dev`                             | Start the Vite 8 dev server                                                                                                                                                        |
| `bun run build`                           | Build the single-file offline `dist/index.html` (`vite-plugin-singlefile`)                                                                                                         |
| `bun run preview`                         | Preview the built `dist/`                                                                                                                                                          |
| `bun test --coverage`                     | Run the Bun test suite with coverage (`bunfig.toml`; active 90% per-file lines/functions threshold on `src/` and `server/`; CLI-only `scripts/**` excluded). Alias: `bun run test` |
| `bun run lint`                            | `bun lint --no-script` with type-aware rules from `bunfig.toml` (requires Bun 1.5.0+)                                                                                              |
| `bun run check`                           | `svelte-check --tsconfig ./tsconfig.json` — Svelte typecheck                                                                                                                       |
| `bun run typecheck`                       | Alias of `bun run check`: `bun check` is shadowed by the `check` script, so it runs `svelte-check` (not Bun's native checker)                                                      |
| `bun run format` / `bun run format:check` | `bun fmt .` / `bun fmt --check .` (or `bun fmt` directly); CI checks formatting of tooling config and READMEs                                                                      |
| `bun run server`                          | Optional HTTP API for shared Explore hives (local mode is the default)                                                                                                             |

### Metrics comparison

`bun scripts/metrics.ts --compare metrics/baseline.json` measures the current tree and prints before/after deltas (bundle raw/gzip size, build time, coverage, solver p95/max, files over 500 LOC, recognizer templates) without overwriting the baseline. Add `--out <path>` to also save the current snapshot; running `bun scripts/metrics.ts` without `--compare` writes `metrics/baseline.json`.

### Python generators

Use `python3` with **Pillow** (`pip install Pillow`, or in a venv: `python3 -m venv .venv && .venv/bin/pip install Pillow`) for the template and fixture generators:

| Command                                       | Purpose                                                                                                                                                                                                                                                                 |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `python3 scripts/gen_templates.py`            | Regenerates `src/data/templates.json` (56 templates covering all 46 bees) and `src/data/templates.NOTICE.txt`. No new art is downloaded: 24 real 32×32 Hive View crops are kept verbatim and 32 templates are synthesized from face silhouettes on measured box colors. |
| `python3 scripts/gen_recognize_fixtures.py`   | Generates recognition fixtures from the labeled corpus.                                                                                                                                                                                                                 |
| `python3 scripts/bench_recognize_fixtures.py` | Generates the benchmark fixture from `docs/import-review-en.jpg`.                                                                                                                                                                                                       |

`python3 scripts/extract_game_data.py` (game data extraction) is **stdlib-only** — no `pip install` needed.

## Architecture

- **`src/lib/`** — pure logic: `solver.ts` (bounded exact branch-and-bound maximum cycle packing with integer-interned keys, heuristic fallback and an explicit `exact` flag), `combos.ts` (204 shapes, availability and gift/mutation/obtain step plans), `natro.ts`, `hive.ts`, `hivesReducer.ts` (whole-state undo/redo covering both hives, hive size and demo loads), `storage.ts` (versioned `hiveswap:v1` payload), `publicHives.ts` (local seed/publish/vote adapter plus optional HTTP API), `recognizeCore.ts` (pure RGBA recognizer: 46-bee / 56-template matching, empty-cell detection) with the browser adapter `recognize.ts`.
- **`*.svelte.ts`** — Svelte 5 rune stores (`hives.svelte.ts`, `i18n.svelte.ts`, `toasts.svelte.ts`); **`src/components/*.svelte`** — Svelte UI components.
- **`src/data/`** — `bees.ts` (46 bees), `combos.json` (204 combos), `templates.json` (56 templates) + `templates.NOTICE.txt` provenance/attribution.
- **Research & validation docs** — [`docs/recognition-benchmark.md`](docs/recognition-benchmark.md) (before/after recognizer accuracy and timing), [`docs/corpus/`](docs/corpus/README.md) (real hive screenshot corpus, labels and failure analysis), [`docs/hive-optimizer-plan.md`](docs/hive-optimizer-plan.md) (plan for optimal hive layouts and replacement suggestions).
- **Build & deploy** — Vite 8 + `vite-plugin-singlefile` produce one offline `dist/index.html`; `.github/workflows/deploy.yml` runs lint, a scoped format check, check, tests, build and a 600 KB gzip bundle-size budget, then publishes `dist/` to GitHub Pages on pushes to `main`.
- **Storage & privacy** — versioned `localStorage` key `hiveswap:v1` (plus `hiveswap:lang` for UI language); no backend required and no uploads, so hives and screenshots stay in your browser.

## Credits

Bee data from **BSS Tools**; bee face silhouettes from **HiveUtils**; game art **© Onett Studio / Roblox**. Full template provenance and attribution: [`src/data/templates.NOTICE.txt`](src/data/templates.NOTICE.txt).
