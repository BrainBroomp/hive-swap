<script lang="ts">
  import { untrack } from "svelte";
  import type { ActiveCombo } from "../lib/combos";
  import { findActiveCombos } from "../lib/combos";
  import type { PlanResult, SwapStep } from "../lib/solver";
  import { simulateStates } from "../lib/solver";
  import type { Cell } from "../lib/hive";
  import { countBees, parseKey } from "../lib/hive";
  import { MUTATION_BY_ID } from "../data/bees";
  import { BEE_ICON } from "../lib/beeAssets";
  import HiveBoard from "./HiveBoard.svelte";
  import { MUTATION_COLORS } from "../lib/beeVisual";
  import {
    beeName,
    mutationName,
    plural,
    PLURAL_FORMS,
    slotPosition,
  } from "../lib/i18n/index";
  import { i18n, t, tr } from "../lib/i18n.svelte";
  import { pushToast } from "../lib/toasts.svelte";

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

  interface TokenInfo {
    bee: string;
    gifted: boolean;
    mutation: string | null;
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
    "inline-flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-bold leading-[1.2] whitespace-nowrap transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed [@media(pointer:coarse)]:min-h-11";
  const btnPrimary =
    btnBase + " border-gold bg-gold text-gold-ink hover:brightness-105";
  const btnGhost =
    btnBase + " border-paper-ink/40 bg-paper-2/80 text-paper-ink shadow-[0_1px_0_rgba(51,36,26,0.3)] hover:border-gold-deep";
  const btnGhostSm = btnGhost + " px-2.5 py-1.5 text-[12px] rounded-[10px]";
  const btnPrimarySm = btnPrimary + " px-2.5 py-1.5 text-[12px] rounded-[10px]";

  // Autoplay must not start when the system requests reduced motion.
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let step = $state(0);
  let playing = $state(false);
  let hoverStep = $state<number | null>(null);
  let listEl: HTMLDivElement | undefined = $state();

  const stepsCount = $derived(plan.swaps.length);
  const safeStep = $derived(Math.max(0, Math.min(step, stepsCount)));

  $effect(() => {
    untrack(() => plan);
    step = 0;
    playing = false;
    hoverStep = null;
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
  const playerCells = $derived(states[safeStep] ?? current);
  const playerCombos = $derived(findActiveCombos(playerCells, size));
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

  // Hover previews a step; otherwise the selected step stays highlighted until the plan changes.
  const hoverIdx = $derived(
    hoverStep != null && hoverStep < stepsCount ? hoverStep : null,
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

  function tokenInfo(key: string): TokenInfo | null {
    return parseKey(key);
  }

  function notify(msg: string, kind: "ok" | "warn" | "info" = "ok") {
    if (onToast) onToast(msg, kind);
    else pushToast(msg, kind === "ok" ? "info" : kind);
  }

  async function copyPlan() {
    const lines: string[] = [];
    lines.push(
      tr(
        "HiveSwap — план для Bee Swarm Simulator (Slot-Swapper)",
        "HiveSwap — plan for Bee Swarm Simulator (Slot-Swapper)",
      ),
    );
    lines.push(tr("Слотов в хайве: " + size, "Hive size: " + size + " slots"));
    if (plan.feasible) {
      lines.push(
        tr(
          "Минимальное число использований Слот-Сваппера: " + stepsCount,
          "Minimum Slot-Swapper uses: " + stepsCount,
        ),
      );
      lines.push(
        tr(
          "Совпадает слотов: " +
            plan.matched +
            " из " +
            size +
            "; перемешано: " +
            plan.mismatched +
            "; циклов: " +
            plan.cycleCount,
          "Matched slots: " +
            plan.matched +
            " of " +
            size +
            "; mismatched: " +
            plan.mismatched +
            "; cycles: " +
            plan.cycleCount,
        ),
      );
      lines.push("");
      let before: Cell[] = current.map((c) => (c ? { ...c } : null));
      plan.swaps.forEach((s, i) => {
        const ca = before[s.a];
        const cb = before[s.b];
        const na = ca ? beeName(ca.bee, i18n.lang) : tr("пусто", "empty");
        const nb = cb ? beeName(cb.bee, i18n.lang) : tr("пусто", "empty");
        lines.push(
          tr(
            i +
              1 +
              ". Слот " +
              (s.a + 1) +
              " (" +
              na +
              ") ⇄ слот " +
              (s.b + 1) +
              " (" +
              nb +
              ")",
            i +
              1 +
              ". Slot " +
              (s.a + 1) +
              " (" +
              na +
              ") ⇄ slot " +
              (s.b + 1) +
              " (" +
              nb +
              ")",
          ),
        );
        const next = before.slice();
        next[s.a] = cb;
        next[s.b] = ca;
        before = next;
      });
      if (!stepsCount)
        lines.push(
          tr(
            "Хайв уже совпадает с целью — свапы не нужны.",
            "The hive already matches the target — no swaps needed.",
          ),
        );
    } else {
      lines.push(
        tr(
          "Только свапами цель недостижима: набор пчёл отличается.",
          "Target is unreachable with swaps only: the bee sets differ.",
        ),
      );
      const fmt = (info: TokenInfo) =>
        beeName(info.bee, i18n.lang) +
        (info.gifted ? tr(" (подарочная)", " (gifted)") : "") +
        (info.mutation
          ? " [" + mutationName(info.mutation, i18n.lang) + "]"
          : "");
      for (const m of plan.diff.missing) {
        const info = tokenInfo(m.key);
        if (info)
          lines.push(
            tr(
              "Не хватает: " + m.count + "× " + fmt(info),
              "Missing: " + m.count + "× " + fmt(info),
            ),
          );
      }
      for (const m of plan.diff.extra) {
        const info = tokenInfo(m.key);
        if (info)
          lines.push(
            tr(
              "Лишняя: " + m.count + "× " + fmt(info),
              "Extra: " + m.count + "× " + fmt(info),
            ),
          );
      }
    }
    lines.push("");
    const none = tr("нет", "none");
    lines.push(
      tr(
        "Комбо сейчас: " +
          (activeCurrent.length
            ? activeCurrent
                .map((c) => c.combo.name + " [" + c.code + "]")
                .join(", ")
            : none),
        "Combos now: " +
          (activeCurrent.length
            ? activeCurrent
                .map((c) => c.combo.name + " [" + c.code + "]")
                .join(", ")
            : none),
      ),
    );
    lines.push(
      tr(
        "Комбо в цели: " +
          (activeTarget.length
            ? activeTarget
                .map((c) => c.combo.name + " [" + c.code + "]")
                .join(", ")
            : none),
        "Combos in target: " +
          (activeTarget.length
            ? activeTarget
                .map((c) => c.combo.name + " [" + c.code + "]")
                .join(", ")
            : none),
      ),
    );
    const text = lines.join("\n");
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
      notify(
        ok
          ? okMsg
          : tr("Не удалось скопировать план", "Could not copy the plan"),
        ok ? "ok" : "warn",
      );
    }
  }
</script>

<aside
  class="ruled-paper relative flex min-w-0 rotate-[0.4deg] flex-col gap-3 rounded-[255px_18px_225px_18px/18px_225px_18px_255px] border-2 border-paper-ink/70 py-4 pr-4 pb-4 pl-[54px] text-paper-ink shadow-[4px_10px_0_rgba(0,0,0,0.28)] xl:sticky xl:top-[82px] xl:max-h-[calc(100dvh-98px)] xl:overflow-y-auto [&>*]:flex-none"
  aria-label={t("plan.swapPlan")}
>
  <span aria-hidden="true" class="tape-strip tape-strip-pink absolute -top-2 left-[18%] z-[6] h-[24px] w-[118px] -rotate-[3deg]"></span>
  <span aria-hidden="true" class="tape-strip absolute -top-2 right-[10%] z-[6] h-[24px] w-[118px] rotate-[2deg]"></span>
  <div class="flex flex-wrap items-start justify-between gap-2">
    <div>
      <div class="eyebrow">{t("plan.result")}</div>
      <h2 class="font-hand mt-[3px] -rotate-[0.5deg] text-[32px] leading-none text-paper-ink">{t("plan.swapPlan")}</h2>
    </div>
    <button
      type="button"
      class={btnGhostSm}
      onclick={copyPlan}
      title={tr("Скопировать текстовый план", "Copy the plan as text")}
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
  </div>

  {#if filledCur > 0}
    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        class={btnGhostSm + " border-line-strong"}
        onclick={onOpenBuildable}
        title={tr(
          "Показать комбо из пчёл текущего хайва — подарочность и мутации применяются к существующим пчёлам",
          "Show combos from the current hive’s bees — gifted status and mutations are applied to existing bees",
        )}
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
      <span class="text-paper-ink-soft text-[12.5px] font-semibold">
        {tr(
          "из текущих пчёл (подарок и мутация на существующих)",
          "from your current bees (gifts/mutations on existing bees)",
        )}
      </span>
    </div>
  {/if}

  {#if bothEmpty}
    <div
      class="rounded-card flex flex-col items-start gap-[9px] border-2 border-dashed border-paper-ink/40 bg-paper-2/60 px-3 py-3"
    >
      <svg
        class="size-8 text-gold-deep"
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
      <h3 class="font-hand text-[26px] leading-none font-semibold text-paper-ink">
        {t("plan.startWithHives")}
      </h3>
      <p class="text-[13px] leading-[1.55] text-paper-ink-soft">
        {#if i18n.lang === "ru"}
          Слева — ваш <b class="text-[#8a5a00]">текущий</b> хайв, справа —
          <b class="text-[#8a5a00]">целевой</b>. Заполните их скриншотами или
          конструктором, и здесь появится план свапов.
        {:else}
          Left is your <b class="text-[#8a5a00]">current</b> hive, right is the
          <b class="text-[#8a5a00]">target</b>. Fill them from screenshots or
          build them by hand, and the swap plan will appear here.
        {/if}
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
      <p class="text-[12.5px] text-paper-ink-soft">{t("plan.quickStart")}</p>
      <button type="button" class={btnGhost} onclick={onOpenCatalog}
        >{t("plan.open204Combos")}</button
      >
    </div>
  {/if}

  {#if !bothEmpty && plan.feasible}
    <div
      class="rounded-card border-gold/50 bg-panel-2 flex items-center gap-[13px] border px-3 py-3"
    >
      <div
        class="font-display text-plan-num text-gold max-xs:text-[40px] min-w-14 text-center font-extrabold tabular-nums"
      >
        {stepsCount}
      </div>
      <div class="min-w-0 flex-1">
        <div
          class="text-text-bright text-[14.5px] leading-[1.25] font-extrabold"
        >
          {#if stepsCount === 0}
            {t("plan.noSwapsNeeded")}
          {:else}
            {plural(i18n.lang, stepsCount, PLURAL_FORMS.swapUses[i18n.lang])}
          {/if}
        </div>
        {#if !(stepsCount === 0 && plan.exact)}
          <div class="mt-1.5 flex flex-wrap gap-1.5">
            <span
              class="chip !cursor-default {plan.exact
                ? 'border-gold bg-gold text-gold-ink'
                : 'border-hazard/60 text-hazard-soft'}"
            >
              {plan.exact ? t("plan.exactBadge") : t("plan.validPlanBadge")}
            </span>
          </div>
        {/if}
      </div>
    </div>

    <div class="grid grid-cols-3 gap-[7px]">
      <div
        class="rounded-control border-line bg-panel-2 flex flex-col items-center gap-px border px-1 py-[7px] pb-1.5"
      >
        <span
          class="font-display text-gold-soft text-[17px] leading-[1.2] font-bold tabular-nums"
          >{plan.matched}</span
        >
        <span class="text-muted text-[11px]">{tr("совпадает", "matched")}</span>
      </div>
      <div
        class="rounded-control border-line bg-panel-2 flex flex-col items-center gap-px border px-1 py-[7px] pb-1.5"
      >
        <span
          class="font-display text-gold-soft text-[17px] leading-[1.2] font-bold tabular-nums"
          >{plan.mismatched}</span
        >
        <span class="text-muted text-[11px]"
          >{tr("перемешано", "mismatched")}</span
        >
      </div>
      <div
        class="rounded-control border-line bg-panel-2 flex flex-col items-center gap-px border px-1 py-[7px] pb-1.5"
      >
        <span
          class="font-display text-gold-soft text-[17px] leading-[1.2] font-bold tabular-nums"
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
        {#if i18n.lang === "ru"}
          <b class="text-gold-soft">Хайв уже совпадает с целью.</b> Слот-Сваппер не
          нужен — можно сразу играть.
        {:else}
          <b class="text-gold-soft">The hive already matches the target.</b> No Slot-Swapper
          needed — you are good to go.
        {/if}
      </div>
    {/if}

    {#if stepsCount > 0}
      <div
        class="rounded-card border-line bg-input flex flex-col gap-[7px] border px-2.5 pt-2 pb-[11px]"
      >
        <div class="pointer-events-none mx-auto w-full max-w-[322px]">
          <HiveBoard
            cells={playerCells}
            {size}
            combos={playerCombos}
            maxScale={0.62}
            showNumbers
            highlight={lastSwap ? [lastSwap.a, lastSwap.b] : []}
            ariaLabel={tr(
              "Хайв после " + safeStep + " из " + stepsCount + " свапов",
              "Hive after " + safeStep + " of " + stepsCount + " swaps",
            )}
          />
        </div>
        <div class="flex flex-col gap-[7px]">
          <div class="text-muted text-center text-[12.5px] tabular-nums">
            {#if i18n.lang === "ru"}
              После шага <b class="text-gold-soft">{safeStep}</b> из
              <b class="text-gold-soft">{stepsCount}</b>
            {:else}
              After step <b class="text-gold-soft">{safeStep}</b> of
              <b class="text-gold-soft">{stepsCount}</b>
            {/if}
            {#if playerCombos.length > 0}
              <span class="text-green-soft font-bold">
                · {tr(
                  "комбо: " + playerCombos.length,
                  "combos: " + playerCombos.length,
                )}</span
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
            aria-label={tr("Шаг плана", "Plan step")}
          />
          <div class="flex flex-wrap justify-center gap-1.5">
            <button
              type="button"
              class={btnGhostSm + " min-h-11 md:min-h-0"}
              onclick={() => {
                playing = false;
                step = 0;
              }}
              disabled={safeStep === 0}
              aria-label={tr("В начало", "Start")}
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
              {tr("В начало", "Start")}
            </button>
            <button
              type="button"
              class={btnGhostSm + " min-h-11 md:min-h-0"}
              onclick={() => {
                playing = false;
                step = Math.max(0, step - 1);
              }}
              disabled={safeStep === 0}
              aria-label={tr("Назад", "Prev")}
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
              {tr("Назад", "Prev")}
            </button>
            <button
              type="button"
              class={btnPrimarySm + " min-h-11 md:min-h-0"}
              onclick={() => {
                if (step >= stepsCount) step = 0;
                playing = !playing;
              }}
              disabled={reducedMotion}
              title={reducedMotion
                ? tr(
                    "Автопроигрывание отключено при уменьшенной анимации",
                    "Autoplay is disabled with reduced motion",
                  )
                : undefined}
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
                {tr("Пауза", "Pause")}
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
                {step >= stepsCount
                  ? tr("Повторить", "Replay")
                  : tr("Проиграть", "Play")}
              {/if}
            </button>
            <button
              type="button"
              class={btnGhostSm + " min-h-11 md:min-h-0"}
              onclick={() => {
                playing = false;
                step = Math.min(stepsCount, step + 1);
              }}
              disabled={safeStep >= stepsCount}
              aria-label={tr("Шаг вперёд", "Next step")}
            >
              {tr("Шаг →", "Step →")}
            </button>
          </div>
        </div>
      </div>

      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="font-hand text-[24px] leading-none font-semibold text-paper-ink">
          {tr("Порядок свапов", "Swap order")}
        </h3>
        <span class="text-paper-ink-soft text-[12.5px] font-semibold">
          {tr(
            "наведите на шаг — слоты подсветятся на обоих хайвах",
            "hover a step — its slots light up on both hives",
          )}
        </span>
      </div>
      <div
        class="flex max-h-[318px] flex-col gap-1.5 overflow-y-auto pr-[3px] xl:max-h-[360px]"
        bind:this={listEl}
      >
        {#each plan.swaps as s, i}
          {const before = $derived(states[i])}
          {const ca = $derived(before?.[s.a] ?? null)}
          {const cb = $derived(before?.[s.b] ?? null)}
          {const infoA: TokenInfo | null = $derived(
            ca
              ? { bee: ca.bee, gifted: ca.gifted, mutation: ca.mutation }
              : null,
          )}
          {const infoB: TokenInfo | null = $derived(
            cb
              ? { bee: cb.bee, gifted: cb.gifted, mutation: cb.mutation }
              : null,
          )}
          {const active = $derived(safeStep === i + 1)}
          {const done = $derived(safeStep > i + 1)}
          {const hovered = $derived(hoverIdx === i)}
          {const nameA = $derived(
            infoA ? beeName(infoA.bee, i18n.lang) : tr("пусто", "empty"),
          )}
          {const nameB = $derived(
            infoB ? beeName(infoB.bee, i18n.lang) : tr("пусто", "empty"),
          )}
          <button
            type="button"
            data-step-index={i}
            class="rounded-[10px_4px_12px_4px] border border-transparent bg-transparent hover:bg-gold/15 data-[active=true]:border-paper-ink/50 data-[active=true]:bg-gold/25 data-[active=true]:shadow-[2px_2px_0_rgba(51,36,26,0.3)] data-[hoverhint=true]:border-marker-blue/60 flex w-full items-center gap-2 px-2 py-1.5 text-left text-paper-ink transition-colors duration-150 data-[done=true]:opacity-80 [@media(pointer:coarse)]:min-h-11"
            data-active={active}
            data-done={done}
            data-hoverhint={hovered}
            aria-current={active ? "step" : undefined}
            aria-label={tr(
              "Шаг " +
                (i + 1) +
                ": поменять слот " +
                (s.a + 1) +
                " (" +
                nameA +
                ", " +
                slotPosition(s.a, i18n.lang) +
                ") со слотом " +
                (s.b + 1) +
                " (" +
                nameB +
                ", " +
                slotPosition(s.b, i18n.lang) +
                ")",
              "Step " +
                (i + 1) +
                ": swap slot " +
                (s.a + 1) +
                " (" +
                nameA +
                ", " +
                slotPosition(s.a, i18n.lang) +
                ") with slot " +
                (s.b + 1) +
                " (" +
                nameB +
                ", " +
                slotPosition(s.b, i18n.lang) +
                ")",
            )}
            onclick={() => {
              playing = false;
              step = i + 1;
            }}
            onmouseenter={() => (hoverStep = i)}
            onmouseleave={() => {
              if (hoverStep === i) hoverStep = null;
            }}
            onfocus={() => (hoverStep = i)}
            onblur={() => {
              if (hoverStep === i) hoverStep = null;
            }}
            title={tr(
              "После шага " +
                (i + 1) +
                ": слот " +
                (s.a + 1) +
                " (" +
                slotPosition(s.a, i18n.lang) +
                ") и слот " +
                (s.b + 1) +
                " (" +
                slotPosition(s.b, i18n.lang) +
                ")",
              "After step " +
                (i + 1) +
                ": slot " +
                (s.a + 1) +
                " (" +
                slotPosition(s.a, i18n.lang) +
                ") and slot " +
                (s.b + 1) +
                " (" +
                slotPosition(s.b, i18n.lang) +
                ")",
            )}
          >
            <svg
              viewBox="0 0 24 24"
              class="size-[24px] flex-none overflow-visible"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" stroke="var(--color-paper-ink)" stroke-width="2.2" fill="var(--color-paper-2)" />
              <path
                d="M7 12.5l3.2 3.2L17 8.5"
                stroke="var(--color-marker-red)"
                stroke-width="3"
                stroke-linecap="round"
                stroke-linejoin="round"
                class="[stroke-dasharray:24] transition-[stroke-dashoffset] duration-300 {done ? '[stroke-dashoffset:0]' : '[stroke-dashoffset:24]'}"
              />
            </svg>
            <span
              class="grid size-[25px] flex-none place-items-center rounded-lg border text-xs font-extrabold tabular-nums {active ||
              hovered
                ? 'border-gold-deep bg-gold text-gold-ink'
                : 'border-paper-ink/35 bg-paper-2/80 text-paper-ink-soft'}"
            >
              {i + 1}
            </span>
            <span class="flex min-w-0 flex-1 items-center gap-[5px]">
              <span
                class="flex min-w-0 flex-1 items-center gap-1 overflow-hidden rounded-[9px] border border-paper-ink/30 bg-paper-2/85 px-1 py-0.5 pl-1 text-paper-ink {hovered
                  ? 'border-hint-a shadow-[0_0_0_1px_var(--color-hint-a)]'
                  : ''}"
              >
                <span
                  class="grid size-[19px] flex-none -rotate-6 place-items-center rounded-[58%_42%_55%_45%/48%_56%_44%_52%] border-2 border-paper-2 bg-hint-a font-hand text-[14px] leading-none font-semibold text-white shadow-[0_1px_2px_rgba(43,29,18,0.4)]"
                  aria-hidden="true">A</span
                >
                <span
                  class="flex-none rounded-md border border-paper-ink/35 bg-paper px-[5px] py-px text-[10.5px] font-extrabold whitespace-nowrap tabular-nums text-paper-ink"
                  >{tr("Слот " + (s.a + 1), "Slot " + (s.a + 1))}</span
                >
                {#if infoA}
                  <img
                    class="bee-tile size-[23px] flex-none rounded-md object-contain p-0.5"
                    src={BEE_ICON[infoA.bee]}
                    alt=""
                  />
                {/if}
                <span
                  class="max-xs:text-[10.5px] truncate text-[11.5px] font-bold whitespace-nowrap"
                  >{infoA ? beeName(infoA.bee, i18n.lang) : "—"}</span
                >
              </span>
              <span
                class="flex-none text-[15px] font-extrabold text-marker-red"
                aria-hidden="true">⇄</span
              >
              <span
                class="flex min-w-0 flex-1 items-center gap-1 overflow-hidden rounded-[9px] border border-paper-ink/30 bg-paper-2/85 px-1 py-0.5 pl-1 text-paper-ink {hovered
                  ? 'border-hint-b shadow-[0_0_0_1px_var(--color-hint-b)]'
                  : ''}"
              >
                <span
                  class="grid size-[19px] flex-none -rotate-6 place-items-center rounded-[58%_42%_55%_45%/48%_56%_44%_52%] border-2 border-paper-2 bg-hint-b font-hand text-[14px] leading-none font-semibold text-white shadow-[0_1px_2px_rgba(43,29,18,0.4)]"
                  aria-hidden="true">B</span
                >
                <span
                  class="flex-none rounded-md border border-paper-ink/35 bg-paper px-[5px] py-px text-[10.5px] font-extrabold whitespace-nowrap tabular-nums text-paper-ink"
                  >{tr("Слот " + (s.b + 1), "Slot " + (s.b + 1))}</span
                >
                {#if infoB}
                  <img
                    class="bee-tile size-[23px] flex-none rounded-md object-contain p-0.5"
                    src={BEE_ICON[infoB.bee]}
                    alt=""
                  />
                {/if}
                <span
                  class="max-xs:text-[10.5px] truncate text-[11.5px] font-bold whitespace-nowrap"
                  >{infoB ? beeName(infoB.bee, i18n.lang) : "—"}</span
                >
              </span>
            </span>
          </button>
        {/each}
      </div>
    {/if}

    <details
      class="border-paper-ink/25 border-t pt-[9px] text-[12.5px] leading-[1.5] text-paper-ink-soft"
      open={stepsCount > 0 && stepsCount <= 12 && plan.exact}
    >
      <summary
        class="cursor-pointer text-[13px] font-extrabold text-[#8a5a00] select-none"
        >{t("plan.whyMinimal")}</summary
      >
      {#if plan.feasible && plan.exact}
        <p class="mt-1.5">
          {tr(
            "Каждый перемешанный слот — это ребро «стоит пчела A → должна быть B». Так как набор пчёл одинаковый, рёбра распадаются на",
            "Each mismatched slot is an edge “currently bee A → should be B”. Since the bee sets are equal, the edges split into",
          )}{" "}
          <b class="tabular-nums text-paper-ink">
            {plan.cycleCount}
            {plural(i18n.lang, plan.cycleCount, PLURAL_FORMS.cycles[i18n.lang])}
          </b>{" "}
          {tr("размеров", "of sizes")}
          {plan.cycleSizes.length ? plan.cycleSizes.join(", ") : "—"}.
        </p>
        <p class="mt-1.5">
          {tr(
            "Цикл из L слотов решается за L − 1 свапов, поэтому всего " +
              plan.mismatched +
              " − " +
              plan.cycleCount +
              " = " +
              stepsCount +
              ". Один свап увеличивает число циклов максимум на 1, значит меньше " +
              stepsCount +
              " свапов не хватит.",
            "A cycle of L slots takes L − 1 swaps, so the total is " +
              plan.mismatched +
              " − " +
              plan.cycleCount +
              " = " +
              stepsCount +
              ". One swap increases the number of cycles by at most 1, so fewer than " +
              stepsCount +
              " swaps cannot work.",
          )}
        </p>
      {:else if plan.feasible}
        <p class="mt-1.5 font-semibold text-[#8a5a00]">{t("plan.budgetNote")}</p>
      {:else}
        <p class="mt-1.5">
          {tr(
            "У хайвов разные наборы пчёл, поэтому план свапов не строится.",
            "The hives have different bee sets, so no swap plan can be built.",
          )}
        </p>
      {/if}
    </details>
  {/if}

  {#if !bothEmpty && !plan.feasible}
    <div
      class="rounded-control border-rose/40 bg-panel-2 text-text border px-[13px] py-[11px] text-[13px] leading-[1.45]"
    >
      <div class="font-display text-rose-soft mb-[5px] text-sm font-bold">
        {t("plan.swapsAloneNo")}
      </div>
      <p>
        {#if i18n.lang === "ru"}
          Слот-Сваппер меняет пчёл <b class="text-gold-soft">местами</b> и сохраняет
          их уровень, подарок и мутацию. Чтобы получить цель, в хайве должен быть
          ровно тот же набор пчёл. Сейчас наборы различаются:
        {:else}
          Slot-Swapper swaps two bees <b class="text-gold-soft">in place</b> and keeps
          their level, gifted status and mutation. To reach the target, the hive must
          contain exactly the same set of bees. Right now the sets differ:
        {/if}
      </p>
    </div>

    <div class="flex flex-col gap-2.5">
      {#if plan.diff.missing.length > 0}
        <div
          class="rounded-control border-hazard/40 bg-panel-2 flex flex-col gap-1.5 border p-[9px] px-2.5"
        >
          <div
            class="text-hazard-soft text-[11px] font-extrabold tracking-[0.07em] uppercase"
          >
            {t("plan.missingFromCurrent")}
          </div>
          {#each plan.diff.missing as m (m.key)}
            {const info = $derived(tokenInfo(m.key))}
            {#if info}
              <div
                class="border-line-2 bg-input flex items-center justify-between gap-2 rounded-[10px] border px-2 py-[5px]"
              >
                <span class="flex min-w-0 flex-wrap items-center gap-1.5">
                  <img
                    class="bee-tile size-7 rounded-lg object-contain p-0.5"
                    src={BEE_ICON[info.bee]}
                    alt=""
                  />
                  <span class="text-[13px] font-bold"
                    >{beeName(info.bee, i18n.lang)}</span
                  >
                  {#if info.gifted}
                    <span
                      class="border-gold/40 bg-gold/10 text-gold-pale rounded-full border px-1.5 py-px text-[11px] font-bold"
                      title={tr("Подарочная пчела", "Gifted bee")}
                      >★ {tr("подарочная", "gifted")}</span
                    >
                  {/if}
                  {#if info.mutation}
                    <span
                      class="text-gold-ink rounded-full px-1.5 py-px text-[11px] font-bold"
                      style="background: {MUTATION_COLORS[info.mutation] ??
                        'var(--color-violet-2)'}"
                      title={tr(
                        "Мутация: " + mutationName(info.mutation, i18n.lang),
                        "Mutation: " + mutationName(info.mutation, i18n.lang),
                      )}
                    >
                      {MUTATION_BY_ID[info.mutation]?.short ?? info.mutation}
                    </span>
                  {/if}
                </span>
                <span
                  class="text-gold-pale text-xs font-extrabold whitespace-nowrap tabular-nums"
                >
                  {tr("нужно +", "need +")}{m.count}
                  {plural(i18n.lang, m.count, PLURAL_FORMS.bees[i18n.lang])}
                </span>
              </div>
            {/if}
          {/each}
        </div>
      {/if}
      {#if plan.diff.extra.length > 0}
        <div
          class="rounded-control border-rose/40 bg-panel-2 flex flex-col gap-1.5 border p-[9px] px-2.5"
        >
          <div
            class="text-rose-soft text-[11px] font-extrabold tracking-[0.07em] uppercase"
          >
            {t("plan.extraInCurrent")}
          </div>
          {#each plan.diff.extra as m (m.key)}
            {const info = $derived(tokenInfo(m.key))}
            {#if info}
              <div
                class="border-line-2 bg-input flex items-center justify-between gap-2 rounded-[10px] border px-2 py-[5px]"
              >
                <span class="flex min-w-0 flex-wrap items-center gap-1.5">
                  <img
                    class="bee-tile size-7 rounded-lg object-contain p-0.5 brightness-[0.88] grayscale-[0.45]"
                    src={BEE_ICON[info.bee]}
                    alt=""
                  />
                  <span class="text-[13px] font-bold"
                    >{beeName(info.bee, i18n.lang)}</span
                  >
                  {#if info.gifted}
                    <span
                      class="border-gold/40 bg-gold/10 text-gold-pale rounded-full border px-1.5 py-px text-[11px] font-bold"
                      title={tr("Подарочная пчела", "Gifted bee")}
                      >★ {tr("подарочная", "gifted")}</span
                    >
                  {/if}
                  {#if info.mutation}
                    <span
                      class="text-gold-ink rounded-full px-1.5 py-px text-[11px] font-bold"
                      style="background: {MUTATION_COLORS[info.mutation] ??
                        'var(--color-violet-2)'}"
                      title={tr(
                        "Мутация: " + mutationName(info.mutation, i18n.lang),
                        "Mutation: " + mutationName(info.mutation, i18n.lang),
                      )}
                    >
                      {MUTATION_BY_ID[info.mutation]?.short ?? info.mutation}
                    </span>
                  {/if}
                </span>
                <span
                  class="text-gold-pale text-xs font-extrabold whitespace-nowrap tabular-nums"
                  >−{m.count}</span
                >
              </div>
            {/if}
          {/each}
        </div>
      {/if}
    </div>

    <p class="text-paper-ink-soft text-[12.5px] font-semibold">
      {tr(
        "Что делать: достаньте недостающих пчёл (инкубатор / яйца) или поправьте целевой хайв под своих пчёл. Если не хватает только подарочности — одарите существующую пчёлу Звёздным угощением (Star Treat). Если нужна мутация — скормите пчёле Bitterberries до нужной группы (режим «Until Mutation»); чтобы сменить уже имеющуюся группу, сначала используйте Neonberry (1% шанс) или Atomic Treat (гарантия).",
        "What to do: obtain the missing bees (incubator / eggs) or adjust the target hive to your bees. If only gifted status is missing, use a Star Treat on the existing bee. If a mutation is missing, feed the bee Bitterberries until it gets the target group (“Until Mutation”); to change an existing group, use Neonberry (1% chance) or an Atomic Treat (guaranteed) first.",
      )}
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
          ? tr(
              "Подобрать комбо из моих пчёл (" + possibleCombosCount + ")",
              "Pick a combo from my bees (" + possibleCombosCount + ")",
            )
          : t("action.openCatalog")}
      </button>
    </div>
  {/if}

  {#if filledCur > 0 && filledTgt > 0}
    <div class="flex flex-col gap-2 border-t border-paper-ink/25 pt-[11px]">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-hand text-[24px] leading-none font-semibold text-paper-ink">{t("plan.activeCombos")}</h3>
        <span
          class="rounded-full border border-gold-deep/60 bg-gold/30 px-[9px] py-0.5 text-xs font-bold tabular-nums text-paper-ink"
        >
          {activeCurrent.length} → {activeTarget.length}
        </span>
      </div>
      {#if activeCurrent.length === 0 && activeTarget.length === 0}
        <p class="text-paper-ink-soft text-[12.5px] font-semibold">
          {t("plan.noCombosYet")}
        </p>
      {/if}
      {#each [{ title: t("plan.gain"), combos: gained, sign: "+" }, { title: t("plan.keep"), combos: kept, sign: "=" }, { title: t("plan.lose"), combos: lost, sign: "−" }] as group}
        {#if group.combos.length}
          <div class="flex flex-col gap-1.5">
            <div
              class="font-hand text-[19px] leading-none font-semibold text-paper-ink-soft"
            >
              {group.title}
              <span class="tabular-nums text-[#8a5a00]"
                >{group.sign}{group.combos.length}</span
              >
            </div>
            <div class="flex flex-wrap gap-1.5">
              {#each group.combos as c (c.code)}
                <button
                  type="button"
                  class="chip-paper font-semibold"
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
        <p class="text-paper-ink-soft text-[12.5px] font-semibold">
          {t("plan.combosUnchanged")}
        </p>
      {/if}
    </div>
  {/if}
</aside>
