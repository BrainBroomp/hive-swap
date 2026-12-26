<script lang="ts">
  import { untrack } from 'svelte';
  import {
    BUILT_COMBOS,
    COMBOS,
    comboAvailability,
    comboFitsSize,
    comboNeeds,
    countBuildableCombos,
  } from '../lib/combos';
  import type { Combo } from '../lib/combos';
  import type { Cell } from '../lib/hive';
  import { BEE_BY_ID, MUTATION_BY_ID } from '../data/bees';
  import { BEE_ICON } from '../lib/beeAssets';
  import ComboShape from './ComboShape.svelte';
  import { beeName, comboNeedsLabel, mutationName, plural, PLURAL_FORMS, searchHaystack } from '../lib/i18n/index';
  import { i18n, t, tr } from '../lib/i18n.svelte';

  interface Props {
    current: Cell[];
    target: Cell[];
    size: number;
    activeCurrentCodes: Set<string>;
    activeTargetCodes: Set<string>;
    hasCurrent: boolean;
    focusCode: string | null;
    focusNonce: number;
    /** 'buildable' opens the catalog pre-filtered to combos buildable from the current hive's bees only. */
    presetMode: 'all' | 'buildable';
    presetNonce: number;
    onApply: (code: string) => void;
    onGoPlanner: () => void;
  }

  let {
    current,
    target,
    size,
    activeCurrentCodes,
    activeTargetCodes,
    hasCurrent,
    focusCode,
    focusNonce,
    presetMode,
    presetNonce,
    onApply,
    onGoPlanner,
  }: Props = $props();

  const btnBase =
    'inline-flex items-center justify-center gap-1.5 rounded-control border border-transparent px-4 py-[9px] text-[13.5px] font-extrabold leading-[1.2] whitespace-nowrap no-underline transition duration-150 hover:not-disabled:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed disabled:grayscale-[0.3] [@media(pointer:coarse)]:min-h-11';
  const btnPrimary = btnBase + ' bg-[linear-gradient(180deg,#ffd65a,#f6aa22)] text-gold-ink shadow-gold hover:not-disabled:-translate-y-px';
  const btnGhost = btnBase + ' border-line-2 bg-white/[0.045] text-[#e8ddf2] hover:not-disabled:bg-white/10 hover:not-disabled:border-gold/30';
  const btnGhostSm = btnGhost + ' px-[11px] py-1.5 text-[12.5px] rounded-[10px]';
  const btnPrimarySm = btnPrimary + ' px-[11px] py-1.5 text-[12.5px] rounded-[10px]';
  const inputCls =
    'rounded-[11px] border border-line-2 bg-black/30 px-3 py-[9px] text-[13.5px] text-text placeholder:text-placeholder outline-none focus:border-gold/60 focus:shadow-[0_0_0_3px_rgba(255,200,61,.14)]';
  const chipCls =
    'chip [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:py-2.5 data-[active=true]:border-gold/60 data-[active=true]:bg-gold/15 data-[active=true]:text-gold-soft';

  let query = $state('');
  let sizeFilter = $state(0);
  let giftedFilter = $state<'all' | 'yes' | 'no'>('all');
  let mutationFilter = $state<'all' | 'yes' | 'no'>('all');
  let onlyBuildable = $state(untrack(() => presetMode === 'buildable' && hasCurrent));
  let sort = $state<'default' | 'size' | 'name'>('default');
  let highlight = $state<string | null>(null);

  const sizeFilters = $derived([
    { value: 0, label: t('catalog.anySize') },
    { value: 3, label: tr('3 пчелы', '3 bees') },
    { value: 4, label: tr('4 пчелы', '4 bees') },
    { value: 5, label: tr('5 пчёл', '5 bees') },
    { value: 6, label: tr('6 пчёл', '6 bees') },
  ]);

  function resetFilters() {
    query = '';
    sizeFilter = 0;
    giftedFilter = 'all';
    mutationFilter = 'all';
    onlyBuildable = false;
    sort = 'default';
  }

  const anyFilter = $derived(
    !!query || sizeFilter !== 0 || giftedFilter !== 'all' || mutationFilter !== 'all' || onlyBuildable || sort !== 'default',
  );

  // One-click preset from the "Combos from my bees" button.
  $effect(() => {
    const nonce = presetNonce;
    const mode = presetMode;
    if (!nonce) return;
    untrack(() => {
      query = '';
      sizeFilter = 0;
      giftedFilter = 'all';
      mutationFilter = 'all';
      sort = 'default';
      onlyBuildable = mode === 'buildable' && hasCurrent;
    });
  });

  // Focus a combo from the plan / active-combo chip.
  $effect(() => {
    const code = focusCode;
    const nonce = focusNonce;
    if (!code || !nonce) return;
    untrack(() => {
      query = code;
      sizeFilter = 0;
      giftedFilter = 'all';
      mutationFilter = 'all';
      onlyBuildable = false;
      highlight = code;
    });
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scrollTmr = window.setTimeout(() => {
      const el = document.getElementById('combo-card-' + code);
      if (el) el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    }, 80);
    const hlTmr = window.setTimeout(() => {
      if (highlight === code) highlight = null;
    }, 3200);
    return () => {
      window.clearTimeout(scrollTmr);
      window.clearTimeout(hlTmr);
    };
  });

  function comboMatchesQuery(combo: Combo, q: string): boolean {
    if (!q) return true;
    const lang = i18n.lang;
    const mut = combo.mutation ? MUTATION_BY_ID[combo.mutation] : null;
    const hay = [
      combo.code,
      combo.name,
      combo.slug,
      ...combo.effect,
      ...combo.slots.map((s) => {
        const bee = BEE_BY_ID[s.bee];
        return [
          s.bee,
          bee?.ru ?? '',
          bee?.id ?? '',
          bee ? searchHaystack(bee, lang) : '',
        ].join(' ');
      }),
      mut ? mut.ru + ' ' + mut.en : '',
    ]
      .join(' ')
      .toLowerCase();
    return q
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((part) => hay.includes(part));
  }

  const availability = $derived.by(() => {
    const map = new Map<string, ReturnType<typeof comboAvailability>>();
    for (const c of COMBOS) map.set(c.code, comboAvailability(c, current, size));
    return map;
  });

  const buildableCount = $derived(countBuildableCombos(current, size));

  const filtered = $derived.by(() => {
    const list = BUILT_COMBOS.filter((b) => {
      const c = b.combo;
      if (!comboMatchesQuery(c, query)) return false;
      if (sizeFilter && c.slots.length !== sizeFilter) return false;
      const needGifted = c.slots.some((s) => s.gifted);
      if (giftedFilter === 'yes' && !needGifted) return false;
      if (giftedFilter === 'no' && needGifted) return false;
      if (mutationFilter === 'yes' && !c.mutation) return false;
      if (mutationFilter === 'no' && c.mutation) return false;
      if (onlyBuildable) {
        if (!comboFitsSize(c, size)) return false;
        if (!availability.get(c.code)?.buildable) return false;
      }
      return true;
    });
    if (sort === 'size') {
      list.sort((a, b) => b.slotCount - a.slotCount || a.index - b.index);
    } else if (sort === 'name') {
      list.sort((a, b) => a.combo.name.localeCompare(b.combo.name));
    }
    return list;
  });
</script>

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-start justify-between gap-4">
    <div class="min-w-0 flex-1">
      <div class="eyebrow">{tr('Справочник · обновление 25.12.2026', 'Catalog · December 25, 2026 update')}</div>
      <h2 class="font-display text-section font-bold text-text-bright mt-1">
        Hive Combo · {t('catalog.shapes204')}
      </h2>
      <p class="mt-2 max-w-[800px] text-sm leading-[1.55] text-[#cbbfd9]">
        {#if i18n.lang === 'ru'}
          Сложите пчёл в нужную фигуру в любом месте хайва — комбо включится. Форму <b class="text-gold-soft">нельзя поворачивать или отражать</b>, только сдвигать. Пчёлка может участвовать только в одном активном комбо. Нажмите «+ В цель», чтобы собрать фигуру в целевом хайве (лишние пчёлы в цели потом можно поправить в конструкторе).
        {:else}
          Arrange bees into a shape anywhere in the hive and the combo activates. Shapes <b class="text-gold-soft">cannot be rotated or mirrored</b> — only moved. A bee can take part in one active combo at a time. Press “+ To target” to stamp a shape into the target hive (extra bees can be fixed in the builder afterwards).
        {/if}
      </p>
    </div>
    <div class="flex flex-wrap items-stretch gap-2">
      <div class="flex min-w-[86px] flex-col items-center justify-center rounded-[14px] border border-line-2 bg-white/[0.04] px-[13px] py-2">
        <b class="font-display text-[21px] font-bold leading-[1.15] text-gold-soft">204</b>
        <span class="max-w-32 text-center text-[11px] leading-[1.25] text-muted">{tr('комбо', 'combos')}</span>
      </div>
      <div class="flex min-w-[86px] flex-col items-center justify-center rounded-[14px] border border-line-2 bg-white/[0.04] px-[13px] py-2">
        <b class="font-display text-[21px] font-bold leading-[1.15] text-gold-soft">{buildableCount}</b>
        <span class="max-w-32 text-center text-[11px] leading-[1.25] text-muted">{t('catalog.buildableFromYourBees')}</span>
      </div>
      <div class="flex min-w-[86px] flex-col items-center justify-center rounded-[14px] border border-line-2 bg-white/[0.04] px-[13px] py-2">
        <b class="font-display text-[21px] font-bold leading-[1.15] text-gold-soft">{activeTargetCodes.size}</b>
        <span class="max-w-32 text-center text-[11px] leading-[1.25] text-muted">{tr('активны в цели', 'active in target')}</span>
      </div>
      <button type="button" class={btnGhostSm} onclick={onGoPlanner}>
        {tr('← К плану свапов', '← Back to swap plan')}
      </button>
    </div>
  </div>

  <div class="panel-card rounded-card flex flex-col gap-[11px] p-3 px-3.5">
    <div class="flex flex-wrap gap-2">
      <input
        class={inputCls + ' flex-1 min-w-[220px]'}
        type="search"
        placeholder={tr(
          'Поиск: название, код (HC306), эффект, пчёлка (Vector / Вектор)…',
          'Search: name, code (HC306), effect, bee (Vector / Вектор)…',
        )}
        bind:value={query}
        aria-label={t('catalog.searchCombos')}
      />
      <select
        class={inputCls + ' min-w-[190px] cursor-pointer [&>option]:bg-panel'}
        bind:value={sort}
        aria-label={tr('Сортировка', 'Sorting')}
      >
        <option value="default">{tr('Сортировка: по коду', 'Sort: by code')}</option>
        <option value="size">{tr('Сначала большие', 'Largest first')}</option>
        <option value="name">{tr('По названию (A→Z)', 'By name (A→Z)')}</option>
      </select>
    </div>

    <div class="flex flex-wrap items-start gap-x-[22px] gap-y-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <span class="whitespace-nowrap text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow">{t('catalog.size')}</span>
        <div class="flex flex-wrap gap-[5px]">
          {#each sizeFilters as s (s.value)}
            <button
              type="button"
              class={chipCls}
              data-active={sizeFilter === s.value}
              onclick={() => (sizeFilter = s.value)}
            >{s.label}</button>
          {/each}
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span class="whitespace-nowrap text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow">{t('catalog.gifted')}</span>
        <div class="flex flex-wrap gap-[5px]">
          <button type="button" class={chipCls} data-active={giftedFilter === 'all'} onclick={() => (giftedFilter = 'all')}>
            {t('label.any')}
          </button>
          <button type="button" class={chipCls} data-active={giftedFilter === 'no'} onclick={() => (giftedFilter = 'no')}>
            {tr('Без подарочных', 'No gifted')}
          </button>
          <button type="button" class={chipCls} data-active={giftedFilter === 'yes'} onclick={() => (giftedFilter = 'yes')}>
            ★ {t('catalog.giftedRequired')}
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span class="whitespace-nowrap text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow">{t('label.mutation')}</span>
        <div class="flex flex-wrap gap-[5px]">
          <button type="button" class={chipCls} data-active={mutationFilter === 'all'} onclick={() => (mutationFilter = 'all')}>
            {t('label.any')}
          </button>
          <button type="button" class={chipCls} data-active={mutationFilter === 'no'} onclick={() => (mutationFilter = 'no')}>
            {t('catalog.noMutation')}
          </button>
          <button type="button" class={chipCls} data-active={mutationFilter === 'yes'} onclick={() => (mutationFilter = 'yes')}>
            {t('catalog.withMutation')}
          </button>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span class="whitespace-nowrap text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow">{tr('Наличие', 'Availability')}</span>
        <div class="flex flex-wrap gap-[5px]">
          <button
            type="button"
            class={chipCls}
            data-active={onlyBuildable}
            disabled={!hasCurrent}
            onclick={() => (onlyBuildable = !onlyBuildable)}
            title={hasCurrent
              ? tr(
                  'Показать только комбо, для которых в текущем хайве есть все пчёлы (с учётом подарка и мутации)',
                  'Show only combos whose bees are all present in the current hive (gifted status and mutations included)',
                )
              : tr('Сначала заполните текущий хайв', 'Fill the current hive first')}
          >
            ✓ {t('catalog.buildableFromMyBees')}
          </button>
          {#if anyFilter}
            <button type="button" class={chipCls} onclick={resetFilters}>
              ✕ {t('action.resetFilters')}
            </button>
          {/if}
        </div>
      </div>
    </div>
  </div>

  {#if onlyBuildable && hasCurrent}
    <div
      class="mb-2.5 flex flex-wrap items-center gap-2.5 rounded-[14px] border border-violet-2/45 bg-[linear-gradient(180deg,rgba(139,123,255,.18),rgba(124,92,255,.08))] px-3 py-2.5 text-[13px] leading-[1.45] text-[#e9e3ff]"
      role="note"
    >
      <span class="text-[18px]" aria-hidden="true">🐝</span>
      <span class="flex-1">
        {#if i18n.lang === 'ru'}
          Показаны только комбо, которые можно собрать <b class="text-[#fff3c4]">только из пчёл текущего хайва</b> — ничего не добавляя и не убирая. Доступно <b class="text-[#fff3c4]">{buildableCount}</b> из {COMBOS.length}.
        {:else}
          Showing only combos you can build <b class="text-[#fff3c4]">from your current hive’s bees only</b> — nothing added or removed. <b class="text-[#fff3c4]">{buildableCount}</b> of {COMBOS.length} available.
        {/if}
      </span>
      <button type="button" class={chipCls} onclick={resetFilters}>{t('catalog.showAll204')}</button>
    </div>
  {/if}

  <div class="px-[3px] text-[13px] text-[#d8cce6]">
    {#if i18n.lang === 'ru'}
      Показано <b class="text-gold-soft">{filtered.length}</b> из {COMBOS.length}
    {:else}
      Showing <b class="text-gold-soft">{filtered.length}</b> of {COMBOS.length}
    {/if}
    {#if !hasCurrent}
      <span class="text-muted">
        {' '}· {tr('заполните текущий хайв, чтобы видеть, какие комбо вам доступны', 'fill the current hive to see which combos you can build')}
      </span>
    {:else}
      <span class="text-muted">
        {' '}· {tr('доступно из ваших пчёл', 'buildable from your bees')}: <b class="text-gold-soft">{buildableCount}</b>{' '}
        {tr('(для хайва на ' + size + ' слотов)', '(for a ' + size + '-slot hive)')}
      </span>
    {/if}
  </div>

  {#if filtered.length === 0}
    <div class="flex flex-col items-center gap-2 rounded-[18px] border border-dashed border-line bg-white/[0.035] px-5 py-[30px] text-center">
      <div class="text-[32px] leading-none" aria-hidden="true">🔍</div>
      <h3 class="font-display text-base font-bold">{t('catalog.nothingFound')}</h3>
      <p class="text-muted text-[13px]">
        {tr('Попробуйте изменить запрос или сбросить фильтры.', 'Try changing the query or resetting the filters.')}
      </p>
      <button type="button" class={btnGhost} onclick={resetFilters}>{t('action.resetFilters')}</button>
    </div>
  {:else}
    <div class="grid grid-cols-1 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(440px,1fr))] items-start">
      {#each filtered as b (b.combo.code)}
        {const c = $derived(b.combo)}
        {const av = $derived(availability.get(c.code)!)}
        {const needs = $derived(comboNeeds(c))}
        {const fits = $derived(comboFitsSize(c, size))}
        {const mut = $derived(c.mutation ? MUTATION_BY_ID[c.mutation] : null)}
        {const inTarget = $derived(activeTargetCodes.has(c.code))}
        {const inCurrent = $derived(activeCurrentCodes.has(c.code))}
        {const needGifted = $derived(c.slots.some((s) => s.gifted))}
        {const missingMap = $derived(new Map(av.missing.map((m) => [m.bee + '|' + m.gifted, m.count])))}
        <article
          id="combo-card-{c.code}"
          class="panel-card rounded-card flex min-w-0 flex-col gap-2.5 p-3 px-[13px] scroll-mt-[90px] transition duration-150 hover:border-gold/30 motion-safe:hover:-translate-y-px data-[highlight=true]:border-gold data-[highlight=true]:shadow-gold-glow data-[target=true]:border-green/45"
          data-highlight={highlight === c.code}
          data-target={inTarget}
        >
          <div class="flex flex-col gap-3 md:flex-row md:items-start">
            <div
              class="flex min-h-[92px] w-full flex-[0_0_126px] items-center justify-center overflow-hidden rounded-[14px] border border-line-2 bg-[radial-gradient(circle_at_50%_45%,rgba(255,255,255,.07),rgba(0,0,0,.24))] p-1 md:w-auto"
              style="--cc: {b.color}"
            >
              <ComboShape combo={c} maxW={118} maxH={88} frame={b.color === '#ffffff' ? '#ffe08a' : b.color} />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="rounded-[7px] border border-gold/30 bg-gold/10 px-[7px] py-0.5 text-[11px] font-extrabold text-gold-pale">{c.code}</span>
                <h3 class="text-[14.5px] leading-[1.28]">{c.name}</h3>
              </div>
              <div class="mt-1.5 flex flex-wrap gap-[5px]">
                <span class="chip !cursor-default">
                  {plural(i18n.lang, c.slots.length, PLURAL_FORMS.bees[i18n.lang])}
                </span>
                {#if needGifted}
                  <span class="chip !cursor-default border-gold/40 bg-gold/15 text-gold-pale">★ {t('label.giftedRequired')}</span>
                {/if}
                {#if mut}
                  <span
                    class="chip !cursor-default border-violet-2/40 bg-violet-soft/15 text-violet-soft"
                    title={tr(
                      'Требуется мутация группы «' + mut.ru + '» у всех пчёл фигуры',
                      'Every bee of the shape needs the “' + mut.en + '” mutation group',
                    )}
                  >
                    {t('label.mutation')}: {mutationName(mut.id, i18n.lang)}
                  </span>
                {/if}
                {#if inCurrent}
                  <span class="chip !cursor-default border-cyan/40 bg-cyan/10 text-mint-soft">{t('label.activeNow')}</span>
                {/if}
                {#if inTarget}
                  <span class="chip !cursor-default border-green/40 bg-green/10 text-green-soft">✓ {t('label.inTarget')}</span>
                {/if}
              </div>
              <ul class="mt-2 list-disc pl-4 text-[12.5px] leading-[1.45] text-[#e7dccb] marker:text-gold" lang="en">
                {#each c.effect as e}
                  <li>{e}</li>
                {/each}
              </ul>
            </div>
          </div>

          <div class="flex flex-col gap-2 border-t border-dashed border-line-2 pt-2">
            <div class="flex flex-wrap gap-[5px]">
              {#each needs as n (n.bee + '|' + n.gifted)}
                {const miss = $derived(missingMap.get(n.bee + '|' + n.gifted) ?? 0)}
                <span
                  class="inline-flex items-center gap-1 whitespace-nowrap rounded-[9px] border py-0.5 pr-1.5 pl-[3px] text-[11px] font-bold text-[#eadfce] {miss > 0
                    ? 'border-rose/45 bg-rose/10 text-[#ffc9d0]'
                    : 'border-line-2 bg-black/25'}"
                  title={comboNeedsLabel(n, i18n.lang) + (miss > 0 ? tr(' · не хватает ' + miss, ' · missing ' + miss) : '')}
                >
                  <img class="bee-tile size-5 rounded-[5px] p-px object-contain" src={BEE_ICON[n.bee]} alt="" />
                  <span>{n.count}× {beeName(n.bee, i18n.lang)}{n.gifted ? ' ★' : ''}</span>
                </span>
              {/each}
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              {#if hasCurrent}
                {#if av.buildable}
                  <span
                    class="text-[11.5px] font-bold leading-[1.3] text-green-soft"
                    title={tr('Все нужные пчёлы есть в текущем хайве', 'All required bees are in the current hive')}
                  >
                    ✓ {t('label.buildableFromYours')}
                  </span>
                {:else}
                  <span
                    class="text-[11.5px] font-bold leading-[1.3] text-hazard-soft"
                    title={av.missing.map((m) => comboNeedsLabel(m, i18n.lang)).join(', ')}
                  >
                    {tr('не хватает', 'missing')}: {av.missing.map((m) => comboNeedsLabel(m, i18n.lang)).join(', ')}
                  </span>
                {/if}
              {:else}
                <span></span>
              {/if}
              <button
                type="button"
                class={btnPrimarySm}
                disabled={!fits}
                onclick={() => onApply(c.code)}
                title={fits
                  ? tr(
                      'Собрать фигуру в целевом хайве (выгодное размещение подберётся автоматически)',
                      'Stamp the shape into the target hive (the best placement is picked automatically)',
                    )
                  : tr('Фигура не помещается в хайв на ' + size + ' слотов', 'The shape does not fit a ' + size + '-slot hive')}
              >
                + {t('action.toTarget')}
              </button>
            </div>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>