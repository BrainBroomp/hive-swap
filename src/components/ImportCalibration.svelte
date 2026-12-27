<script lang="ts" module>
  let seq = 0;
</script>

<script lang="ts">
  import { COLS, cellCenter, hexPoints } from '../lib/hive';
  import { t, tr } from '../lib/i18n.svelte';
  import { clampGrid } from '../lib/recognize';
  import type { GridParams } from '../lib/recognize';

  interface Props {
    imgUrl: string;
    grid: GridParams;
    rows: number;
    busy: boolean;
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

  const btnBase =
    'inline-flex items-center justify-center gap-1.5 rounded-control border border-transparent px-4 py-[9px] text-[13.5px] font-extrabold leading-[1.2] whitespace-nowrap no-underline transition duration-[120ms] hover:not-disabled:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed disabled:grayscale-[0.3] [@media(pointer:coarse)]:min-h-11';
  const btnPrimary =
    btnBase + ' bg-gold text-gold-ink hover:not-disabled:brightness-105';
  const btnGhost =
    btnBase + ' border-line-2 bg-panel-2 text-text hover:not-disabled:border-line-strong hover:not-disabled:text-text-bright';
  const btnGhostSm = btnGhost + ' px-[11px] py-1.5 text-[12.5px] rounded-[10px]';
  const nudgeBtn =
    'grid size-11 place-items-center rounded-[10px] border border-line-2 bg-panel-2 text-text transition duration-[120ms] hover:not-disabled:border-line-strong hover:not-disabled:text-gold-soft disabled:opacity-45 disabled:cursor-not-allowed';
</script>

<div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_318px]">
  <div class="flex min-w-0 flex-col items-center gap-2">
    {#if imageOpen}
    <div class="relative inline-block max-w-full overflow-hidden rounded-[14px] border-2 border-line bg-bg leading-none">
      <img
        bind:this={imgEl}
        src={imgUrl}
        alt={t('import.screenshotAlt')}
        draggable="false"
        onload={syncNatural}
        class="block h-auto w-auto max-w-full max-h-[52vh] select-none pointer-events-none lg:max-h-[66vh] [@media(max-height:720px)]:max-h-[50vh]"
      />
      <svg
        bind:this={svgEl}
        aria-hidden="true"
        role="presentation"
        class="absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing"
        viewBox={`0 0 ${natural.w} ${natural.h}`}
        preserveAspectRatio="none"
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointercancel={onPointerUp}
      >
        {#each overlayCells as { idx, points, x, y } (idx)}
          <g>
            <polygon
              {points}
              fill="rgba(255, 216, 74, 0.10)"
              stroke="rgba(255,255,255,0.92)"
              stroke-width={2}
              vector-effect="non-scaling-stroke"
              stroke-linejoin="round"
            />
            <circle
              cx={x}
              cy={y}
              r={Math.max(2, grid.ch * 0.045)}
              fill="var(--color-gold)"
              stroke="var(--color-bg)"
              stroke-width={1}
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
          </g>
        {/each}
      </svg>
    </div>
    {/if}
    <div class="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-xs leading-[1.4] text-muted">
      <button type="button" class={btnGhostSm} onclick={() => (imageOpen = !imageOpen)} aria-expanded={imageOpen} disabled={busy}>{imageOpen ? tr('Скрыть скриншот', 'Hide screenshot') : tr('Показать скриншот', 'Show screenshot')}</button>
      {#if natural.w > 0}
        <span>{natural.w}×{natural.h} px</span>
      {/if}
      <span>
        {tr(
          'тяните сетку по картинке, точная настройка — ползунками и стрелками',
          'drag the grid on the image, fine-tune with the sliders and arrows',
        )}
      </span>
    </div>
  </div>

  <aside class="flex min-w-0 flex-col gap-3">
    <div class=" rounded-[13px] border border-gold/40 bg-panel-2 px-3 py-2.5 text-[12.5px] leading-[1.5] text-text">
      {tr('Двигайте ', 'Drag the ')}<b class="text-gold-soft">{tr('всю сетку', 'whole grid')}</b>{tr(
        ' по картинке: белые шестиугольники должны лечь ровно на золотые соты хайва. Номера — это номера слотов (1 — нижний левый).',
        ' by pulling the picture: the white hexagons should sit right on the golden hive cells. Numbers are slot numbers (1 — bottom-left).',
      )}
    </div>

    <ul class=" flex flex-col gap-1 rounded-[13px] border border-line-2 bg-panel-2 px-3 py-2 text-[12px] leading-[1.4] text-muted">
      <li><b class="text-gold-soft">✓</b> {tr('Войдите в просмотр хайва (Hive View)', 'Use Hive View')}</li>
      <li><b class="text-gold-soft">✓</b> {tr('Снимите все биквипы с пчёл', 'Take off all beequips')}</li>
      <li><b class="text-gold-soft">✓</b> {tr('Лучше всего — скриншот всего экрана', 'Full-screen screenshot is best')}</li>
    </ul>

    <button
      type="button"
      aria-pressed={aspectLocked}
      data-active={aspectLocked}
      onclick={() => (aspectLocked = !aspectLocked)}
      class="chip self-start [@media(pointer:coarse)]:min-h-11 data-[active=true]:border-gold-deep data-[active=true]:bg-gold/30 data-[active=true]:text-text"
    >
      <svg class="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
      {tr('Пропорции 1 : 1.0814', 'Aspect lock 1 : 1.0814')}
    </button>

    <label for={cwId} class="flex flex-col gap-[5px] text-[12.5px] text-muted">
      <span>{tr('Шаг колонок', 'Column step')} <b class="text-text">{grid.cw.toFixed(1)} px</b></span>
      <input
        id={cwId}
        type="range"
        min={cwRange.min}
        max={cwRange.max}
        step={cwRange.step}
        value={Math.min(cwRange.max, Math.max(cwRange.min, grid.cw))}
        disabled={busy}
        oninput={(e) => setSize('cw', Number(e.currentTarget.value))}
        class="accent-gold w-full min-h-11 md:min-h-0"
      />
    </label>

    <label for={chId} class="flex flex-col gap-[5px] text-[12.5px] text-muted">
      <span>{tr('Шаг рядов', 'Row step')} <b class="text-text">{grid.ch.toFixed(1)} px</b></span>
      <input
        id={chId}
        type="range"
        min={chRange.min}
        max={chRange.max}
        step={chRange.step}
        value={Math.min(chRange.max, Math.max(chRange.min, grid.ch))}
        disabled={busy}
        oninput={(e) => setSize('ch', Number(e.currentTarget.value))}
        class="accent-gold w-full min-h-11 md:min-h-0"
      />
    </label>

    <div class="flex flex-col gap-1.5">
      <div class="flex flex-wrap gap-1.5" role="group" aria-label={tr('Сдвинуть сетку', 'Nudge grid')}>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={tr('Сдвинуть сетку влево', 'Move grid left')}
          title={tr('Влево на 1 px (Shift — 10 px)', 'Left 1 px (Shift = 10 px)')}
          onclick={(e) => nudge(-1, 0, e)}
        >←</button>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={tr('Сдвинуть сетку вправо', 'Move grid right')}
          title={tr('Вправо на 1 px (Shift — 10 px)', 'Right 1 px (Shift = 10 px)')}
          onclick={(e) => nudge(1, 0, e)}
        >→</button>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={tr('Сдвинуть сетку вверх', 'Move grid up')}
          title={tr('Вверх на 1 px (Shift — 10 px)', 'Up 1 px (Shift = 10 px)')}
          onclick={(e) => nudge(0, -1, e)}
        >↑</button>
        <button
          type="button"
          class={nudgeBtn}
          disabled={busy}
          aria-label={tr('Сдвинуть сетку вниз', 'Move grid down')}
          title={tr('Вниз на 1 px (Shift — 10 px)', 'Down 1 px (Shift = 10 px)')}
          onclick={(e) => nudge(0, 1, e)}
        >↓</button>
      </div>
      <span class="text-[11.5px] text-muted">
        {tr('Точный сдвиг: 1 px · с Shift: 10 px', 'Fine nudge: 1 px · with Shift: 10 px')}
      </span>
    </div>

    <div class="flex flex-wrap gap-2">
      <button type="button" class={btnGhostSm} disabled={busy} onclick={onSnap}>{t('import.snap')}</button>
      <button type="button" class={btnGhostSm} disabled={busy} onclick={onAutoDetect}>{t('import.autoDetect')}</button>
      <button type="button" class={btnGhostSm} disabled={busy} onclick={onCenter}>{t('import.center')}</button>
    </div>

    <div class="text-[11.5px] leading-[1.45] text-muted">
      {tr(
        'Подсказка: если хайв на 25–45 слотов, закройте окно и выберите нужное число слотов вверху планировщика — сетка построится по нижним рядам.',
        'Tip: if the hive has 25–45 slots, close the window and pick the slot count at the top of the planner — the grid is built from the bottom rows.',
      )}
    </div>

    <div class="mt-auto flex flex-wrap justify-between gap-2 pt-1">
      <button type="button" class={btnGhost} disabled={busy} onclick={onClose}>{t('action.close')}</button>
      <button type="button" class={btnPrimary} disabled={busy} onclick={onRun}>
        {busy ? t('import.recognizing') : t('import.recognizeBees')}
      </button>
    </div>
  </aside>
</div>
