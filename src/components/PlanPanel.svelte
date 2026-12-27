<script lang="ts">
  import { untrack } from "svelte";
  import type { ActiveCombo } from "../lib/combos";
  import { findActiveCombos } from "../lib/combos";
  import type { KeyCount, PlanResult, SwapStep } from "../lib/solver";
  import { simulateStates } from "../lib/solver";
  import type { Cell } from "../lib/hive";
  import { countBees, parseKey } from "../lib/hive";
  import { BEE_ICON } from "../lib/beeAssets";
  import HiveBoard from "./HiveBoard.svelte";
  import { beeName, plural, PLURAL_FORMS } from "../lib/i18n/index";
  import { i18n, t } from "../lib/i18n.svelte";
  import { pushToast } from "../lib/toasts.svelte";
  import {
    buildStepViews,
    formatDiffCount,
    formatPlanText,
    formatStepValueText,
    tokenBadges,
    planResetToken,
  } from "../lib/planView";

  interface Props {
    current: Cell[];
    target: Cell[];
    size: number;
    plan: PlanResult;
    activeCurrent: ActiveCombo[];
    activeTarget: ActiveCombo[];
    /** Combos buildable from the current hive's bees only. */
    possibleCombosCount: number;
    onOpenCatalog: () => void;
    onOpenBuildable: () => void;
    onOpenCombo: (code: string) => void;
    onToast?: (msg: string, kind?: "ok" | "warn" | "info") => void;
    /** Reports which swap step should be highlighted on the hives (0-based), or null. */
    onHintStep: (step: number | null) => void;
    /** Optional App-level CTAs for the empty onboarding state. */
    onLoadDemo?: () => void;
    onOpenImport?: () => void;
    onBuildManually?: () => void;
  }

  let {
    current,
    target,
    size,
    plan,
    activeCurrent,
    activeTarget,
    possibleCombosCount,
    onOpenCatalog,
    onOpenBuildable,
    onOpenCombo,
    onToast,
    onHintStep,
    onLoadDemo,
    onOpenImport,
    onBuildManually,
  }: Props = $props();

  const btnBase =
    "inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-[13px] font-semibold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] disabled:opacity-40 disabled:cursor-not-allowed [@media(pointer:coarse)]:min-h-11";
  const btnPrimary =
    btnBase + " border-gold bg-gold text-gold-ink hover:bg-gold-2";
  const btnGhost =
    btnBase +
    " border-line-2 bg-panel-2 text-muted hover:border-gold hover:text-text";
  const btnGhostSm = btnGhost + " px-2.5 py-1.5 text-[12px] rounded-md";
  const btnPrimarySm = btnPrimary + " px-2.5 py-1.5 text-[12px] rounded-md";

  // Autoplay must not start when the system requests reduced motion.
  let reducedMotion = $state(false);
  $effect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    )
      return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => (reducedMotion = mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  });

  let step = $state(0);
  let playing = $state(false);
  let hoverStep = $state<number | null>(null);
  let focusStep = $state<number | null>(null);
  let listEl: HTMLDivElement | undefined = $state();

  const stepsCount = $derived(plan.swaps.length);
  const safeStep = $derived(Math.max(0, Math.min(step, stepsCount)));

  // Track plan explicitly; only the state writes are untracked (QR-65 F1).
  let lastResetToken: string | undefined;
  $effect(() => {
    const token = planResetToken(plan);
    untrack(() => {
      if (lastResetToken === undefined) {
        lastResetToken = token;
        return;
      }
      if (token === lastResetToken) return;
      lastResetToken = token;
      step = 0;
      playing = false;
      hoverStep = null;
      focusStep = null;
    });
  });

  $effect(() => {
    if (!playing) return;
    if (step >= stepsCount) {
      playing = false;
      return;
    }
    const tmr = window.setTimeout(() => {
      step = Math.min(stepsCount, step + 1);
    }, 950);
    return () => window.clearTimeout(tmr);
  });

  const states = $derived(
    plan.feasible ? simulateStates(current, plan.swaps) : [current],
  );
  const stepViews = $derived(buildStepViews(states, plan.swaps, i18n.lang));
  const playerCells = $derived(states[safeStep] ?? current);
  // Cache findActiveCombos per step (F8): revisiting a step during slider drag
  // or autoplay does not rescan the 6,211 precomputed placements.
  let comboCache:
    | { states: Cell[][]; size: number; byStep: Map<number, ActiveCombo[]> }
    | undefined;
  const playerCombos = $derived.by(() => {
    if (
      !comboCache ||
      comboCache.states !== states ||
      comboCache.size !== size
    ) {
      comboCache = { states, size, byStep: new Map() };
    }
    let hit = comboCache.byStep.get(safeStep);
    if (!hit) {
      hit = findActiveCombos(playerCells, size);
      comboCache.byStep.set(safeStep, hit);
    }
    return hit;
  });
  const lastSwap: SwapStep | undefined = $derived(
    safeStep > 0 ? plan.swaps[safeStep - 1] : undefined,
  );

  const filledCur = $derived(countBees(current, size));
  const filledTgt = $derived(countBees(target, size));
  const bothEmpty = $derived(filledCur === 0 && filledTgt === 0);

  const gained = $derived(
    activeTarget.filter((c) => !activeCurrent.some((x) => x.code === c.code)),
  );
  const lost = $derived(
    activeCurrent.filter((c) => !activeTarget.some((x) => x.code === c.code)),
  );
  const kept = $derived(
    activeTarget.filter((c) => activeCurrent.some((x) => x.code === c.code)),
  );

  // Mouse hover and keyboard focus are tracked separately (F7) so a stale hint
  // cannot survive when both fire on different steps.
  const hoverIdx = $derived(
    (hoverStep != null && hoverStep < stepsCount ? hoverStep : null) ??
      (focusStep != null && focusStep < stepsCount ? focusStep : null),
  );
  const activeHintIdx = $derived(
    hoverIdx ?? (safeStep > 0 && safeStep <= stepsCount ? safeStep - 1 : null),
  );

  $effect(() => {
    const idx = activeHintIdx;
    untrack(() => onHintStep(idx));
  });
  $effect(() => {
    return () => untrack(() => onHintStep(null));
  });

  $effect(() => {
    const idx = safeStep - 1;
    if (idx < 0 || !listEl) return;
    const el = listEl.querySelector('[data-step-index="' + idx + '"]');
    if (el) el.scrollIntoView({ block: "nearest", behavior: "auto" });
  });

  function notify(msg: string, kind: "ok" | "warn" | "info" = "ok") {
    (onToast ?? pushToast)(msg, kind);
  }

  async function copyPlan() {
    const text = formatPlanText({
      current,
      plan,
      size,
      activeCurrent,
      activeTarget,
      lang: i18n.lang,
    });
    const okMsg = t("plan.copied");
    try {
      await navigator.clipboard.writeText(text);
      notify(okMsg, "ok");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      ta.remove();
      notify(ok ? okMsg : t("plan.copyFailed"), ok ? "ok" : "warn");
    }
  }
</script>

<aside
  class="panel-card text-text relative flex min-w-0 flex-col gap-3 p-4 [grid-area:plan] max-md:order-3 max-md:p-3 md:sticky md:top-[92px] md:max-h-[calc(100dvh-108px)] md:self-start md:overflow-y-auto xl:h-full xl:min-h-0 xl:overflow-y-auto [&>*]:flex-none"
  aria-label={t("plan.swapPlan")}
>
  <div class="flex flex-wrap items-start justify-between gap-2">
    <div>
      <div class="eyebrow">{t("plan.result")}</div>
      <h2 class="text-text mt-1 text-[16px] leading-tight font-semibold">
        {t("plan.swapPlan")}
      </h2>
    </div>
    {#if !bothEmpty}
      <button
        type="button"
        class={btnGhostSm}
        onclick={copyPlan}
        title={t("plan.copyAsText")}
      >
        <svg
          class="size-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect x="9" y="9" width="12" height="12" rx="2" /><path
            d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
          />
        </svg>
        {t("action.copy")}
      </button>
    {/if}
  </div>

  {#if filledCur > 0}
    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        class="text-muted hover:text-gold-soft inline-flex min-h-11 items-center gap-1.5 px-0.5 text-[12.5px] font-bold transition-colors duration-[120ms] md:min-h-0"
        onclick={onOpenBuildable}
        title={t("plan.buildableTitle")}
      >
        <svg
          class="size-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M12 2 20 6.5v11L12 22 4 17.5v-11L12 2Z" /><path
            d="M12 7v10M7.5 9.5l9 5M16.5 9.5l-9 5"
          />
        </svg>
        {t("plan.combosFromMyBeesCount", { count: possibleCombosCount })}
      </button>
      <span class="text-faint text-[11.5px] font-semibold">
        {t("plan.treatsAllowed")}
      </span>
    </div>
  {/if}

  {#if bothEmpty}
    <div
      class="rounded-card border-line bg-panel-2/60 flex flex-col items-start gap-[9px] border-2 border-dashed px-3 py-3"
    >
      <svg
        class="text-gold-deep size-8"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 2 20 6.5v11L12 22 4 17.5v-11L12 2Z" /><path
          d="M12 7v10M7.5 9.5l9 5M16.5 9.5l-9 5"
        />
      </svg>
      <h3 class="text-text text-[15px] font-semibold">
        {t("plan.startWithHives")}
      </h3>
      <p class="text-muted text-[13px] leading-[1.55]">
        {t("plan.startHivesLead")}<b class="text-gold"
          >{t("plan.startHivesCurrent")}</b
        >{t("plan.startHivesBetween")}<b class="text-gold"
          >{t("plan.startHivesTarget")}</b
        >{t("plan.startHivesTail")}
      </p>
      {#if onLoadDemo || onOpenImport || onBuildManually}
        <div class="mt-1 flex w-full flex-col gap-2">
          {#if onLoadDemo}
            <button
              type="button"
              class={btnPrimary + " min-h-11 w-full"}
              onclick={onLoadDemo}>{t("plan.loadDemo")}</button
            >
          {/if}
          {#if onOpenImport}
            <button
              type="button"
              class={btnGhost + " min-h-11 w-full"}
              onclick={onOpenImport}>{t("plan.importScreenshot")}</button
            >
          {/if}
          {#if onBuildManually}
            <button
              type="button"
              class={btnGhost + " min-h-11 w-full"}
              onclick={onBuildManually}>{t("plan.buildManually")}</button
            >
          {/if}
        </div>
      {/if}
      <p class="text-muted text-[12.5px]">{t("plan.quickStart")}</p>
      <button type="button" class={btnGhost} onclick={onOpenCatalog}
        >{t("plan.open204Combos")}</button
      >
    </div>
  {/if}

  {#if !bothEmpty && plan.feasible}
    <div
      class="border-line-2 bg-panel-2 flex items-center gap-[13px] rounded-md border px-3 py-3"
    >
      <div
        class="text-plan-num text-text min-w-14 text-center font-mono font-semibold tabular-nums"
      >
        {stepsCount}
      </div>
      <div class="min-w-0 flex-1">
        <div class="text-text text-[14px] leading-[1.3] font-semibold">
          {#if stepsCount === 0}
            {t("plan.noSwapsNeeded")}
          {:else}
            {plural(i18n.lang, stepsCount, PLURAL_FORMS.swapUses[i18n.lang])}
          {/if}
        </div>
        {#if !(stepsCount === 0 && plan.abortReason === "exact")}
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            <span
              class="chip !cursor-default {plan.abortReason === 'exact'
                ? 'border-gold bg-gold text-gold-ink'
                : 'border-hazard/60 text-hazard-soft'}"
            >
              {plan.abortReason === "exact"
                ? t("plan.exactBadge")
                : t("plan.validPlanBadge")}
            </span>
            {#if plan.abortReason !== "exact"}
              <span
                class="chip border-line-2 text-muted !cursor-default font-mono"
                title={t("plan.solverStopReason", { reason: plan.abortReason })}
              >
                {plan.abortReason}
              </span>
            {/if}
          </div>
        {/if}
      </div>
    </div>

    <div class="grid grid-cols-3 gap-[7px]">
      <div
        class="border-line-2 bg-panel-2 flex flex-col items-center gap-px rounded-md border px-1 py-[7px] pb-1.5"
      >
        <span
          class="text-text font-mono text-[16px] leading-[1.2] font-semibold tabular-nums"
          >{plan.matched}</span
        >
        <span class="text-muted text-[11px]">{t("plan.matched")}</span>
      </div>
      <div
        class="border-line-2 bg-panel-2 flex flex-col items-center gap-px rounded-md border px-1 py-[7px] pb-1.5"
      >
        <span
          class="text-text font-mono text-[16px] leading-[1.2] font-semibold tabular-nums"
          >{plan.mismatched}</span
        >
        <span class="text-muted text-[11px]">{t("plan.mismatched")}</span>
      </div>
      <div
        class="border-line-2 bg-panel-2 flex flex-col items-center gap-px rounded-md border px-1 py-[7px] pb-1.5"
      >
        <span
          class="text-text font-mono text-[16px] leading-[1.2] font-semibold tabular-nums"
          >{plan.cycleCount}</span
        >
        <span class="text-muted text-[11px]"
          >{plural(
            i18n.lang,
            plan.cycleCount,
            PLURAL_FORMS.cycles[i18n.lang],
          )}</span
        >
      </div>
    </div>

    {#if stepsCount === 0}
      <div
        class="rounded-control border-green/40 bg-panel-2 text-text border px-[13px] py-[11px] text-[13px] leading-[1.45]"
      >
        <b class="text-gold-soft">{t("plan.alreadyMatchesLead")}</b>{t(
          "plan.alreadyMatchesTail",
        )}
      </div>
    {/if}

    {#if stepsCount > 0}
      <div
        class="border-line-2 bg-panel-2 flex flex-col gap-[7px] rounded-md border px-2.5 py-2.5 xl:order-5"
      >
        {#if safeStep > 0}
          <div
            class="pointer-events-none mx-auto w-full max-md:max-w-[240px] xl:w-[96px]"
          >
            <HiveBoard
              cells={playerCells}
              {size}
              combos={playerCombos}
              maxScale={0.85}
              showNumbers
              highlight={lastSwap ? [lastSwap.a, lastSwap.b] : []}
              ariaLabel={t("plan.hiveAfterSwaps", {
                step: safeStep,
                total: stepsCount,
              })}
            />
          </div>
        {/if}
        <div class="flex flex-col gap-[7px]">
          <div class="text-muted text-center text-[12.5px] tabular-nums">
            {t("plan.afterStepLead")}<b class="text-gold-soft">{safeStep}</b>{t(
              "plan.afterStepBetween",
            )}<b class="text-gold-soft">{stepsCount}</b>
            {#if playerCombos.length > 0}
              <span class="text-green-soft font-bold">
                · {t("plan.combosCount", { count: playerCombos.length })}</span
              >
            {/if}
          </div>
          <input
            class="accent-gold w-full cursor-pointer"
            type="range"
            min={0}
            max={stepsCount}
            value={safeStep}
            step={1}
            oninput={(e) => {
              playing = false;
              step = Number(e.currentTarget.value);
            }}
            aria-label={t("plan.stepAria")}
            aria-valuetext={formatStepValueText(safeStep, stepViews, i18n.lang)}
          />
          <div class="flex flex-wrap justify-center gap-1.5">
            <button
              type="button"
              class={btnGhostSm + " h-11"}
              onclick={() => {
                playing = false;
                step = 0;
              }}
              disabled={safeStep === 0}
              aria-label={t("plan.start")}
            >
              <svg
                class="size-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M6 5v14M19 5l-9 7 9 7V5Z" />
              </svg>
              {t("plan.start")}
            </button>
            <button
              type="button"
              class={btnGhostSm + " h-11"}
              onclick={() => {
                playing = false;
                step = Math.max(0, step - 1);
              }}
              disabled={safeStep === 0}
              aria-label={t("plan.prev")}
            >
              <svg
                class="size-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
              {t("plan.prev")}
            </button>
            <button
              type="button"
              class={btnPrimarySm + " h-11"}
              onclick={() => {
                if (step >= stepsCount) step = 0;
                playing = !playing;
              }}
              disabled={reducedMotion}
              title={reducedMotion ? t("plan.autoplayDisabled") : undefined}
            >
              {#if playing}
                <svg
                  class="size-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <path d="M8 5v14M16 5v14" />
                </svg>
                {t("plan.pause")}
              {:else}
                <svg
                  class="size-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M6 4l14 8-14 8V4Z" />
                </svg>
                {step >= stepsCount ? t("plan.replay") : t("plan.play")}
              {/if}
            </button>
            <button
              type="button"
              class={btnGhostSm + " h-11"}
              onclick={() => {
                playing = false;
                step = Math.min(stepsCount, step + 1);
              }}
              disabled={safeStep >= stepsCount}
              aria-label={t("plan.nextStepAria")}
            >
              {t("plan.stepArrow")}
            </button>
          </div>
        </div>
      </div>

      <div
        class="flex flex-wrap items-baseline justify-between gap-2 xl:order-4"
      >
        <h3 class="text-text text-[14px] leading-tight font-semibold">
          {t("plan.swapOrder")}
        </h3>
        <span class="text-muted text-[12.5px] font-semibold">
          {t("plan.hoverHint")}
        </span>
      </div>
      <div
        class="flex max-h-[318px] flex-col gap-1.5 overflow-y-auto pr-[3px] xl:order-4 xl:max-h-[240px]"
        bind:this={listEl}
      >
        {#each stepViews as view (view.index)}
          {const active = $derived(safeStep === view.number)}
          {const done = $derived(safeStep > view.number)}
          {const hovered = $derived(hoverIdx === view.index)}
          <button
            type="button"
            data-step-index={view.index}
            class="text-text hover:bg-panel-3 data-[active=true]:border-gold data-[active=true]:bg-gold/10 data-[hoverhint=true]:border-gold/60 flex w-full items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors duration-[120ms] data-[done=true]:opacity-75 [@media(pointer:coarse)]:min-h-11"
            data-active={active}
            data-done={done}
            data-hoverhint={hovered}
            aria-current={active ? "step" : undefined}
            aria-label={view.ariaLabel}
            onclick={() => {
              playing = false;
              step = view.number;
            }}
            onmouseenter={() => (hoverStep = view.index)}
            onmouseleave={() => {
              if (hoverStep === view.index) hoverStep = null;
            }}
            onfocus={() => (focusStep = view.index)}
            onblur={() => {
              if (focusStep === view.index) focusStep = null;
            }}
            title={view.title}
          >
            <svg
              viewBox="0 0 24 24"
              class="size-[24px] flex-none overflow-visible"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r="9"
                stroke="var(--color-line-2)"
                stroke-width="2"
                fill="var(--color-panel-2)"
              />
              <path
                d="M7 12.5l3.2 3.2L17 8.5"
                stroke="var(--color-gold)"
                stroke-width="3"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="transition-[stroke-dashoffset] duration-[120ms] [stroke-dasharray:24] {done
                  ? '[stroke-dashoffset:0]'
                  : '[stroke-dashoffset:24]'}"
              />
            </svg>
            <span
              class="grid size-[25px] flex-none place-items-center rounded-lg border text-xs font-extrabold tabular-nums {active ||
              hovered
                ? 'border-gold-deep bg-gold text-gold-ink'
                : 'border-line-2 bg-panel-2 text-muted font-mono'}"
            >
              {view.number}
            </span>
            <span class="flex min-w-0 flex-1 items-center gap-[5px]">
              <span
                class="border-line-2 bg-panel-2 text-text flex min-w-0 flex-1 items-center gap-1 overflow-hidden rounded-md border px-1 py-0.5 pl-1 transition-colors duration-[120ms] {hovered
                  ? 'border-gold'
                  : ''}"
              >
                <span
                  class="bg-gold text-gold-ink grid size-[19px] flex-none place-items-center rounded-full font-mono text-[10px] leading-none font-semibold"
                  aria-hidden="true">A</span
                >
                <span
                  class="border-line-2 bg-bg text-muted flex-none rounded-md border px-[5px] py-px font-mono text-[10.5px] font-semibold whitespace-nowrap tabular-nums"
                  >{t("plan.slotNumber", { slot: view.a + 1 })}</span
                >
                {#if view.infoA}
                  <img
                    class="bee-tile size-[23px] flex-none rounded-md object-contain p-0.5"
                    src={BEE_ICON[view.infoA.bee]}
                    alt=""
                  />
                {/if}
                <span
                  class="max-xs:text-[10.5px] min-w-0 truncate text-[11.5px] font-semibold whitespace-nowrap md:hidden"
                  >{view.nameA}</span
                >
                {#if view.badgeA.gifted}
                  <span
                    class="text-gold-pale flex-none text-[11px] font-bold"
                    title={t("hive.giftedBee")}>{view.badgeA.gifted}</span
                  >
                {/if}
                {#if view.badgeA.mutation}
                  <span
                    class="text-gold-ink flex-none rounded-full px-1 py-px text-[9.5px] leading-none font-bold"
                    style="background: {view.badgeA.mutationColor}"
                    title={view.badgeA.mutationTitle}
                    >{view.badgeA.mutation}</span
                  >
                {/if}
              </span>
              <span
                class="text-faint flex-none text-[15px] font-semibold"
                aria-hidden="true">⇄</span
              >
              <span
                class="border-line-2 bg-panel-2 text-text flex min-w-0 flex-1 items-center gap-1 overflow-hidden rounded-md border px-1 py-0.5 pl-1 transition-colors duration-[120ms] {hovered
                  ? 'border-gold'
                  : ''}"
              >
                <span
                  class="bg-text text-bg grid size-[19px] flex-none place-items-center rounded-full font-mono text-[10px] leading-none font-semibold"
                  aria-hidden="true">B</span
                >
                <span
                  class="border-line-2 bg-bg text-muted flex-none rounded-md border px-[5px] py-px font-mono text-[10.5px] font-semibold whitespace-nowrap tabular-nums"
                  >{t("plan.slotNumber", { slot: view.b + 1 })}</span
                >
                >
                {#if view.infoB}
                  <img
                    class="bee-tile size-[23px] flex-none rounded-md object-contain p-0.5"
                    src={BEE_ICON[view.infoB.bee]}
                    alt=""
                  />
                {/if}
                <span
                  class="max-xs:text-[10.5px] min-w-0 truncate text-[11.5px] font-semibold whitespace-nowrap md:hidden"
                  >{view.nameB}</span
                >
                {#if view.badgeB.gifted}
                  <span
                    class="text-gold-pale flex-none text-[11px] font-bold"
                    title={t("hive.giftedBee")}>{view.badgeB.gifted}</span
                  >
                {/if}
                {#if view.badgeB.mutation}
                  <span
                    class="text-gold-ink flex-none rounded-full px-1 py-px text-[9.5px] leading-none font-bold"
                    style="background: {view.badgeB.mutationColor}"
                    title={view.badgeB.mutationTitle}
                    >{view.badgeB.mutation}</span
                  >
                {/if}
              </span>
            </span>
          </button>
        {/each}
      </div>
    {/if}

    <details
      class="border-line text-muted border-t pt-[9px] text-[12.5px] leading-[1.5] xl:order-6"
      open={stepsCount > 0 && stepsCount <= 12 && plan.abortReason === "exact"}
    >
      <summary
        class="text-muted hover:text-gold-soft cursor-pointer text-[13px] font-bold select-none"
        >{plan.abortReason === "exact"
          ? t("plan.whyMinimal")
          : t("plan.whySoManySwaps")}</summary
      >
      {#if plan.abortReason === "exact"}
        <p class="mt-1.5">
          {t("plan.edgesIntro")}{" "}
          <b class="text-text tabular-nums">
            {plan.cycleCount}
            {plural(i18n.lang, plan.cycleCount, PLURAL_FORMS.cycles[i18n.lang])}
          </b>{" "}
          {t("plan.ofSizes")}
          {plan.cycleSizes.length ? plan.cycleSizes.join(", ") : "—"}.
        </p>
        <p class="mt-1.5">
          {t("plan.cycleMath", {
            mismatched: plan.mismatched,
            cycles: plan.cycleCount,
            steps: stepsCount,
          })}
        </p>
      {:else}
        <p class="text-gold mt-1.5 font-semibold">{t("plan.budgetNote")}</p>
        <p class="mt-1 font-mono text-[11.5px]">
          {t("plan.stopReasonPrefix")}{plan.abortReason}
        </p>
      {/if}
    </details>
  {/if}

  {#if !bothEmpty && !plan.feasible}
    <div
      class="rounded-control border-rose/40 bg-panel-2 text-text border px-[13px] py-[11px] text-[13px] leading-[1.45]"
    >
      <div class="text-rose-soft mb-[5px] text-sm font-semibold">
        {t("plan.swapsAloneNo")}
      </div>
      <p>
        {t("plan.infeasibleLead")}<b class="text-gold-soft"
          >{t("plan.infeasibleEmphasis")}</b
        >{t("plan.infeasibleTail")}
      </p>
    </div>

    {#snippet diffList(
      entries: KeyCount[],
      title: string,
      kind: "missing" | "extra",
      borderClass: string,
      titleClass: string,
      imgClass: string,
    )}
      {#if entries.length > 0}
        <div
          class="rounded-control {borderClass} bg-panel-2 flex flex-col gap-1.5 border p-[9px] px-2.5"
        >
          <div
            class="{titleClass} text-[11px] font-extrabold tracking-[0.07em] uppercase"
          >
            {title}
          </div>
          {#each entries as m (m.key)}
            {const info = $derived(parseKey(m.key))}
            {const badges = $derived(tokenBadges(info, i18n.lang))}
            {#if info}
              <div
                class="border-line-2 bg-bg flex items-center justify-between gap-2 rounded-md border px-2 py-[5px]"
              >
                <span class="flex min-w-0 flex-wrap items-center gap-1.5">
                  <img
                    class="bee-tile size-7 rounded-lg object-contain p-0.5 {imgClass}"
                    src={BEE_ICON[info.bee]}
                    alt=""
                  />
                  <span class="text-[13px] font-bold"
                    >{beeName(info.bee, i18n.lang)}</span
                  >
                  {#if badges.gifted}
                    <span
                      class="border-gold/40 bg-gold/10 text-gold-pale rounded-full border px-1.5 py-px text-[11px] font-bold"
                      title={t("hive.giftedBee")}
                      >{badges.gifted} {t("label.gifted")}</span
                    >
                  {/if}
                  {#if badges.mutation}
                    <span
                      class="text-gold-ink rounded-full px-1.5 py-px text-[11px] font-bold"
                      style="background: {badges.mutationColor}"
                      title={badges.mutationTitle}
                    >
                      {badges.mutation}
                    </span>
                  {/if}
                </span>
                <span
                  class="text-gold-pale text-xs font-extrabold whitespace-nowrap tabular-nums"
                  >{formatDiffCount(m.count, kind, i18n.lang)}</span
                >
              </div>
            {/if}
          {/each}
        </div>
      {/if}
    {/snippet}

    <div class="flex flex-col gap-2.5 xl:order-6">
      {@render diffList(
        plan.diff.missing,
        t("plan.missingFromCurrent"),
        "missing",
        "border-hazard/40",
        "text-hazard-soft",
        "",
      )}
      {@render diffList(
        plan.diff.extra,
        t("plan.extraInCurrent"),
        "extra",
        "border-rose/40",
        "text-rose-soft",
        "brightness-[0.88] grayscale-[0.45]",
      )}
    </div>

    <p class="text-muted text-[12.5px] font-semibold">
      {t("plan.whatToDo")}
    </p>
    <div class="flex flex-wrap gap-2">
      <a class={btnGhostSm} href="#target-hive-card">{t("action.editTarget")}</a
      >
      <button
        type="button"
        class={btnGhostSm}
        onclick={filledCur > 0 ? onOpenBuildable : onOpenCatalog}
      >
        {filledCur > 0
          ? t("plan.pickFromMyBees", { count: possibleCombosCount })
          : t("action.openCatalog")}
      </button>
    </div>
  {/if}

  {#if filledCur > 0 && filledTgt > 0}
    <div class="border-line flex flex-col gap-2 border-t pt-[11px] xl:order-7">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-text text-[14px] leading-tight font-semibold">
          {t("plan.activeCombos")}
        </h3>
        <span
          class="border-line-2 bg-panel-2 text-muted rounded-md border px-[9px] py-0.5 font-mono text-xs font-semibold tabular-nums"
        >
          {activeCurrent.length} → {activeTarget.length}
        </span>
      </div>
      {#if activeCurrent.length === 0 && activeTarget.length === 0}
        <p class="text-muted text-[12.5px] font-semibold">
          {t("plan.noCombosYet")}
        </p>
      {/if}
      {#each [{ title: t("plan.gain"), combos: gained, sign: "+" }, { title: t("plan.keep"), combos: kept, sign: "=" }, { title: t("plan.lose"), combos: lost, sign: "−" }] as group}
        {#if group.combos.length}
          <div class="flex flex-col gap-1.5">
            <div class="text-muted text-[12px] font-semibold">
              {group.title}
              <span class="text-gold tabular-nums"
                >{group.sign}{group.combos.length}</span
              >
            </div>
            <div class="flex flex-wrap gap-1.5">
              {#each group.combos as c (c.code)}
                <button
                  type="button"
                  class="chip font-semibold"
                  onclick={() => onOpenCombo(c.code)}
                  title={c.combo.name +
                    " (" +
                    c.code +
                    ") — " +
                    c.combo.effect.join("; ")}
                >
                  <span
                    class="size-[9px] rounded-full"
                    style="background: {c.color}"
                  ></span>
                  <span>{c.combo.name}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      {/each}
      {#if activeTarget.length > 0 && gained.length === 0 && lost.length === 0}
        <p class="text-muted text-[12.5px] font-semibold">
          {t("plan.combosUnchanged")}
        </p>
      {/if}
    </div>
  {/if}
</aside>
