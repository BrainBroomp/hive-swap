<script lang="ts">
  import { t, tr } from "../lib/i18n.svelte";

  interface Props {
    onGoPlanner: () => void;
    onGoCatalog: () => void;
  }

  let { onGoPlanner, onGoCatalog }: Props = $props();

  const btnBase =
    "inline-flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-bold leading-[1.2] whitespace-nowrap transition-colors duration-150 [@media(pointer:coarse)]:min-h-11";
  const btnPrimary =
    btnBase + " border-gold bg-gold text-gold-ink hover:brightness-105";
  const btnGhost =
    btnBase + " border-line-2 bg-panel-2 text-text hover:border-line-strong";
</script>

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-start justify-between gap-4">
    <div class="min-w-0 flex-1">
      <div class="eyebrow">{t("help.eyebrow")}</div>
      <h2 class="font-hand -rotate-[0.6deg] text-[clamp(32px,3.6vw,44px)] leading-[0.95] font-semibold text-paper">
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
    <section class="paper-card relative flex flex-col gap-2 p-4">
      <span aria-hidden="true" class="tape-strip absolute -top-2 right-6 z-[5] h-[20px] w-[80px] rotate-[24deg]"></span>
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold shadow-[1px_2px_0_rgba(51,36,26,0.35)]"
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
      <h3 class="font-hand text-[25px] leading-none font-semibold text-paper-ink">{t("help.whatSlotSwapper")}</h3>
      <p class="text-[13.5px] leading-[1.55] text-paper-ink-soft">
        {tr(
          "Slot-Swapper появился в обновлении 25 декабря 2026 вместе с Hive Combo. Он меняет местами двух пчёл в хайве. Уровень, статы, подарочность, мутации и биквипы сохраняются — свапами нельзя превратить одну пчёлку в другую.",
          "Slot-Swapper arrived in the December 25, 2026 update together with Hive Combo. It swaps two bees in the hive. Level, stats, gifted status, mutations and beequips are preserved — swaps cannot turn one bee into another.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-paper-ink-soft">
        {tr(
          "Если наборы пчёл, подарочность или мутации не совпадают, HiveSwap перечисляет недостающих и лишних пчёл и не строит невозможный план.",
          "If bee sets, gifted status or mutations differ, HiveSwap lists the missing and extra bees instead of building an impossible plan.",
        )}
      </p>
    </section>

    <section class="paper-card relative flex flex-col gap-2 p-4">
      <span aria-hidden="true" class="tape-strip absolute -top-2 right-6 z-[5] h-[20px] w-[80px] rotate-[24deg]"></span>
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold shadow-[1px_2px_0_rgba(51,36,26,0.35)]"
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
      <h3 class="font-hand text-[25px] leading-none font-semibold text-paper-ink">{t("help.whyMinimal")}</h3>
      <p class="text-[13.5px] leading-[1.55] text-paper-ink-soft">
        {tr(
          "Каждая перемешанная ячейка — ребро «сейчас пчела A → должна быть B». При равных наборах пчёл рёбра замыкаются в циклы. Цикл из L ячеек чинится за L − 1 обменов.",
          "Picture every mismatched cell as an arrow “currently bee A → should be B”. With equal bee sets the arrows close into cycles. A cycle of L cells takes L − 1 swaps.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-paper-ink-soft">
        {tr(
          "HiveSwap ищет разбиение на максимальное число циклов, различая одинаковых пчёл-дублей. Один свап увеличивает число циклов максимум на 1, поэтому меньше E − C свапов невозможно.",
          "HiveSwap finds a decomposition with the maximum number of cycles, handling identical duplicate bees. One swap increases the cycle count by at most 1, so fewer than E − C swaps is impossible.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-paper-ink-soft">
        {t("help.exactAndMotion")}
      </p>
    </section>

    <section class="paper-card relative flex flex-col gap-2 p-4">
      <span aria-hidden="true" class="tape-strip absolute -top-2 right-6 z-[5] h-[20px] w-[80px] rotate-[24deg]"></span>
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold shadow-[1px_2px_0_rgba(51,36,26,0.35)]"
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
      <h3 class="font-hand text-[25px] leading-none font-semibold text-paper-ink">{t("help.comboRules")}</h3>
      <ul
        class="flex list-disc flex-col gap-[5px] pl-[18px] text-[13.5px] leading-[1.55] text-paper-ink-soft marker:text-marker-red"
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

    <section
      class="paper-card relative flex flex-col gap-2 p-4 md:col-span-full"
    >
      <span aria-hidden="true" class="tape-strip tape-strip-blue absolute -top-2 right-6 z-[5] h-[20px] w-[80px] rotate-[24deg]"></span>
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold shadow-[1px_2px_0_rgba(51,36,26,0.35)]"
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
      <h3 class="font-hand text-[25px] leading-none font-semibold text-paper-ink">{t("help.screenshotHowTo")}</h3>
      <ol class="grid list-none grid-cols-1 gap-2 lg:grid-cols-3">
        <li
          class="rounded-control border-line-2 bg-panel-2 flex items-start gap-[9px] border px-2.5 py-[9px] text-[12.5px] leading-[1.4]"
        >
          <span
            class="border-gold/50 font-display text-gold grid size-[26px] flex-none place-items-center rounded-full border text-[13px] font-black tabular-nums"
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
            class="border-gold/50 font-display text-gold grid size-[26px] flex-none place-items-center rounded-full border text-[13px] font-black tabular-nums"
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
            class="border-gold/50 font-display text-gold grid size-[26px] flex-none place-items-center rounded-full border text-[13px] font-black tabular-nums"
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
                "Число слотов (25–50) задаётся вверху планировщика.",
                "Pick the slot count (25–50) at the top of the planner.",
              )}</span
            >
          </span>
        </li>
      </ol>
      <ul
        class="flex list-disc flex-col gap-[5px] pl-[18px] text-[13.5px] leading-[1.55] text-paper-ink-soft marker:text-marker-red"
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
        <li>{t("help.giftedDetection")}</li>
      </ul>
    </section>

    <section class="paper-card relative flex flex-col gap-2 p-4">
      <span aria-hidden="true" class="tape-strip absolute -top-2 right-6 z-[5] h-[20px] w-[80px] rotate-[24deg]"></span>
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold shadow-[1px_2px_0_rgba(51,36,26,0.35)]"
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
      <h3 class="font-hand text-[25px] leading-none font-semibold text-paper-ink">{t("help.builder")}</h3>
      <ul
        class="flex list-disc flex-col gap-[5px] pl-[18px] text-[13.5px] leading-[1.55] text-paper-ink-soft marker:text-marker-red"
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

    <section class="paper-card relative flex flex-col gap-2 p-4">
      <span aria-hidden="true" class="tape-strip absolute -top-2 right-6 z-[5] h-[20px] w-[80px] rotate-[24deg]"></span>
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold shadow-[1px_2px_0_rgba(51,36,26,0.35)]"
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
      <h3 class="font-hand text-[25px] leading-none font-semibold text-paper-ink">{t("help.targetAndCombos")}</h3>
      <p class="text-[13.5px] leading-[1.55] text-paper-ink-soft">
        {tr(
          "Цель можно собрать вручную, загрузить скриншотом, импортировать из Natro Macro, скопировать из текущего («↑ Взять из текущего») или добавить фигуры из каталога кнопкой «+ В цель». Позицию для фигуры HiveSwap выбирает автоматически.",
          "Build the target by hand, upload a screenshot, import from Natro Macro, copy the current hive (“↑ Take from current”), or stamp shapes from the catalog with “+ To target”. HiveSwap picks the placement automatically.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-paper-ink-soft">
        {tr(
          "Фильтр «Собираются из моих пчёл» учитывает размер хайва и включает как уже готовые комбо, так и те, что можно усилить подарочностью или мутацией на уже имеющихся пчёлах (без добавления новых пчёл). В карточке комбо раскрывается пошаговый список: кого одарить, кому применить мутацию и какие угощения для этого нужны. Кнопка «Комбо из моих пчёл» открывает каталог с этим фильтром. Если наборы различаются, панель плана перечисляет недостающих и лишних пчёл.",
          "The “Buildable from my bees” filter takes hive size into account and includes both already ready combos and those reachable by gifting or mutating your existing bees (without adding new bees). Each combo card has a step-by-step list: which bee to gift, which to mutate and which treats to use. “Combos from my bees” opens the catalog pre-filtered this way. If the bee sets differ, the plan panel lists what is missing and extra.",
        )}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-paper-ink-soft">
        {tr(
          "Наведение или фокус на шаге плана подсвечивает два слота на обоих хайвах буквами A и B и стрелкой обмена.",
          "Hovering or focusing a plan step highlights its two slots on both hives with letters A and B and an exchange arrow.",
        )}
      </p>
    </section>
  </div>

  <div
    class="flex -rotate-[0.3deg] flex-col gap-1.5 rounded-[255px_14px_225px_14px/14px_225px_14px_255px] border-2 border-dashed border-paper-ink/50 bg-paper p-4 text-paper-ink-soft shadow-[3px_4px_0_rgba(0,0,0,0.3)]"
  >
    <h3 class="font-hand text-[22px] leading-none font-semibold text-paper-ink">{t("help.slotNumbering")}</h3>
    <p class="max-w-[1050px] text-[13px] leading-[1.55] text-paper-ink-soft">
      {tr(
        "Слоты нумеруются снизу вверх, слева направо: слот 1 — нижний левый, слот 5 — нижний правый, слот 50 — верхний правый (при 50 слотах). В игре номера не видны — ориентируйтесь на подсветку хайва и координаты «столбец / ряд» в подсказках к шагам.",
        "Slots are numbered bottom-up, left to right: slot 1 is bottom-left, slot 5 is bottom-right, slot 50 is top-right (with 50 slots). The game does not show these numbers — rely on the highlighted hives and the “column / row” coordinates in step tooltips.",
      )}
    </p>
    <h3 class="font-hand mt-2 text-[22px] leading-none font-semibold text-paper-ink">{t("help.dataAndCredits")}</h3>
    <p class="max-w-[1050px] text-[13px] leading-[1.55] text-paper-ink-soft">
      {tr(
        "Данные комбо и иконки пчёл — BSS Tools (обновление Hive Combos от 25 декабря 2026). Формат списка пчёл — Natro Macro (Hive Tools). Интерфейс: RU / EN, язык по умолчанию берётся из браузера. HiveSwap — неофициальный фанатский инструмент, не связан с Onett, Roblox, BSS Tools или Natro Macro. Всё считается в браузере; хайвы хранятся в localStorage, скриншоты никуда не загружаются.",
        "Combo data and bee icons come from BSS Tools (December 25, 2026 Hive Combos update). The bee list format follows Natro Macro (Hive Tools). Interface: RU / EN, default language from browser settings. HiveSwap is an unofficial fan tool, not affiliated with Onett, Roblox, BSS Tools or Natro Macro. Everything runs in the browser; hives are stored in localStorage and screenshots are never uploaded.",
      )}
    </p>
  </div>
</div>
