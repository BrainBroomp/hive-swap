<script lang="ts">
  import { onDestroy } from 'svelte';
  import { BEES, MUTATION_GROUPS } from '../data/bees';
  import type { ActiveCombo } from '../lib/combos';
  import { findActiveCombos } from '../lib/combos';
  import { HIVE_SIZES, type Cell } from '../lib/hive';
  import { beeName, i18n, t, tr } from '../lib/i18n.svelte';
  import HiveBoard from './HiveBoard.svelte';
  import {
    HttpHiveApi,
    applyHiveFilter,
    getHiveApi,
    type HiveApi,
    type HiveFilter,
    type PublicHive,
    type Vote,
  } from '../lib/publicHives';
  import { SupabaseApiError, getSupabaseAuth, type SupabaseAuthApi } from '../lib/supabaseHives';
  import { pushToast } from '../lib/toasts.svelte';

  interface Props {
    onUseAsCurrent: (h: PublicHive) => void;
    onUseAsTarget: (h: PublicHive) => void;
  }

  interface LoadErrorState {
    kind: 'network' | 'http' | 'auth';
    status?: number;
    retryAfterMs?: number;
    authRequired: boolean;
  }

  let { onUseAsCurrent, onUseAsTarget }: Props = $props();

  const SIZES = HIVE_SIZES;
  const MIN_LIKES = [0, 5, 20, 50] as const;
  const Q_DEBOUNCE_MS = 250;

  let sizes = $state<number[]>([]);
  let color = $state<NonNullable<HiveFilter['color']> | ''>('');
  let beeQuery = $state('');
  let bee = $state('');
  let giftedOnly = $state(false);
  let mutation = $state('');
  let minLikes = $state(0);
  let q = $state('');
  let debouncedQ = $state('');
  let sort = $state<'top' | 'new'>('top');

  let hives = $state<PublicHive[]>([]);
  let loading = $state(true);
  // Hydrated from adapter yourVote / getYourVotes cache, never localStorage.
  let votes = $state<Record<string, Vote>>({});
  let votingIds = $state<Record<string, true>>({});
  let loadError = $state<LoadErrorState | null>(null);
  let retryCountdown = $state(0);
  let reqSeq = 0;
  let reloadNonce = $state(0);
  let hasLoaded = false;

  // Minimal Google auth controls; active only when Supabase config values are present.
  const auth: SupabaseAuthApi | null = getSupabaseAuth();
  let authEmail = $state<string | null>(null);
  let authBusy = $state(false);
  let authError = $state<string | null>(null);

  let qTimer: ReturnType<typeof setTimeout> | undefined;
  let countdownTimer: ReturnType<typeof setInterval> | undefined;

  $effect(() => {
    const value = q.trim();
    if (qTimer) clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      debouncedQ = value;
      qTimer = undefined;
    }, Q_DEBOUNCE_MS);
    return () => {
      if (qTimer) clearTimeout(qTimer);
      qTimer = undefined;
    };
  });

  $effect(() => {
    if (!auth) return;
    let active = true;
    void auth
      .getSession()
      .then((s) => { if (active) authEmail = s?.user.email ?? null; })
      .catch(() => {});
    const off = auth.onChange((s) => {
      const email = s?.user.email ?? null;
      if (email !== authEmail) {
        authEmail = email;
        reload();
      }
    });
    return () => { active = false; off(); };
  });

  async function signInGoogle() {
    if (!auth || authBusy) return;
    authBusy = true;
    authError = null;
    try {
      try {
        await auth.signInWithGoogleGis();
      } catch (e) {
        // GIS prompt skipped/blocked -> fall back to Supabase OAuth redirect.
        if (!(e instanceof SupabaseApiError)) throw e;
        await auth.signInWithGoogle();
      }
      reload();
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
      reload();
    } catch (e) {
      authError = (e as Error).message;
    } finally {
      authBusy = false;
    }
  }

  const beeOptions = $derived.by(() => {
    const needle = beeQuery.trim().toLowerCase();
    return BEES.filter(
      (b) => !needle || b.id.toLowerCase().includes(needle) || b.ru.toLowerCase().includes(needle),
    );
  });

  // Keep the select in sync when beeQuery hides the currently selected bee.
  $effect(() => {
    if (bee && !beeOptions.some((b) => b.id === bee)) bee = '';
  });

  const filter = $derived<HiveFilter>({
    ...(sizes.length ? { sizes } : {}),
    ...(color ? { color } : {}),
    ...(bee ? { bee } : {}),
    ...(giftedOnly ? { giftedOnly: true } : {}),
    ...(mutation ? { mutation } : {}),
    ...(minLikes ? { minLikes } : {}),
    ...(debouncedQ ? { q: debouncedQ } : {}),
    sort,
  });

  function normalizeError(err: unknown): LoadErrorState {
    const e = (err ?? {}) as {
      kind?: unknown;
      status?: unknown;
      retryAfterMs?: unknown;
      message?: unknown;
    };
    const rawKind = typeof e.kind === 'string' ? e.kind : '';
    const kind: LoadErrorState['kind'] =
      rawKind === 'network' ? 'network' :
      rawKind === 'auth' || rawKind === 'auth-required' ? 'auth' : 'http';
    const status = typeof e.status === 'number' ? e.status : undefined;
    const retryAfterMs =
      typeof e.retryAfterMs === 'number' && e.retryAfterMs > 0
        ? e.retryAfterMs
        : undefined;
    return {
      kind,
      status,
      retryAfterMs,
      authRequired: kind === 'auth' || status === 401 || status === 403,
    };
  }

  const errorTitle = $derived(tr('Не удалось загрузить хайвы', 'Could not load hives'));
  const retryLabel = $derived(tr('Повторить', 'Retry'));
  const loadingFlash = $derived(tr('Загрузка…', 'Loading…'));
  const signInLabel = $derived(tr('Войти через Google', 'Sign in with Google'));

  function errorText(e: LoadErrorState): string {
    if (e.retryAfterMs && retryCountdown > 0)
      return tr(
        'Слишком много запросов. Повторите через ' + retryCountdown + ' с',
        'Too many requests. Retry in ' + retryCountdown + ' s',
      );
    if (e.status === 429)
      return tr('Слишком много запросов. Повторите позже', 'Too many requests. Please retry later');
    if (e.authRequired)
      return tr('Требуется вход через Google', 'Sign in with Google to continue');
    if (e.kind === 'network')
      return tr('Ошибка сети или таймаут', 'Network or timeout error');
    return tr('Ошибка загрузки списка', 'Could not load the hive list') +
      (e.status ? ' (' + e.status + ')' : '');
  }

  function stopCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = undefined;
    retryCountdown = 0;
  }

  function startCountdown(ms: number) {
    stopCountdown();
    const end = Date.now() + ms;
    const tick = () => {
      const left = Math.ceil((end - Date.now()) / 1000);
      retryCountdown = Math.max(0, left);
      if (left <= 0) stopCountdown();
    };
    tick();
    if (retryCountdown > 0) countdownTimer = setInterval(tick, 500);
  }

  function hydrateVotes(api: HiveApi, list: PublicHive[]) {
    const cached = api instanceof HttpHiveApi ? api.getYourVotes() : null;
    const next: Record<string, Vote> = {};
    if (cached) {
      for (const [k, v] of Object.entries(cached)) {
        if (v === 1 || v === -1 || v === 0) next[k] = v;
      }
    }
    for (const h of list) {
      if (h.yourVote === 1 || h.yourVote === -1 || h.yourVote === 0) {
        next[h.id] = h.yourVote;
      }
    }
    votes = next;
  }

  function reload() {
    reloadNonce++;
  }

  $effect(() => {
    const f = filter;
    void reloadNonce;
    const seq = ++reqSeq;
    const api = getHiveApi();
    const controller = new AbortController();
    loading = !hasLoaded;
    loadError = null;
    stopCountdown();
    void api
      .list(f, controller.signal)
      .then((list) => {
        if (seq !== reqSeq || controller.signal.aborted) return;
        hasLoaded = true;
        hives = list;
        hydrateVotes(api, list);
        loading = false;
      })
      .catch((err) => {
        if (seq !== reqSeq || controller.signal.aborted) return;
        const state = normalizeError(err);
        hives = [];
        loading = false;
        loadError = state;
        if (state.retryAfterMs) startCountdown(state.retryAfterMs);
      });
    return () => controller.abort();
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
    debouncedQ = '';
    sort = 'top';
  }

  async function castVote(h: PublicHive, v: 1 | -1) {
    if (votingIds[h.id]) return;
    votingIds[h.id] = true;
    const current = votes[h.id] ?? h.yourVote ?? 0;
    const next: Vote = current === v ? 0 : v;
    try {
      const res = await getHiveApi().vote(h.id, next);
      votes[h.id] = res.yourVote;
      const live = hives.find((x) => x.id === h.id);
      if (live) {
        live.yourVote = res.yourVote;
        live.likes = res.likes;
        live.dislikes = res.dislikes;
        // Re-apply filter/sort so top order and minLikes stay correct immediately.
        hives = applyHiveFilter([...hives], filter);
      }
      // Reconcile with server (counts, paging, yourVote) after the vote settles.
      reload();
    } catch (e) {
      pushToast(
        tr('Не удалось сохранить голос', 'Could not save your vote') + ': ' + errorText(normalizeError(e)),
        'error',
      );
    } finally {
      delete votingIds[h.id];
    }
  }

  const comboCache = new WeakMap<Cell[], ActiveCombo[]>();
  function combosFor(h: PublicHive): ActiveCombo[] {
    let c = comboCache.get(h.cells);
    if (!c) {
      c = findActiveCombos(h.cells, h.size);
      comboCache.set(h.cells, c);
    }
    return c;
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
  function clearPick() {
    if (pickTimer) clearTimeout(pickTimer);
    pickTimer = undefined;
    pickedKey = null;
  }
  function pick(h: PublicHive, mode: 'current' | 'target'): void {
    if (pickedKey) return;
    const key = h.id + ':' + mode;
    pickedKey = key;
    pickTimer = setTimeout(() => {
      pickTimer = undefined;
      try {
        if (mode === 'current') onUseAsCurrent(h);
        else onUseAsTarget(h);
      } catch {
        pushToast(tr('Не удалось загрузить хайв', 'Could not load hive') + ': ' + h.name, 'error');
      } finally {
        // Always clear on completion/failure so the gallery never stays locked.
        if (pickedKey === key) pickedKey = null;
      }
    }, 450);
  }
  onDestroy(() => {
    clearPick();
    stopCountdown();
    if (qTimer) clearTimeout(qTimer);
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
              {signInLabel}
            </button>
          {/if}
        {/if}
        <button type="button" class={btnPaper} onclick={resetFilters}>
          {t('action.resetFilters')}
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
        >{t('label.all')}</button>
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
          <option value="">{t('label.any')}</option>
          <option value="red">{tr('Красный', 'Red-heavy')}</option>
          <option value="blue">{tr('Синий', 'Blue-heavy')}</option>
          <option value="mixed">{tr('Смешанный', 'Mixed')}</option>
          <option value="colorless">{t('color.none')}</option>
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
          <option value="">{t('label.any')}</option>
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

  {#if loadError}
    <div class="panel-card flex flex-col items-center gap-3 px-5 py-8 text-center" role="alert">
      <div class="text-[20px] font-semibold text-text">{errorTitle}</div>
      <p class="text-danger-soft text-[13px] font-semibold">{errorText(loadError)}</p>
      <div class="flex flex-wrap justify-center gap-2">
        {#if loadError.authRequired && auth && !authEmail}
          <button type="button" class={btnPaper} onclick={signInGoogle} disabled={authBusy}>
            {signInLabel}
          </button>
        {/if}
        <button
          type="button"
          class={btnPaper}
          onclick={reload}
          disabled={retryCountdown > 0}
        >
          {retryLabel}{retryCountdown > 0 ? ' (' + retryCountdown + ' с)' : ''}
        </button>
      </div>
    </div>
  {:else if loading}
    <div class="text-muted text-center text-[14px] font-semibold">
      {tr('Загрузка хайвов…', 'Loading hives…')}
    </div>
  {:else if hives.length === 0}
    <div class="panel-card px-5 py-8 text-center">
      <div class="text-[28px] text-text">{tr('Ничего не найдено', 'No hives found')}</div>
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
            <div class="mx-auto w-full max-w-[210px] [&>div]:!pt-0 [&>div]:!pb-0" aria-hidden="true">
              <HiveBoard
                cells={h.cells}
                size={h.size}
                combos={combosFor(h)}
                preview
                maxScale={0.42}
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
              aria-label={tr('Лайк: ' + h.likes, 'Like: ' + h.likes)}
              disabled={!!votingIds[h.id]}
              onclick={() => castVote(h, 1)}
              title={tr('Лайк', 'Like')}
            >▲ {h.likes}</button>
            <button
              type="button"
              class={btnPaper + ' tabular-nums ' + (votes[h.id] === -1 ? '!border-gold-deep !bg-gold !text-gold-ink' : '')}
              aria-pressed={votes[h.id] === -1}
              aria-label={tr('Дизлайк: ' + h.dislikes, 'Dislike: ' + h.dislikes)}
              disabled={!!votingIds[h.id]}
              onclick={() => castVote(h, -1)}
              title={tr('Дизлайк', 'Dislike')}
            >▼ {h.dislikes}</button>
          </div>

          <div class="flex flex-wrap gap-1.5">
            <button
              type="button"
              class={btnPaper + (pickedKey === h.id + ':current' ? ' !border-gold-deep !bg-gold !text-gold-ink' : '')}
              disabled={pickedKey !== null}
              aria-busy={pickedKey === h.id + ':current'}
              aria-label={useAsLabel(h, 'current')}
              title={useAsLabel(h, 'current')}
              onclick={() => pick(h, 'current')}
            >
              {pickedKey === h.id + ':current'
                ? loadingFlash
                : tr('В текущий', 'Use as current')}
            </button>
            <button
              type="button"
              class={btnPaper + (pickedKey === h.id + ':target' ? ' !border-gold-deep !bg-gold !text-gold-ink' : '')}
              disabled={pickedKey !== null}
              aria-busy={pickedKey === h.id + ':target'}
              aria-label={useAsLabel(h, 'target')}
              title={useAsLabel(h, 'target')}
              onclick={() => pick(h, 'target')}
            >
              {pickedKey === h.id + ':target'
                ? loadingFlash
                : tr('В цель', 'Use as target')}
            </button>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
