<script lang="ts">
  import { onDestroy } from 'svelte';
  import { countBees, type Cell } from '../lib/hive';
  import { t, tr } from '../lib/i18n.svelte';
  import {
    NetworkError,
    getHiveApi,
    validatePublishInput,
    type HiveApi,
    type PublicHive,
    type PublishHiveInput,
  } from '../lib/publicHives';
  import { getSupabaseAuth } from '../lib/supabaseHives';

  interface Props {
    open: boolean;
    hiveCells: Cell[];
    targetCells?: Cell[] | null;
    size: number;
    onClose: () => void;
    onPublished: (h: PublicHive) => void;
  }

  let { open, hiveCells, targetCells, size, onClose, onPublished }: Props = $props();

  const uid = $props.id();
  const titleId = 'publish-title-' + uid;
  const PUBLISH_TIMEOUT_MS = 15_000;
  const auth = getSupabaseAuth();

  const ERROR_TEXT = {
    name: ['Название должно быть от 1 до 80 символов', 'Name must be 1–80 characters'],
    author: ['Автор: не более 40 символов', 'Author must be at most 40 characters'],
    note: ['Заметка: не более 1000 символов', 'Note must be at most 1000 characters'],
    noteSupabase: ['Заметка: не более 280 символов', 'Note must be at most 280 characters'],
    network: ['Ошибка сети или таймаут', 'Network or timeout error'],
    auth: ['Войдите через Google, чтобы опубликовать хайв', 'Sign in with Google to publish'],
    rate: ['Слишком много запросов. Повторите позже', 'Too many requests. Please retry later'],
    rateWait: ['Слишком много запросов. Повторите через ', 'Too many requests. Retry in '],
    secs: [' с', ' s'],
    failed: ['Не удалось опубликовать хайв', 'Could not publish the hive'],
    signIn: ['Войти через Google', 'Sign in with Google'],
  } as const;

  function msg(code: keyof typeof ERROR_TEXT): string {
    const pair = ERROR_TEXT[code];
    return tr(pair[0], pair[1]);
  }

  let shellEl: HTMLDivElement | undefined = $state();
  let name = $state('');
  let author = $state('');
  let note = $state('');
  let includeTarget = $state(false);
  let error = $state<string | null>(null);
  let fieldErrors = $state<{ name?: string; author?: string; note?: string }>({});
  let busy = $state(false);
  let authRequired = $state(false);
  let rateLimited = $state(false);
  let retryCountdown = $state(0);
  let signInBusy = $state(false);

  let publishSeq = 0;
  let publishTimer: ReturnType<typeof setTimeout> | undefined;
  let publishAbort: AbortController | undefined;
  let countdownTimer: ReturnType<typeof setInterval> | undefined;
  let opener: HTMLElement | null = null;

  const displayError = $derived(
    rateLimited
      ? retryCountdown > 0
        ? msg('rateWait') + retryCountdown + msg('secs')
        : msg('rate')
      : error,
  );

  function stopCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = undefined;
    retryCountdown = 0;
    rateLimited = false;
  }

  function startCountdown(ms: number) {
    stopCountdown();
    rateLimited = true;
    const end = Date.now() + ms;
    const tick = () => {
      const left = Math.ceil((end - Date.now()) / 1000);
      retryCountdown = Math.max(0, left);
      if (left <= 0) stopCountdown();
    };
    tick();
    if (retryCountdown > 0) countdownTimer = setInterval(tick, 500);
  }

  function cancelPublish() {
    publishSeq++;
    publishAbort?.abort();
    publishAbort = undefined;
    if (publishTimer) {
      clearTimeout(publishTimer);
      publishTimer = undefined;
    }
    busy = false;
  }

  function close() {
    cancelPublish();
    onClose();
  }

  $effect(() => {
    if (!open) return;
    opener = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    name = tr('Мой хайв на ' + size + ' слотов', 'My ' + size + '-slot hive');
    author = '';
    note = '';
    includeTarget = !!targetCells;
    error = null;
    fieldErrors = {};
    authRequired = false;
    stopCountdown();
    queueMicrotask(() => {
      shellEl?.querySelector<HTMLElement>('input')?.focus();
    });
    return () => {
      cancelPublish();
      stopCountdown();
      opener?.focus();
      opener = null;
    };
  });

  onDestroy(() => {
    cancelPublish();
    stopCountdown();
  });

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab' || !shellEl || typeof document === 'undefined') return;
    const focusables = [...shellEl.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )];
    if (!focusables.length) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey) {
      if (active === first || !shellEl.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (active === last || !shellEl.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }

  async function signIn() {
    if (!auth || signInBusy) return;
    signInBusy = true;
    try {
      await auth.signInWithGoogle();
    } catch (e) {
      error = (e as Error).message;
    } finally {
      signInBusy = false;
    }
  }

  function mapValidatorError(message: string): { field?: 'name' | 'author' | 'note'; text: string } {
    if (/^name must be 1\.\.80|^Hive name must be 1-80/.test(message))
      return { field: 'name', text: msg('name') };
    if (/^author must be at most 40/.test(message))
      return { field: 'author', text: msg('author') };
    if (/^note must be at most 1000/.test(message))
      return { field: 'note', text: msg('note') };
    if (/^Note must be at most 280/.test(message))
      return { field: 'note', text: msg('noteSupabase') };
    return { text: message };
  }

  function apiErrorText(err: unknown): { text: string; retryAfterMs?: number; auth: boolean } {
    const e = (err ?? {}) as {
      kind?: unknown;
      status?: unknown;
      retryAfterMs?: unknown;
    };
    const kind = typeof e.kind === 'string' ? e.kind : '';
    const status = typeof e.status === 'number' ? e.status : undefined;
    const retryAfterMs =
      typeof e.retryAfterMs === 'number' && e.retryAfterMs > 0
        ? e.retryAfterMs
        : undefined;
    if (kind === 'auth' || kind === 'auth-required' || status === 401 || status === 403)
      return { text: msg('auth'), auth: true };
    if (status === 429)
      return {
        text: retryAfterMs ? msg('rateWait') + Math.ceil(retryAfterMs / 1000) + msg('secs') : msg('rate'),
        retryAfterMs,
        auth: false,
      };
    if (kind === 'network') return { text: msg('network'), auth: false };
    return { text: msg('failed'), auth: false };
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    fieldErrors = {};
    error = null;
    authRequired = false;
    stopCountdown();

    let clean: PublishHiveInput;
    try {
      clean = validatePublishInput({
        name,
        ...(author.trim() ? { author: author.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        size,
        cells: hiveCells,
        ...(includeTarget && targetCells ? { targetCells } : {}),
      });
    } catch (err) {
      const mapped = mapValidatorError(err instanceof Error ? err.message : '');
      if (mapped.field) fieldErrors[mapped.field] = mapped.text;
      else error = mapped.text || msg('failed');
      return;
    }

    const seq = ++publishSeq;
    busy = true;
    const controller = new AbortController();
    publishAbort = controller;
    const timeout = new Promise<never>((_, reject) => {
      publishTimer = setTimeout(() => {
        controller.abort();
        reject(new NetworkError('Publish timed out', 'timeout'));
      }, PUBLISH_TIMEOUT_MS);
    });
    try {
      // Adapters currently ignore the signal; the timeout + seq guard bound the request.
      const api = getHiveApi() as HiveApi & {
        publish: (input: PublishHiveInput, opts?: { signal?: AbortSignal }) => Promise<PublicHive>;
      };
      const hive = await Promise.race([
        api.publish(clean, { signal: controller.signal }),
        timeout,
      ]);
      if (seq !== publishSeq) return;
      onPublished(hive);
    } catch (err) {
      if (seq !== publishSeq) return;
      const info = apiErrorText(err);
      error = info.text;
      authRequired = info.auth;
      if (info.retryAfterMs) startCountdown(info.retryAfterMs);
    } finally {
      if (seq === publishSeq) {
        busy = false;
        publishAbort = undefined;
        if (publishTimer) {
          clearTimeout(publishTimer);
          publishTimer = undefined;
        }
      }
    }
  }

  const btn =
    'inline-flex items-center justify-center gap-1.5 rounded-control border px-3.5 py-2 text-[13px] font-bold transition disabled:opacity-45 [@media(pointer:coarse)]:min-h-11';
  const btnPrimary = btn + ' border-gold bg-gold text-gold-ink hover:brightness-105';
  const btnGhost = btn + ' border-line-2 bg-panel-2 text-muted hover:border-gold hover:text-text';
  const field =
    'rounded-control border-line bg-panel-2/90 text-text focus:border-gold-deep w-full border px-3 py-2 text-[13px] font-semibold outline-none';
</script>

<svelte:window onkeydown={onKeyDown} />

{#if open}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="fixed inset-0 z-[1000] grid place-items-center bg-black/70 p-4 backdrop-blur-[2px]"
    role="presentation"
    onmousedown={(e) => {
      if (e.target === e.currentTarget) close();
    }}
  >
    <div
      bind:this={shellEl}
      class="panel-card animate-modal-in relative flex max-h-[calc(100dvh-36px)] w-[min(520px,100%)] flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <header class="border-line flex items-start justify-between gap-3 border-b p-4 pt-[18px]">
        <div>
          <div class="eyebrow">{tr('Поделиться хайвом', 'Share a hive')}</div>
          <h2 id={titleId} class="mt-1 text-[20px] leading-tight font-semibold text-text">
            {tr('Опубликовать хайв', 'Publish hive')}
          </h2>
        </div>
        <button
          type="button"
          class="grid size-11 rotate-3 place-items-center rounded-full border-2 border-line bg-gold text-gold-ink transition hover:-rotate-3"
          onclick={close}
          title={t('action.close')}
          aria-label={t('action.close')}
        >
          <svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </header>

      <form class="flex flex-col gap-3 overflow-y-auto p-4" onsubmit={submit}>
        <label class="flex flex-col gap-1 text-[12.5px] font-bold text-muted">
          {tr('Название *', 'Name *')}
          <input class={field} bind:value={name} maxlength={80} aria-invalid={!!fieldErrors.name} />
          {#if fieldErrors.name}
            <span class="text-danger-soft text-[11.5px] font-semibold" role="alert">{fieldErrors.name}</span>
          {/if}
        </label>
        <label class="flex flex-col gap-1 text-[12.5px] font-bold text-muted">
          {tr('Автор (необязательно)', 'Author (optional)')}
          <input class={field} bind:value={author} maxlength={40} placeholder={tr('Аноним', 'Anonymous')} aria-invalid={!!fieldErrors.author} />
          {#if fieldErrors.author}
            <span class="text-danger-soft text-[11.5px] font-semibold" role="alert">{fieldErrors.author}</span>
          {/if}
        </label>
        <label class="flex flex-col gap-1 text-[12.5px] font-bold text-muted">
          {tr('Заметка', 'Note')}
          <textarea class={field + ' min-h-[76px] resize-y'} bind:value={note} maxlength={280} rows={3} aria-invalid={!!fieldErrors.note}></textarea>
          {#if fieldErrors.note}
            <span class="text-danger-soft text-[11.5px] font-semibold" role="alert">{fieldErrors.note}</span>
          {/if}
        </label>
        {#if targetCells}
          <label class="flex items-center gap-2 text-[12.5px] font-bold text-muted">
            <input type="checkbox" bind:checked={includeTarget} />
            {tr('Включить целевой хайв', 'Include target hive')}
          </label>
        {/if}
        <div class="text-muted text-[12px]">
          {tr(
            'Пчёл в текущем хайве: ' + countBees(hiveCells, size) + ' · слотов: ' + size,
            'Bees in current hive: ' + countBees(hiveCells, size) + ' · slots: ' + size,
          )}
        </div>
        {#if displayError}
          <div class="rounded-control border-danger/60 bg-panel-2/80 text-danger-soft border px-3 py-2 text-[12.5px] font-semibold" role="alert">
            ! {displayError}
          </div>
        {/if}
        {#if authRequired && auth}
          <button type="button" class={btnGhost} onclick={signIn} disabled={signInBusy}>
            {msg('signIn')}
          </button>
        {/if}
        <footer class="border-line mt-1 flex flex-wrap justify-end gap-2 border-t pt-3">
          <button type="button" class={btnGhost} onclick={close}>
            {t('action.cancel')}
          </button>
          <button type="submit" class={btnPrimary} disabled={busy}>
            {busy
              ? tr('Публикация…', 'Publishing…')
              : tr('Опубликовать', 'Publish')}
          </button>
        </footer>
      </form>
    </div>
  </div>
{/if}
