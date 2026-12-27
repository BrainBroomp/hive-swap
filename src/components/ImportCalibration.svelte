<script lang="ts" module>
  let seq = 0;
</script>

<script lang="ts">
  import { COLS, cellCenter, hexPoints } from '../lib/hive';
  import { importBtnGhost as btnGhost, importBtnPrimary as btnPrimary, importCalBtnGhostSm as btnGhostSm, importNudgeBtn as nudgeBtn } from '../lib/uiStyle';
  import { importScreenshotFrameCls, importScreenshotImgCls, importScreenshotOverlayCls } from '../lib/importUi';
  import { t } from '../lib/i18n.svelte';
  import { clampGrid } from '../lib/recognize';
  import type { GridParams } from '../lib/recognize';

  interface Props {
    imgUrl: string;
    grid: GridParams;
    rows: number;
    busy: boolean;
    /** 'auto' = machine-placed grid (seed/snap), 'manual' = user-adjusted. */
    gridState?: 'auto' | 'manual';
    onGridChange: (g: GridParams) => void;
    onSnap: () => void;
    onAutoDetect: () => void;
    onCenter: () => void;
    onRun: () => void;
    onClose: () => void;
  }

  let {
    imgUrl,
    grid,
    rows,
    busy,
    gridState = 'auto',
    onGridChange,
    onSnap,
    onAutoDetect,
    onCenter,
    onRun,
    onClose,
  }: Props = $props();

  /** Natural cw / ch ratio used by defaultGrid() and Hive View screenshots. */
  const ASPECT = 1.0814;
  const uid = ++seq;
  const cwId = `cal-cw-${uid}`;
  const chId = `cal-ch-${uid}`;

  let imgEl: HTMLImageElement | undefined = $state();
  let svgEl: SVGSVGElement | undefined = $state();
  let natural = $state({ w: 0, h: 0 });
  let aspectLocked = $state(true);
  let imageOpen = $state(true);
  let showBorders = $state(true);
  let showCenters = $state(true);
  let frameEl: HTMLDivElement | undefined = $state();

  interface DragState {
    pointerId: number;
    startX: number;
    startY: number;
    cx0: number;
    cy0: number;
    rectW: number;
    rectH: number;
  }
  let drag: DragState | null = null;

  function syncNatural() {
    if (!imgEl) return;
    const w = imgEl.naturalWidth;
    const h = imgEl.naturalHeight;
    if (w !== natural.w || h !== natural.h) natural = { w, h };
  }

  // Cached images can finish loading before bind:this assigns the element.
  $effect(() => {
    void imgUrl;
    syncNatural();
  });

  // Bounds match clampGrid() so extreme slider values never snap the thumb back.
  const cwRange = $derived({
    min: Math.max(8, natural.w * 0.02),
    max: Math.max(40, natural.w * 0.12),
    step: 0.5,
  });
  const chRange = $derived({
    min: Math.max(8, natural.h * 0.03),
    max: Math.max(40, natural.h * 0.2),
    step: 0.5,
  });

  const overlayCells = $derived.by(() => {
    const W = grid.cw / 0.75;
    const H = grid.ch;
    const out: { idx: number; points: string; x: number; y: number }[] = [];
    for (let idx = 0; idx < rows * COLS; idx++) {
      const { x, y } = cellCenter(idx, rows, grid);
      out.push({ idx, points: hexPoints(x, y, W, H), x, y });
    }
    return out;
  });

  // Coalesce pointermove / slider input to one grid update per animation frame.
  let pendingGrid: GridParams | null = null;
  let rafId = 0;
  function flushPending() {
    rafId = 0;
    const next = pendingGrid;
    pendingGrid = null;
    if (next) onGridChange(next);
  }
  function scheduleCommit(next: GridParams) {
    pendingGrid = next;
    if (!rafId) rafId = requestAnimationFrame(flushPending);
  }
  $effect(() => () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    pendingGrid = null;
  });

  function commit(next: GridParams) {
    scheduleCommit(natural.w > 0 && natural.h > 0 ? clampGrid(next, natural.w, natural.h) : next);
  }

  function setSize(axis: 'cw' | 'ch', raw: number) {
    const base = pendingGrid ?? grid;
    if (natural.w <= 0 || natural.h <= 0) {
      scheduleCommit({ ...base, [axis]: raw });
      return;
    }
    let next: GridParams;
    if (aspectLocked) {
      const ch = axis === 'ch' ? raw : raw / ASPECT;
      // Clamp the locked aspect ratio inside the slider / clampGrid bounds once.
      const lo = Math.max(chRange.min, cwRange.min / ASPECT);
      const hi = Math.min(chRange.max, cwRange.max / ASPECT);
      const lockedCh = Math.max(lo, Math.min(hi, ch));
      next = clampGrid({ ...base, ch: lockedCh, cw: lockedCh * ASPECT }, natural.w, natural.h);
    } else {
      next = clampGrid({ ...base, [axis]: raw }, natural.w, natural.h);
    }
    scheduleCommit(next);
  }

  function onPointerDown(e: PointerEvent) {
    if (busy || e.button !== 0 || !svgEl || natural.w <= 0 || natural.h <= 0) return;
    const rect = svgEl.getBoundingClientRect();
    svgEl.setPointerCapture(e.pointerId);
    frameEl?.focus();
    drag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      cx0: grid.cx,
      cy0: grid.cy,
      rectW: rect.width,
      rectH: rect.height,
    };
  }

  function onPointerMove(e: PointerEvent) {
    const d = drag;
    if (!d || d.pointerId !== e.pointerId || d.rectW <= 0 || d.rectH <= 0) return;
    const dx = ((e.clientX - d.startX) / d.rectW) * natural.w;
    const dy = ((e.clientY - d.startY) / d.rectH) * natural.h;
    commit({ ...grid, cx: d.cx0 + dx, cy: d.cy0 + dy });
  }

  function onPointerUp(e: PointerEvent) {
    if (drag?.pointerId === e.pointerId) {
      drag = null;
      // Flush the final drag position immediately instead of waiting a frame.
      if (rafId) {
        cancelAnimationFrame(rafId);
        flushPending();
      }
    }
  }

  function nudge(dx: number, dy: number, e: MouseEvent) {
    const step = e.shiftKey ? 10 : 1;
    commit({ ...grid, cx: grid.cx + dx * step, cy: grid.cy + dy * step });
  }

  /** Scale cells around their centers, preserving the current cw/ch ratio. */
  function resizeBy(deltaPx: number, e?: MouseEvent | KeyboardEvent) {
    if (grid.ch <= 0) return;
    const step = (e?.shiftKey ? 4 : 1) * deltaPx;
    const k = (grid.ch + step) / grid.ch;
    if (!(k > 0)) return;
    commit({ ...grid, cw: grid.cw * k, ch: grid.ch + step });
  }

  // Arrow keys nudge, +/- resize — only while the canvas frame is focused.
  function onCanvasKey(e: KeyboardEvent) {
    if (busy) return;
    const step = e.shiftKey ? 10 : 1;
    switch (e.key) {
      case 'ArrowLeft':
        commit({ ...grid, cx: grid.cx - step });
        break;
      case 'ArrowRight':
        commit({ ...grid, cx: grid.cx + step });
        break;
      case 'ArrowUp':
        commit({ ...grid, cy: grid.cy - step });
        break;
      case 'ArrowDown':
        commit({ ...grid, cy: grid.cy + step });
        break;
      case '+':
      case '=':
        resizeBy(1, e);
        break;
      case '-':
      case '_':
        resizeBy(-1, e);
        break;
      default:
        return;
    }
    e.preventDefault();
  }

</script>

<div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_318px]">
  <div class="flex min-w-0 flex-col items-center gap-2">
    {#if imageOpen}
    <!-- Canvas frame is the keyboard-nudge target (arrows/+/-); pointer drag stays on the svg. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      bind:this={frameEl}
      class={importScreenshotFrameCls('calibrate') +
        ' outline-none focus-visible:outline-2 focus-visible:outline-gold'}
      tabindex={busy ? -1 : 0}
      role="application"
      aria-label={t('importModal.nudgeGridAria')}
      onkeydown={onCanvasKey}
    >
      <img
        bind:this={imgEl}
        src={imgUrl}
        alt={t('import.screenshotAlt')}
        draggable="false"
        onload={syncNatural}
        class={importScreenshotImgCls('calibrate')}
      />
      <svg
        bind:this={svgEl}
        aria-hidden="true"
        role="presentation"
        class={importScreenshotOverlayCls('calibrate')}
        viewBox={`0 0 ${natural.w} ${natural.h}`}
        preserveAspectRatio="none"
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointercancel={onPointerUp}
      >
        {#each overlayCells as { idx, points, x, y } (idx)}
          <g>
            {#if showBorders}
              <polygon
                {points}
                fill="none"
                stroke="rgba(18,14,6,0.88)"
                stroke-width={5}
                vector-effect="non-scaling-stroke"
                stroke-linejoin="round"
              />
              <polygon
                {points}
                fill="rgba(255, 216, 74, 0.10)"
                stroke="rgba(255,255,255,0.95)"
                stroke-width={2}
                vector-effect="non-scaling-stroke"
                stroke-linejoin="round"
              />
            {/if}
            {#if showCenters}
            <circle
              cx={x}
              cy={y}
              r={Math.max(2, grid.ch * 0.045)}
              fill="var(--color-gold)"
              stroke="#120e06"
              stroke-width={2.5}
              vector-effect="non-scaling-stroke"
            />
            <text
              {x}
              y={y - grid.ch * 0.22}
              text-anchor="middle"
              font-size={Math.max(9, grid.ch * 0.2)}
              fill="var(--color-text-bright)"
              stroke="var(--color-bg)"
              stroke-width={Math.max(2, grid.ch * 0.045)}
              paint-order="stroke"
              font-weight={700}
              style="pointer-events: none; user-select: none"
            >
              {idx + 1}
            </text>
            {/if}
          </g>
        {/each}
      </svg>
    </div>
    {/if}
    <div class="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-xs leading-[1.4] text-muted">
      <button type="button" class={btnGhostSm} onclick={() => (imageOpen = !imageOpen)} aria-expanded={imageOpen} disabled={busy}>{imageOpen ? t('import.hideScreenshot') : t('import.showScreenshot')}</button>
      <button
        type="button"
        class="chip [@media(pointer:coarse)]:min-h-11 data-[active=true]:border-gold-deep data-[active=true]:bg-gold/30 data-[active=true]:text-text"
        data-active={showBorders}
        aria-pressed={showBorders}
        disabled={busy}
        onclick={() => (showBorders = !showBorders)}
      >{t('importModal.guidesBorders')}</button>
      <button
        type="button"
        class="chip [@media(pointer:coarse)]:min-h-11 data-[active=true]:border-gold-deep data-[active=true]:bg-gold/30 data-[active=true]:text-text"
        data-active={showCenters}
        aria-pressed={showCenters}
        disabled={busy}
        onclick={() => (showCenters = !showCenters)}
      >{t('importModal.guidesCenters')}</button>
      {#if natural.w > 0}
        <span>{natural.w}×{natural.h} px</span>
      {/if}
      <span>
        {t('importModal.calibrationDragHint')}
      </span>
    </div>
  </div>

  <aside class="flex min-w-0 flex-col gap-3">
    <div
      class="flex items-center gap-1.5 text-[11.5px] font-semibold {gridState === 'auto' ? 'text-gold-soft' : 'text-muted'}"
      aria-live="polite"
    >
      <span class="size-[7px] flex-none rounded-full {gridState === 'auto' ? 'bg-gold' : 'bg-faint'}"></span>
      {gridState === 'auto' ? t('importModal.gridAutoSeeded') : t('importModal.gridManual')}
    </div>
    <div class=" rounded-[13px] border border-gold/40 bg-panel-2 px-3 py-2.5 text-[12.5px] leading-[1.5] text-text">
      {t('importModal.calibrationLead')}<b class="text-gold-soft">{t('importModal.calibrationEmphasis')}</b>{t('importModal.calibrationTail')}
    </div>

    <ul class=" flex flex-col gap-1 rounded-[13px] border border-line-2 bg-panel-2 px-3 py-2 text-[12px] leading-[1.4] text-muted">
      <li><b class="text-gold-soft">✓</b> {t('importModal.calibrationStepHiveView')}</li>
      <li><b class="text-gold-soft">✓</b> {t('importModal.calibrationStepBeequips')}</li>
      <li><b class="text-gold-soft">✓</b> {t('importModal.calibrationStepFullScreen')}</li>
    </ul>

    <button
      type="button"
      aria-pressed={aspectLocked}
      data-active={aspectLocked}
      onclick={() => (aspectLocked = !aspectLocked)}
      class="chip self-start [@media(pointer:coarse)]:min-h-11 data-[active=true]:border-gold-deep data-[active=true]:bg-gold/30 data-[active=true]:text-text"
    >
      <svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
      {t('importModal.aspectLock')}
    </button>

    <label for={cwId} class="flex flex-col gap-[5px] text-[12.5px] text-muted">
      <span>{t('importModal.columnStep')} <b class="text-text">{grid.cw.toFixed(1)} px</b></span>
      <input
        id={cwId}
        type="range"
        min={cwRange.min}
        max={cwRange.max}
        step={cwRange.step}
        value={Math.min(cwRange.max, Math.max(cwRange.min, grid.cw))}
        disabled={busy}
        oninput={(e) => setSize('cw', Number(e.currentTarget.value))}
        class="accent-gold w-full min-h-11 md:[@media(pointer:fine)]:min-h-0"
      />
    </label>

    <label for={chId} class="flex flex-col gap-[5px] text-[12.5px] text-muted">
      <span>{t('importModal.rowStep')} <b class="text-text">{grid.ch.toFixed(1)} px</b></span>
      <input
        id={chId}
        type="range"
        min={chRange.min}
        max={chRange.max}
        step={chRange.step}
        value={Math.min(chRange.max, Math.max(chRange.min, grid.ch))}
        disabled={busy}
        oninput={(e) => setSize('ch', Number(e.currentTarget.value))}
        class="accent-gold w-full min-h-11 md:[@media(pointer:fine)]:min-h-0"
      />
    </label>

    <div class="flex flex-col gap-1.5">
      <div class="flex flex-wrap gap-1.5" role="group" aria-label={t('importModal.nudgeGridAria')}>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={t('importModal.nudgeLeftAria')}
          title={t('importModal.nudgeLeftTitle')}
          onclick={(e) => nudge(-1, 0, e)}
        >←</button>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={t('importModal.nudgeRightAria')}
          title={t('importModal.nudgeRightTitle')}
          onclick={(e) => nudge(1, 0, e)}
        >→</button>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={t('importModal.nudgeUpAria')}
          title={t('importModal.nudgeUpTitle')}
          onclick={(e) => nudge(0, -1, e)}
        >↑</button>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={t('importModal.nudgeDownAria')}
          title={t('importModal.nudgeDownTitle')}
          onclick={(e) => nudge(0, 1, e)}
        >↓</button>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={t('importModal.cellSmallerAria')}
          title={t('importModal.fineNudgeHint')}
          onclick={(e) => resizeBy(-1, e)}
        >−</button>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={t('importModal.cellBiggerAria')}
          title={t('importModal.fineNudgeHint')}
          onclick={(e) => resizeBy(1, e)}
        >+</button>
      </div>
      <span class="text-[11.5px] text-muted">
        {t('importModal.fineNudgeHint')}
      </span>
    </div>

    <div class="flex flex-wrap gap-2">
      <button type="button" class={btnGhostSm} disabled={busy} onclick={onSnap}>{t('import.snap')}</button>
      <button type="button" class={btnGhostSm} disabled={busy} onclick={onAutoDetect}>{t('import.autoDetect')}</button>
      <button type="button" class={btnGhostSm} disabled={busy} onclick={onCenter}>{t('import.center')}</button>
    </div>

    <div class="text-[11.5px] leading-[1.45] text-muted">
      {t('importModal.calibrationTip')}
    </div>

    <div class="mt-auto flex flex-wrap justify-between gap-2 pt-1">
      <button type="button" class={btnGhost} disabled={busy} onclick={onClose}>{t('action.close')}</button>
      <button type="button" class={btnPrimary} disabled={busy} onclick={onRun}>
        {busy ? t('import.recognizing') : t('import.recognizeBees')}
      </button>
    </div>
  </aside>
</div>
