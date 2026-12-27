<script lang="ts">
  import { BEES, BEE_BY_ID, MUTATION_GROUPS } from '../data/bees';
  import type { Rarity } from '../data/bees';
  import { BEE_ICON } from '../lib/beeAssets';
  import { MUTATION_COLORS, RARITY_COLOR } from '../lib/beeVisual';
  import type { Cell } from '../lib/hive';
  import { beeName, i18n, mutationName, rarityLabel, searchHaystack, t, tr } from '../lib/i18n.svelte';
  import type { Brush, SelectedCell, Tool } from '../lib/uiTypes';
  import { DRAG_BEE_MIME } from '../lib/uiTypes';

  interface Props {
    tool: Tool;
    onToolChange: (t: Tool) => void;
    brush: Brush;
    onBrushChange: (b: Brush) => void;
    selected: SelectedCell | null;
    selectedCell: Cell;
    selectedHiveLabel: string;
    onSelectedCellChange: (updater: (c: Cell) => Cell) => void;
    onClearSelected: () => void;
    onDeselect: () => void;
    onPaletteDragStart?: (e: DragEvent, bee: string) => void;
  }

  let {
    tool,
    onToolChange,
    brush,
    onBrushChange,
    selected,
    selectedCell,
    selectedHiveLabel,
    onSelectedCellChange,
    onClearSelected,
    onDeselect,
    onPaletteDragStart,
  }: Props = $props();

  let query = $state('');
  let rarity = $state<Rarity | 'all'>('all');

  const rarityFilters: { value: Rarity | 'all'; label: string }[] = [
    { value: 'all', label: t('label.all') },
    { value: 'Common', label: t('rarityFilter.common') },
    { value: 'Rare', label: t('rarityFilter.rare') },
    { value: 'Epic', label: t('rarityFilter.epic') },
    { value: 'Legendary', label: t('rarityFilter.legendary') },
    { value: 'Mythic', label: t('rarityFilter.mythic') },
    { value: 'Event', label: t('rarityFilter.event') },
  ];

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return BEES.filter((b) => {
      if (rarity !== 'all' && b.rarity !== rarity) return false;
      return !q || searchHaystack(b, i18n.lang).includes(q);
    });
  });

  const brushBee = $derived(brush.bee ? BEE_BY_ID[brush.bee] : null);
  const selBee = $derived(selectedCell ? BEE_BY_ID[selectedCell.bee] : null);
  const selMut = $derived(selectedCell?.mutation ? MUTATION_COLORS[selectedCell.mutation] : undefined);

  const btn =
    'inline-flex items-center justify-center gap-1.5 rounded-md border border-line-2 bg-panel-2 px-2.5 py-1.5 text-[12px] font-semibold leading-[1.2] whitespace-nowrap text-muted transition-colors duration-[120ms] hover:border-gold hover:text-text data-[active=true]:border-gold data-[active=true]:bg-gold data-[active=true]:text-gold-ink disabled:opacity-40 disabled:cursor-not-allowed min-h-11 md:min-h-8';
  const chipBtn =
    'inline-flex items-center rounded-md border border-line-2 bg-panel-2 px-2 py-1 text-[11px] font-semibold text-muted transition-colors duration-[120ms] hover:border-gold hover:text-text data-[active=true]:border-gold data-[active=true]:bg-gold/15 data-[active=true]:text-gold-soft [@media(pointer:coarse)]:min-h-11';
  const selectCls =
    'min-h-11 min-w-0 flex-1 cursor-pointer rounded-md border border-line-2 bg-bg px-2 py-1.5 text-[12px] font-semibold text-text outline-none transition-colors duration-[120ms] focus:border-gold md:min-h-8 [&>option]:bg-panel-2';
  const toolBtn =
    'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[5px] px-1 py-1.5 text-[12px] font-semibold whitespace-nowrap text-muted transition-colors duration-[120ms] hover:text-text data-[active=true]:bg-gold data-[active=true]:text-gold-ink md:min-h-9';

  function pickBee(id: string) {
    onBrushChange({ ...brush, bee: id });
    onToolChange('brush');
  }

  function handlePaletteDragStart(e: DragEvent, bee: string) {
    if (onPaletteDragStart) {
      onPaletteDragStart(e, bee);
      return;
    }
    e.dataTransfer?.setData(DRAG_BEE_MIME, bee);
    e.dataTransfer?.setData('text/plain', bee);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
  }
</script>

<section
  id="hive-palette"
  class="panel-card relative flex min-w-0 flex-col gap-3 overflow-hidden p-4 [grid-area:palette] max-md:order-4 max-md:p-3 max-md:scroll-mt-[62px] md:sticky md:top-[92px] md:h-[calc(100dvh-108px)] md:self-start xl:static xl:h-full xl:min-h-0"
  aria-label={t('tool.paletteAndTools')}
>
  <div class="flex items-baseline justify-between gap-2">
    <span class="eyebrow">{t('tool.hiveEditor')}</span>
    <span class="font-mono text-[11px] text-faint tabular-nums">{filtered.length} / {BEES.length}</span>
  </div>

  <div class="grid grid-cols-3 gap-1 rounded-md border border-line-2 bg-bg p-1" role="group" aria-label={t('tool.tool')}>
    <button
      type="button"
      class={toolBtn}
      data-active={tool === 'brush'}
      aria-pressed={tool === 'brush'}
      onclick={() => onToolChange('brush')}
      title={tr('Кисть: кликните по ячейке, чтобы поставить пчёлку', 'Brush: click a cell to place the selected bee')}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m14 4 6 6-8 8-6-6 8-8Z" /><path d="M6 12 3 21l9-3" />
      </svg>
      {t('tool.brush')}
    </button>
    <button
      type="button"
      class={toolBtn}
      data-active={tool === 'select'}
      aria-pressed={tool === 'select'}
      onclick={() => onToolChange('select')}
      title={tr('Выбор: кликните по ячейке, чтобы изменить подарок или мутацию', 'Select: click a cell to edit its gifted status or mutation')}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m5 3 14 9-6 1-3 6-5-16Z" />
      </svg>
      {t('tool.select')}
    </button>
    <button
      type="button"
      class={toolBtn}
      data-active={tool === 'erase'}
      aria-pressed={tool === 'erase'}
      onclick={() => onToolChange('erase')}
      title={t('tool.eraserTitle')}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m7 20-4-4 10-10 6 6-8 8H7Z" /><path d="M11 8 17 14M9 20h12" />
      </svg>
      {t('tool.eraser')}
    </button>
  </div>

  <div class="flex items-stretch gap-2">
    {#if brushBee}
      <div class="inline-flex min-h-[34px] min-w-0 flex-1 items-center gap-1.5 overflow-hidden rounded-md border border-line-2 bg-panel-2 py-0.5 pr-2 pl-[3px] text-[12.5px] font-semibold text-text" title={t('tool.currentBrush')}>
        <img src={BEE_ICON[brushBee.id]} alt="" class="bee-tile size-[27px] flex-none rounded-md p-0.5 object-contain" />
        <span class="truncate">{beeName(brushBee.id, i18n.lang)}</span>
        {#if brush.gifted}
          <span class="flex-none" title={t('tool.brushGiftedTitle')}>
            <svg class="size-3.5 text-gold" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.6.9z" />
            </svg>
          </span>
        {/if}
      </div>
    {/if}
    <button
      type="button"
      class="{btn} {brushBee ? '' : 'flex-1'}"
      data-active={brush.gifted}
      aria-pressed={brush.gifted}
      onclick={() => onBrushChange({ ...brush, gifted: !brush.gifted })}
      title={tr('Ставить подарочных пчёл', 'Place gifted bees (some combos require them)')}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z" />
      </svg>
      {t('label.gifted')}
    </button>
  </div>

  <label class="flex items-center gap-2 text-[12px] font-semibold text-muted" title={t('tool.mutationGroup')}>
    <span class="flex-none">{t('label.mutation')}</span>
    <select
      class={selectCls}
      value={brush.mutation ?? ''}
      onchange={(e) => onBrushChange({ ...brush, mutation: e.currentTarget.value || null })}
    >
      <option value="">{t('label.none')}</option>
      {#each MUTATION_GROUPS as m (m.id)}
        <option value={m.id}>{mutationName(m.id, i18n.lang)}</option>
      {/each}
    </select>
  </label>

  <div class="relative">
    <svg class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
    <input
      class="min-h-11 w-full rounded-md border border-line-2 bg-bg py-2 pr-2.5 pl-8 text-[13px] text-text placeholder:text-faint transition-colors duration-[120ms] outline-none hover:border-line-strong focus:border-gold md:min-h-9"
      type="search"
      placeholder={t('tool.searchBeePlaceholder')}
      bind:value={query}
      aria-label={t('tool.searchBee')}
    />
  </div>

  <div class="flex flex-wrap gap-1" role="group" aria-label={t('label.rarity')}>
    {#each rarityFilters as r (r.value)}
      <button
        type="button"
        class={chipBtn}
        data-active={rarity === r.value}
        aria-pressed={rarity === r.value}
        onclick={() => (rarity = r.value)}
      >{r.label}</button>
    {/each}
  </div>

  {#if selected}
    <div class="flex flex-col gap-2 rounded-md border border-line-2 bg-panel-2 p-2.5" role="group" aria-label={t('tool.selectedCell')}>
      <div class="flex flex-wrap items-center gap-2">
        <span class="rounded-md border border-gold/60 bg-gold/15 px-1.5 py-px font-mono text-[11px] font-semibold tabular-nums text-gold-soft">
          {t('hive.slotLabel', { n: selected.idx + 1 })}
        </span>
        <span class="text-[12px] text-muted">{selectedHiveLabel}</span>
        {#if selBee}
          <img src={BEE_ICON[selBee.id]} alt="" class="bee-tile size-7 rounded-md p-0.5 object-contain" />
          <span class="min-w-0 truncate text-[13px] font-semibold text-text">{beeName(selBee.id, i18n.lang)}</span>
          <span class="text-[11.5px] text-faint">({selBee.id})</span>
        {:else}
          <span class="text-[12.5px] font-semibold text-text">{t('tool.emptyPickBee')}</span>
        {/if}
        <button
          type="button"
          class="ml-auto grid size-11 flex-none place-items-center rounded-md border border-line-2 bg-panel-2 text-muted transition-colors duration-[120ms] hover:border-gold hover:text-text md:size-8"
          onclick={onDeselect}
          title={tr('Снять выделение', 'Deselect')}
          aria-label={tr('Снять выделение', 'Deselect')}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      {#if selectedCell}
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class={btn}
            data-active={selectedCell.gifted}
            aria-pressed={selectedCell.gifted}
            onclick={() => onSelectedCellChange((c) => (c ? { ...c, gifted: !c.gifted } : c))}
            title={tr('Переключить подарочность выбранной пчёлы', 'Toggle gifted status of the selected bee')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z" />
            </svg>
            {t('label.gifted')}
          </button>
          <label class="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] font-semibold text-muted">
            <span class="flex-none">{t('label.mutation')}</span>
            <select
              class={selectCls}
              style:border-color={selMut}
              value={selectedCell.mutation ?? ''}
              onchange={(e) => onSelectedCellChange((c) => (c ? { ...c, mutation: e.currentTarget.value || null } : c))}
            >
              <option value="">{t('label.none')}</option>
              {#each MUTATION_GROUPS as m (m.id)}
                <option value={m.id}>{mutationName(m.id, i18n.lang)}</option>
              {/each}
            </select>
          </label>
          <button type="button" class={btn} onclick={onClearSelected}>{t('action.clear')}</button>
        </div>
      {/if}
    </div>
  {/if}

  <div class="min-h-0 flex-1 md:overflow-y-auto md:pr-0.5">
    <div
      class="grid grid-cols-3 gap-2 md:grid-cols-2"
      role="group"
      aria-label={t('tool.searchBee')}
    >
      {#each filtered.map((b) => ({ b, active: brush.bee === b.id, name: beeName(b.id, i18n.lang) })) as item (item.b.id)}
        <button
          type="button"
          class="relative flex min-h-11 min-w-0 flex-col items-center gap-0.5 rounded-md border border-line bg-panel-2 px-1 pt-2 pb-1.5 text-muted transition-[color,border-color,background-color] duration-[120ms] hover:border-line-strong hover:text-text data-[active=true]:border-gold data-[active=true]:bg-gold/10 data-[active=true]:text-text"
          data-active={item.active}
          aria-pressed={item.active}
          onclick={() => pickBee(item.b.id)}
          draggable="true"
          ondragstart={(e) => handlePaletteDragStart(e, item.b.id)}
          title="{item.name} ({item.b.id}) · {rarityLabel(item.b.rarity, i18n.lang)} · {item.b.giftedDesc}"
        >
          <img src={BEE_ICON[item.b.id]} alt={item.name} draggable="false" class="bee-tile pointer-events-none size-[34px] rounded-md p-0.5 object-contain" />
          <span class="w-full min-w-0 truncate text-[11px] font-semibold leading-[1.2]">{item.name}</span>
          <span class="font-mono text-[8.5px] tracking-[0.1em] text-faint uppercase">{rarityLabel(item.b.rarity, i18n.lang)}</span>
          <span class="absolute top-1.5 right-1.5 size-[7px] rounded-full border border-black/50" style:background={RARITY_COLOR[item.b.rarity]}></span>
        </button>
      {/each}
    </div>
    {#if filtered.length === 0}
      <div class="py-3 text-center text-[12.5px] text-faint">
        {tr('Ничего не найдено. Измените запрос или фильтр редкости.', 'Nothing found. Try another query or reset the rarity filter.')}
      </div>
    {/if}
  </div>

  <p class="border-t border-line pt-2.5 text-[10.5px] leading-relaxed text-faint">
    <span class="mr-1 inline-block size-[9px] rounded-full border border-gold align-[-1px]"></span>{t('label.gifted')} ·
    <span class="mx-0.5 inline-flex gap-[3px] align-[-1px]" aria-hidden="true"><i class="block size-[5px] rounded-full bg-text/80"></i><i class="block size-[5px] rounded-full bg-text/80"></i><i class="block size-[5px] rounded-full bg-text/80"></i></span>
    {tr('мутация', 'mutation')}
  </p>
</section>