<script lang="ts">
  import type { ActiveCombo } from '../lib/combos';
  import { countBees } from '../lib/hive';
  import type { Cell } from '../lib/hive';
  import { PLURAL_FORMS, formatCount, i18n, t, tr } from '../lib/i18n.svelte';
  import type { HiveId, SwapHint } from '../lib/uiTypes';
  import HiveBoard from './HiveBoard.svelte';

  interface Props {
    id: HiveId;
    eyebrow: string;
    title: string;
    accent: 'current' | 'target';
    cells: Cell[];
    size: number;
    activeCombos: ActiveCombo[];
    selectedIdx?: number | null;
    canUndo: boolean;
    canCopyFromCurrent: boolean;
    hint?: SwapHint | null;
    possibleCombosCount?: number;
    onShowPossibleCombos?: () => void;
    onUndo: () => void;
    onClearAll: () => void;
    onOpenImport: () => void;
    onOpenNatro: () => void;
    onGiftAll: () => void;
    onCopyFromCurrent: () => void;
    onCellClick: (idx: number, e: MouseEvent) => void;
    onCellContextMenu: (idx: number, e: MouseEvent) => void;
    onCellDrop: (idx: number, e: DragEvent) => void;
    onCellDragStart: (idx: number, e: DragEvent) => void;
    onCellAction?: (idx: number, e: KeyboardEvent) => void;
    onClearCell?: (idx: number) => void;
    onCellFocus?: (idx: number) => void;
    onOpenCombo: (code: string) => void;
  }

  let {
    id,
    eyebrow,
    title,
    accent,
    cells,
    size,
    activeCombos,
    selectedIdx = $bindable(null),
    canUndo,
    canCopyFromCurrent,
    hint = null,
    possibleCombosCount = 0,
    onShowPossibleCombos,
    onUndo,
    onClearAll,
    onOpenImport,
    onOpenNatro,
    onGiftAll,
    onCopyFromCurrent,
    onCellClick,
    onCellContextMenu,
    onCellDrop,
    onCellDragStart,
    onCellAction,
    onClearCell,
    onCellFocus,
    onOpenCombo,
  }: Props = $props();

  const filled = $derived(countBees(cells, size));
  const giftedCount = $derived.by(() => {
    let n = 0;
    for (let i = 0; i < size; i++) if (cells[i]?.gifted) n++;
    return n;
  });
  const allGifted = $derived(filled > 0 && giftedCount === filled);

  const btn =
    'inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-paper-ink/35 bg-paper-2/70 px-2.5 py-1.5 text-[12px] font-bold leading-[1.2] whitespace-nowrap text-paper-ink-soft shadow-[0_1px_0_rgba(51,36,26,0.25)] transition-colors duration-150 hover:border-paper-ink hover:text-paper-ink disabled:opacity-40 disabled:cursor-not-allowed min-h-11 md:min-h-8';
  const btnGold =
    'inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-gold-deep bg-gold px-2.5 py-1.5 text-[12px] font-bold leading-[1.2] whitespace-nowrap text-gold-ink shadow-[0_1px_0_rgba(51,36,26,0.35)] transition-colors duration-150 hover:brightness-105 disabled:opacity-40 disabled:cursor-not-allowed min-h-11 md:min-h-8';
  const btnNatro =
    'inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-marker-blue/60 bg-paper-2/70 px-2.5 py-1.5 text-[12px] font-bold leading-[1.2] whitespace-nowrap text-[#17667a] shadow-[0_1px_0_rgba(51,36,26,0.25)] transition-colors duration-150 hover:border-marker-blue hover:text-paper-ink';
  const iconBtn =
    'grid place-items-center size-11 md:size-8 rounded-[8px] border border-paper-ink/35 bg-paper-2/70 text-paper-ink-soft shadow-[0_1px_0_rgba(51,36,26,0.25)] transition-colors duration-150 hover:border-paper-ink hover:text-paper-ink disabled:opacity-35';
</script>

<section
  class="kraft-card relative min-w-0 scroll-mt-[86px] p-3 pb-3 {accent === 'current' ? '-rotate-[0.4deg]' : 'rotate-[0.4deg]'}"
  id="{id}-hive-card"
  aria-label={title}
>
  <span
    aria-hidden="true"
    class="tape-strip absolute -top-3 left-7 z-[6] h-[26px] w-[104px] -rotate-[38deg] {accent === 'current' ? '' : 'tape-strip-pink'}"
  ></span>
  <span
    aria-hidden="true"
    class="tape-strip tape-strip-blue absolute -top-3 right-7 z-[6] h-[26px] w-[104px] rotate-[36deg] {accent === 'current' ? '' : 'tape-strip-pink'}"
  ></span>

  <header class="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
    <div class="min-w-0">
      <div class="eyebrow -rotate-1">{eyebrow}</div>
      <h2 class="font-hand text-[32px] leading-[0.95] mt-[2px] mb-[3px] text-paper-ink -rotate-[0.5deg]">{title}</h2>
      <div class="flex flex-wrap items-center gap-[7px] text-[12.5px] font-semibold tabular-nums text-paper-ink-soft">
        <span>{formatCount(i18n.lang, size, PLURAL_FORMS.slots[i18n.lang])}</span>
        <span class="opacity-50">·</span>
        <span>{formatCount(i18n.lang, filled, PLURAL_FORMS.bees[i18n.lang])}</span>
        {#if giftedCount > 0}
          <span class="opacity-50">·</span>
          <span class="font-extrabold text-[#8a5a00]">
            {formatCount(i18n.lang, giftedCount, PLURAL_FORMS.gifted[i18n.lang])}
          </span>
        {/if}
        {#if allGifted}
          <span class="opacity-50">·</span>
          <span class="font-extrabold text-[#8a5a00]">{t('hive.allGifted')}</span>
        {/if}
        <span class="opacity-50">·</span>
        <span class={activeCombos.length ? 'font-extrabold text-[#8a5a00]' : ''}>
          {formatCount(i18n.lang, activeCombos.length, PLURAL_FORMS.combos[i18n.lang])}
        </span>
      </div>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        class={btnGold}
        onclick={onOpenImport}
        title={t('hive.fromScreenshotTitle')}
        aria-label={t('hive.fromScreenshotTitle')}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1-1.6h6.6l1 1.6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-8Z" />
          <circle cx="12" cy="12.5" r="3.2" />
        </svg>
        {t('hive.fromScreenshot')}
      </button>
      <button
        type="button"
        class={btnNatro}
        onclick={onOpenNatro}
        title={tr('Natro Macro: импорт списка пчёл и экспорт этого хайва', 'Natro Macro: import a bee list and export this hive')}
        aria-label={tr('Natro Macro: импорт списка пчёл и экспорт этого хайва', 'Natro Macro: import a bee list and export this hive')}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3" />
        </svg>
        Natro
      </button>
      <button
        type="button"
        class="{allGifted ? btnGold : btn} {allGifted ? 'border-gold/60' : ''}"
        onclick={onGiftAll}
        disabled={filled === 0}
        aria-pressed={allGifted}
        title={allGifted
          ? tr('Все пчёлы подарочные — нажмите, чтобы снять отметку', 'All bees are gifted — press to remove the mark')
          : tr('Отметить всех пчёл подарочными', 'Mark every bee in the hive as gifted')}
        aria-label={allGifted
          ? tr('Снять отметку подарочности со всех', 'Remove gifted mark from all bees')
          : t('hive.giftAll')}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z" />
        </svg>
        {t('hive.giftAll')}
      </button>
      {#if canCopyFromCurrent}
        <button
          type="button"
          class={btn}
          onclick={onCopyFromCurrent}
          title={tr('Скопировать текущий хайв в целевой', 'Copy the current hive into the target hive')}
          aria-label={tr('Скопировать текущий хайв в целевой', 'Copy the current hive into the target hive')}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 19V5m0 0-5 5m5-5 5 5" />
          </svg>
          {t('hive.copyCurrent')}
        </button>
      {/if}
      <button
        type="button"
        class={iconBtn}
        onclick={onUndo}
        disabled={!canUndo}
        title={tr('Отменить последнее действие', 'Undo the last action')}
        aria-label={t('hive.undo')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" />
        </svg>
      </button>
      <button
        type="button"
        class="{iconBtn} hover:border-marker-red/60 hover:text-marker-red"
        onclick={onClearAll}
        title={t('hive.clear')}
        aria-label={t('hive.clear')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  </header>

  <div class="mt-2.5">
    <HiveBoard
      {cells}
      {size}
      combos={activeCombos}
      interactive
      bind:selected={selectedIdx}
      {hint}
      {onCellClick}
      {onCellContextMenu}
      {onCellDrop}
      {onCellDragStart}
      {onCellAction}
      {onClearCell}
      {onCellFocus}
      ariaLabel={tr(`${title}: интерактивная сетка хайва`, `${title}: interactive hive grid`)}
    />
  </div>

  <div class="mt-1 mb-[9px] text-center text-[11.5px] leading-[1.35] text-paper-ink-soft">
    {tr(
      'Клик — поставить кисть · ПКМ — стереть · перетащите пчёлку на другую ячейку, чтобы поменять местами',
      'Click — paint with brush · RMB — erase · drag a bee onto another cell to swap them',
    )}
  </div>

  <footer class="mt-2.5 border-t border-paper-ink/20 pt-2.5 flex flex-col gap-[7px]">
    {#if activeCombos.length === 0}
      <div class="flex items-center gap-2 text-[12.5px] text-paper-ink-soft">
        <span class="size-2 rounded-full border border-paper-ink/40 bg-paper-2/70"></span>
        {t('hive.noActiveCombos')}
      </div>
    {:else}
      <div class="font-hand text-[20px] font-semibold leading-none text-paper-ink-soft tabular-nums">
        {tr(`Активные комбо · ${activeCombos.length}`, `Active combos · ${activeCombos.length}`)}
      </div>
      <div class="flex flex-wrap gap-1.5">
        {#each activeCombos as c (c.code)}
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-[8px] border border-paper-ink/35 bg-paper-2/80 px-2 py-1 text-[12px] font-bold text-paper-ink shadow-[0_1px_0_rgba(51,36,26,0.25)] hover:border-marker-pink/70 min-h-11 md:min-h-7"
            onclick={() => onOpenCombo(c.code)}
            title="{c.combo.name} ({c.code}) — {c.combo.effect.join('; ')}"
          >
            <span class="size-[9px] rounded-full" style:background={c.color}></span>
            <span>{c.combo.name}</span>
          </button>
        {/each}
      </div>
    {/if}
    {#if onShowPossibleCombos}
      <button
        type="button"
        class="inline-flex items-center justify-center gap-1.5 self-start rounded-[8px] border border-paper-ink/40 bg-paper-2/70 px-2.5 py-1.5 text-[12px] font-bold text-paper-ink shadow-[0_1px_0_rgba(51,36,26,0.25)] hover:border-gold-deep min-h-11 md:min-h-8 disabled:opacity-40"
        onclick={onShowPossibleCombos}
        disabled={filled === 0}
        title={filled === 0
          ? t('app.fillCurrentFirst')
          : tr(
              'Показать комбо из пчёл этого хайва (подарочность и мутации на существующих пчёлах)',
              'Show combos from this hive’s bees (gifts/mutations applied to existing bees)',
            )}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" />
        </svg>
        {t('hive.combosFromMyBees')}
        <span class="rounded-full border border-gold-deep/60 bg-gold px-1.5 text-[11px] font-extrabold tabular-nums text-gold-ink">{possibleCombosCount}</span>
      </button>
    {/if}
  </footer>
</section>