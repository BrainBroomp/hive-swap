<script lang="ts">
  import { countBees } from '../lib/hive';
  import type { Cell } from '../lib/hive';
  import { tr } from '../lib/i18n.svelte';
  import { getHiveApi, type PublicHive } from '../lib/publicHives';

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
  let shellEl: HTMLDivElement | undefined = $state();
  let name = $state('');
  let author = $state('');
  let note = $state('');
  let includeTarget = $state(false);
  let error = $state<string | null>(null);
  let busy = $state(false);

  $effect(() => {
    if (!open) return;
    name = tr('Мой хайв на ' + size + ' слотов', 'My ' + size + '-slot hive');
    author = '';
    note = '';
    includeTarget = !!targetCells;
    error = null;
    const first = shellEl?.querySelector<HTMLElement>('input');
    first?.focus();
  });

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape' && !busy) {
      e.preventDefault();
      onClose();
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      error = tr('Введите название хайва', 'Enter a hive name');
      return;
    }
    if (trimmed.length > 80) {
      error = tr('Название длиннее 80 символов', 'Name is longer than 80 characters');
      return;
    }
    error = null;
    busy = true;
    try {
      const hive = await getHiveApi().publish({
        name: trimmed,
        ...(author.trim() ? { author: author.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        size,
        cells: hiveCells,
        ...(includeTarget && targetCells ? { targetCells } : {}),
      });
      onPublished(hive);
    } catch (err) {
      error = tr('Не удалось опубликовать хайв', 'Could not publish the hive') + ': ' + (err as Error).message;
    } finally {
      busy = false;
    }
  }

  const btn =
    'inline-flex items-center justify-center gap-1.5 rounded-control border px-3.5 py-2 text-[13px] font-bold transition disabled:opacity-45 [@media(pointer:coarse)]:min-h-11';
  const btnPrimary = btn + ' border-gold bg-gold text-gold-ink hover:brightness-105';
  const btnGhost = btn + ' border-paper-ink/35 bg-paper-2/80 text-paper-ink hover:border-paper-ink';
  const field =
    'rounded-control border-paper-ink/35 bg-paper-2/90 text-paper-ink focus:border-gold-deep w-full border px-3 py-2 text-[13px] font-semibold outline-none';
</script>

{#if open}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="fixed inset-0 z-[1000] grid place-items-center bg-black/70 p-4 backdrop-blur-[2px]"
    role="presentation"
    onmousedown={(e) => {
      if (!busy && e.target === e.currentTarget) onClose();
    }}
    onkeydown={onKeyDown}
  >
    <div
      bind:this={shellEl}
      class="paper-card animate-modal-in relative flex max-h-[calc(100dvh-36px)] w-[min(520px,100%)] flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <span aria-hidden="true" class="tape-strip tape-strip-blue absolute -top-2 left-8 z-[6] h-[24px] w-[110px] -rotate-[3deg]"></span>
      <header class="border-paper-ink/25 flex items-start justify-between gap-3 border-b p-4 pt-[18px]">
        <div>
          <div class="eyebrow">{tr('Поделиться хайвом', 'Share a hive')}</div>
          <h2 id={titleId} class="font-hand mt-1 -rotate-[0.5deg] text-[32px] leading-none text-paper-ink">
            {tr('Опубликовать хайв', 'Publish hive')}
          </h2>
        </div>
        <button
          type="button"
          class="grid size-11 rotate-3 place-items-center rounded-full border-2 border-paper-ink/50 bg-gold text-gold-ink shadow-[0_2px_0_rgba(51,36,26,0.35)] transition hover:-rotate-3"
          onclick={onClose}
          disabled={busy}
          title={tr('Закрыть', 'Close')}
          aria-label={tr('Закрыть', 'Close')}
        >
          <svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </header>

      <form class="flex flex-col gap-3 overflow-y-auto p-4" onsubmit={submit}>
        <label class="flex flex-col gap-1 text-[12.5px] font-bold text-paper-ink-soft">
          {tr('Название *', 'Name *')}
          <input class={field} bind:value={name} maxlength={100} required />
        </label>
        <label class="flex flex-col gap-1 text-[12.5px] font-bold text-paper-ink-soft">
          {tr('Автор (необязательно)', 'Author (optional)')}
          <input class={field} bind:value={author} placeholder={tr('Аноним', 'Anonymous')} />
        </label>
        <label class="flex flex-col gap-1 text-[12.5px] font-bold text-paper-ink-soft">
          {tr('Заметка', 'Note')}
          <textarea class={field + ' min-h-[76px] resize-y'} bind:value={note} rows={3}></textarea>
        </label>
        {#if targetCells}
          <label class="flex items-center gap-2 text-[12.5px] font-bold text-paper-ink-soft">
            <input type="checkbox" bind:checked={includeTarget} />
            {tr('Включить целевой хайв', 'Include target hive')}
          </label>
        {/if}
        <div class="text-paper-ink-soft text-[12px]">
          {tr(
            'Пчёл в текущем хайве: ' + countBees(hiveCells, size) + ' · слотов: ' + size,
            'Bees in current hive: ' + countBees(hiveCells, size) + ' · slots: ' + size,
          )}
        </div>
        {#if error}
          <div class="rounded-control border-marker-red/60 bg-paper-2/80 text-[#b3352f] border px-3 py-2 text-[12.5px] font-semibold" role="alert">
            ! {error}
          </div>
        {/if}
        <footer class="border-paper-ink/25 mt-1 flex flex-wrap justify-end gap-2 border-t pt-3">
          <button type="button" class={btnGhost} onclick={onClose} disabled={busy}>
            {tr('Отмена', 'Cancel')}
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
