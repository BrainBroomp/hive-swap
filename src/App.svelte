<script lang="ts">
  import { isBeeId } from "./data/bees";
  import {
    COMBOS,
    applyComboToCells,
    buildComboPlan,
    countReachableCombos,
    findActiveCombos,
  } from "./lib/combos";
  import { buildDemo } from "./lib/demo";
  import { HIVE_SIZES, MAX_SIZE, countBees } from "./lib/hive";
  import type { Cell } from "./lib/hive";
  import { hivesStore } from "./lib/hives.svelte";
  import { cellSlot } from "./lib/hivesReducer";
  import { beeName, i18n, setLang, t, tr } from "./lib/i18n.svelte";
  import { entriesToCells, hiveSizeForTotal } from "./lib/natro";
  import type { NatroEntry } from "./lib/natro";
  import type { PublicHive } from "./lib/publicHives";
  import { planSwaps } from "./lib/solver";
  import { dismissToast, pushToast, toasts } from "./lib/toasts.svelte";
  import type {
    Brush,
    CellDragPayload,
    HiveId,
    SelectedCell,
    SwapHint,
    Tool,
  } from "./lib/uiTypes";
  import {
    DRAG_BEE_MIME,
    DRAG_CELL_MIME,
    cellDragPayload,
  } from "./lib/uiTypes";
  import ComboCatalog from "./components/ComboCatalog.svelte";
  import ExploreGallery from "./components/ExploreGallery.svelte";
  import HelpPage from "./components/HelpPage.svelte";
  import HivePanel from "./components/HivePanel.svelte";
  import ImportModal from "./components/ImportModal.svelte";
  import NatroModal from "./components/NatroModal.svelte";
  import PaletteDock from "./components/PaletteDock.svelte";
  import PlanPanel from "./components/PlanPanel.svelte";
  import PublishHiveModal from "./components/PublishHiveModal.svelte";

  type Tab = "planner" | "combos" | "help" | "explore";
  const TABS: readonly Tab[] = ["planner", "combos", "help", "explore"];

  type Modal = { kind: "import" | "natro"; hive: HiveId } | { kind: "publish" };

  let tab = $state<Tab>("planner");
  let tool = $state<Tool>("brush");
  let brush = $state<Brush>({ bee: null, gifted: false, mutation: null });
  // Single selection source of truth: at most one cell across both hives.
  let selected = $state<SelectedCell | null>(null);
  let hintStep = $state<number | null>(null);
  // Bumping the epoch remounts PlanPanel to cancel in-flight autoplay on Escape.
  let playbackEpoch = $state(0);
  // Monotonic command nonce shared by catalog focus/preset (no Date.now collisions).
  let commandNonce = 0;
  let comboFocus = $state<{ code: string | null; nonce: number }>({
    code: null,
    nonce: 0,
  });
  let catalogPreset = $state<{ mode: "all" | "buildable"; nonce: number }>({
    mode: "all",
    nonce: 0,
  });
  let modal = $state<Modal | null>(null);
  const modalOpen = $derived(modal !== null);
  let confirmReset = $state(false);
  // Mouse clicks set selection via handleCellClick; onCellFocus is keyboard-only.
  let pointerDown = $state(false);
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  let tabEls: (HTMLButtonElement | undefined)[] = [];
  // Bottom-split planner layout active at >=1280px (boards scale cap).
  let wideLayout = $state(false);
  $effect(() => {
    const mq = window.matchMedia('(min-width: 1280px)');
    const update = () => {
      wideLayout = mq.matches;
    };
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  });

  // Store read-through: hivesStore.dispatch persists on every action.
  // Named hivesState (not `state`) so TS does not parse `$state` as store syntax.
  const hivesState = $derived(hivesStore.state);
  const size = $derived(hivesState.size);
  const current = $derived(hivesState.current);
  const target = $derived(hivesState.target);
  const plan = $derived(planSwaps(current, target, size));
  const activeCurrent = $derived(findActiveCombos(current, size));
  const activeTarget = $derived(findActiveCombos(target, size));
  const activeCurrentCodes = $derived(
    new Set(activeCurrent.map((c) => c.code)),
  );
  const activeTargetCodes = $derived(new Set(activeTarget.map((c) => c.code)));
  const possibleCombosCount = $derived(countReachableCombos(current, size));
  const hasCurrent = $derived(countBees(current, size) > 0);
  const hasTarget = $derived(countBees(target, size) > 0);

  const hintCurrent = $derived.by<SwapHint | null>(() => {
    if (hintStep == null || !plan.feasible) return null;
    const sw = plan.swaps[hintStep];
    if (!sw) return null;
    return { a: sw.a, b: sw.b, step: hintStep + 1, showArrow: true };
  });
  const hintTarget = $derived<SwapHint | null>(
    hintCurrent ? { ...hintCurrent, showArrow: false } : null,
  );

  const selectedCell = $derived<Cell | null>(
    selected
      ? ((selected.hive === "current" ? current : target)[selected.idx] ?? null)
      : null,
  );
  const currentTitle = $derived(t("hive.current"));
  const targetTitle = $derived(t("hive.target"));

  // ------------------------------------------------------------- navigation
  function tabLabel(tb: Tab): string {
    return tb === "explore"
      ? tr("Обзор", "Explore")
      : t(`tab.${tb}`);
  }

  function switchTab(next: Tab): void {
    cancelReset();
    tab = next;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openCatalog(): void {
    const nonce = ++commandNonce;
    comboFocus = { code: null, nonce: 0 };
    catalogPreset = { mode: "all", nonce };
    switchTab("combos");
  }

  function openBuildableCombos(): void {
    if (!hasCurrent) {
      pushToast(t("app.fillCurrentFirst"), "info");
      return;
    }
    const nonce = ++commandNonce;
    comboFocus = { code: null, nonce: 0 };
    catalogPreset = { mode: "buildable", nonce };
    switchTab("combos");
  }

  function openCombo(code: string): void {
    const nonce = ++commandNonce;
    comboFocus = { code, nonce };
    catalogPreset = { mode: "all", nonce };
    switchTab("combos");
  }

  function onTabKeydown(e: KeyboardEvent, idx: number): void {
    let nextIdx: number;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TABS.length - 1;
    else return;
    e.preventDefault();
    switchTab(TABS[nextIdx]);
    tabEls[nextIdx]?.focus();
  }

  function openModal(next: Modal): void {
    cancelReset();
    modal = next;
  }

  function closeModal(): void {
    modal = null;
  }

  function handleUndo(): void {
    selected = null;
    hivesStore.dispatch({ type: "undo" });
  }

  function handleRedo(): void {
    selected = null;
    hivesStore.dispatch({ type: "redo" });
  }

  // ---------------------------------------------------------- hive editing
  function paintCell(hive: HiveId, idx: number, bee: string): void {
    hivesStore.dispatch({
      type: "edit",
      hive,
      idx,
      cell: { bee, gifted: brush.gifted, mutation: brush.mutation },
    });
  }

  function clearCell(hive: HiveId, idx: number): void {
    hivesStore.dispatch({ type: "clearCell", hive, idx });
  }

  function handleToolChange(next: Tool): void {
    tool = next;
    if (next !== "select") selected = null;
  }

  function handleBrushChange(b: Brush): void {
    // App is the single tool/brush owner; picking a bee implies the brush tool.
    brush = b;
    if (b.bee) tool = "brush";
  }

  function copyToast(srcHive: HiveId, bee: string, idx: number): void {
    pushToast(
      tr(
        `Скопировано из ${srcHive === "current" ? "текущего" : "целевого"} хайва: ${beeName(bee, i18n.lang)} → слот ${idx + 1}`,
        `Copied from the ${srcHive === "current" ? "current" : "target"} hive: ${beeName(bee, i18n.lang)} → slot ${idx + 1}`,
      ),
      "info",
    );
  }

  function handleCellClick(hive: HiveId, idx: number, e: MouseEvent): void {
    if (e.shiftKey) {
      clearCell(hive, idx);
      return;
    }
    if (tool === "select") {
      const src = selected;
      if (src && src.idx !== idx) {
        const srcCell =
          (src.hive === "current" ? current : target)[src.idx] ?? null;
        // Same-hive tap swaps; cross-hive tap copies source → destination (reducer semantics).
        hivesStore.dispatch({
          type: "swap",
          a: cellSlot(src.hive, src.idx),
          b: cellSlot(hive, idx),
        });
        if (src.hive !== hive && srcCell) copyToast(src.hive, srcCell.bee, idx);
        selected = null;
        return;
      }
      selected = src && src.idx === idx ? null : { hive, idx };
      return;
    }
    if (tool === "erase") {
      clearCell(hive, idx);
      return;
    }
    if (!brush.bee) {
      pushToast(
        tr(
          "Сначала выберите пчёлку в палитре внизу — потом кликайте по ячейкам",
          "Pick a bee in the palette below first, then click the cells",
        ),
        "info",
      );
      if (window.matchMedia("(max-width: 900px)").matches) {
        document
          .getElementById("hive-palette")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      return;
    }
    paintCell(hive, idx, brush.bee);
  }

  function handleCellContextMenu(
    hive: HiveId,
    idx: number,
    e: MouseEvent,
  ): void {
    e.preventDefault();
    clearCell(hive, idx);
  }

  function handleCellDragStart(hive: HiveId, idx: number, e: DragEvent): void {
    e.dataTransfer?.setData(DRAG_CELL_MIME, cellDragPayload(hive, idx));
    e.dataTransfer?.setData("text/plain", `${hive}:${idx}`);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  }

  function handleCellDrop(hive: HiveId, idx: number, e: DragEvent): void {
    const dt = e.dataTransfer;
    if (!dt) return;
    const rawCell = dt.getData(DRAG_CELL_MIME);
    if (rawCell) {
      try {
        const payload = JSON.parse(rawCell) as CellDragPayload;
        if (
          (payload.hive === "current" || payload.hive === "target") &&
          Number.isInteger(payload.idx) &&
          payload.idx >= 0 &&
          payload.idx < size &&
          Number.isInteger(idx) &&
          idx >= 0 &&
          idx < size
        ) {
          const srcCell =
            (payload.hive === "current" ? current : target)[payload.idx] ??
            null;
          hivesStore.dispatch({
            type: "swap",
            a: cellSlot(payload.hive, payload.idx),
            b: cellSlot(hive, idx),
          });
          if (payload.hive === hive) {
            if (selected?.hive === hive) selected = null;
          } else if (srcCell) {
            copyToast(payload.hive, srcCell.bee, idx);
          }
          return;
        }
      } catch {
        // fall through to palette drop
      }
    }
    // Only the palette's typed MIME is accepted; arbitrary text/plain cannot paint a bee.
    const bee = dt.getData(DRAG_BEE_MIME);
    if (bee && isBeeId(bee)) paintCell(hive, idx, bee);
  }

  function handleSelectedCellChange(updater: (c: Cell) => Cell): void {
    if (!selected) return;
    const { hive, idx } = selected;
    const cell = (hive === "current" ? current : target)[idx] ?? null;
    const next = updater(cell);
    hivesStore.dispatch({ type: "edit", hive, idx, cell: next });
  }

  // -------------------------------------------------------------- top actions
  function changeSize(nextSize: number): void {
    if (nextSize === size) return;
    if (nextSize < size) {
      let hidden = 0;
      for (let i = nextSize; i < MAX_SIZE; i++) {
        if (current[i] || target[i]) hidden++;
      }
      if (hidden > 0) {
        pushToast(
          tr(
            `Слоты выше ${nextSize}-го скрыты из расчёта (не удалены — вернутся при увеличении хайва)`,
            `Slots above ${nextSize} are hidden from the calculation (not deleted — they return when you enlarge the hive)`,
          ),
          "info",
        );
      }
    }
    selected = null;
    hivesStore.dispatch({ type: "setSize", size: nextSize });
  }

  function loadDemo(): void {
    const d = buildDemo();
    hivesStore.dispatch({
      type: "loadDemo",
      current: d.current,
      target: d.target,
    });
    selected = null;
    tool = "brush";
    pushToast(
      tr(
        `Пример загружен: 50 слотов, ${d.combos.length} комбо в цели. План — в панели «План свапов»`,
        `Demo loaded: 50 slots, ${d.combos.length} combos in the target. The plan is in the “Swap plan” panel`,
      ),
      "ok",
    );
  }

  function cancelReset(): void {
    confirmReset = false;
    clearTimeout(resetTimer);
    resetTimer = undefined;
  }

  function armReset(): void {
    if (confirmReset) return;
    confirmReset = true;
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      confirmReset = false;
      resetTimer = undefined;
    }, 4000);
  }

  function doReset(): void {
    cancelReset();
    hivesStore.dispatch({ type: "resetAll" });
    selected = null;
    tool = "brush";
    pushToast(t("app.everythingCleared"), "info");
  }

  function loadSuggested(h: PublicHive, mode: "current" | "target"): void {
    try {
      hivesStore.dispatch({ type: "applySuggestedHive", hive: h, mode });
      selected = null;
      tool = "brush";
      switchTab("planner");
      pushToast(
        tr(
          `«${h.name}» загружен в ${mode === "current" ? "текущий" : "целевой"} хайв (${h.size} слотов)`,
          `Loaded "${h.name}" into your ${mode === "current" ? "current" : "target"} hive (${h.size} slots)`,
        ),
        "ok",
      );
    } catch {
      pushToast(
        tr(
          `Не удалось загрузить «${h.name}» в ${mode === "current" ? "текущий" : "целевой"} хайв`,
          `Could not load "${h.name}" into ${mode === "current" ? "current" : "target"} hive`,
        ),
        "error",
      );
    }
  }

  function copyCurrentToTarget(): void {
    if (countBees(current, size) === 0) {
      pushToast(t("app.currentHiveEmpty"), "info");
      return;
    }
    hivesStore.dispatch({ type: "copyCurrentToTarget" });
    selected = null;
    pushToast(
      tr(
        "Целевой хайв = текущий. Теперь переставляйте пчёл или добавляйте комбо из каталога",
        "Target hive = current hive. Now rearrange bees or add combos from the catalog",
      ),
      "ok",
    );
  }

  function clearHive(hive: HiveId): void {
    const had = countBees(hive === "current" ? current : target, size) > 0;
    hivesStore.dispatch({ type: "clearHive", hive });
    if (selected?.hive === hive) selected = null;
    if (had) {
      pushToast(
        tr(
          `${hive === "current" ? "Текущий" : "Целевой"} хайв очищен (можно отменить кнопкой ↶)`,
          `${hive === "current" ? "Current" : "Target"} hive cleared (undo with ↶)`,
        ),
        "info",
      );
    }
  }

  function giftAll(hive: HiveId): void {
    const cells = hive === "current" ? current : target;
    let filled = 0;
    let gifted = 0;
    for (let i = 0; i < size; i++) {
      if (cells[i]) {
        filled++;
        if (cells[i]!.gifted) gifted++;
      }
    }
    if (filled === 0) {
      pushToast(t("app.hiveEmptyAddBees"), "info");
      return;
    }
    hivesStore.dispatch({ type: "giftAll", hive });
    if (gifted === filled) {
      pushToast(
        tr(
          `Подарочность снята со всех пчёл (${filled}) — можно вернуть кнопкой ↶`,
          `Gifted mark removed from all bees (${filled}) — undo with ↶`,
        ),
        "info",
      );
    } else {
      pushToast(
        tr(
          `Все пчёлы в хайве отмечены как подарочные ★ (${filled}) — можно отменить кнопкой ↶`,
          `All bees in the hive are marked as gifted ★ (${filled}) — undo with ↶`,
        ),
        "ok",
      );
    }
  }

  function applyNatro(hive: HiveId, entries: NatroEntry[]): void {
    const total = entries.reduce((s, e) => s + e.count, 0);
    const needed = hiveSizeForTotal(total);
    if (!needed) {
      pushToast(
        tr(
          "В списке больше 50 пчёл — хайв вмещает максимум 50",
          "More than 50 bees in the list — a hive holds at most 50",
        ),
        "warn",
      );
      return;
    }
    const nextSize = Math.max(size, needed);
    const cells = entriesToCells(entries, nextSize);
    hivesStore.dispatch({ type: "importCells", hive, cells, size: nextSize });
    modal = null;
    selected = null;
    const hiveLabel = hive === "current" ? currentTitle : targetTitle;
    const sizeNote =
      nextSize > size
        ? tr(
            ` · размер хайва увеличен до ${nextSize}`,
            ` · hive size increased to ${nextSize}`,
          )
        : "";
    pushToast(
      tr(
        `Natro Macro: ${hiveLabel} заполнен — ${total} пчёл${sizeNote}`,
        `Natro Macro: ${hiveLabel} filled — ${total} bees${sizeNote}`,
      ),
      "ok",
    );
  }

  function applyCombo(code: string): void {
    const combo = COMBOS.find((c) => c.code === code);
    if (!combo) return;
    const currentPlan = buildComboPlan(combo, current, size);
    const obtainSteps = currentPlan.steps.filter((s) => s.action === "obtain");
    const stepCount = currentPlan.steps.length;
    const res = applyComboToCells(target, combo, size);
    if (!res) {
      pushToast(
        tr(
          `Комбо «${combo.name}» не помещается в хайв на ${size} слотов`,
          `Combo “${combo.name}” does not fit a ${size}-slot hive`,
        ),
        "warn",
      );
      return;
    }
    hivesStore.dispatch({ type: "setCells", hive: "target", cells: res.cells });
    selected = null;
    const bits = [
      res.active
        ? tr(
            `Комбо «${combo.name}» в цели`,
            `Combo “${combo.name}” added to target`,
          )
        : tr(
            `Комбо «${combo.name}» записано в цель, но НЕ активно`,
            `Combo “${combo.name}” was stamped into target but is NOT active`,
          ),
    ];
    if (res.matched)
      bits.push(tr(`на месте: ${res.matched}`, `in place: ${res.matched}`));
    if (res.giftedAdded)
      bits.push(
        tr(
          `одарено (Star Treat): ${res.giftedAdded}`,
          `gifted (Star Treat): ${res.giftedAdded}`,
        ),
      );
    if (res.mutationChanged)
      bits.push(
        tr(
          `мутаций применено: ${res.mutationChanged}`,
          `mutations applied: ${res.mutationChanged}`,
        ),
      );
    if (res.destroyedMutations)
      bits.push(
        tr(
          `мутаций перезаписано: ${res.destroyedMutations}`,
          `mutations overwritten: ${res.destroyedMutations}`,
        ),
      );
    if (obtainSteps.length) {
      const counts = new Map<string, number>();
      for (const s of obtainSteps)
        counts.set(s.bee, (counts.get(s.bee) ?? 0) + 1);
      const list = [...counts]
        .map(([bee, n]) => `${n}× ${beeName(bee, i18n.lang)}`)
        .join(", ");
      bits.push(tr(`достать: ${list}`, `obtain: ${list}`));
    }
    if (stepCount > 0)
      bits.push(
        tr(
          `шагов из текущего хайва: ${stepCount} (см. карточку комбо)`,
          `steps from your current hive: ${stepCount} (see the combo card)`,
        ),
      );
    if (res.swapped)
      bits.push(
        tr(
          `переставлено из других слотов: ${res.swapped}`,
          `moved from other slots: ${res.swapped}`,
        ),
      );
    if (res.overwritten)
      bits.push(
        tr(`перекрыто: ${res.overwritten}`, `overwritten: ${res.overwritten}`),
      );
    if (res.emptyFilled)
      bits.push(
        tr(
          `в пустые: ${res.emptyFilled}`,
          `into empty slots: ${res.emptyFilled}`,
        ),
      );
    const lostBees = res.overwritten > 0 || obtainSteps.length > 0;
    let extra = "";
    if (!res.active) {
      extra = tr(
        " — фигуру перекрывает более крупное активное комбо: комбо не загорится, пока вы не сдвинете её вручную",
        " — a larger active combo overlaps the shape: it will not light up until you move it by hand",
      );
    } else if (obtainSteps.length > 0) {
      extra = tr(
        " — в цели появятся пчёлы, которых нет в текущем хайве; достаньте их перед свапами",
        " — the target adds bees you do not have in your current hive; obtain them before swapping",
      );
    } else if (lostBees) {
      extra = tr(
        " — набор пчёл изменился, проверьте план свапов",
        " — the bee set changed, check the swap plan",
      );
    } else if (res.swapped > 0 || res.emptyFilled > 0) {
      extra = tr(" — план свапов обновлён", " — the swap plan was updated");
    }
    pushToast(
      bits.join(" · ") + extra,
      lostBees || !res.active ? "warn" : "ok",
    );
  }

  function applyImport(hive: HiveId, cells: Cell[]): void {
    hivesStore.dispatch({ type: "setCells", hive, cells });
    modal = null;
    selected = null;
    const n = countBees(cells, size);
    const empty = size - n;
    const slotTitle = hive === "current" ? currentTitle : targetTitle;
    pushToast(
      empty > 0
        ? tr(
            `Сохранено в ${hive === "current" ? "текущий хайв" : "целевой хайв"} «${slotTitle}»: ${n} пчёл распознано, ${empty} слотов пусты. Поправьте их в конструкторе.`,
            `Saved to your ${hive === "current" ? "current" : "target"} hive "${slotTitle}": ${n} bees recognized, ${empty} slots are empty. Fix them in the builder.`,
          )
        : tr(
            `Сохранено в ${hive === "current" ? "текущий хайв" : "целевой хайв"} «${slotTitle}»: ${n} пчёл распознано.`,
            `Saved to your ${hive === "current" ? "current" : "target"} hive "${slotTitle}": ${n} bees recognized.`,
          ),
      "ok",
    );
  }

  function buildManually(): void {
    selected = { hive: "current", idx: 0 };
    tool = "brush";
    const palette = document.getElementById("hive-palette");
    if (palette) {
      palette.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
    }
  }

  // --------------------------------------------------------------- keyboard
  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing =
        !!el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable);
      if (e.key === "Escape") {
        if (confirmReset) {
          cancelReset();
          return;
        }
        if (modalOpen || typing || tab !== "planner") return;
        selected = null;
        // Remount PlanPanel so in-flight autoplay and step highlight stop.
        playbackEpoch++;
        return;
      }
      // All hive-mutating shortcuts are planner-only and suppressed by modals/typing/Alt.
      if (tab !== "planner" || modalOpen || typing || e.altKey || e.repeat) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selected) {
        e.preventDefault();
        clearCell(selected.hive, selected.idx);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  $effect(() => {
    const down = () => { pointerDown = true; };
    const up = () => { pointerDown = false; };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  });

  $effect(() => () => clearTimeout(resetTimer));

  const btnBase =
    "inline-flex items-center justify-center gap-1.5 rounded-md border border-transparent px-4 py-[9px] text-[13.5px] font-semibold leading-[1.2] whitespace-nowrap no-underline transition duration-[120ms] hover:not-disabled:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed";
  const btnPrimary = btnBase + " border-gold bg-gold text-gold-ink";
  const btnGhost =
    btnBase +
    " border-line-2 bg-panel-2 text-muted hover:not-disabled:border-gold hover:not-disabled:text-text";
  const btnDangerGhost =
    btnBase +
    " border-rose/40 text-rose-soft hover:not-disabled:border-rose";
  const btnSm = " px-[11px] py-1.5 text-[12.5px] rounded-md [@media(pointer:coarse)]:min-h-11";
  const iconBtn =
    "grid place-items-center size-11 md:size-8 rounded-md border border-line-2 bg-panel-2 text-muted transition-colors duration-[120ms] hover:not-disabled:border-gold hover:not-disabled:text-text disabled:opacity-35";
  const toastDot: Record<"info" | "warn" | "error", string> = {
    info: "bg-gold text-gold",
    warn: "bg-gold-deep text-gold-deep",
    error: "bg-danger text-danger",
  };
</script>

<div class="font-body text-text min-h-screen">
  <a
    href="#main-content"
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[4000] focus:rounded-md focus:bg-gold focus:px-3 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-gold-ink"
  >{tr("Перейти к содержимому", "Skip to content")}</a>
  <header
    class="sticky top-0 z-[300] border-b border-line bg-panel"
  >
    <div
      class="mx-auto flex min-h-[52px] w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-1 max-md:flex-nowrap max-md:gap-x-3.5 max-md:px-3 max-xs:flex-nowrap max-xs:gap-x-2"
    >
      <button
        type="button"
        class="flex items-center gap-2.5 text-left"
        onclick={() => switchTab("planner")}
        title={t("app.home")}
        aria-label={t("app.home")}
      >
        <span
          class="grid place-items-center"
          aria-hidden="true"
        >
          <svg viewBox="0 0 64 64" width="28" height="28">
            <path d="M16 6h32l14 26-14 26H16L2 32z" fill="var(--color-gold)" />
            <path d="M16 11h32l11.5 21L48 53H16L4.5 32z" fill="var(--color-bg)" />
            <path
              d="M22 25h16l-5-5m9 19H26l5 5"
              fill="none"
              stroke="var(--color-gold)"
              stroke-width="5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
        <span class="flex flex-col max-sm:hidden">
          <span
            class="text-[15px] leading-none font-semibold text-text"
          >
            Hive<span class="text-gold">Swap</span>
          </span>
          <span class="text-faint max-xs:hidden mt-[3px] text-[10px] xl:hidden">
            Bee Swarm Simulator · Hive Combos
          </span>
        </span>
      </button>

      <div
        class="inline-flex gap-1 rounded-md border border-line-2 bg-bg p-1 max-xs:min-w-0 max-xs:flex-1"
        aria-label={t("app.sections")}
        role="tablist"
      >
        {#each TABS as tb, i (tb)}
          <button
            bind:this={tabEls[i]}
            type="button"
            id={`tab-${tb}`}
            role="tab"
            aria-selected={tab === tb}
            aria-controls={`panel-${tb}`}
            tabindex={tab === tb ? 0 : -1}
            data-active={tab === tb}
            class="text-muted hover:text-text data-[active=true]:text-gold-ink inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-[13px] py-1.5 text-[13px] font-semibold transition-colors duration-[120ms] hover:bg-panel-3 max-md:min-h-11 data-[active=true]:bg-gold max-sm:px-2 max-sm:text-[12px] max-xs:min-w-0 max-xs:flex-1 max-xs:justify-center"
            onclick={() => switchTab(tb)}
            onkeydown={(e) => onTabKeydown(e, i)}
          >
            {tabLabel(tb)}
            {#if tb === "combos"}
              <span
                class="rounded-md bg-text/15 px-1.5 py-px font-mono text-[10.5px] font-semibold tabular-nums max-sm:hidden"
              >
                {COMBOS.length}
              </span>
            {/if}
          </button>
        {/each}
      </div>

      <div
        class="border-line-2 inline-flex gap-0.5 rounded-md border bg-bg p-1"
        role="group"
        aria-label={t("app.interfaceLanguage")}
      >
        <button
          type="button"
          class="rounded px-[9px] py-[5px] font-mono text-[11px] font-semibold text-muted transition-colors duration-[120ms] hover:text-text data-[active=true]:bg-gold data-[active=true]:text-gold-ink max-md:min-h-11"
          data-active={i18n.lang === "en"}
          aria-pressed={i18n.lang === "en"}
          onclick={() => setLang("en")}
          title="English"
        >
          EN
        </button>
        <button
          type="button"
          class="rounded px-[9px] py-[5px] font-mono text-[11px] font-semibold text-muted transition-colors duration-[120ms] hover:text-text data-[active=true]:bg-gold data-[active=true]:text-gold-ink max-md:min-h-11"
          data-active={i18n.lang === "ru"}
          aria-pressed={i18n.lang === "ru"}
          onclick={() => setLang("ru")}
          title="Русский"
        >
          RU
        </button>
      </div>

      <div
        class="text-muted ml-auto hidden items-center gap-[7px] text-xs whitespace-nowrap xl:flex"
        title={tr(
          "Хайвы сохраняются в localStorage вашего браузера. Скриншоты никуда не отправляются.",
          "Hives are saved in your browser localStorage. Screenshots are never uploaded.",
        )}
      >
        <span
          class="bg-green size-[7px] rounded-full"
          aria-hidden="true"
        ></span>
        {t("app.offlineNote")}
      </div>
    </div>
  </header>

  <main id="main-content">
    {#if tab === "planner"}
      <div
        id="panel-planner"
        role="tabpanel"
        aria-labelledby="tab-planner"
        class="mx-auto w-full max-w-[1560px] px-4 pt-4 pb-4 max-md:px-3 max-md:pt-3 xl:max-w-none xl:pt-3 xl:pb-3"
      >
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0 flex-1">
            <div class="eyebrow xl:hidden">{t("app.eyebrow")}</div>
            <h1
              class="mt-1 text-[clamp(24px,3vw,34px)] leading-tight font-semibold text-text max-md:text-[23px] xl:mt-0 xl:text-[20px]"
            >
              {#if i18n.lang === "ru"}
                Минимум свапов до <span
                  class="text-gold"
                  >нужного хайва</span
                >
              {:else}
                Minimum swaps to <span
                  class="text-gold"
                  >your target hive</span
                >
              {/if}
            </h1>
            <p class="mt-2 max-w-[690px] text-sm leading-[1.55] text-muted max-md:hidden xl:hidden">
              {tr(
                "Слева — ваш хайв, справа — цель. Загрузите скриншоты или соберите вручную: HiveSwap покажет, какие слоты поменять местами, сколько использований Слот-Сваппера нужно и какие Hive Combo загорятся.",
                "Left is your hive, right is the target. Upload screenshots or build them by hand: HiveSwap shows which slots to swap, how many Slot-Swapper uses you need and which Hive Combos will light up.",
              )}
            </p>
          </div>

          <div class="flex flex-col items-end gap-2.5 max-md:items-start max-md:gap-1.5 xl:flex-row xl:items-center">
            <div
              class="flex flex-wrap items-center gap-2"
              role="group"
              aria-label={t("app.hiveSizeAria")}
            >
              <span class="text-muted text-[12.5px] font-bold"
                >{t("app.sizeLabel")}</span
              >
              <div
                class="border-line-2 inline-flex gap-0.5 rounded-md border bg-bg p-1"
              >
                {#each HIVE_SIZES as s (s)}
                  <button
                    type="button"
                    class="rounded px-[11px] py-[5px] font-mono text-[12px] font-semibold tabular-nums text-muted transition-colors duration-[120ms] hover:text-text data-[active=true]:bg-gold data-[active=true]:text-gold-ink max-md:min-h-11"
                    data-active={size === s}
                    aria-pressed={size === s}
                    onclick={() => changeSize(s)}
                    title={s === 25
                      ? t("app.starterHive")
                      : s === 50
                        ? t("app.maxHive")
                        : tr(
                            `Хайв на ${s} слотов (${s / 5} рядов)`,
                            `Hive with ${s} slots (${s / 5} rows)`,
                          )}
                  >
                    {s}
                  </button>
                {/each}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                class={(hasCurrent || hasTarget ? btnPrimary : btnGhost) + btnSm}
                onclick={loadDemo}
                title={tr(
                  "Загрузить готовый пример с комбо в цели",
                  "Load a ready demo with combos in the target",
                )}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path
                    d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z"
                  />
                </svg>
                {t("app.demo")}
              </button>

              <button
                type="button"
                class={btnGhost + btnSm}
                disabled={!hasCurrent}
                onclick={() => openModal({ kind: "publish" })}
                title={tr(
                  "Опубликовать текущий хайв в обзор",
                  "Publish the current hive to the gallery",
                )}
              >
                {tr("Опубликовать хайв", "Publish hive")}
              </button>

              {#if confirmReset}
                <div
                  class="relative inline-flex flex-wrap items-center gap-1.5 rounded-md border border-danger/60 bg-panel-2 px-2 py-1"
                >
                  <span class="text-[12px] font-semibold text-text"
                    >{t("app.resetAll")}?</span
                  >
                  <button
                    type="button"
                    class={btnDangerGhost + btnSm}
                    onclick={doReset}
                  >
                    {tr("Подтвердить", "Confirm")}
                  </button>
                  <button
                    type="button"
                    class={btnGhost + btnSm}
                    onclick={cancelReset}
                  >
                    {tr("Отмена", "Cancel")}
                  </button>
                </div>
              {:else}
                <button
                  type="button"
                  class={btnDangerGhost + btnSm}
                  onclick={armReset}
                  title={tr("Очистить оба хайва", "Clear both hives")}
                >
                  {t("app.resetAll")}
                </button>
              {/if}

              <div class="inline-flex gap-1">
                <button
                  type="button"
                  class={iconBtn}
                  disabled={!hivesStore.canUndo}
                  onclick={handleUndo}
                  title={tr("Отменить (Ctrl+Z)", "Undo (Ctrl+Z)")}
                  aria-label={tr("Отменить", "Undo")}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M9 14L4 9l5-5" /><path
                      d="M4 9h10a6 6 0 0 1 0 12h-3"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  class={iconBtn}
                  disabled={!hivesStore.canRedo}
                  onclick={handleRedo}
                  title={tr("Повторить (Ctrl+Shift+Z)", "Redo (Ctrl+Shift+Z)")}
                  aria-label={tr("Повторить", "Redo")}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M15 14l5-5-5-5" /><path
                      d="M20 9H10a6 6 0 0 0 0 12h3"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>

        <div
          class="mt-4 flex flex-col items-stretch gap-3 md:mt-4 md:grid md:items-start md:gap-4 md:grid-cols-[208px_minmax(0,1fr)_300px] md:[grid-template-areas:'palette_current_plan'_'palette_target_plan'] xl:mt-3 xl:h-[calc(100dvh-128px)] xl:grid-cols-[248px_minmax(0,1fr)_minmax(0,1fr)_344px] xl:grid-rows-[minmax(0,1fr)] xl:gap-4 xl:[grid-template-areas:'palette_current_target_plan']"
        >
          <HivePanel
            id="current"
            eyebrow={t("app.currentEyebrow")}
            title={currentTitle}
            accent="current"
            cells={current}
            {size}
            activeCombos={activeCurrent}
            selectedIdx={selected?.hive === "current" ? selected.idx : null}
            canUndo={hivesStore.canUndo}
            canCopyFromCurrent={false}
            hint={hintCurrent}
            boardMaxScale={wideLayout ? 0.9 : 1}
            {possibleCombosCount}
            onShowPossibleCombos={openBuildableCombos}
            onUndo={handleUndo}
            onClearAll={() => clearHive("current")}
            onOpenImport={() => openModal({ kind: "import", hive: "current" })}
            onOpenNatro={() => openModal({ kind: "natro", hive: "current" })}
            onGiftAll={() => giftAll("current")}
            onCopyFromCurrent={copyCurrentToTarget}
            onCellClick={(idx, e) => handleCellClick("current", idx, e)}
            onCellContextMenu={(idx, e) =>
              handleCellContextMenu("current", idx, e)}
            onCellDrop={(idx, e) => handleCellDrop("current", idx, e)}
            onCellDragStart={(idx, e) => handleCellDragStart("current", idx, e)}
            onCellAction={(idx, e) =>
              handleCellClick("current", idx, e as unknown as MouseEvent)}
            onClearCell={(idx) => clearCell("current", idx)}
            onCellFocus={(idx) => {
              if (!pointerDown) selected = { hive: "current", idx };
            }}
            onOpenCombo={openCombo}
          />
          <HivePanel
            id="target"
            eyebrow={t("app.targetEyebrow")}
            title={targetTitle}
            accent="target"
            cells={target}
            {size}
            activeCombos={activeTarget}
            selectedIdx={selected?.hive === "current" ? null : (selected?.idx ?? null)}
            canUndo={hivesStore.canUndo}
            canCopyFromCurrent={true}
            hint={hintTarget}
            boardMaxScale={wideLayout ? 0.9 : 1}
            onUndo={handleUndo}
            onClearAll={() => clearHive("target")}
            onOpenImport={() => openModal({ kind: "import", hive: "target" })}
            onOpenNatro={() => openModal({ kind: "natro", hive: "target" })}
            onGiftAll={() => giftAll("target")}
            onCopyFromCurrent={copyCurrentToTarget}
            onCellClick={(idx, e) => handleCellClick("target", idx, e)}
            onCellContextMenu={(idx, e) =>
              handleCellContextMenu("target", idx, e)}
            onCellDrop={(idx, e) => handleCellDrop("target", idx, e)}
            onCellDragStart={(idx, e) => handleCellDragStart("target", idx, e)}
            onCellAction={(idx, e) =>
              handleCellClick("target", idx, e as unknown as MouseEvent)}
            onClearCell={(idx) => clearCell("target", idx)}
            onCellFocus={(idx) => {
              if (!pointerDown) selected = { hive: "target", idx };
            }}
            onOpenCombo={openCombo}
          />
          {#key playbackEpoch}
            <PlanPanel
              {current}
              {target}
              {size}
              {plan}
              {activeCurrent}
              {activeTarget}
              {possibleCombosCount}
              onOpenCatalog={openCatalog}
              onOpenBuildable={openBuildableCombos}
              onOpenCombo={openCombo}
              onHintStep={(step) => (hintStep = step)}
              onLoadDemo={loadDemo}
              onOpenImport={() => openModal({ kind: "import", hive: "current" })}
              onBuildManually={buildManually}
            />
          {/key}
      <PaletteDock
        {tool}
        onToolChange={handleToolChange}
        {brush}
        onBrushChange={handleBrushChange}
        {selected}
        {selectedCell}
        selectedHiveLabel={selected?.hive === "current"
          ? currentTitle
          : targetTitle}
        onSelectedCellChange={handleSelectedCellChange}
        onClearSelected={() => {
          if (selected) clearCell(selected.hive, selected.idx);
        }}
        onDeselect={() => (selected = null)}
      />
        </div>
      </div>
    {:else if tab === "combos"}
      <div
        id="panel-combos"
        role="tabpanel"
        aria-labelledby="tab-combos"
        class="mx-auto max-w-[1560px] px-4 pt-4 pb-4 max-md:px-3"
      >
        <h1 class="sr-only">{tabLabel(tab)}</h1>
        <ComboCatalog
          {current}
          {target}
          {size}
          {activeCurrentCodes}
          {activeTargetCodes}
          {hasCurrent}
          focusCode={comboFocus.code}
          focusNonce={comboFocus.nonce}
          presetMode={catalogPreset.mode}
          presetNonce={catalogPreset.nonce}
          onApply={applyCombo}
          onGoPlanner={() => switchTab("planner")}
        />
      </div>
    {:else if tab === "explore"}
      <div
        id="panel-explore"
        role="tabpanel"
        aria-labelledby="tab-explore"
      >
        <ExploreGallery
          onUseAsCurrent={(h) => loadSuggested(h, "current")}
          onUseAsTarget={(h) => loadSuggested(h, "target")}
        />
      </div>
    {:else}
      <div
        id="panel-help"
        role="tabpanel"
        aria-labelledby="tab-help"
        class="mx-auto max-w-[1560px] px-4 pt-4 pb-4 max-md:px-3"
      >
        <h1 class="sr-only">{tabLabel(tab)}</h1>
        <HelpPage
          onGoPlanner={() => switchTab("planner")}
          onGoCatalog={openCatalog}
        />
      </div>
    {/if}
  </main>

  {#if modal?.kind === "import"}
    <ImportModal
      hiveId={modal.hive}
      hiveTitle={modal.hive === "current" ? currentTitle : targetTitle}
      {size}
      onClose={closeModal}
      onApply={(cells) => {
        if (modal?.kind === "import") applyImport(modal.hive, cells);
      }}
    />
  {/if}

  <PublishHiveModal
    open={modal?.kind === "publish"}
    hiveCells={current}
    targetCells={target}
    {size}
    onClose={closeModal}
    onPublished={(h) => {
      closeModal();
      pushToast(
        tr("Хайв опубликован: " + h.name, "Hive published: " + h.name),
        "ok",
      );
    }}
  />

  {#if modal?.kind === "natro"}
    <NatroModal
      hiveId={modal.hive}
      hiveTitle={modal.hive === "current" ? currentTitle : targetTitle}
      currentSize={size}
      cells={modal.hive === "current" ? current : target}
      onClose={closeModal}
      onApply={(entries) => {
        if (modal?.kind === "natro") applyNatro(modal.hive, entries);
      }}
    />
  {/if}

  <div
    class="pointer-events-none fixed right-[18px] bottom-[18px] z-[2000] flex max-w-[min(430px,calc(100vw-36px))] flex-col gap-2 max-md:right-2.5 max-md:bottom-[max(10px,env(safe-area-inset-bottom))]"
    aria-live="polite"
    aria-atomic="false"
  >
    {#each toasts as tm (tm.id)}
      <div
        class="animate-toast-in pointer-events-auto relative flex items-start gap-2 rounded-md border border-line-2 bg-panel-3 px-[13px] py-3 text-text shadow-toast {tm.kind === 'error' ? 'border-danger' : ''}"
      >
        <span
          class="mt-[5px] size-2 flex-none rounded-full border border-line {toastDot[
            tm.kind
          ]}"
          aria-hidden="true"
        ></span>
        <span class="min-w-0 flex-1 text-[13px] leading-snug font-medium">{tm.msg}</span>
        <button
          type="button"
          class="text-muted hover:text-text grid size-8 flex-none place-items-center rounded [@media(pointer:coarse)]:size-11"
          onclick={() => dismissToast(tm.id)}
          aria-label={tr("Закрыть уведомление", "Dismiss notification")}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    {/each}
  </div>
</div>
