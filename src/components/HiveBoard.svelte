<script lang="ts">
  import { BEE_BY_ID, MUTATION_BY_ID } from '../data/bees';
  import { BEE_ICON } from '../lib/beeAssets';
  import { MUTATION_COLORS, cellBackground } from '../lib/beeVisual';
  import type { ActiveCombo } from '../lib/combos';
  import { COLS, cellKey, colRow } from '../lib/hive';
  import type { Cell } from '../lib/hive';
  import { beeLabel, i18n, mutationName, slotPosition, t, tr, type Lang } from '../lib/i18n.svelte';
  import type { SwapHint } from '../lib/uiTypes';

  export const BASE_CELL_W = 124;
  export const BASE_CELL_H = 86;
  export const BASE_DX = 93;
  export const BASE_BOARD_W = 4 * BASE_DX + BASE_CELL_W;
  export const BASE_STEP_Y = BASE_CELL_H;

  interface Props {
    cells: Cell[];
    size: number;
    combos: ActiveCombo[];
    interactive?: boolean;
    selected?: number | null;
    highlight?: number[];
    hint?: SwapHint | null;
    showNumbers?: boolean;
    maxScale?: number;
    onCellClick?: (idx: number, e: MouseEvent) => void;
    onCellContextMenu?: (idx: number, e: MouseEvent) => void;
    onCellDrop?: (idx: number, e: DragEvent) => void;
    onCellDragStart?: (idx: number, e: DragEvent) => void;
    onCellAction?: (idx: number, e: KeyboardEvent) => void;
    onClearCell?: (idx: number) => void;
    onCellFocus?: (idx: number) => void;
    ariaLabel?: string;
    dimEmpty?: boolean;
  }

  let {
    cells,
    size,
    combos,
    interactive = false,
    selected = $bindable(null),
    highlight,
    hint = null,
    showNumbers = true,
    maxScale = 1,
    onCellClick,
    onCellContextMenu,
    onCellDrop,
    onCellDragStart,
    onCellAction,
    onClearCell,
    onCellFocus,
    ariaLabel,
    dimEmpty = false,
  }: Props = $props();

  let boardSeq = 0;
  const gradId = 'hint-grad-' + ++boardSeq;

  const rows = $derived(Math.round(size / COLS));
  const baseH = $derived(rows * BASE_CELL_H + BASE_CELL_H / 2);

  let wrapEl: HTMLDivElement | undefined = $state();
  let fit = $state({ scale: 1, offsetX: 0 });
  let focusIdx = $state(0);
  let dragOver = $state<number | null>(null);
  let cellEls: (HTMLButtonElement | undefined)[] = [];

  $effect(() => {
    const el = wrapEl;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const s = Math.min(maxScale, w / BASE_BOARD_W);
      fit = { scale: s, offsetX: Math.max(0, (w - BASE_BOARD_W * s) / 2) };
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  });

  $effect(() => {
    if (selected != null && selected >= 0 && selected < size) focusIdx = selected;
  });

  const comboByCell = $derived.by(() => {
    const map = new Map<number, ActiveCombo>();
    for (const c of combos) for (const idx of c.cells) map.set(idx, c);
    return map;
  });

  const hl = $derived(new Set(highlight ?? []));

  function centerOf(idx: number): { x: number; y: number } {
    const { col, row } = colRow(idx);
    return {
      x: col * BASE_DX + BASE_CELL_W / 2,
      y: BASE_CELL_H + (rows - 1 - row) * BASE_STEP_Y - (col % 2 === 1 ? BASE_CELL_H / 2 : 0),
    };
  }

  const arrow = $derived.by(() => {
    if (!hint || hint.showArrow === false || hint.a === hint.b) return null;
    const A = centerOf(hint.a);
    const B = centerOf(hint.b);
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.001) return null;
    const nx = -dy / d;
    const ny = dx / d;
    const bow = Math.min(52, Math.max(26, d * 0.24));
    const cx = (A.x + B.x) / 2 + nx * bow;
    const cy = (A.y + B.y) / 2 + ny * bow;
    const head = (P: { x: number; y: number }, C: { x: number; y: number }): string => {
      const ux = C.x - P.x;
      const uy = C.y - P.y;
      const len = Math.hypot(ux, uy) || 1;
      const u = { x: ux / len, y: uy / len };
      const perp = { x: -u.y, y: u.x };
      const tip = { x: P.x + u.x * 29, y: P.y + u.y * 29 };
      const base = { x: P.x + u.x * 46, y: P.y + u.y * 46 };
      const w = 9;
      return [
        `${tip.x.toFixed(1)},${tip.y.toFixed(1)}`,
        `${(base.x + perp.x * w).toFixed(1)},${(base.y + perp.y * w).toFixed(1)}`,
        `${(base.x - perp.x * w).toFixed(1)},${(base.y - perp.y * w).toFixed(1)}`,
      ].join(' ');
    };
    return {
      path: `M ${A.x.toFixed(1)} ${A.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${B.x.toFixed(1)} ${B.y.toFixed(1)}`,
      headA: head(A, { x: cx, y: cy }),
      headB: head(B, { x: cx, y: cy }),
      x1: A.x,
      y1: A.y,
      x2: B.x,
      y2: B.y,
    };
  });

  function cellState(idx: number) {
    const { col, row } = colRow(idx);
    const cell = cells[idx] ?? null;
    const combo = comboByCell.get(idx);
    const mut = cell?.mutation ? MUTATION_BY_ID[cell.mutation] : undefined;
    const isSelected = selected === idx;
    const isHl = hl.has(idx);
    const isEmpty = !cell;
    const hintRole = hint && hint.a === idx ? 'a' : hint && hint.b === idx ? 'b' : null;
    return {
      idx,
      pos: {
        x: col * BASE_DX,
        y: BASE_CELL_H / 2 + (rows - 1 - row) * BASE_STEP_Y - (col % 2 === 1 ? BASE_CELL_H / 2 : 0),
      },
      cell,
      combo,
      mut,
      isSelected,
      isHl,
      isEmpty,
      hintRole,
      dimNonHint: !!hint && !hintRole && !isSelected && !isHl && dragOver !== idx,
    };
  }

  function cellAria(idx: number, cell: Cell, combo: ActiveCombo | undefined, lang: Lang): string {
    const parts = [t('hive.slotLabel', { n: idx + 1 }), slotPosition(idx, lang)];
    if (cell) {
      parts.push(beeLabel(cell.bee, lang));
      if (cell.gifted) parts.push(t('hive.giftedBee'));
      if (cell.mutation) parts.push(`${t('label.mutation')}: ${mutationName(cell.mutation, lang)}`);
      if (combo) parts.push(tr(`комбо: ${combo.combo.name}`, `combo: ${combo.combo.name}`));
    } else {
      parts.push(t('label.empty'));
    }
    return parts.join(', ');
  }

  function cellTitle(idx: number, cell: Cell, _lang: Lang): string {
    if (!cell) return tr(`Слот ${idx + 1} — пусто`, `Slot ${idx + 1} — empty`);
    const bee = BEE_BY_ID[cell.bee];
    const mut = cell.mutation ? MUTATION_BY_ID[cell.mutation] : undefined;
    return tr(
      `Слот ${idx + 1} (${slotPosition(idx, 'ru')}): ${bee?.ru ?? cell.bee} (${cell.bee})${cell.gifted ? ' · подарочная' : ''}${mut ? ` · мутация: ${mut.ru}` : ''}`,
      `Slot ${idx + 1} (${slotPosition(idx, 'en')}): ${bee?.id ?? cell.bee} (${cell.bee})${cell.gifted ? ' · gifted' : ''}${mut ? ` · mutation: ${mut.en}` : ''}`,
    );
  }

  function moveFocus(next: number, e: KeyboardEvent) {
    e.preventDefault();
    const clamped = Math.max(0, Math.min(size - 1, next));
    focusIdx = clamped;
    selected = clamped;
    onCellFocus?.(clamped);
    cellEls[clamped]?.focus();
  }

  function onGridKeydown(e: KeyboardEvent) {
    if (!interactive) return;
    const { col, row } = colRow(focusIdx);
    switch (e.key) {
      case 'ArrowLeft':
        moveFocus(row * COLS + Math.max(0, col - 1), e);
        break;
      case 'ArrowRight':
        moveFocus(row * COLS + Math.min(COLS - 1, col + 1), e);
        break;
      case 'ArrowUp':
        moveFocus(Math.min(size - 1, Math.min(rows - 1, row + 1) * COLS + col), e);
        break;
      case 'ArrowDown':
        moveFocus(Math.max(0, row - 1) * COLS + col, e);
        break;
      case 'Home':
        moveFocus(row * COLS, e);
        break;
      case 'End':
        moveFocus(Math.min(size - 1, row * COLS + COLS - 1), e);
        break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        if (onCellAction) onCellAction(focusIdx, e);
        else onCellClick?.(focusIdx, e as unknown as MouseEvent);
        break;
      }
      case 'Delete':
      case 'Backspace': {
        e.preventDefault();
        if (onClearCell) onClearCell(focusIdx);
        else onCellContextMenu?.(focusIdx, e as unknown as MouseEvent);
        break;
      }
    }
  }
</script>

<div
  bind:this={wrapEl}
  class="relative w-full overflow-hidden rounded-card px-0.5 pt-3 pb-2"
  style="height: {baseH * fit.scale}px"
>
  <div
    class="relative origin-top-left select-none"
    style="width: {BASE_BOARD_W}px; height: {baseH}px; transform: translateX({fit.offsetX}px) scale({fit.scale}); will-change: transform"
    role="grid"
    tabindex="-1"
    aria-rowcount={rows}
    aria-colcount={COLS}
    aria-label={ariaLabel ?? t('hive.grid')}
    onkeydown={onGridKeydown}
  >
    {#each Array.from({ length: size }, (_, idx) => cellState(idx)) as s (s.idx)}
      <button
        bind:this={cellEls[s.idx]}
        type="button"
        role="gridcell"
        tabindex={interactive && focusIdx === s.idx ? 0 : -1}
        aria-disabled={!interactive || undefined}
        aria-label={cellAria(s.idx, s.cell, s.combo, i18n.lang)}
        title={cellTitle(s.idx, s.cell, i18n.lang)}
        data-idx={s.idx}
        data-key={cellKey(s.cell)}
        draggable={interactive && !s.isEmpty}
        class="hex-clip group absolute bg-paper-2 {interactive ? 'cursor-pointer hover:animate-sticker-wiggle' : 'cursor-default'} transition-[filter,opacity] duration-150
          {interactive ? 'hover:brightness-110' : ''}
          focus-visible:outline-none focus-visible:z-[9] focus-visible:[filter:drop-shadow(0_0_8px_var(--color-marker-pink))]
          {s.cell?.gifted ? 'shadow-hex-gifted' : ''}
          {s.hintRole ? 'animate-hint-pulse z-[11]' : ''}
          {s.isHl ? 'animate-hl-pulse z-[7]' : ''}
          {s.isSelected ? 'z-[6] [filter:drop-shadow(0_0_8px_var(--color-text))]' : ''}
          {dragOver === s.idx ? 'z-[8] brightness-[1.25] [filter:drop-shadow(0_0_8px_var(--color-gold))]' : ''}
          {dimEmpty && s.isEmpty ? 'opacity-70' : ''}"
        style:left="{s.pos.x}px"
        style:top="{s.pos.y}px"
        style:width="{BASE_CELL_W}px"
        style:height="{BASE_CELL_H}px"
        style:--hc={s.hintRole === 'b' ? 'var(--color-hint-b)' : 'var(--color-hint-a)'}
        style:rotate="{((s.idx * 37) % 5) - 2}deg"
        onclick={(e) => { if (interactive) onCellClick?.(s.idx, e); }}
        oncontextmenu={(e) => { if (interactive) onCellContextMenu?.(s.idx, e); }}
        onfocus={() => { focusIdx = s.idx; onCellFocus?.(s.idx); }}
        ondragstart={(e) => {
          if (!interactive || s.isEmpty) { e.preventDefault(); return; }
          onCellDragStart?.(s.idx, e);
        }}
        ondragover={(e) => {
          if (!interactive) return;
          e.preventDefault();
          if (dragOver !== s.idx) dragOver = s.idx;
        }}
        ondragleave={() => { if (dragOver === s.idx) dragOver = null; }}
        ondrop={(e) => {
          if (!interactive) return;
          e.preventDefault();
          dragOver = null;
          onCellDrop?.(s.idx, e);
        }}
      >
        <span
          aria-hidden="true"
          class="hex-clip absolute inset-[3px] {s.isEmpty
            ? '[background:linear-gradient(150deg,var(--color-frame-empty-a),var(--color-frame-empty-b)_48%,var(--color-frame-empty-c))]'
            : '[background:linear-gradient(150deg,var(--color-frame-a),var(--color-frame-b)_42%,var(--color-frame-c))]'}"
        ></span>
        <span
          class="hex-clip absolute flex items-center justify-center overflow-hidden transition-transform duration-150 group-hover:scale-[1.03]
            {s.combo && !s.hintRole && !s.isSelected && !s.isHl ? 'inset-[8.5px]' : 'inset-[7.5px]'}
            {s.hintRole
              ? '[box-shadow:inset_0_0_0_3.5px_var(--hc),inset_0_0_0_6.5px_var(--color-paper-2),inset_0_0_22px_var(--hc)]'
              : s.isSelected
                ? '[box-shadow:inset_0_0_0_2.5px_var(--color-paper-ink),inset_0_0_18px_color-mix(in_srgb,var(--color-paper-ink)_24%,transparent)]'
                : s.isHl
                  ? '[box-shadow:inset_0_0_0_2.5px_var(--color-paper-ink),inset_0_0_20px_color-mix(in_srgb,var(--color-paper-ink)_28%,transparent)]'
                  : s.combo
                    ? '[box-shadow:inset_0_0_0_1px_rgba(51,36,26,0.35),inset_0_0_16px_color-mix(in_srgb,var(--color-paper-ink)_14%,transparent)]'
                    : s.cell?.gifted
                      ? '[box-shadow:inset_0_0_0_2px_var(--color-gold),inset_0_0_16px_color-mix(in_srgb,var(--color-gold)_28%,transparent)]'
                      : ''}
            group-focus-visible:[box-shadow:inset_0_0_0_2.5px_var(--color-gold),inset_0_0_18px_color-mix(in_srgb,var(--color-gold)_30%,transparent)]
            {s.dimNonHint ? '[filter:saturate(.6)_brightness(.8)]' : ''}
            {s.isEmpty
              ? '[background:repeating-linear-gradient(135deg,#e9dfc2_0_6px,#ded0a8_6px_12px)]'
              : ''}"
          style:background={s.isEmpty ? undefined : cellBackground(s.cell!.bee)}
        >
          {#if showNumbers}
            <span
              class="pointer-events-none absolute left-[12%] top-[11%] z-[3] -rotate-2 rounded-[5px] border border-paper-ink/25 bg-paper-2/95 px-1 text-[11px] font-extrabold leading-[15px] tabular-nums text-paper-ink shadow-[0_1px_2px_rgba(43,29,18,0.35)]"
            >
              {s.idx + 1}
            </span>
          {/if}
          {#if s.cell}
            <img
              src={BEE_ICON[s.cell.bee]}
              alt=""
              draggable="false"
              class="pointer-events-none h-[76%] w-[70%] select-none object-contain"
            />
            {#if s.mut}
              <span
                class="pointer-events-none absolute bottom-[13%] left-[12%] z-[3] rounded-[4px] px-1 py-px text-[8.5px] font-extrabold leading-[1.15] tabular-nums text-ink"
                style:background={MUTATION_COLORS[s.mut.id] ?? 'var(--color-violet-soft)'}
                title={tr(`Мутация: ${mutationName(s.mut.id, i18n.lang)}`, `Mutation: ${mutationName(s.mut.id, i18n.lang)}`)}
              >{s.mut.short}</span>
            {/if}
          {:else if interactive}
            <svg
              class="pointer-events-none size-7 text-gold/35 group-hover:text-gold-pale"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          {/if}
          {#if s.hintRole}
            <span
              class="pointer-events-none absolute right-[8%] bottom-[10%] z-[4] grid size-[25px] -rotate-[8deg] place-items-center rounded-[58%_42%_55%_45%/48%_56%_44%_52%] border-2 border-paper-2 font-hand text-[18px] font-semibold leading-none text-white shadow-[0_1px_3px_rgba(43,29,18,0.4)] {s.hintRole === 'a' ? 'bg-hint-a' : 'bg-hint-b'}"
              title={s.hintRole === 'a'
                ? tr('Слот A — меняется местами с B', 'Slot A — swaps with B')
                : tr('Слот B — меняется местами с A', 'Slot B — swaps with A')}
            >{s.hintRole.toUpperCase()}</span>
          {/if}
        </span>
        {#if s.cell?.gifted}
          <svg
            class="pointer-events-none absolute right-[9%] top-[9%] z-[5] size-[23px] animate-star-sway text-gold drop-shadow-[0_1px_1px_rgba(43,29,18,0.45)]"
            viewBox="0 0 24 24"
            fill="currentColor"
            stroke="var(--color-paper-2)"
            stroke-width="1.8"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z" />
          </svg>
        {/if}
      </button>
    {/each}

    {#if arrow}
      <svg
        class="pointer-events-none absolute inset-0 z-[12] overflow-visible"
        width={BASE_BOARD_W}
        height={baseH}
        viewBox="0 0 {BASE_BOARD_W} {baseH}"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1={arrow.x1} y1={arrow.y1} x2={arrow.x2} y2={arrow.y2}>
            <stop offset="0" stop-color="var(--color-hint-a)" />
            <stop offset="1" stop-color="var(--color-hint-b)" />
          </linearGradient>
        </defs>
        <path d={arrow.path} fill="none" stroke="var(--color-bg)" stroke-width="10" stroke-linecap="round" opacity="0.85" />
        <path d={arrow.path} fill="none" stroke="url(#{gradId})" stroke-width="5" stroke-linecap="round" />
        <polygon points={arrow.headA} fill="url(#{gradId})" stroke="var(--color-bg)" stroke-width="2.5" stroke-linejoin="round" />
        <polygon points={arrow.headB} fill="url(#{gradId})" stroke="var(--color-bg)" stroke-width="2.5" stroke-linejoin="round" />
      </svg>
    {/if}
  </div>
</div>