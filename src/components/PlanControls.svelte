<script lang="ts">
  import { planBtnGhostSm as btnGhostSm, planBtnPrimarySm as btnPrimarySm } from "../lib/uiStyle";
  import { i18n, t } from "../lib/i18n.svelte";
  import { formatStepValueText, type SwapStepView } from "../lib/planView";

  interface Props {
    part: "copy" | "badge" | "transport";
    onCopy?: () => void;
    abortReason?: string;
    safeStep?: number;
    step?: number;
    stepsCount?: number;
    playing?: boolean;
    reducedMotion?: boolean;
    playerCombosCount?: number;
    stepViews?: SwapStepView[];
    onScrub?: (value: number) => void;
    onStart?: () => void;
    onPrev?: () => void;
    onTogglePlay?: () => void;
    onNext?: () => void;
  }

  let {
    part,
    onCopy,
    abortReason = "",
    safeStep = 0,
    step = 0,
    stepsCount = 0,
    playing = false,
    reducedMotion = false,
    playerCombosCount = 0,
    stepViews = [],
    onScrub,
    onStart,
    onPrev,
    onTogglePlay,
    onNext,
  }: Props = $props();
</script>


{#if part === "copy"}
      <button
        type="button"
        class={btnGhostSm}
        onclick={onCopy}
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
{:else if part === "badge"}
            <span
              class="chip !cursor-default {abortReason === 'exact'
                ? 'border-gold bg-gold text-gold-ink'
                : 'border-hazard/60 text-hazard-soft'}"
            >
              {abortReason === "exact"
                ? t("plan.exactBadge")
                : t("plan.validPlanBadge")}
            </span>
            {#if abortReason !== "exact"}
              <span
                class="chip border-line-2 text-muted !cursor-default font-mono"
                title={t("plan.solverStopReason", { reason: abortReason })}
              >
                {abortReason}
              </span>
            {/if}
{:else}
        <div class="flex flex-col gap-[7px]">
          <div class="text-muted text-center text-[12.5px] tabular-nums">
            {t("plan.afterStepLead")}<b class="text-gold-soft">{safeStep}</b>{t(
              "plan.afterStepBetween",
            )}<b class="text-gold-soft">{stepsCount}</b>
            {#if playerCombosCount > 0}
              <span class="text-green-soft font-bold">
                · {t("plan.combosCount", { count: playerCombosCount })}</span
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
            oninput={(e) => onScrub?.(Number(e.currentTarget.value))}
            aria-label={t("plan.stepAria")}
            aria-valuetext={formatStepValueText(safeStep, stepViews, i18n.lang)}
          />
          <div class="flex flex-wrap justify-center gap-1.5">
            <button
              type="button"
              class={btnGhostSm + " h-11"}
              onclick={onStart}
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
              onclick={onPrev}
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
              onclick={onTogglePlay}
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
              onclick={onNext}
              disabled={safeStep >= stepsCount}
              aria-label={t("plan.nextStepAria")}
            >
              {t("plan.stepArrow")}
            </button>
          </div>
        </div>
{/if}
