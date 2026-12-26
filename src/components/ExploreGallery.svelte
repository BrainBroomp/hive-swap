<script lang="ts">
  import { BEE_BY_ID, BEES, MUTATION_GROUPS } from '../data/bees';
  import { cellCenter, hexPoints } from '../lib/hive';
  import { beeName, i18n, tr } from '../lib/i18n.svelte';
  import {
    PUBLIC_HIVES_KEY,
    getHiveApi,
    type HiveFilter,
    type PublicHive,
    type Vote,
  } from '../lib/publicHives';
  import { pushToast } from '../lib/toasts.svelte';

  interface Props {
    onUseAsCurrent: (h: PublicHive) => void;
    onUseAsTarget: (h: PublicHive) => void;
    onUseBoth: (h: PublicHive) => void;
  }

  let { onUseAsCurrent, onUseAsTarget, onUseBoth }: Props = $props();

  const SIZES = [25, 30, 35, 40, 45, 50] as const;
  const MIN_LIKES = [0, 5, 20, 50] as const;
  const CW = 18;
  const CH = 13;

  let sizes = $state<number[]>([]);
  let color = $state<NonNullable<HiveFilter['color']> | ''>('');
  let beeQuery = $state('');
  let bee = $state('');
  let giftedOnly = $state(false);
  let mutation = $state('');
  let minLikes = $state(0);
  let q = $state('');
  let sort = $state<'top' | 'new'>('top');

  let hives = $state<PublicHive[]>([]);
  let loading = $state(true);
  let votes = $state<Record<string, Vote>>(loadVotes());
  let reqSeq = 0;

  function loadVotes(): Record<string, Vote> {
    try {
      const raw = localStorage.getItem(PUBLIC_HIVES_KEY);
      const parsed = raw ? JSON.parse(raw) as { votes?: Record<string, Vote> } : null;
      return parsed?.votes && typeof parsed.votes === 'object' ? parsed.votes : {};
    } catch {
      return {};
    }
  }

  const beeOptions = $derived.by(() => {
    const needle = beeQuery.trim().toLowerCase();
    return BEES.filter(
      (b) => !needle || b.id.toLowerCase().includes(needle) || b.ru.toLowerCase().includes(needle),
    );
  });

  const filter = $derived<HiveFilter>({
    ...(sizes.length ? { sizes } : {}),
    ...(color ? { color } : {}),
    ...(bee ? { bee } : {}),
    ...(giftedOnly ? { giftedOnly: true } : {}),
    ...(mutation ? { mutation } : {}),
    ...(minLikes ? { minLikes } : {}),
    ...(q.trim() ? { q } : {}),
    sort,
  });

  $effect(() => {
    const f = filter;
    const seq = ++reqSeq;
    loading = true;
    void getHiveApi()
      .list(f)
      .then((list) => {
        if (seq !== reqSeq) return;
        hives = list;
        loading = false;
      })
      .catch(() => {
        if (seq === reqSeq) loading = false;
      });
  });

  function toggleSize(s: number) {
    sizes = sizes.includes(s) ? sizes.filter((x) => x !== s) : [...sizes, s];
  }

  function resetFilters() {
    sizes = [];
    color = '';
    beeQuery = '';
    bee = '';
    giftedOnly = false;
    mutation = '';
    minLikes = 0;
    q = '';
    sort = 'top';
  }

  async function castVote(h: PublicHive, v: 1 | -1) {
    const next: Vote = votes[h.id] === v ? 0 : v;
    try {
      const res = await getHiveApi().vote(h.id, next);
      votes[h.id] = res.yourVote;
      h.likes = res.likes;
      h.dislikes = res.dislikes;
      hives = [...hives];
    } catch (e) {
      pushToast(
        tr('Не удалось сохранить голос', 'Could not save your vote') + ': ' + (e as Error).message,
        'error',
      );
    }
  }

  function preview(h: PublicHive) {
    const rows = Math.round(h.size / 5);
    const grid = { cx: CW * 0.75, cy: CH / 2, cw: CW * 0.75, ch: CH };
    return Array.from({ length: h.size }, (_, idx) => {
      const c = h.cells[idx];
      const pos = cellCenter(idx, rows, grid);
      const colorKey = c ? BEE_BY_ID[c.bee]?.color : undefined;
      const fill = !c
        ? 'var(--color-kraft)'
        : colorKey === 'Red'
          ? 'var(--color-marker-red)'
          : colorKey === 'Blue'
            ? 'var(--color-marker-blue)'
            : 'var(--color-gold)';
      return {
        idx,
        points: hexPoints(pos.x, pos.y, CW, CH),
        fill,
        gifted: !!c?.gifted,
        mutation: c?.mutation ?? null,
        x: pos.x,
        y: pos.y,
      };
    });
  }

  function topBees(h: PublicHive): string[] {
    return Object.entries(h.stats.beeCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([name, n]) => beeName(name, i18n.lang) + ' ×' + n);
  }

  function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString(i18n.lang === 'ru' ? 'ru-RU' : 'en-US');
  }

  const btn =
    'rounded-control border px-3 py-1.5 text-[12.5px] font-bold transition disabled:opacity-45 [@media(pointer:coarse)]:min-h-11';
  const btnPaper = btn + ' border-paper-ink/35 bg-paper-2/80 text-paper-ink hover:border-paper-ink';
  const btnGold = btn + ' border-gold-deep bg-gold text-gold-ink hover:brightness-105';
  const inputCls =
    'rounded-control border-paper-ink/35 bg-paper-2/90 text-paper-ink focus:border-gold-deep min-h-9 border px-2.5 text-[12.5px] font-semibold outline-none';
</script>

<div class="mx-auto flex max-w-[1560px] flex-col gap-4 px-4 pt-4 pb-4 max-md:px-3">
  <div class="paper-card relative px-4 pt-5 pb-4">
    <span aria-hidden="true" class="tape-strip tape-strip-blue absolute -top-2 left-8 h-[22px] w-[96px] -rotate-2"></span>
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <div>
        <div class="eyebrow">{tr('Обзор предложенных хайвов', 'Explore suggested hives')}</div>
        <h1 class="font-hand -rotate-[0.5deg] text-[36px] leading-none font-semibold text-paper-ink">
          {tr('Готовые хайвы от сообщества', 'Community hive builds')}
        </h1>
      </div>
      <button type="button" class={btnPaper} onclick={resetFilters}>
        {tr('Сбросить фильтры', 'Reset filters')}
      </button>
    </div>

    <div class="mt-3 flex flex-wrap items-center gap-2">
      <div class="flex flex-wrap items-center gap-1" role="group" aria-label={tr('Размер хайва', 'Hive size')}>
        <span class="text-paper-ink-soft text-[12px] font-bold">{tr('Размер:', 'Size:')}</span>
        <button
          type="button"
          class="chip-paper !rounded-[10px] {sizes.length === 0 ? '!border-gold-deep !bg-gold !text-gold-ink' : ''}"
          aria-pressed={sizes.length === 0}
          onclick={() => (sizes = [])}
        >{tr('Все', 'All')}</button>
        {#each SIZES as s (s)}
          <button
            type="button"
            class="chip-paper !rounded-[10px] {sizes.includes(s) ? '!border-gold-deep !bg-gold !text-gold-ink' : ''}"
            aria-pressed={sizes.includes(s)}
            onclick={() => toggleSize(s)}
          >{s}</button>
        {/each}
      </div>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-paper-ink-soft">
        {tr('Цвет:', 'Color:')}
        <select class={inputCls} bind:value={color} aria-label={tr('Цвет хайва', 'Hive color')}>
          <option value="">{tr('Любой', 'Any')}</option>
          <option value="red">{tr('Красный', 'Red-heavy')}</option>
          <option value="blue">{tr('Синий', 'Blue-heavy')}</option>
          <option value="mixed">{tr('Смешанный', 'Mixed')}</option>
        </select>
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-paper-ink-soft">
        {tr('Пчёлка:', 'Bee:')}
        <input
          class={inputCls + ' w-[120px]'}
          bind:value={beeQuery}
          placeholder={tr('поиск…', 'search…')}
          aria-label={tr('Поиск пчёлки', 'Bee search')}
        />
        <select class={inputCls} bind:value={bee} aria-label={tr('Выбор пчёлки', 'Bee select')}>
          <option value="">{tr('Любая', 'Any bee')}</option>
          {#each beeOptions as b (b.id)}
            <option value={b.id}>{beeName(b.id, i18n.lang)}</option>
          {/each}
        </select>
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-paper-ink-soft">
        <input type="checkbox" bind:checked={giftedOnly} />
        {tr('Только подарочные', 'Gifted only')}
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-paper-ink-soft">
        {tr('Мутация:', 'Mutation:')}
        <select class={inputCls} bind:value={mutation} aria-label={tr('Группа мутации', 'Mutation group')}>
          <option value="">{tr('Любая', 'Any')}</option>
          {#each MUTATION_GROUPS as m (m.id)}
            <option value={m.id}>{i18n.lang === 'ru' ? m.ru : m.en}</option>
          {/each}
        </select>
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-paper-ink-soft">
        {tr('Лайки от:', 'Min likes:')}
        <select class={inputCls} bind:value={minLikes} aria-label={tr('Минимум лайков', 'Minimum likes')}>
          {#each MIN_LIKES as n (n)}
            <option value={n}>{n}</option>
          {/each}
        </select>
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-paper-ink-soft">
        {tr('Поиск:', 'Search:')}
        <input
          class={inputCls + ' w-[150px]'}
          bind:value={q}
          placeholder={tr('название, автор…', 'name, author…')}
          aria-label={tr('Поиск по хайвам', 'Search hives')}
        />
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-paper-ink-soft">
        {tr('Сортировка:', 'Sort:')}
        <select class={inputCls} bind:value={sort} aria-label={tr('Сортировка', 'Sort order')}>
          <option value="top">{tr('Топ', 'Top')}</option>
          <option value="new">{tr('Новые', 'New')}</option>
        </select>
      </label>
    </div>
  </div>

  {#if loading}
    <div class="text-paper-ink-soft text-center text-[14px] font-semibold">
      {tr('Загрузка хайвов…', 'Loading hives…')}
    </div>
  {:else if hives.length === 0}
    <div class="paper-card px-5 py-8 text-center">
      <div class="font-hand text-[28px] text-paper-ink">{tr('Ничего не найдено', 'No hives found')}</div>
      <p class="text-paper-ink-soft mt-1 text-[13px]">
        {tr('Попробуйте ослабить фильтры или опубликовать свой хайв.', 'Try relaxing the filters or publish your own hive.')}
      </p>
    </div>
  {:else}
    <div class="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {#each hives as h (h.id)}
        <article class="paper-card relative flex flex-col gap-2.5 p-3.5">
          <span aria-hidden="true" class="tape-strip absolute -top-2 right-6 h-[16px] w-[54px] rotate-2"></span>
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <h2 class="font-hand text-[24px] leading-[1.05] font-semibold text-paper-ink">{h.name}</h2>
              <div class="text-paper-ink-soft mt-0.5 text-[11.5px] font-semibold">
                {h.author ?? tr('Аноним', 'Anonymous')} · {formatDate(h.createdAt)}
              </div>
            </div>
            <span class="chip-paper !cursor-default tabular-nums">{h.size}</span>
          </div>

          <div class="kraft-card flex justify-center overflow-hidden px-2 py-2" style="border-radius: 14px;">
            <svg
              class="h-auto w-full max-w-[190px]"
              viewBox="0 0 {CW * 4.5} {Math.round(h.size / 5) * CH + CH / 2}"
              role="img"
              aria-label={tr('Мини-схема хайва', 'Mini hive preview')}
            >
              {#each preview(h) as c (c.idx)}
                <polygon points={c.points} fill={c.fill} stroke="var(--color-paper-ink)" stroke-opacity="0.45" stroke-width="0.8" />
                {#if c.gifted}
                  <circle cx={c.x + CW * 0.24} cy={c.y - CH * 0.22} r="2.1" fill="var(--color-paper-2)" stroke="var(--color-gold-deep)" stroke-width="0.8" />
                {/if}
                {#if c.mutation}
                  <circle cx={c.x - CW * 0.24} cy={c.y + CH * 0.22} r="2" fill="var(--color-violet-soft)" />
                {/if}
              {/each}
            </svg>
          </div>

          <div class="flex flex-wrap gap-1">
            <span class="chip-paper !cursor-default tabular-nums">★ {h.stats.giftedCount}</span>
            {#if h.stats.mutationGroups.length}
              <span class="chip-paper !cursor-default" title={h.stats.mutationGroups.join(', ')}>
                {tr('Мутации:', 'Mut:')} {h.stats.mutationGroups.length}
              </span>
            {/if}
            {#each topBees(h) as tb}
              <span class="chip-paper !cursor-default">{tb}</span>
            {/each}
          </div>

          {#if h.note}
            <p class="text-paper-ink-soft text-[12px] leading-[1.4]">{h.note}</p>
          {/if}

          <div class="mt-auto flex flex-wrap items-center gap-1.5 border-t border-paper-ink/20 pt-2.5">
            <button
              type="button"
              class={btnPaper + ' tabular-nums ' + (votes[h.id] === 1 ? '!border-gold-deep !bg-gold !text-gold-ink' : '')}
              aria-pressed={votes[h.id] === 1}
              onclick={() => castVote(h, 1)}
              title={tr('Лайк', 'Like')}
            >▲ {h.likes}</button>
            <button
              type="button"
              class={btnPaper + ' tabular-nums ' + (votes[h.id] === -1 ? '!border-gold-deep !bg-gold !text-gold-ink' : '')}
              aria-pressed={votes[h.id] === -1}
              onclick={() => castVote(h, -1)}
              title={tr('Дизлайк', 'Dislike')}
            >▼ {h.dislikes}</button>
          </div>

          <div class="flex flex-wrap gap-1.5">
            <button type="button" class={btnGold} onclick={() => onUseAsCurrent(h)}>
              {tr('В текущий', 'Use as current')}
            </button>
            <button type="button" class={btnPaper} onclick={() => onUseAsTarget(h)}>
              {tr('В цель', 'Use as target')}
            </button>
            {#if h.targetCells}
              <button type="button" class={btnPaper} onclick={() => onUseBoth(h)}>
                {tr('Оба хайва', 'Use both')}
              </button>
            {/if}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
