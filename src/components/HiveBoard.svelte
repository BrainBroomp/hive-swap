<script lang="ts">
  import type { ActiveCombo } from '../lib/combos';
  import { COLS, cellCenter, rowsForSize } from '../lib/hive';
import { clampFocusIdx, nextFocusIdx } from '../lib/boardNav';
  import type { Cell } from '../lib/hive';
  import { t } from '../lib/i18n.svelte';
  import BoardCell from './BoardCell.svelte';
  import BoardHints from './BoardHints.svelte';
  import ComboOutlines from './ComboOutlines.svelte';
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
    /** Combo hover/focus emphasis channel (parent owns the state). */
    onComboHover?: (code: string | null) => void;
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
    showNumbers = false,
    maxScale = 1,
    preview = false,
    onCellClick,
    onCellContextMenu,
    onCellDrop,
    onCellDragStart,
    onCellAction,
    onClearCell,
    onCellFocus,
    onComboHover,
    ariaLabel,
  }: Props = $props();


  const rows = $derived(rowsForSize(size));
  const baseH = $derived(rows * BASE_CELL_H + BASE_CELL_H / 2);

  let wrapEl: HTMLDivElement | undefined = $state();
  let fit = $state({ scale: 1, offsetX: 0 });
  const activeFit = $derived(preview ? { scale: Math.min(maxScale, 1), offsetX: 0 } : fit);
  let focusIdx = $state(0);
  const activeFocusIdx = $derived(clampFocusIdx(focusIdx, size));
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

  // Stable per-combo identity index (board list order) for badges/legend.
  const comboIndexByCode = $derived(
    new Map(combos.map((c, i) => [c.code, i])),
  );

  // Territorial outlines: union perimeter of each combo's hex cells, plus one
  // badge cell per connected component (topmost-leftmost member).
  const comboTerritory = $derived.by(() => {
    const centers = Array.from({ length: size }, (_, idx) =>
      cellCenter(idx, rows, GRID),
    );
    // Flat-top hex vertices relative to the center (matches hex-clip in app.css).
    const vtx = [
      [-BASE_CELL_W / 4, -BASE_CELL_H / 2],
      [BASE_CELL_W / 4, -BASE_CELL_H / 2],
      [BASE_CELL_W / 2, 0],
      [BASE_CELL_W / 4, BASE_CELL_H / 2],
      [-BASE_CELL_W / 4, BASE_CELL_H / 2],
      [-BASE_CELL_W / 2, 0],
    ] as const;
    const neighborCache = new Map<number, number | null>();
    function neighborAcross(idx: number, edge: number): number | null {
      const key = idx * 6 + edge;
      const cached = neighborCache.get(key);
      if (cached !== undefined) return cached;
      const c = centers[idx];
      const a = vtx[edge];
      const b = vtx[(edge + 1) % 6];
      // Mirror the center across the edge midpoint: the exact neighbor center
      // in this tiling (off-board when no center lands there).
      const tx = c.x + a[0] + b[0];
      const ty = c.y + a[1] + b[1];
      let best: number | null = null;
      let bestD = Infinity;
      for (let j = 0; j < size; j++) {
        if (j === idx) continue;
        const d = Math.hypot(centers[j].x - tx, centers[j].y - ty);
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      }
      const result = bestD < 1 ? best : null;
      neighborCache.set(key, result);
      return result;
    }
    const outlines: {
      index: number;
      code: string;
      segments: [number, number, number, number][];
    }[] = [];
    const badgeCells = new Set<number>();
    combos.forEach((combo, index) => {
      const members = combo.cells.filter(
        (i) => comboByCell.get(i)?.code === combo.code,
      );
      const segments: [number, number, number, number][] = [];
      for (const idx of members) {
        const c = centers[idx];
        for (let k = 0; k < 6; k++) {
          const n = neighborAcross(idx, k);
          if (n != null && comboByCell.get(n)?.code === combo.code) continue;
          const a = vtx[k];
          const b = vtx[(k + 1) % 6];
          segments.push([c.x + a[0], c.y + a[1], c.x + b[0], c.y + b[1]]);
        }
      }
      outlines.push({ index, code: combo.code, segments });
      const seen = new Set<number>();
      for (const start of members) {
        if (seen.has(start)) continue;
        const stack = [start];
        seen.add(start);
        let rep = start;
        while (stack.length) {
          const cur = stack.pop()!;
          const cc = centers[cur];
          const rc = centers[rep];
          if (cc.y < rc.y || (cc.y === rc.y && cc.x < rc.x)) rep = cur;
          for (let k = 0; k < 6; k++) {
            const n = neighborAcross(cur, k);
            if (
              n != null &&
              comboByCell.get(n)?.code === combo.code &&
              !seen.has(n)
            ) {
              seen.add(n);
              stack.push(n);
            }
          }
        }
        badgeCells.add(rep);
      }
    });
    return { outlines, badgeCells };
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
    const clamped = clampFocusIdx(next, size);
    focusIdx = clamped;
    const el = cellEls[clamped];
    // onfocus is the single onCellFocus channel; no duplicate dispatch.
    if (el) el.focus();
    else onCellFocus?.(clamped);
  }

  function onGridKeydown(e: KeyboardEvent) {
    if (!interactive || preview) return;
    const next = nextFocusIdx(activeFocusIdx, e.key, size, rows);
    if (next != null) {
      moveFocus(next, e);
      return;
    }
    switch (e.key) {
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
        comboIndex={comboByCell.get(idx)
          ? comboIndexByCode.get(comboByCell.get(idx)!.code)
          : undefined}
        showComboBadge={comboTerritory.badgeCells.has(idx)}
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
        showNumbers={showNumbers || (highlight?.length ?? 0) > 0 || hint != null}
        isFocusTabbable={interactive && activeFocusIdx === idx}
        isDragOver={dragOver === idx}
        bind:el={cellEls[idx]}
        {onCellClick}
        {onCellContextMenu}
        {onCellDragStart}
        {onComboHover}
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

    <ComboOutlines
      outlines={comboTerritory.outlines.map((o) => ({
        index: o.index,
        segments: o.segments,
        state:
          emphasizeCombo == null
            ? 'normal'
            : emphasizeCombo === o.code
              ? 'emphasized'
              : 'dimmed',
      }))}
      boardW={BASE_BOARD_W}
      boardH={baseH}
      cellW={BASE_CELL_W}
    />
    <BoardHints {arrow} boardW={BASE_BOARD_W} boardH={baseH} />
  </div>
</div>
