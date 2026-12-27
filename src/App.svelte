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
  import { MAX_SIZE, countBees } from "./lib/hive";
  import type { Cell } from "./lib/hive";
  import { hivesStore } from "./lib/hives.svelte";
  import { cellSlot } from "./lib/hivesReducer";
  import {
    beeName,
    formatCount,
    i18n,
    PLURAL_FORMS,
    setLang,
    t,
    type Lang,
    type PluralForms,
  } from "./lib/i18n.svelte";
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
  import AppHeader from "./components/AppHeader.svelte";
  import AppToolbar from "./components/AppToolbar.svelte";
  import ComboCatalog from "./components/ComboCatalog.svelte";
  import ExploreGallery from "./components/ExploreGallery.svelte";
  import HelpPage from "./components/HelpPage.svelte";
  import HivePair from "./components/HivePair.svelte";
  import ModalHost from "./components/ModalHost.svelte";
  import PaletteDock from "./components/PaletteDock.svelte";
  import PlanPanel from "./components/PlanPanel.svelte";
  import ToastViewport from "./components/ToastViewport.svelte";

  const EMPTY_SLOTS: Record<Lang, PluralForms> = {
    en: { one: 'slot is empty', other: 'slots are empty' },
    ru: { one: 'слот пуст', few: 'слота пусты', many: 'слотов пусты', other: 'слотов пусты' },
  };

  type Tab = "planner" | "combos" | "help" | "explore";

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
      ? t("app.tabExplore")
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
      t("app.copiedFromHive", { side: srcHive === "current" ? t("app.hiveCurrentGenitive") : t("app.hiveTargetGenitive"), bee: beeName(bee, i18n.lang), slot: idx + 1 }),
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
        t("app.pickBeeFirst"),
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
          t("app.slotsHiddenAbove", { size: nextSize }),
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
      t("app.demoLoaded", { size: formatCount(i18n.lang, 50, PLURAL_FORMS.slots[i18n.lang]), combos: formatCount(i18n.lang, d.combos.length, PLURAL_FORMS.combos[i18n.lang]) }),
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
        t("app.suggestedLoaded", { name: h.name, side: mode === "current" ? t("import.hiveCurrentWord") : t("import.hiveTargetWord"), size: formatCount(i18n.lang, h.size, PLURAL_FORMS.slots[i18n.lang]) }),
        "ok",
      );
    } catch {
      pushToast(
        t("app.suggestedLoadFailed", { name: h.name, side: mode === "current" ? t("import.hiveCurrentWord") : t("import.hiveTargetWord") }),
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
      t("app.targetEqualsCurrent"),
      "ok",
    );
  }

  function clearHive(hive: HiveId): void {
    const had = countBees(hive === "current" ? current : target, size) > 0;
    hivesStore.dispatch({ type: "clearHive", hive });
    if (selected?.hive === hive) selected = null;
    if (had) {
      pushToast(
        t("app.hiveCleared", { side: hive === "current" ? t("app.hiveCurrentNom") : t("app.hiveTargetNom") }),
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
        t("app.giftedRemoved", { count: formatCount(i18n.lang, filled) }),
        "info",
      );
    } else {
      pushToast(
        t("app.giftedAllMarked", { count: formatCount(i18n.lang, filled) }),
        "ok",
      );
    }
  }

  function applyNatro(hive: HiveId, entries: NatroEntry[]): void {
    const total = entries.reduce((s, e) => s + e.count, 0);
    const needed = hiveSizeForTotal(total);
    if (!needed) {
      pushToast(
        t("app.natroTooManyBees"),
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
        ? t("app.natroSizeIncreased", { size: formatCount(i18n.lang, nextSize, PLURAL_FORMS.slots[i18n.lang]) })
        : "";
    pushToast(
      t("app.natroImported", { hive: hiveLabel, count: formatCount(i18n.lang, total, PLURAL_FORMS.bees[i18n.lang]), sizeNote }),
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
        t("app.comboDoesNotFit", { name: combo.name, size: formatCount(i18n.lang, size, PLURAL_FORMS.slots[i18n.lang]) }),
        "warn",
      );
      return;
    }
    hivesStore.dispatch({ type: "setCells", hive: "target", cells: res.cells });
    selected = null;
    const bits = [
      res.active && res.lostCombos.length === 0
        ? t("app.comboAddedToTarget", { name: combo.name })
        : t("app.comboStampedInactive", { name: combo.name }),
    ];
    if (res.matched)
      bits.push(t("app.comboInPlace", { count: formatCount(i18n.lang, res.matched) }));
    if (res.giftedAdded)
      bits.push(
        t("app.comboGiftedAdded", { count: formatCount(i18n.lang, res.giftedAdded) }),
      );
    if (res.mutationChanged)
      bits.push(
        t("app.comboMutationsApplied", { count: formatCount(i18n.lang, res.mutationChanged) }),
      );
    if (res.destroyedMutations)
      bits.push(
        t("app.comboMutationsOverwritten", { count: formatCount(i18n.lang, res.destroyedMutations) }),
      );
    if (obtainSteps.length) {
      const counts = new Map<string, number>();
      for (const s of obtainSteps)
        counts.set(s.bee, (counts.get(s.bee) ?? 0) + 1);
      const list = [...counts]
        .map(([bee, n]) => `${n}× ${beeName(bee, i18n.lang)}`)
        .join(", ");
      bits.push(t("app.comboObtain", { list }));
    }
    if (stepCount > 0)
      bits.push(
        t("app.comboStepsFromCurrent", { count: formatCount(i18n.lang, stepCount) }),
      );
    if (res.swapped)
      bits.push(
        t("app.comboMovedFromSlots", { count: formatCount(i18n.lang, res.swapped) }),
      );
    if (res.overwritten)
      bits.push(
        t("app.comboOverwritten", { count: formatCount(i18n.lang, res.overwritten) }),
      );
    if (res.emptyFilled)
      bits.push(
        t("app.comboIntoEmpty", { count: formatCount(i18n.lang, res.emptyFilled) }),
      );
    const lostBees = res.overwritten > 0 || obtainSteps.length > 0;
    let extra = "";
    if (!res.active) {
      extra = t("app.comboOverlapExtra");
    } else if (obtainSteps.length > 0) {
      extra = t("app.comboNewBeesExtra");
    } else if (lostBees) {
      extra = t("app.comboBeeSetChangedExtra");
    } else if (res.swapped > 0 || res.emptyFilled > 0) {
      extra = t("app.comboPlanUpdatedExtra");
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
        ? t("app.importSavedWithEmpty", { side: hive === "current" ? t("import.hiveCurrentWord") : t("import.hiveTargetWord"), title: slotTitle, bees: formatCount(i18n.lang, n, PLURAL_FORMS.bees[i18n.lang]), empty: formatCount(i18n.lang, empty, EMPTY_SLOTS[i18n.lang]) })
        : t("app.importSaved", { side: hive === "current" ? t("import.hiveCurrentWord") : t("import.hiveTargetWord"), title: slotTitle, bees: formatCount(i18n.lang, n, PLURAL_FORMS.bees[i18n.lang]) }),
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

</script>

<div class="font-body text-text min-h-screen">
  <AppHeader
    {tab}
    lang={i18n.lang}
    combosCount={COMBOS.length}
    onHome={() => switchTab("planner")}
    onSelectTab={switchTab}
    onSetLang={setLang}
    tabLabel={tabLabel}
  />

  <main id="main-content">
    {#if tab === "planner"}
      <div
        id="panel-planner"
        role="tabpanel"
        aria-labelledby="tab-planner"
        class="mx-auto w-full max-w-[1560px] px-4 pt-4 pb-4 max-md:px-3 max-md:pt-3 xl:max-w-none xl:pt-3 xl:pb-3"
      >
        <AppToolbar
          {size}
          {hasCurrent}
          {hasTarget}
          {confirmReset}
          canUndo={hivesStore.canUndo}
          canRedo={hivesStore.canRedo}
          onChangeSize={changeSize}
          onLoadDemo={loadDemo}
          onOpenPublish={() => openModal({ kind: "publish" })}
          onArmReset={armReset}
          onConfirmReset={doReset}
          onCancelReset={cancelReset}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />

        <div
          class="mt-4 flex flex-col items-stretch gap-3 md:mt-4 md:grid md:items-start md:gap-4 md:grid-cols-[208px_minmax(0,1fr)_300px] md:[grid-template-areas:'palette_current_plan'_'palette_target_plan'] xl:mt-3 xl:h-[calc(100dvh-128px)] xl:grid-cols-[248px_minmax(0,1fr)_minmax(0,1fr)_344px] xl:grid-rows-[minmax(0,1fr)] xl:gap-4 xl:[grid-template-areas:'palette_current_target_plan']"
        >
          <HivePair
            {current}
            {target}
            {size}
            {activeCurrent}
            {activeTarget}
            {currentTitle}
            {targetTitle}
            {selected}
            {hintCurrent}
            {hintTarget}
            boardMaxScale={wideLayout ? 0.9 : 1}
            {possibleCombosCount}
            canUndo={hivesStore.canUndo}
            onShowPossibleCombos={openBuildableCombos}
            onUndo={handleUndo}
            onClearHive={clearHive}
            onOpenImport={(hive) => openModal({ kind: "import", hive })}
            onOpenNatro={(hive) => openModal({ kind: "natro", hive })}
            onGiftAll={giftAll}
            onCopyFromCurrent={copyCurrentToTarget}
            onCellClick={handleCellClick}
            onCellContextMenu={handleCellContextMenu}
            onCellDrop={handleCellDrop}
            onCellDragStart={handleCellDragStart}
            onClearCell={clearCell}
            onCellFocus={(hive, idx) => {
              if (!pointerDown) selected = { hive, idx };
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

  <ModalHost
    {modal}
    {currentTitle}
    {targetTitle}
    {size}
    {current}
    {target}
    onClose={closeModal}
    onApplyImport={applyImport}
    onApplyNatro={applyNatro}
    onPublished={(h) => {
      closeModal();
      pushToast(t("app.hivePublished", { name: h.name }), "ok");
    }}
  />

  <ToastViewport {toasts} onDismiss={dismissToast} />
</div>
