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
  let collapsed = $state(false);
  let dockEl: HTMLElement | undefined = $state();

  // The fixed dock must publish its real height so the page spacer never guesses.
  $effect(() => {
    const el = dockEl;
    if (!el || typeof document === 'undefined') return;
    const update = () => {
      document.documentElement.style.setProperty('--dock-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--dock-h');
    };
  });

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
    'inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-paper-ink/35 bg-paper-2/70 px-2.5 py-1.5 text-[12px] font-bold leading-[1.2] whitespace-nowrap text-paper-ink-soft shadow-[0_1px_0_rgba(51,36,26,0.25)] transition-colors duration-150 hover:border-paper-ink hover:text-paper-ink data-[active=true]:border-gold-deep data-[active=true]:bg-gold data-[active=true]:text-gold-ink min-h-11 md:min-h-8';
  const chipBtn =
    'chip-paper rounded-[5px] border-paper-ink/20 px-2 py-[3px] text-[11px] font-bold [@media(pointer:coarse)]:min-h-11 data-[active=true]:border-gold-deep data-[active=true]:bg-gold/30 data-[active=true]:text-paper-ink';
  const selectCls =
    'rounded-[8px] border border-paper-ink/35 bg-paper-2 px-2 py-1.5 text-[12px] font-bold text-paper-ink cursor-pointer outline-none focus:border-gold-deep [&>option]:bg-paper-2';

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
  bind:this={dockEl}
  class="sticker-sheet fixed inset-x-0 bottom-0 z-[500] border-t-2 border-paper-ink/60 shadow-dock px-[18px] pt-2 pb-[max(9px,env(safe-area-inset-bottom))] max-md:px-3 max-md:pt-2.5 xl:[grid-area:palette] xl:static xl:z-auto xl:flex xl:h-full xl:min-h-0 xl:flex-col xl:overflow-hidden xl:border-t-0 xl:px-4 xl:shadow-none {!collapsed ? 'max-md:rounded-t-panel max-md:animate-sheet-in' : ''}"
  aria-label={t('tool.paletteAndTools')}
>
  <div class="mx-auto flex max-w-[1560px] flex-wrap items-center gap-x-2.5 gap-y-2">
      <div class="relative hidden md:flex items-center gap-[7px] whitespace-nowrap pt-1 -rotate-1">
        <span aria-hidden="true" class="tape-strip absolute -top-2 left-3 z-[1] h-[13px] w-[44px] -rotate-[5deg]"></span>
        <span class="size-2 rounded-full border border-paper-ink/50 bg-gold"></span>
        <span class="font-hand text-[21px] font-semibold leading-none text-paper-ink">{t('tool.hiveEditor')}</span>
      </div>

      <div class="flex items-center gap-1 rounded-[8px] border border-paper-ink/35 bg-paper-2/70 p-0.5 shadow-[0_1px_0_rgba(51,36,26,0.25)]" role="group" aria-label={t('tool.tool')}>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[12px] font-bold text-paper-ink-soft hover:text-paper-ink data-[active=true]:bg-gold data-[active=true]:text-gold-ink min-h-11 md:min-h-7"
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
          class="inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[12px] font-bold text-paper-ink-soft hover:text-paper-ink data-[active=true]:bg-gold data-[active=true]:text-gold-ink min-h-11 md:min-h-7"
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
          class="inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[12px] font-bold text-paper-ink-soft hover:text-paper-ink data-[active=true]:bg-gold data-[active=true]:text-gold-ink min-h-11 md:min-h-7"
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

      {#if brushBee}
      <div class="inline-flex min-h-[34px] max-w-[210px] items-center gap-1.5 overflow-hidden rounded-[8px] border border-paper-ink/35 bg-paper-2/80 py-0.5 pr-2 pl-[3px] text-[12.5px] font-bold text-paper-ink shadow-[0_1px_0_rgba(51,36,26,0.25)]" title={t('tool.currentBrush')}>
          <img src={BEE_ICON[brushBee.id]} alt="" class="bee-tile size-[27px] rounded-[6px] p-0.5 object-contain" />
          <span class="truncate">{beeName(brushBee.id, i18n.lang)}</span>
        {#if brush.gifted}
          <span class="flex-none -rotate-6" title={t('tool.brushGiftedTitle')}>
            <svg class="size-3.5 text-gold" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z" />
            </svg>
          </span>
        {/if}
      </div>
      {/if}

      <button
        type="button"
        class={btn}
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

      <label class="inline-flex items-center gap-1.5 text-[12px] font-bold text-paper-ink-soft" title={t('tool.mutationGroup')}>
        <span>{t('label.mutation')}</span>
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

      <button
        type="button"
        class="{btn} md:hidden"
        onclick={() => (collapsed = !collapsed)}
        aria-expanded={!collapsed}
        title={collapsed ? tr('Развернуть палитру', 'Expand the palette') : tr('Свернуть палитру', 'Collapse the palette')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d={collapsed ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
        </svg>
      </button>
      <div class="relative ml-auto w-[210px] max-md:ml-0 max-md:w-full max-md:basis-full">
        <svg class="text-paper-ink-soft pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input
          class="w-full rounded-[8px] border border-paper-ink/35 bg-paper-2 pr-2.5 pl-8 py-1.5 text-[12.5px] text-paper-ink placeholder:text-paper-ink-soft/70 outline-none focus:border-gold-deep min-h-11 md:min-h-8"
          type="search"
          placeholder={t('tool.searchBeePlaceholder')}
          bind:value={query}
          aria-label={t('tool.searchBee')}
        />
      </div>
      <div class="flex flex-wrap gap-[3px] rounded-[8px] border border-paper-ink/25 bg-paper-2/50 p-[3px] max-md:max-w-full max-md:flex-nowrap max-md:overflow-x-auto">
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
      <button
        type="button"
        class="{btn} max-md:hidden"
        onclick={() => (collapsed = !collapsed)}
        aria-expanded={!collapsed}
        title={collapsed ? tr('Развернуть палитру', 'Expand the palette') : tr('Свернуть палитру', 'Collapse the palette')}
      >
        {collapsed ? tr('Палитра', 'Palette') : tr('Свернуть', 'Collapse')}
      </button>
  </div>

  {#if !collapsed}
    <div class="mx-auto mt-1.5 max-w-[1560px] max-h-[44vh] overflow-y-auto pr-0.5 [@media(max-height:720px)]:max-h-[27vh] max-md:max-h-[60dvh] xl:mx-0 xl:mt-2 xl:w-full xl:min-h-0 xl:flex-1 xl:max-w-none xl:max-h-none">
      {#if selected}
        <div class="mb-[7px] flex flex-wrap items-center gap-x-2.5 gap-y-2 rounded-[10px] border border-paper-ink/40 bg-paper-2/80 px-2.5 py-[7px] shadow-[0_1px_0_rgba(51,36,26,0.25)]" role="group" aria-label={t('tool.selectedCell')}>
          <div class="flex flex-wrap items-center gap-2">
            <span class="rounded-[6px] border border-gold-deep/50 bg-gold/30 px-1.5 py-px text-[11px] font-extrabold tabular-nums text-paper-ink">
              {t('hive.slotLabel', { n: selected.idx + 1 })}
            </span>
            <span class="text-[12px] text-paper-ink-soft">{selectedHiveLabel}</span>
            {#if selBee}
              <img src={BEE_ICON[selBee.id]} alt="" class="bee-tile size-7 rounded-[6px] p-0.5 object-contain" />
              <span class="text-[13px] font-extrabold text-paper-ink">{beeName(selBee.id, i18n.lang)}</span>
              <span class="text-[11.5px] text-paper-ink-soft">({selBee.id})</span>
            {:else}
              <span class="text-[12.5px] font-bold text-paper-ink">{t('tool.emptyPickBee')}</span>
            {/if}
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
              <label class="inline-flex items-center gap-1.5 text-[12px] font-bold text-paper-ink-soft">
                <span>{t('label.mutation')}</span>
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
          <button
            type="button"
            class="grid place-items-center size-11 md:size-8 rounded-[8px] border border-paper-ink/35 bg-paper-2 text-paper-ink-soft hover:border-gold-deep hover:text-paper-ink"
            onclick={onDeselect}
            title={tr('Снять выделение', 'Deselect')}
            aria-label={tr('Снять выделение', 'Deselect')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      {/if}

      <div
        class="grid grid-cols-[repeat(auto-fill,minmax(66px,1fr))] gap-[3px] py-0.5 max-md:flex max-md:flex-nowrap max-md:gap-1 max-md:overflow-x-auto max-md:snap-x"
        role="group"
        aria-label={t('tool.searchBee')}
      >
        {#each filtered.map((b) => ({ b, active: brush.bee === b.id, name: beeName(b.id, i18n.lang) })) as item (item.b.id)}
          <button
            type="button"
            class="relative flex min-w-0 flex-col items-center gap-0.5 rounded-[8px] border border-paper-ink/30 bg-paper-2 px-0 pt-1 pb-[3px] text-paper-ink-soft shadow-[0_1px_0_rgba(51,36,26,0.25)] transition-[color,border-color,background-color,transform,box-shadow] duration-150 hover:border-paper-ink/60 hover:text-paper-ink hover:animate-sticker-wiggle hover:sticker-ring data-[active=true]:border-gold-deep data-[active=true]:bg-gold/25 data-[active=true]:text-paper-ink data-[active=true]:sticker-ring min-h-11 max-md:flex-[0_0_64px] max-md:snap-start"
            data-active={item.active}
            aria-pressed={item.active}
            onclick={() => pickBee(item.b.id)}
            draggable="true"
            ondragstart={(e) => handlePaletteDragStart(e, item.b.id)}
            title="{item.name} ({item.b.id}) · {rarityLabel(item.b.rarity, i18n.lang)} · {item.b.giftedDesc}"
          >
            <img src={BEE_ICON[item.b.id]} alt={item.name} draggable="false" class="bee-tile size-[30px] rounded-[7px] p-0.5 object-contain pointer-events-none" />
            <span class="w-full min-w-0 truncate text-[9.5px] font-bold leading-[1.15] tracking-[-0.03em] max-md:max-w-[60px]">{item.name}</span>
            <span class="absolute right-1 top-1 size-[7px] rounded-full border border-ink/60" style:background={RARITY_COLOR[item.b.rarity]}></span>
          </button>
        {/each}
      </div>
      {#if filtered.length === 0}
        <div class="py-3 text-center text-[12.5px] text-paper-ink-soft">
          {tr('Ничего не найдено. Измените запрос или фильтр редкости.', 'Nothing found. Try another query or reset the rarity filter.')}
        </div>
      {/if}
    </div>
  {:else}
    <div class="mx-auto mt-[5px] hidden max-w-[1560px] items-center gap-1.5 text-[12.5px] text-paper-ink-soft md:flex">
      {#if brushBee}
        <span>{t('tool.brush')}:</span>
        <img src={BEE_ICON[brushBee.id]} alt="" class="bee-tile size-5 rounded-[4px] p-px object-contain" />
        <b class="text-paper-ink">{beeName(brushBee.id, i18n.lang)}</b>
        {#if brush.mutation}<span class="text-paper-ink-soft">· {mutationName(brush.mutation, i18n.lang)}</span>{/if}
      {:else}
        <span>{tr('Палитра свёрнута — разверните, чтобы выбрать пчёлку.', 'Palette is collapsed — expand it to pick a bee.')}</span>
      {/if}
    </div>
  {/if}
</section>