<script lang="ts">
  import BeeTile from "./BeeTile.svelte";
  import { t } from "../lib/i18n.svelte";
  import type { SwapStepView } from "../lib/planView";

  interface Props {
    view: SwapStepView;
    active: boolean;
    done: boolean;
    hovered: boolean;
    onSelect: (number: number) => void;
    onHoverStart: (index: number) => void;
    onHoverEnd: (index: number) => void;
    onFocusStart: (index: number) => void;
    onFocusEnd: (index: number) => void;
  }

  let { view, active, done, hovered, onSelect, onHoverStart, onHoverEnd, onFocusStart, onFocusEnd }: Props = $props();
</script>


          <button
            type="button"
            data-step-index={view.index}
            class="text-text hover:bg-panel-3 data-[active=true]:border-gold data-[active=true]:bg-gold/10 data-[hoverhint=true]:border-gold/60 flex w-full items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors duration-[120ms] data-[done=true]:opacity-75 [@media(pointer:coarse)]:min-h-11"
            data-active={active}
            data-done={done}
            data-hoverhint={hovered}
            aria-current={active ? "step" : undefined}
            aria-label={view.ariaLabel}
            onclick={() => onSelect(view.number)}
            onmouseenter={() => onHoverStart(view.index)}
            onmouseleave={() => onHoverEnd(view.index)}
            onfocus={() => onFocusStart(view.index)}
            onblur={() => onFocusEnd(view.index)}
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
                  <BeeTile bee={view.infoA.bee} imgClass="bee-tile size-[23px] flex-none rounded-md object-contain p-0.5" />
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
                  <BeeTile bee={view.infoB.bee} imgClass="bee-tile size-[23px] flex-none rounded-md object-contain p-0.5" />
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
