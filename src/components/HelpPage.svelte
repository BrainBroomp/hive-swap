<script lang="ts">
  import type { MessageKey } from "../lib/i18n/messages";
  import { t, tr } from "../lib/i18n.svelte";

  interface Props {
    onGoPlanner: () => void;
    onGoCatalog: () => void;
  }

  let { onGoPlanner, onGoCatalog }: Props = $props();

  const btnBase =
    "inline-flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-bold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] [@media(pointer:coarse)]:min-h-11";
  const btnPrimary =
    btnBase + " border-gold bg-gold text-gold-ink hover:brightness-105";
  const btnGhost =
    btnBase + " border-line-2 bg-panel-2 text-text hover:border-line-strong";

  // The catalog entry for this key is stale until F35 migrates messages.ts;
  // override it locally so the help text matches recognize.ts's auto-applied hints.
  const helpOverrides: Partial<Record<MessageKey, string>> = $derived({
    "help.giftedDetection": tr(
      "Распознавание оценивает вероятность подарочности по золотой рамке и даёт подсказку группы мутации. На уверенных ячейках оно автоматически ставит ★ при вероятности ≥ 85% и проставляет подсказанную группу мутации при уверенности ≥ 75%. На шаге проверки всё равно просмотрите ячейки и исправьте подарочность или группу мутации, если распознавание ошиблось.",
      "Recognition estimates a gifted probability from the gold border and produces a mutation-group hint. On confident cells it auto-applies ★ when probability is ≥ 85% and sets the hinted mutation group when confidence is ≥ 75%. Still review every cell and correct gifted status or mutation group if the guess is wrong.",
    ),
  });
</script>

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-start justify-between gap-4">
    <div class="min-w-0 flex-1">
      <div class="eyebrow">{t("help.eyebrow")}</div>
      <h2 class="text-[26px] leading-tight font-semibold text-text">
        {t("help.title")}
      </h2>
      <p class="text-muted mt-2 max-w-[800px] text-sm leading-[1.55]">
        {tr(
          "Приложение сравнивает текущий и целевой хайвы, проверяет совпадение наборов пчёл и считает минимальное число обменов двух слотов. Оно также показывает активные Hive Combo до и после свапов.",
          "The app compares the current and target hives, checks that both contain the same bee set, and computes the minimum number of two-slot swaps. It also shows active Hive Combos before and after the swaps.",
        )}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button type="button" class={btnPrimary} onclick={onGoPlanner}
        >{tr("К планировщику", "Open planner")}</button
      >
      <button type="button" class={btnGhost} onclick={onGoCatalog}
        >{t("tab.combos")}</button
      >
    </div>
  </div>

  <div
    class="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(360px,1fr))]"
  >
    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-whatSlotSwapper">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M7 7h11l-3-3M17 17H6l3 3" />
        </svg>
      </div>
      <h3 id="help-whatSlotSwapper" class="text-[15px] font-semibold text-text">{t("help.whatSlotSwapper")}</h3>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {tr(
          "Slot-Swapper появился в обновлении 25 декабря 2026 вместе с Hive Combo. Он меняет местами двух пчёл в хайве. Уровень, статы, подарочность, мутации и биквипы сохраняются — свапами нельзя превратить одну пчёлку в другую.",
          "Slot-Swapper arrived in the December 25, 2026 update together with Hive Combo. It swaps two bees in the hive. Level, stats, gifted status, mutations and beequips are preserved — swaps cannot turn one bee into another.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {tr(
          "Если наборы пчёл, подарочность или мутации не совпадают, HiveSwap перечисляет недостающих и лишних пчёл и не строит невозможный план.",
          "If bee sets, gifted status or mutations differ, HiveSwap lists the missing and extra bees instead of building an impossible plan.",
        )}
      </p>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-whyMinimal">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 19h14M7 16V9m5 7V5m5 11v-5" />
        </svg>
      </div>
      <h3 id="help-whyMinimal" class="text-[15px] font-semibold text-text">{t("help.whyMinimal")}</h3>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {tr(
          "Каждая перемешанная ячейка — ребро «сейчас пчела A → должна быть B». При равных наборах пчёл рёбра замыкаются в циклы. Цикл из L ячеек чинится за L − 1 обменов.",
          "Picture every mismatched cell as an arrow “currently bee A → should be B”. With equal bee sets the arrows close into cycles. A cycle of L cells takes L − 1 swaps.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {tr(
          "HiveSwap ищет разбиение на максимальное число циклов, различая одинаковых пчёл-дублей. Один свап увеличивает число циклов максимум на 1, поэтому меньше E − C свапов невозможно.",
          "HiveSwap finds a decomposition with the maximum number of cycles, handling identical duplicate bees. One swap increases the cycle count by at most 1, so fewer than E − C swaps is impossible.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {t("help.exactAndMotion")}
      </p>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-comboRules">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M12 2 20 6.5v11L12 22 4 17.5v-11L12 2Z" />
        </svg>
      </div>
      <h3 id="help-comboRules" class="text-[15px] font-semibold text-text">{t("help.comboRules")}</h3>
      <ul
        class="flex list-disc flex-col gap-[5px] pl-[18px] text-[13.5px] leading-[1.55] text-muted marker:text-danger"
      >
        <li>
          {tr(
            "204 комбо; фигура занимает от 3 до 6 пчёл.",
            "204 combos; a shape uses 3 to 6 bees.",
          )}
        </li>
        <li>
          {tr(
            "Фигуру можно только сдвигать — поворот и отражение не поддерживаются.",
            "A shape can only be moved — rotation and mirroring are not supported.",
          )}
        </li>
        <li>
          {tr(
            "У части комбо нужны подарочные пчёлы (★) или общая группа мутации у всех пчёл фигуры. Значение мутации и уровень пчёлы для комбо не важны.",
            "Some combos require gifted bees (★) or the same mutation group on every bee of the shape. Mutation strength and bee level do not matter for the combo.",
          )}
        </li>
        <li>
          {tr(
            "Мутация перекачивается на уже имеющейся пчёле: скормите ей Bitterberries до нужной группы (кнопка «Until Mutation»). Если группа уже есть, но другая, сначала смените её Neonberry (1% шанс) или Atomic Treat (гарантия) — перекачка может лишить пчёлу прежней мутации.",
            "Mutations are rolled on an existing bee: feed it Bitterberries until it gets the target group (“Until Mutation”). If it already has a different group, change it first with Neonberry (1% chance) or an Atomic Treat (guaranteed) — rerolling can replace the previous mutation.",
          )}
        </li>
        <li>
          {tr(
            "Подарочность добавляется существующей пчёле Звёздным угощением (Star Treat, 1000 билетов); подарочная пчёла подходит и для обычного слота.",
            "Gifted status is applied to an existing bee with a Star Treat (1000 tickets); a gifted bee also satisfies a non-gifted slot.",
          )}
        </li>
        <li>
          {tr(
            "Одна пчела может входить только в одно активное комбо.",
            "A bee can be part of only one active combo.",
          )}
        </li>
        <li>
          {tr(
            "При пересечении фигур активные комбо выбираются по правилу BSS Tools: сначала более крупные, затем по порядку кодов.",
            "When shapes overlap, active combos follow the BSS Tools rule: larger combos first, then by code order.",
          )}
        </li>
      </ul>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4 md:col-span-full" aria-labelledby="help-screenshotHowTo">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 7h3l2-2h6l2 2h3v12H4V7Z" /><circle
            cx="12"
            cy="13"
            r="3.5"
          />
        </svg>
      </div>
      <h3 id="help-screenshotHowTo" class="text-[15px] font-semibold text-text">{t("help.screenshotHowTo")}</h3>
      <ol role="list" class="grid list-none grid-cols-1 gap-2 lg:grid-cols-3">
        <li
          class="rounded-control border-line-2 bg-panel-2 flex items-start gap-[9px] border px-2.5 py-[9px] text-[12.5px] leading-[1.4]"
        >
          <span
            class="grid size-[26px] flex-none place-items-center rounded-full border border-gold/50 font-mono text-[13px] font-semibold text-gold tabular-nums"
            >1</span
          >
          <span>
            <b class="text-text-bright block text-[13px] font-extrabold"
              >{tr(
                "Снимите все биквипы с пчёл",
                "Take off all beequips from your bees",
              )}</b
            >
            <span class="text-muted mt-0.5 block text-[11.5px]"
              >{tr(
                "Биквипы закрывают морды пчёл и мешают распознаванию.",
                "Beequips cover bee faces and make recognition guess wrong.",
              )}</span
            >
          </span>
        </li>
        <li
          class="rounded-control border-line-2 bg-panel-2 flex items-start gap-[9px] border px-2.5 py-[9px] text-[12.5px] leading-[1.4]"
        >
          <span
            class="grid size-[26px] flex-none place-items-center rounded-full border border-gold/50 font-mono text-[13px] font-semibold text-gold tabular-nums"
            >2</span
          >
          <span>
            <b class="text-text-bright block text-[13px] font-extrabold"
              >{tr(
                "Войдите в Hive View и снимите весь экран",
                "Enter Hive View and capture the whole screen",
              )}</b
            >
            <span class="text-muted mt-0.5 block text-[11.5px]"
              >{tr(
                "Нужен полный экран, а не часть окна.",
                "Use the full screen, not a cropped window.",
              )}</span
            >
          </span>
        </li>
        <li
          class="rounded-control border-line-2 bg-panel-2 flex items-start gap-[9px] border px-2.5 py-[9px] text-[12.5px] leading-[1.4]"
        >
          <span
            class="grid size-[26px] flex-none place-items-center rounded-full border border-gold/50 font-mono text-[13px] font-semibold text-gold tabular-nums"
            >3</span
          >
          <span>
            <b class="text-text-bright block text-[13px] font-extrabold"
              >{tr(
                "Выберите число слотов и не обрезайте хайв",
                "Pick the slot count and do not crop the hive",
              )}</b
            >
            <span class="text-muted mt-0.5 block text-[11.5px]"
              >{tr(
                "Число слотов (25–50) задаётся вверху планировщика; сетка строится снизу вверх.",
                "Pick the slot count (25–50) at the top of the planner; the grid is built from the bottom rows.",
              )}</span
            >
          </span>
        </li>
      </ol>
      <ul
        class="flex list-disc flex-col gap-[5px] pl-[18px] text-[13.5px] leading-[1.55] text-muted marker:text-danger"
      >
        <li>
          {tr(
            "На шаге разметки сетку можно двигать и менять размер ползунками.",
            "At the calibration step you can drag the grid and resize it with sliders.",
          )}
        </li>
        <li>
          {tr(
            "На шаге проверки список слотов фильтруется по номеру или названию пчёлки; ‹ › и Alt+←/→ листают слоты, фильтр «Спорные» оставляет несогласованные. В палитре свой поиск: / переводит курсор в него, Enter ставит первую найденную пчёлку.",
            "In review, the slot list filters by slot number or bee name; ‹ › and Alt+←/→ step through slots, and the Uncertain filter keeps only unresolved cells. The bee picker has its own search: / focuses it and Enter places the first match.",
          )}
        </li>
        <li>
          {tr(
            "HiveSwap сравнивает цвет пчелы и цвет соты и показывает, совпадает ли выбранная пчёлка со скриншотом по цвету.",
            "HiveSwap compares the bee color and its cell color and shows whether the selected bee matches the screenshot by color.",
          )}
        </li>
        <li>{helpOverrides["help.giftedDetection"]}</li>
      </ul>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-builder">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m15 5 4 4-9 9-5 1 1-5 9-9Z" /><path d="M13 7l4 4" />
        </svg>
      </div>
      <h3 id="help-builder" class="text-[15px] font-semibold text-text">{t("help.builder")}</h3>
      <ul
        class="flex list-disc flex-col gap-[5px] pl-[18px] text-[13.5px] leading-[1.55] text-muted marker:text-danger"
      >
        <li>{t("help.touchKeyboard")}</li>
        <li>
          {tr(
            "Кисть ставит выбранную в палитре пчёлку с параметрами «★ Подарочная» и «Мутация». Выбор открывает редактор слота: подарочность, группа мутации, очистка. Ластик или правая кнопка мыши очищают ячейку.",
            "Brush places the palette bee with the “★ Gifted” and “Mutation” settings. Select opens the slot editor: gifted status, mutation group, clear. Eraser or right-click clears a cell.",
          )}
        </li>
        <li>
          {tr(
            "Перетаскивание: пчёлку из ячейки можно перенести на другую ячейку того же хайва (обмен) или из палитры на ячейку; из текущего хайва в целевой — копирование.",
            "Drag and drop: move a bee between cells of the same hive to swap them, drag from the palette onto a cell, or drag from current to target to copy.",
          )}
        </li>
        <li>{t("help.unifiedUndo")}</li>
        <li>
          {tr(
            "«★ Одарить всех» отмечает все заполненные слоты подарочными (повторное нажатие снимает отметку).",
            "“★ Gift all” marks every filled slot as gifted (press again to remove the mark).",
          )}
        </li>
        <li>
          {tr(
            "Кнопка Natro открывает окно импорта и экспорта списка пчёл (JSON Natro, простой JSON или строки вида «16 Vector»). Natro хранит только количество и один флаг подарочности на вид: позиции слотов, мутации и смешанные обычные/подарочные виды не сохраняются точно — окно предупреждает об этом.",
            "The Natro button opens the bee-list import/export dialog (Natro JSON, plain JSON or lines like “16 Vector”). Natro stores only counts and one gifted flag per species: slot positions, mutations and species mixing normal and gifted bees cannot be represented exactly — the dialog warns about this.",
          )}
        </li>
      </ul>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-targetAndCombos">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path
            d="M12 2v3m0 14v3M2 12h3m14 0h3"
          />
        </svg>
      </div>
      <h3 id="help-targetAndCombos" class="text-[15px] font-semibold text-text">{t("help.targetAndCombos")}</h3>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {tr(
          "Цель можно собрать вручную, загрузить скриншотом, импортировать из Natro Macro, скопировать из текущего («↑ Взять из текущего») или добавить фигуры из каталога кнопкой «+ В цель». Позицию для фигуры HiveSwap выбирает автоматически.",
          "Build the target by hand, upload a screenshot, import from Natro Macro, copy the current hive (“↑ Take from current”), or stamp shapes from the catalog with “+ To target”. HiveSwap picks the placement automatically.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {tr(
          "Фильтр «Собираются из моих пчёл» учитывает размер хайва и включает как уже готовые комбо, так и те, что можно усилить подарочностью или мутацией на уже имеющихся пчёлах (без добавления новых пчёл). В карточке комбо раскрывается пошаговый список: кого одарить, кому применить мутацию и какие угощения для этого нужны. Кнопка «Комбо из моих пчёл» открывает каталог с этим фильтром. Если наборы различаются, панель плана перечисляет недостающих и лишних пчёл.",
          "The “Buildable from my bees” filter takes hive size into account and includes both already ready combos and those reachable by gifting or mutating your existing bees (without adding new bees). Each combo card has a step-by-step list: which bee to gift, which to mutate and which treats to use. “Combos from my bees” opens the catalog pre-filtered this way. If the bee sets differ, the plan panel lists what is missing and extra.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {tr(
          "Наведение или фокус на шаге плана подсвечивает два слота на обоих хайвах буквами A и B и стрелкой обмена.",
          "Hovering or focusing a plan step highlights its two slots on both hives with letters A and B and an exchange arrow.",
        )}
      </p>
    </section>
  </div>

  <section
    class="panel-card flex flex-col gap-2 p-4"
    aria-labelledby="help-visual-guides"
  >
    <h3 id="help-visual-guides" class="text-[15px] font-semibold text-text">
      {tr("Примеры экранов", "Screenshots")}
    </h3>
    <ul role="list" class="grid grid-cols-2 gap-2.5 md:grid-cols-4">
      {#each [
        { src: "docs/screenshots/en/import-guide.jpg", ru: "Как снять скриншот", en: "Screenshot guide" },
        { src: "docs/screenshots/en/import-review.jpg", ru: "Проверка распознавания", en: "Recognition review" },
        { src: "docs/screenshots/en/natro.jpg", ru: "Импорт Natro", en: "Natro import" },
        { src: "docs/screenshots/en/natro-export.jpg", ru: "Экспорт Natro", en: "Natro export" },
      ] as shot (shot.src)}
        <li>
          <a
            class="group flex flex-col gap-1.5 rounded-control border border-line-2 bg-panel-2 p-1.5 transition-colors hover:border-gold"
            href={shot.src}
            target="_blank"
            rel="noopener noreferrer"
          >
            <img
              class="aspect-[16/10] w-full rounded-[6px] object-cover object-top"
              src={shot.src}
              alt=""
              loading="lazy"
            />
            <span
              class="text-[12px] font-semibold text-muted group-hover:text-text"
              >{tr(shot.ru, shot.en)}</span
            >
          </a>
        </li>
      {/each}
    </ul>
  </section>

  <section
    class="flex flex-col gap-1.5 rounded-[255px_14px_225px_14px/14px_225px_14px_255px] border-2 border-dashed border-line bg-panel-2 p-4 text-muted shadow-[3px_4px_0_rgba(0,0,0,0.3)]"
    aria-labelledby="help-details"
  >
    <h2 id="help-details" class="sr-only">
      {tr(
        "Нумерация слотов, данные и благодарности",
        "Slot numbering, data and credits",
      )}
    </h2>
    <h3
      id="help-slotNumbering"
      class=" text-[22px] leading-none font-semibold text-text"
    >
      {t("help.slotNumbering")}
    </h3>
    <p class="max-w-[1050px] text-[13px] leading-[1.55] text-muted">
      {tr(
        "Слоты нумеруются снизу вверх, слева направо: слот 1 — нижний левый, слот 5 — нижний правый, слот 50 — верхний правый (при 50 слотах). В игре номера не видны — ориентируйтесь на подсветку хайва и координаты «столбец / ряд» в подсказках к шагам.",
        "Slots are numbered bottom-up, left to right: slot 1 is bottom-left, slot 5 is bottom-right, slot 50 is top-right (with 50 slots). The game does not show these numbers — rely on the highlighted hives and the “column / row” coordinates in step tooltips.",
      )}
    </p>
    <h3
      id="help-dataAndCredits"
      class=" mt-2 text-[22px] leading-none font-semibold text-text"
    >
      {t("help.dataAndCredits")}
    </h3>
    <p class="max-w-[1050px] text-[13px] leading-[1.55] text-muted">
      {tr(
        "Данные пчёл и 204 комбо — BSS Tools (обновление Hive Combos от 25 декабря 2026); силуэты мордочек — HiveUtils; статистика пчёл и мутаций — Bee Swarm Simulator Fandom Wiki (CC BY-SA); качественные профили хайвов — разбор гайдов FuzzyMacro и BSSMeta. Формат списка пчёл — Natro Macro (Hive Tools). Игровое оформление © Onett Studio / Roblox. Интерфейс: RU / EN, язык по умолчанию берётся из браузера. HiveSwap — неофициальный фанатский инструмент, не связан с Onett, Roblox, BSS Tools, HiveUtils, FuzzyMacro или Natro Macro. В локальном режиме всё считается в браузере: хайвы хранятся в localStorage, скриншоты никуда не загружаются.",
        "Bee data and the 204 combos come from BSS Tools (December 25, 2026 Hive Combos update); bee face silhouettes from HiveUtils; bee and mutation stats from the Bee Swarm Simulator Fandom Wiki (CC BY-SA); qualitative hive weight profiles from FuzzyMacro and BSSMeta guides. The bee list format follows Natro Macro (Hive Tools). Game art © Onett Studio / Roblox. Interface: RU / EN, default language from browser settings. HiveSwap is an unofficial fan tool, not affiliated with Onett, Roblox, BSS Tools, HiveUtils, FuzzyMacro or Natro Macro. In local mode everything runs in the browser: hives are stored in localStorage and screenshots are never uploaded.",
      )}
    </p>
    <ul role="list" class="flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="https://hiveutils.github.io/"
          target="_blank"
          rel="noopener noreferrer">HiveUtils</a
        >
      </li>
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="https://bee-swarm-simulator.fandom.com/wiki/Bee_Swarm_Simulator_Wiki"
          target="_blank"
          rel="noopener noreferrer">Bee Swarm Simulator Wiki (CC BY-SA)</a
        >
      </li>
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="https://www.fuzzymacro.com/docs/guides/bee-swarm-guides"
          target="_blank"
          rel="noopener noreferrer">FuzzyMacro guides</a
        >
      </li>
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="src/data/templates.NOTICE.txt"
          target="_blank"
          rel="noopener noreferrer">templates.NOTICE.txt</a
        >
      </li>
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="README.md"
          target="_blank"
          rel="noopener noreferrer">README.md</a
        >
      </li>
    </ul>
  </section>
</div>
