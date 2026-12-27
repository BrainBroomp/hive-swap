<script lang="ts">
  import { onDestroy } from 'svelte';
  import { BEES, MUTATION_GROUPS } from '../data/bees';
  import { findActiveCombos } from '../lib/combos';
  import { beeName, i18n, tr } from '../lib/i18n.svelte';
  import HiveBoard from './HiveBoard.svelte';
  import {
    PUBLIC_HIVES_KEY,
    getHiveApi,
    type HiveFilter,
    type PublicHive,
    type Vote,
  } from '../lib/publicHives';
  import { getSupabaseAuth, type SupabaseAuthApi } from '../lib/supabaseHives';
  import { pushToast } from '../lib/toasts.svelte';

  interface Props {
    onUseAsCurrent: (h: PublicHive) => void;
    onUseAsTarget: (h: PublicHive) => void;
  }

  let { onUseAsCurrent, onUseAsTarget }: Props = $props();

  const SIZES = [25, 30, 35, 40, 45, 50] as const;
  const MIN_LIKES = [0, 5, 20, 50] as const;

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

  // Minimal Google auth controls; active only when Supabase config values are present.
  const auth: SupabaseAuthApi | null = getSupabaseAuth();
  let authEmail = $state<string | null>(null);
  let authBusy = $state(false);
  let authError = $state<string | null>(null);

  $effect(() => {
    if (!auth) return;
    let active = true;
    void auth
      .getSession()
      .then((s) => { if (active) authEmail = s?.user.email ?? null; })
      .catch(() => {});
    const off = auth.onChange((s) => { authEmail = s?.user.email ?? null; });
    return () => { active = false; off(); };
  });

  async function signInGoogle() {
    if (!auth || authBusy) return;
    authBusy = true;
    authError = null;
    try {
      await auth.signInWithGoogle();
    } catch (e) {
      authError = (e as Error).message;
    } finally {
      authBusy = false;
    }
  }

  async function signOut() {
    if (!auth || authBusy) return;
    authBusy = true;
    authError = null;
    try {
      await auth.signOut();
      authEmail = null;
    } catch (e) {
      authError = (e as Error).message;
    } finally {
      authBusy = false;
    }
  }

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

  function topBees(h: PublicHive): string[] {
    return Object.entries(h.stats.beeCounts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([name, n]) => beeName(name, i18n.lang) + ' ×' + n);
  }

  function useAsLabel(h: PublicHive, mode: 'current' | 'target'): string {
    return mode === 'current'
      ? tr(`Использовать «${h.name}» как текущий хайв`, `Use "${h.name}" as current hive`)
      : tr(`Использовать «${h.name}» как целевой хайв`, `Use "${h.name}" as target hive`);
  }

  // Brief pressed flash before App switches tabs, so the click visibly registers.
  let pickedKey = $state<string | null>(null);
  let pickTimer: ReturnType<typeof setTimeout> | undefined;
  function pick(h: PublicHive, mode: 'current' | 'target'): void {
    if (pickedKey) return;
    pickedKey = h.id + ':' + mode;
    pickTimer = setTimeout(() => {
      if (mode === 'current') onUseAsCurrent(h);
      else onUseAsTarget(h);
    }, 450);
  }
  onDestroy(() => {
    if (pickTimer) clearTimeout(pickTimer);
  });

  function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString(i18n.lang === 'ru' ? 'ru-RU' : 'en-US');
  }

  const btn =
    'rounded-control border px-3 py-1.5 text-[12.5px] font-bold transition disabled:opacity-45 [@media(pointer:coarse)]:min-h-11';
  const btnPaper = btn + ' border-line-2 bg-panel-2 text-muted hover:border-gold hover:text-text';
  const inputCls =
    'rounded-control border-line bg-panel-2/90 text-text focus:border-gold-deep min-h-9 border px-2.5 text-[12.5px] font-semibold outline-none [@media(pointer:coarse)]:min-h-11';
</script>

<div class="mx-auto flex max-w-[1560px] flex-col gap-4 px-4 pt-4 pb-4 max-md:px-3">
  <div class="panel-card relative px-4 pt-5 pb-4">
    
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <div>
        <div class="eyebrow">{tr('Обзор предложенных хайвов', 'Explore suggested hives')}</div>
        <h1 class="text-[26px] leading-tight font-semibold text-text">
          {tr('Готовые хайвы от сообщества', 'Community hive builds')}
        </h1>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        {#if auth}
          {#if authEmail}
            <span class="text-muted text-[12px] font-semibold">{authEmail}</span>
            <button type="button" class={btnPaper} onclick={signOut} disabled={authBusy}>
              {tr('Выйти', 'Sign out')}
            </button>
          {:else}
            <button type="button" class={btnPaper} onclick={signInGoogle} disabled={authBusy}>
              {tr('Войти через Google', 'Sign in with Google')}
            </button>
          {/if}
        {/if}
        <button type="button" class={btnPaper} onclick={resetFilters}>
          {tr('Сбросить фильтры', 'Reset filters')}
        </button>
      </div>
    </div>
    {#if authError}
      <p class="text-danger-soft mt-1 text-[12px] font-semibold" role="alert">{authError}</p>
    {/if}

    <div class="mt-3 flex flex-wrap items-center gap-2 max-md:grid max-md:grid-cols-2 max-md:items-start max-md:[&>label]:flex-col max-md:[&>label]:items-start max-md:[&_input:not([type='checkbox'])]:w-full max-md:[&_select]:w-full">
      <div class="flex flex-wrap items-center gap-1 max-md:col-span-2" role="group" aria-label={tr('Размер хайва', 'Hive size')}>
        <span class="text-muted text-[12px] font-bold">{tr('Размер:', 'Size:')}</span>
        <button
          type="button"
          class="chip !rounded-md {sizes.length === 0 ? '!border-gold-deep !bg-gold !text-gold-ink' : ''}"
          aria-pressed={sizes.length === 0}
          onclick={() => (sizes = [])}
        >{tr('Все', 'All')}</button>
        {#each SIZES as s (s)}
          <button
            type="button"
            class="chip !rounded-md {sizes.includes(s) ? '!border-gold-deep !bg-gold !text-gold-ink' : ''}"
            aria-pressed={sizes.includes(s)}
            onclick={() => toggleSize(s)}
          >{s}</button>
        {/each}
      </div>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-muted">
        {tr('Цвет:', 'Color:')}
        <select class={inputCls} bind:value={color} aria-label={tr('Цвет хайва', 'Hive color')}>
          <option value="">{tr('Любой', 'Any')}</option>
          <option value="red">{tr('Красный', 'Red-heavy')}</option>
          <option value="blue">{tr('Синий', 'Blue-heavy')}</option>
          <option value="mixed">{tr('Смешанный', 'Mixed')}</option>
        </select>
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-muted">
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

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-muted">
        <input type="checkbox" class="size-5 flex-none accent-gold" bind:checked={giftedOnly} />
        {tr('Только подарочные', 'Gifted only')}
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-muted">
        {tr('Мутация:', 'Mutation:')}
        <select class={inputCls} bind:value={mutation} aria-label={tr('Группа мутации', 'Mutation group')}>
          <option value="">{tr('Любая', 'Any')}</option>
          {#each MUTATION_GROUPS as m (m.id)}
            <option value={m.id}>{i18n.lang === 'ru' ? m.ru : m.en}</option>
          {/each}
        </select>
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-muted">
        {tr('Лайки от:', 'Min likes:')}
        <select class={inputCls} bind:value={minLikes} aria-label={tr('Минимум лайков', 'Minimum likes')}>
          {#each MIN_LIKES as n (n)}
            <option value={n}>{n}</option>
          {/each}
        </select>
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-muted">
        {tr('Поиск:', 'Search:')}
        <input
          class={inputCls + ' w-[150px]'}
          bind:value={q}
          placeholder={tr('название, автор…', 'name, author…')}
          aria-label={tr('Поиск по хайвам', 'Search hives')}
        />
      </label>

      <label class="flex items-center gap-1.5 text-[12px] font-bold text-muted">
        {tr('Сортировка:', 'Sort:')}
        <select class={inputCls} bind:value={sort} aria-label={tr('Сортировка', 'Sort order')}>
          <option value="top">{tr('Топ', 'Top')}</option>
          <option value="new">{tr('Новые', 'New')}</option>
        </select>
      </label>
    </div>
  </div>

  {#if loading}
    <div class="text-muted text-center text-[14px] font-semibold">
      {tr('Загрузка хайвов…', 'Loading hives…')}
    </div>
  {:else if hives.length === 0}
    <div class="panel-card px-5 py-8 text-center">
      <div class=" text-[28px] text-text">{tr('Ничего не найдено', 'No hives found')}</div>
      <p class="text-muted mt-1 text-[13px]">
        {tr('Попробуйте ослабить фильтры или опубликовать свой хайв.', 'Try relaxing the filters or publish your own hive.')}
      </p>
    </div>
  {:else}
    <div class="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {#each hives as h (h.id)}
        <article class="panel-card relative flex flex-col gap-2.5 p-3.5">
          
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <h2 class="text-[16px] font-semibold text-text">{h.name}</h2>
              <div class="text-muted mt-0.5 text-[11.5px] font-semibold">
                {h.author ?? tr('Аноним', 'Anonymous')} · {formatDate(h.createdAt)}
              </div>
            </div>
            <span class="font-mono text-[11px] font-semibold text-faint tabular-nums">{h.size}</span>
          </div>

          <div class="panel-card px-2 py-2" style="border-radius: 14px;">
            <div class="mx-auto w-full max-w-[210px] [&>div]:!pt-0 [&>div]:!pb-0">
              <HiveBoard
                cells={h.cells}
                size={h.size}
                combos={findActiveCombos(h.cells, h.size)}
                interactive={false}
                showNumbers
                maxScale={0.42}
                ariaLabel={h.name}
              />
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] font-semibold text-muted tabular-nums">
            <span>★ {h.stats.giftedCount}</span>
            {#if h.stats.mutationGroups.length}
              <span title={h.stats.mutationGroups.join(', ')}>
                {tr('Мутации:', 'Mut:')} {h.stats.mutationGroups.length}
              </span>
            {/if}
            {#each topBees(h) as tb}
              <span>{tb}</span>
            {/each}
          </div>

          {#if h.note}
            <p class="text-muted text-[12px] leading-[1.4]">{h.note}</p>
          {/if}

          <div class="mt-auto flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5">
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
            <button
              type="button"
              class={btnPaper + (pickedKey === h.id + ':current' ? ' !border-gold-deep !bg-gold !text-gold-ink' : '')}
              disabled={pickedKey !== null && pickedKey.startsWith(h.id + ':')}
              aria-label={useAsLabel(h, 'current')}
              title={useAsLabel(h, 'current')}
              onclick={() => pick(h, 'current')}
            >
              {pickedKey === h.id + ':current'
                ? tr('Загружено ✓', 'Loaded ✓')
                : tr('В текущий', 'Use as current')}
            </button>
            <button
              type="button"
              class={btnPaper + (pickedKey === h.id + ':target' ? ' !border-gold-deep !bg-gold !text-gold-ink' : '')}
              disabled={pickedKey !== null && pickedKey.startsWith(h.id + ':')}
              aria-label={useAsLabel(h, 'target')}
              title={useAsLabel(h, 'target')}
              onclick={() => pick(h, 'target')}
            >
              {pickedKey === h.id + ':target'
                ? tr('Загружено ✓', 'Loaded ✓')
                : tr('В цель', 'Use as target')}
            </button>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
