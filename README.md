# HiveSwap

**HiveSwap** is a free browser app for **Bee Swarm Simulator** that tells you the **minimum number of Slot-Swapper uses** needed to turn your current hive into the hive you want — and exactly which slots to swap. It is built for the Hive Combos update (December 25, 2026).

![HiveSwap planner with swap hints](docs/planner-en.jpg)

## What it can do

- **Minimum swap plan.** Pick a hive size from 25 to 50 slots, fill in your current hive and your target hive, and HiveSwap shows the smallest number of Slot-Swapper uses, the exact slot pairs to swap (A ↔ B), and a step-by-step player you can follow in game.
- **Visual swap hints.** Hover over or click any step of the plan: both slots light up on both hives — cyan **A** and rose **B** — with an arrow showing the exchange and matching A/B letters in the step list.
- **Target from anywhere.** Build the target hive by hand, copy your current hive and rearrange it, upload a screenshot, import a bee list, or stamp ready-made combos.
- **Screenshot import with searchable review.** Load a Hive View screenshot (or paste it from the clipboard): HiveSwap aligns a grid to the cells, recognizes the bees with confidence levels and suggestions (including empty slots), and lets you review and fix every cell before applying. In review you can filter slots by slot number or bee name in English or Russian (and by rarity, gifted status or mutation), step through slots with ‹ › or Alt+←/→, keep only uncertain cells, and search the 46-bee picker by name or rarity — press `/` to jump to its search and Enter to place the first match.
- **Color check: bee + box.** During review it compares the color of the bee itself and the color of its box (the rarity cell around the bee) separately, so a beequip covering a bee or a wrong pick is flagged instead of slipping through.
- **Natro Macro import and export.** Paste or open the bee list exported from Natro Macro's Hive Builder (JSON or plain text like `16 Vector`), preview the parsed bees, and apply them to either hive. In the other direction, export any hive in Natro Macro's own format (`{"type":"natro",...}`) — copy it or download it as a `.json` file — with an honest note that Natro stores only counts and a gifted flag, not slot positions or mutations.
- **Hive builder.** A palette of all 46 bees, brush / select / eraser tools, drag-and-drop, gifted ★ and mutation groups, undo, and a one-click **Gift all** button for each hive.
- **204 Hive Combos + combos from my bees.** Browse the full combo catalog with filters for size, gifted, mutations and “buildable from my bees”, see every shape and effect, and add any combo to the target with one click. Press **Combos from my bees** to see only the combos you can assemble from your current hive's bees — without adding or removing a single bee — and how many there are.
- **Honest about limits.** Slot-Swapper only swaps two bees and keeps their levels, stats, gifted status, mutations and beequips — so if the target hive needs a different bee set, HiveSwap says which bees are missing or extra instead of inventing an impossible plan.
- **English and Russian.** English by default (Russian if your browser prefers Russian); switch anytime with EN / RU.
- **Private and offline.** Everything runs in your browser: hives stay in local storage, screenshots are never uploaded, and the app also works as a single offline HTML file.

| Screenshot tips | Color check in review | Search in review |
| --- | --- | --- |
| ![Screenshot tips](docs/shot-guide-en.jpg) | ![Color check](docs/import-review-en.jpg) | ![Search in review](docs/import-search-en.jpg) |

| Combos from my bees | Natro Macro import | Natro Macro export |
| --- | --- | --- |
| ![Combos from my bees](docs/combos-my-bees-en.jpg) | ![Natro import](docs/natro-import-en.jpg) | ![Natro export](docs/natro-export-en.jpg) |

![Hive Combos catalog](docs/combos-en.jpg)

## Development

### Prerequisites

- **Nix devshell:** `nix develop` — `flake.nix` pins **Bun 1.5.0** and also provides Python 3 with Pillow for asset generators.
- **Or Bun 1.5.0** installed directly (`packageManager: bun@1.5.0` in `package.json`). Python 3 + Pillow is only needed for template regeneration.

### Commands

| Command | Purpose |
| --- | --- |
| `bun install` / `bun ci` | Install dependencies from `bun.lock` (`bun ci --frozen-lockfile` in CI) |
| `bun run dev` | Start the Vite 8 dev server |
| `bun run build` | Build the single-file offline `dist/index.html` (`vite-plugin-singlefile`) |
| `bun run preview` | Preview the built `dist/` |
| `bun test --coverage` | Run the Bun test suite with coverage (`bunfig.toml`; a 90% lines/functions threshold is configured there for cutover, currently commented out until per-file coverage reaches 90%). Alias: `bun run test` |
| `bun run lint` | `bun lint` with type-aware rules from `bunfig.toml` |
| `bun run check` | `svelte-check --tsconfig ./tsconfig.json` — Svelte typecheck |
| `bun run typecheck` | `bun check` — TypeScript check |
| `bun run format` / `bun run format:check` | `bun fmt .` / `bun fmt --check .` (or `bun fmt` directly) |

### Metrics comparison

`bun scripts/metrics.ts --compare metrics/baseline.json` measures the current tree and prints before/after deltas (bundle raw/gzip size, build time, coverage, solver p95/max, files over 500 LOC, recognizer templates) without overwriting the baseline. Add `--out <path>` to also save the current snapshot; running `bun scripts/metrics.ts` without `--compare` writes `metrics/baseline.json`.

### Template regeneration

`python3 scripts/gen_templates.py` regenerates `src/data/templates.json` (56 templates covering all 46 bees) and `src/data/templates.NOTICE.txt`. It requires Python 3 + Pillow — included in `nix develop`, or set up a venv: `python3 -m venv .venv && .venv/bin/pip install Pillow`, then run `.venv/bin/python scripts/gen_templates.py`. No new art is downloaded: 24 real 32×32 Hive View crops are kept verbatim and 32 templates are synthesized from face silhouettes on measured box colors.

## Architecture

- **`src/lib/`** — pure logic: `solver.ts` (bounded exact search with integer-interned keys and heuristic fallback), `combos.ts`, `natro.ts`, `hive.ts`, `hivesReducer.ts` (whole-state undo/redo covering both hives, hive size and demo loads), `storage.ts` (versioned `hiveswap:v1` payload), `recognizeCore.ts` (pure RGBA recognizer: 46-bee / 56-template matching, empty-cell detection) with the browser adapter `recognize.ts`.
- **`*.svelte.ts`** — Svelte 5 rune stores (`hives.svelte.ts`, `i18n.svelte.ts`, `toasts.svelte.ts`); **`src/components/*.svelte`** — Svelte UI components alongside the React components during migration.
- **`src/data/`** — `bees.ts` (46 bees), `combos.json` (204 combos), `templates.json` (56 templates) + `templates.NOTICE.txt` provenance/attribution.
- **Build & deploy** — Vite 8 + `vite-plugin-singlefile` produce one offline `dist/index.html`; `.github/workflows/deploy.yml` runs lint, check, tests and build, then publishes `dist/` to GitHub Pages.
- **Storage & privacy** — versioned `localStorage` key `hiveswap:v1`; no backend and no uploads, so hives and screenshots stay in your browser.

## Credits

Bee data from **BSS Tools**; bee face silhouettes from **HiveUtils**; game art **© Onett Studio / Roblox**. Full template provenance and attribution: [`src/data/templates.NOTICE.txt`](src/data/templates.NOTICE.txt).

---

## Русский

**HiveSwap** — бесплатное браузерное приложение для **Bee Swarm Simulator**, которое показывает, **сколько использований Slot-Swapper нужно**, чтобы превратить ваш текущий хайв в желаемый, и **какие именно слоты поменять местами**. Сделано под обновление Hive Combos (25 декабря 2026).

![Планировщик HiveSwap](docs/planner-ru.jpg)

### Что оно умеет

- **Минимальный план свапов.** Выберите размер хайва от 25 до 50 слотов, задайте текущий и целевой хайв — HiveSwap покажет минимальное число использований Slot-Swapper, точные пары слотов для обмена (A ↔ B) и пошаговый проигрыватель, по которому удобно повторять свапы в игре.
- **Визуальные подсказки свапов.** Наведите курсор или кликните по шагу плана — нужные слоты подсветятся на обоих хайвах (голубой **A** и розовый **B**), появится стрелка обмена, а в списке шагов — буквы A/B.
- **Цель любым способом.** Соберите целевой хайв вручную, скопируйте текущий и переставьте пчёл, загрузите скриншот, импортируйте список пчёл или добавьте готовые комбо.
- **Импорт по скриншоту с удобной проверкой и поиском.** Загрузите скриншот из Hive View (или вставьте из буфера): HiveSwap подгонит сетку к сотам, распознает пчёл с уровнем уверенности и подсказками (включая пустые слоты), а вы проверите и поправите каждую ячейку перед применением. При проверке список слотов фильтруется по номеру или названию пчёлки (по-английски и по-русски), редкости, подарочности и мутации; слоты листаются кнопками ‹ › или Alt+←/→, фильтр «Спорные» оставляет только несогласованные ячейки, а в палитре из 46 пчёл есть поиск по названию и редкости — клавиша `/` переводит курсор в поиск, Enter ставит первую найденную пчёлку.
- **Проверка цвета: пчела + бокс.** При проверке отдельно сравниваются цвет самой пчелы и цвет её бокса (соты редкости), поэтому биквип, закрывший пчелу, или ошибочно выбранная пчела сразу заметны.
- **Импорт и экспорт Natro Macro.** Вставьте или откройте список пчёл из Hive Builder в Natro Macro (JSON или простой текст вроде `16 Vector`), посмотрите предпросмотр и примените его к любому хайву. В обратную сторону: выгрузите любой хайв в родном формате Natro Macro (`{"type":"natro",...}`), скопируйте JSON или скачайте его файлом `.json` — с честным примечанием, что Natro хранит только количество и подарочность, без позиций слотов и мутаций.
- **Конструктор хайва.** Палитра из всех 46 пчёл, кисть / выбор / ластик, перетаскивание, подарочность ★ и группы мутаций, отмена действий и кнопка **«Одарить всех»** для каждого хайва.
- **204 Hive Combo + «Комбо из моих пчёл».** Полный каталог комбо с фильтрами по размеру, подарочности, мутациям и доступности из ваших пчёл; у каждого комбо видны фигура и эффект, а добавить его в цель можно одним нажатием. Кнопка **«Комбо из моих пчёл»** показывает только те комбо, которые можно собрать из пчёл текущего хайва — ничего не добавляя и не убирая, — и сразу пишет, сколько их.
- **Честно об ограничениях.** Slot-Swapper лишь меняет двух пчёл местами, сохраняя уровень, статы, подарочность, мутации и биквипы, — поэтому если для цели нужен другой набор пчёл, HiveSwap покажет, кого не хватает и кто лишний, вместо невозможного плана.
- **Английский и русский.** Основной язык — английский (русский включается сам, если браузер русскоязычный); переключение EN / RU в любой момент.
- **Приватно и офлайн.** Всё работает прямо в браузере: хайвы хранятся только в локальном хранилище, скриншоты никуда не загружаются, а приложение можно держать одним офлайн-HTML-файлом.

### Разработка

Нужен **Bun 1.5.0**: либо `nix develop` из `flake.nix` (Bun 1.5.0 + Python 3 с Pillow), либо локальная установка Bun 1.5.0. Основные команды: `bun install` / `bun ci` (зависимости), `bun run dev` (Vite 8), `bun run build` (один офлайн-файл `dist/index.html`), `bun test --coverage` (покрытие и порог 90% в `bunfig.toml`), `bun run lint`, `bun run check` (проверка Svelte), `bun run typecheck`, `bun run format`. Сравнение метрик с базой: `bun scripts/metrics.ts --compare metrics/baseline.json`. Генерация шаблонов: `python3 scripts/gen_templates.py` (нужны Python 3 + Pillow из devshell или venv).

Код: чистая логика в `src/lib/` (solver, combos, natro, hive, hivesReducer с единым undo/redo, storage `hiveswap:v1`, recognizeCore), рунные сторы `*.svelte.ts`, компоненты `src/components/*.svelte`, данные в `src/data/` (46 пчёл, 204 комбо, 56 шаблонов и `templates.NOTICE.txt`). Сборка публикуется на GitHub Pages через `.github/workflows/deploy.yml`; данные хранятся только в `localStorage`, скриншоты никуда не отправляются.

**Благодарности:** данные о пчёлах — BSS Tools, силуэты лиц — HiveUtils, арт игры © Onett Studio / Roblox; происхождение шаблонов — в `src/data/templates.NOTICE.txt`.
