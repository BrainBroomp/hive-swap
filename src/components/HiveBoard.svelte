<script lang="ts">
  import type { ActiveCombo } from '../lib/combos';
  import { COLS, cellCenter, colRow, rowsForSize } from '../lib/hive';
  import type { Cell } from '../lib/hive';
  import { t } from '../lib/i18n.svelte';
  import BoardCell from './BoardCell.svelte';
  import type { SwapHint } from '../lib/uiTypes';

  const BASE_CELL_W = 124;
  const BASE_CELL_H = 86;
  const BASE_DX = 93;
  const BASE_BOARD_W = 4 * BASE_DX + BASE_CELL_W;
  const BASE_STEP_Y = BASE_CELL_H;
  const GRID = {
    cx: BASE_CELL_W / 2,
    cy: BASE_CELL_H,
    cw: BASE_DX,
    ch: BASE_STEP_Y,
  };

  interface Props {
    cells: Cell[];
    size: number;
    combos: ActiveCombo[];
    emphasizeCombo?: string | null;
    interactive?: boolean;
    /** One-way input: selection is owned by App (single-selection invariant). */
    selected?: number | null;
    highlight?: number[];
    hint?: SwapHint | null;
    showNumbers?: boolean;
    maxScale?: number;
    /** Static preview: no ResizeObserver, buttons, numbers, titles or per-cell a11y. */
    preview?: boolean;
    onCellClick?: (idx: number, e: MouseEvent) => void;
    onCellContextMenu?: (idx: number, e: MouseEvent) => void;
    onCellDrop?: (idx: number, e: DragEvent) => void;
    onCellDragStart?: (idx: number, e: DragEvent) => void;
    onCellAction?: (idx: number, e: KeyboardEvent) => void;
    onClearCell?: (idx: number) => void;
    /** Single deduped focus notification (interactive boards only). */
    onCellFocus?: (idx: number) => void;
    ariaLabel?: string;
  }

  let {
    cells,
    size,
    combos,
    emphasizeCombo = null,
    interactive = false,
    selected = null,
    highlight,
    hint = null,
    showNumbers = true,
    maxScale = 1,
    preview = false,
    onCellClick,
    onCellContextMenu,
    onCellDrop,
    onCellDragStart,
    onCellAction,
    onClearCell,
    onCellFocus,
    ariaLabel,
  }: Props = $props();

  const uid = $props.id();
  const gradId = 'hint-grad-' + uid;

  const rows = $derived(rowsForSize(size));
  const baseH = $derived(rows * BASE_CELL_H + BASE_CELL_H / 2);

  let wrapEl: HTMLDivElement | undefined = $state();
  let fit = $state({ scale: 1, offsetX: 0 });
  const activeFit = $derived(preview ? { scale: Math.min(maxScale, 1), offsetX: 0 } : fit);
  let focusIdx = $state(0);
  const activeFocusIdx = $derived(Math.max(0, Math.min(focusIdx, size - 1)));
  let dragOver = $state<number | null>(null);
  let cellEls: (HTMLButtonElement | undefined)[] = [];

  $effect(() => {
    if (preview) return;
    const el = wrapEl;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      let s = Math.min(maxScale, w / BASE_BOARD_W);
      // Dark Studio fixed-height rails (xl): also fit the board height so
      // short viewports shrink cells instead of clipping or scrolling.
      const parent = el.parentElement;
      if (parent && getComputedStyle(parent).overflowY === 'hidden') {
        const ph = parent.clientHeight;
        if (ph > 0) s = Math.min(s, ph / baseH);
      }
      const offsetX = Math.max(0, (w - BASE_BOARD_W * s) / 2);
      if (fit.scale !== s || fit.offsetX !== offsetX) fit = { scale: s, offsetX };
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  });

  $effect(() => {
    if (selected != null && selected >= 0 && selected < size) focusIdx = selected;
  });

  $effect(() => {
    void size;
    dragOver = null;
  });

  const comboByCell = $derived.by(() => {
    const map = new Map<number, ActiveCombo>();
    // First placement wins a cell (combos are exclusive in game).
    for (const c of combos) for (const idx of c.cells) if (!map.has(idx)) map.set(idx, c);
    return map;
  });

  const hl = $derived(new Set(highlight ?? []));

  function cellTopLeft(idx: number, rowsCount: number): { x: number; y: number } {
    const c = cellCenter(idx, rowsCount, GRID);
    return { x: c.x - BASE_CELL_W / 2, y: c.y - BASE_CELL_H / 2 };
  }

  const arrow = $derived.by(() => {
    if (!hint || hint.showArrow === false || hint.a === hint.b) return null;
    const A = cellCenter(hint.a, rows, GRID);
    const B = cellCenter(hint.b, rows, GRID);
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

  function moveFocus(next: number, e: KeyboardEvent) {
    e.preventDefault();
    const clamped = Math.max(0, Math.min(size - 1, next));
    focusIdx = clamped;
    const el = cellEls[clamped];
    // onfocus is the single onCellFocus channel; no duplicate dispatch.
    if (el) el.focus();
    else onCellFocus?.(clamped);
  }

  function onGridKeydown(e: KeyboardEvent) {
    if (!interactive || preview) return;
    const { col, row } = colRow(activeFocusIdx);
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
        onCellAction?.(activeFocusIdx, e);
        break;
      }
      case 'Delete':
      case 'Backspace': {
        e.preventDefault();
        onClearCell?.(activeFocusIdx);
        break;
      }
    }
  }
</script>

<div
  bind:this={wrapEl}
  class="relative w-full overflow-hidden rounded-card px-0.5 pt-2 pb-1"
  style="height: {baseH * activeFit.scale}px"
>
  <div
    class="relative origin-top-left select-none"
    style="width: {BASE_BOARD_W}px; height: {baseH}px; transform: translateX({activeFit.offsetX}px) scale({activeFit.scale}); {interactive && !preview ? 'will-change: transform' : ''}"
    role={preview ? 'img' : 'grid'}
    tabindex="-1"
    aria-rowcount={preview ? undefined : rows}
    aria-colcount={preview ? undefined : COLS}
    aria-label={ariaLabel ?? t('hive.grid')}
    onkeydown={onGridKeydown}
    ondragend={() => { dragOver = null; }}
  >
    {#snippet boardCell(idx: number)}
      <BoardCell
        {idx}
        cell={cells[idx] ?? null}
        combo={comboByCell.get(idx)}
        isSelected={selected === idx}
        isHl={hl.has(idx)}
        hintRole={hint && hint.a === idx ? "a" : hint && hint.b === idx ? "b" : null}
        dimNonHint={!!hint &&
          !(hint && (hint.a === idx || hint.b === idx)) &&
          selected !== idx &&
          !hl.has(idx)}
        comboDim={emphasizeCombo != null &&
          comboByCell.get(idx)?.code !== emphasizeCombo}
        pos={cellTopLeft(idx, rows)}
        cellW={BASE_CELL_W}
        cellH={BASE_CELL_H}
        {preview}
        {interactive}
        {showNumbers}
        isFocusTabbable={interactive && activeFocusIdx === idx}
        isDragOver={dragOver === idx}
        bind:el={cellEls[idx]}
        {onCellClick}
        {onCellContextMenu}
        {onCellDragStart}
        onFocusCell={(i) => {
          focusIdx = i;
          onCellFocus?.(i);
        }}
        onDragOverCell={(i) => {
          if (dragOver !== i) dragOver = i;
        }}
        onDragLeaveCell={(i) => {
          if (dragOver === i) dragOver = null;
        }}
        onDropCell={(i, e) => {
          dragOver = null;
          onCellDrop?.(i, e);
        }}
      />
    {/snippet}

    {#if preview}
      {#each Array.from({ length: size }, (_, idx) => idx) as idx (idx)}
        {@render boardCell(idx)}
      {/each}
    {:else}
      {#each Array.from({ length: rows }, (_, r) => r) as r (r)}
        <div role="row" aria-rowindex={r + 1}>
          {#each Array.from({ length: Math.min(COLS, size - r * COLS) }, (_, c) => r * COLS + c) as idx (idx)}
            {@render boardCell(idx)}
          {/each}
        </div>
      {/each}
    {/if}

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
