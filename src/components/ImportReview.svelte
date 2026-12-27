<script lang="ts" module>
  import { cloneCell } from '../lib/hive';
  import { importReviewBtnGhostSm as btnGhostSm, importReviewBtnPrimary as btnPrimary, importReviewChipCls as chipCls, importReviewInputCls as inputCls } from '../lib/uiStyle';
  import { importScreenshotFrameCls, importScreenshotImgCls, importScreenshotOverlayCls } from '../lib/importUi';
  import BeeTile from './BeeTile.svelte';
  import type { Cell } from '../lib/hive';
  import type { CellRecognition } from '../lib/recognize';

  let seq = 0;

  /**
   * Pure accept-confident transform. Marks every non-manual 'ok' cell with a bee
   * as manually accepted while PRESERVING auto-detected gifted/mutation metadata
   * from the edited cell (QR-57 / F1). Exported for logic-level regression checks.
   */
  export function acceptConfidentCells(
    recs: readonly (CellRecognition | null)[],
    edited: readonly Cell[],
    manual: readonly boolean[],
    size: number,
  ): { edited: Cell[]; manual: boolean[]; targets: number[] } {
    const targets: number[] = [];
    for (let i = 0; i < size; i++) {
      const r = recs[i];
      if (!manual[i] && r?.status === 'ok' && r.bee) targets.push(i);
    }
    const nextEdited = edited.slice();
    const nextManual = manual.slice();
    for (const i of targets) {
      const bee = recs[i]?.bee;
      nextEdited[i] = cloneCell(edited[i]) ?? (bee ? { bee, gifted: false, mutation: null } : null);
      nextManual[i] = true;
    }
    return { edited: nextEdited, manual: nextManual, targets };
  }
</script>

<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { BEES, BEE_BY_ID, MUTATION_BY_ID, MUTATION_GROUPS, RARITY_ORDER } from '../data/bees';
  import type { Rarity } from '../data/bees';
  import { cellCenter, cloneCells, hexPoints, rowsForSize } from '../lib/hive';
  import { COLOR_MID, COLOR_OK, colorCheckBucket } from '../lib/recognize';
  import type { ColorCheck, GridParams } from '../lib/recognize';
  import {
    beeName,
    formatCount,
    formatPercent,
    mutationName,
    rarityLabel,
    searchHaystack,
    slotPosition,
  } from '../lib/i18n/index';
  import type { Lang, MessageKey, PluralForms } from '../lib/i18n/index';
  import { i18n, t } from '../lib/i18n.svelte';
  import { pushToast } from '../lib/toasts.svelte';

  interface Props {
    /** Hive slot the reviewed cells will be saved into on apply. */
    hiveId?: 'current' | 'target';
    img: HTMLImageElement;
    imgUrl: string;
    grid: GridParams;
    size: number;
    recs: (CellRecognition | null)[];
    initialEdited: (Cell | null)[];
    onApply: (cells: (Cell | null)[]) => void;
    onClose: () => void;
    onRerun: () => void;
    colorCheckFor: (idx: number, bee: string) => ColorCheck | null;
    cropPreviewFor: (idx: number) => string | null;
    onDirtyChange?: (dirty: boolean) => void;
  }

  let {
    hiveId = 'current',
    img,
    imgUrl,
    grid,
    size,
    recs,
    initialEdited,
    onApply,
    onClose,
    onRerun,
    colorCheckFor,
    cropPreviewFor,
    onDirtyChange,
  }: Props = $props();

  type SlotStatus = 'ok' | 'check' | 'none' | 'empty';
  type SimLevel = 'ok' | 'mid' | 'bad';
  interface Snapshot {
    edited: Cell[];
    manual: boolean[];
  }


  const CELL_FORMS: Record<Lang, PluralForms> = {
    en: { one: 'cell', other: 'cells' },
    ru: { one: 'ячейка', few: 'ячейки', many: 'ячеек', other: 'ячеек' },
  };

  const rarityFilterKey: Record<Rarity, MessageKey> = {
    Common: 'rarityFilter.common',
    Rare: 'rarityFilter.rare',
    Epic: 'rarityFilter.epic',
    Legendary: 'rarityFilter.legendary',
    Mythic: 'rarityFilter.mythic',
    Event: 'rarityFilter.event',
  };
  const rarityFilters = $derived([
    { value: 'all' as Rarity | 'all', label: t('label.all') },
    ...RARITY_ORDER.map((r) => ({ value: r as Rarity | 'all', label: t(rarityFilterKey[r]) })),
  ]);

  const rows = $derived(rowsForSize(size));
  const gateHintId = `import-review-gate-${++seq}`;

  let edited = $state<Cell[]>(untrack(() => cloneCells(initialEdited)));
  let manual = $state<boolean[]>(untrack(() => new Array<boolean>(size).fill(false)));
  let history = $state<Snapshot[]>([]);

  // 'empty' is a resolved state: never counted as uncertain and never auto-selected.
  function isResolved(i: number): boolean {
    return manual[i] || recs[i]?.status === 'ok' || recs[i]?.status === 'empty';
  }
  function firstProblem(): number | null {
    for (let i = 0; i < size; i++) {
      const st = recs[i]?.status;
      if (st !== 'ok' && st !== 'empty') return i;
    }
    return null;
  }

  let selectedIdx = $state<number | null>(firstProblem());
  let onlyProblems = $state(false);
  let orderMode = $state<'slot' | 'confidence'>('slot');
  let pendingApply = $state<{ bee: string; targets: number[] } | null>(null);
  let autoNext = $state(true);
  let paletteOpen = $state(true);
  let imageOpen = $state(true);
  let beeQuery = $state('');
  let beeRarity = $state<Rarity | 'all'>('all');
  let slotQuery = $state('');
  let slotFilter = $state<'all' | 'problems'>('all');
  let paletteSearchEl = $state<HTMLInputElement | null>(null);

  function slotStatus(i: number): SlotStatus {
    if (manual[i]) return edited[i] ? 'ok' : 'empty';
    const st = recs[i]?.status;
    if (st === 'ok') return edited[i] || recs[i]?.bee ? 'ok' : 'none';
    if (st === 'empty') return 'empty';
    if (st === 'check' && edited[i]) return 'check';
    return 'none';
  }

  const summary = $derived.by(() => {
    let ok = 0;
    let check = 0;
    let none = 0;
    let empty = 0;
    for (let i = 0; i < size; i++) {
      const st = slotStatus(i);
      if (st === 'ok') ok++;
      else if (st === 'check') check++;
      else if (st === 'empty') empty++;
      else none++;
    }
    return { ok, check, none, empty, problem: check + none, reviewed: ok + empty, total: size };
  });

  const firstCheckIdx = $derived.by(() => {
    for (const i of orderedProblems()) if (slotStatus(i) === 'check') return i;
    return null;
  });

  const dirty = $derived(manual.some(Boolean));
  $effect(() => {
    const value = dirty;
    untrack(() => onDirtyChange?.(value));
  });

  // Snapshots capture both cell values and manual flags so undo can restore
  // explicit clears as well as picks.
  function pushHistory() {
    history = [...history.slice(-49), { edited: edited.map(cloneCell), manual: manual.slice() }];
  }
  function undo() {
    const prev = history[history.length - 1];
    if (!prev) return;
    history = history.slice(0, -1);
    pendingApply = null;
    edited = prev.edited.map(cloneCell);
    manual = prev.manual.slice();
  }

  function setCell(idx: number, cell: Cell) {
    pushHistory();
    edited[idx] = cell;
    manual[idx] = true;
  }
  function pickForSelected(bee: string) {
    if (selectedIdx == null) return;
    const idx = selectedIdx;
    const mates = selGroup;
    const cur = edited[idx];
    setCell(idx, { bee, gifted: cur?.gifted ?? false, mutation: cur?.mutation ?? null });
    pendingApply = mates.length > 0 ? { bee, targets: mates } : null;
    if (autoNext) advanceToNextProblem(idx);
  }
  function applyPendingGroup() {
    if (!pendingApply) return;
    pushHistory();
    for (const tIdx of pendingApply.targets) {
      if (manual[tIdx]) continue;
      const cur = edited[tIdx];
      edited[tIdx] = {
        bee: pendingApply.bee,
        gifted: cur?.gifted ?? false,
        mutation: cur?.mutation ?? null,
      };
      manual[tIdx] = true;
    }
    pendingApply = null;
  }
  function updateSelected(fn: (c: Cell) => Cell) {
    if (selectedIdx == null) return;
    setCell(selectedIdx, fn(edited[selectedIdx]));
  }
  function clearSelected() {
    if (selectedIdx == null) return;
    setCell(selectedIdx, null);
  }
  function acceptConfident() {
    const result = acceptConfidentCells(recs, edited, manual, size);
    if (!result.targets.length) {
      pushToast(t('import.noConfidentToAccept'), 'info');
      return;
    }
    pushHistory();
    edited = result.edited;
    manual = result.manual;
  }
  function clearUncertain() {
    const targets: number[] = [];
    for (let i = 0; i < size; i++) {
      if (!isResolved(i) && edited[i]) targets.push(i);
    }
    if (!targets.length) {
      pushToast(t('import.noUncertainBeesToClear'), 'info');
      return;
    }
    pushHistory();
    for (const i of targets) {
      edited[i] = null;
      manual[i] = true;
    }
  }

  /** Unresolved cells in the active review order (slot or lowest-confidence-first). */
  function orderedProblems(): number[] {
    const probs: number[] = [];
    for (let i = 0; i < size; i++) if (!isResolved(i)) probs.push(i);
    if (orderMode === 'confidence') {
      probs.sort((a, b) => (recs[a]?.score ?? 0) - (recs[b]?.score ?? 0) || a - b);
    }
    return probs;
  }
  function advanceToNextProblem(from: number) {
    const list = orderedProblems();
    if (!list.length) {
      selectedIdx = null;
      return;
    }
    const at = list.indexOf(from);
    selectedIdx = list[(at + 1) % list.length];
  }
  function nextProblem() {
    const list = orderedProblems();
    if (!list.length) {
      pushToast(t('import.noUncertainLeft'), 'info');
      return;
    }
    const at = selectedIdx == null ? -1 : list.indexOf(selectedIdx);
    selectedIdx = list[(at + 1) % list.length];
  }
  function stepSlot(delta: number) {
    if (size <= 0) return;
    selectedIdx =
      selectedIdx == null ? (delta >= 0 ? 0 : size - 1) : (selectedIdx + delta + size) % size;
  }
  async function focusBeeSearch() {
    paletteOpen = true;
    await tick();
    paletteSearchEl?.scrollIntoView({ block: 'nearest' });
    paletteSearchEl?.focus();
    paletteSearchEl?.select();
  }
  function slotWord(): string {
    return hiveId === 'target' ? t('import.hiveTargetWord') : t('import.hiveCurrentWord');
  }
  function saveLabelText(): string {
    return hiveId === 'target'
      ? t('import.saveAsTargetAndExit')
      : t('import.saveAsCurrentAndExit');
  }
  function apply() {
    onApply(cloneCells(edited));
  }

  let reviewEl: HTMLDivElement | undefined = $state();

  let overlayEl: SVGSVGElement | undefined = $state();
  function onOverlayClick(e: MouseEvent) {
    const g = (e.target as Element | null)?.closest('[data-idx]');
    if (!g || !overlayEl?.contains(g)) return;
    const idx = Number(g.getAttribute('data-idx'));
    if (Number.isInteger(idx) && idx >= 0 && idx < size) selectedIdx = idx;
  }

  function hasSelection(): boolean {
    return selectedIdx != null;
  }
  function onKey(e: KeyboardEvent) {
    if (e.defaultPrevented) return;
    const el = e.target as HTMLElement | null;
    // Ignore shortcuts when focus is on a control outside the review pane
    // (e.g. modal header or an active confirmation banner), or while a banner is shown.
    const inReview = !!reviewEl && (el === reviewEl || reviewEl.contains(el));
    if (!inReview && el && el !== document.body && el !== document.documentElement) return;
    if (document.querySelector(`[role="group"][aria-label="${t('import.confirmation')}"]`)) return;
    const typing =
      !!el &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable);
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) {
      if (history.length) {
        e.preventDefault();
        undo();
      }
      return;
    }
    if (typing) return;
    if (
      !e.ctrlKey && !e.metaKey && !e.altKey && hasSelection() &&
      (e.key === '1' || e.key === '2' || e.key === '3')
    ) {
      const s = selRec?.top[Number(e.key) - 1];
      if (s) {
        e.preventDefault();
        pickForSelected(s.bee);
      }
      return;
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = el?.tagName;
      const onPickControl =
        tag === 'BUTTON' && (el?.hasAttribute('data-suggestion') || el?.hasAttribute('data-slot'));
      if (onPickControl || (tag !== 'BUTTON' && tag !== 'A' && tag !== 'SELECT')) {
        e.preventDefault();
        nextProblem();
      }
      return;
    }
    if (e.key === '/') {
      e.preventDefault();
      void focusBeeSearch();
    } else if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      stepSlot(-1);
    } else if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      stepSlot(1);
    }
  }

  const slotList = $derived.by(() => {
    const tokens = slotQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out: number[] = [];
    for (let i = 0; i < size; i++) {
      if (slotFilter === 'problems' && isResolved(i)) continue;
      if (tokens.length) {
        const cell = edited[i];
        const bee = cell ? BEE_BY_ID[cell.bee] : null;
        const mut = cell?.mutation ? MUTATION_BY_ID[cell.mutation] : null;
        const hay = [
          cell
            ? `${cell.bee} ${bee ? searchHaystack(bee, i18n.lang) : ''} bee пчела пчёлка слот slot`
            : 'пусто empty слот slot',
          cell?.gifted ? '★ gifted подарочная пчёлка' : '',
          mut ? `${mut.id} ${mut.ru} ${mut.en}` : '',
        ]
          .join(' ')
          .toLowerCase();
        const match = tokens.every((tok) => {
          if (/^\d+$/.test(tok)) {
            const n = parseInt(tok, 10);
            return n >= 1 && n <= size ? n === i + 1 : String(i + 1).includes(tok);
          }
          return hay.includes(tok);
        });
        if (!match) continue;
      }
      out.push(i);
    }
    if (orderMode === 'confidence') {
      const rank = (i: number) =>
        recs[i]?.status === 'empty' ? 2 : (recs[i]?.score ?? 0);
      out.sort((a, b) => rank(a) - rank(b) || a - b);
    }
    return out;
  });

  const paletteFiltered = $derived.by(() => {
    const tokens = beeQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return BEES.filter((b) => {
      if (beeRarity !== 'all' && b.rarity !== beeRarity) return false;
      if (!tokens.length) return true;
      const hay = `${b.id} ${searchHaystack(b, i18n.lang)} bee пчела пчёлка`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  });

  // Cache crop PNGs by (cellIdx, gridVersion) so rapid selection changes never
  // regenerate the canvas/data URL for an already-visited cell (QR-60 / F17).
  let cropCache = new Map<string, string | null>();
  let thumbCache = new Map<number, Uint8Array>();
  let gridVersion = 0;
  let lastGrid: GridParams | null = null;
  let lastImg: HTMLImageElement | null = null;
  function syncCacheVersion() {
    if (grid !== lastGrid || img !== lastImg) {
      gridVersion++;
      lastGrid = grid;
      lastImg = img;
      cropCache.clear();
      thumbCache.clear();
    }
  }
  function cachedCropPreview(idx: number): string | null {
    syncCacheVersion();
    const key = `${gridVersion}:${idx}`;
    if (cropCache.has(key)) return cropCache.get(key) ?? null;
    const preview = cropPreviewFor(idx);
    cropCache.set(key, preview);
    return preview;
  }

  // A rerun replaces recs/initialEdited/size with new arrays; reset all review
  // state so stale edits, history and crop previews never leak (QR-58 part).
  let lastRecs = untrack(() => recs);
  let lastInitialEdited = untrack(() => initialEdited);
  let lastSize = untrack(() => size);
  $effect(() => {
    if (recs === lastRecs && initialEdited === lastInitialEdited && size === lastSize) return;
    lastRecs = recs;
    lastInitialEdited = initialEdited;
    lastSize = size;
    untrack(() => {
      edited = cloneCells(initialEdited);
      manual = new Array<boolean>(size).fill(false);
      history = [];
      selectedIdx = firstProblem();
      pendingApply = null;
      cropCache.clear();
      thumbCache.clear();
      gridVersion++;
      lastGrid = grid;
      lastImg = img;
    });
  });

  const selRec = $derived(selectedIdx != null ? recs[selectedIdx] ?? null : null);
  const selCell = $derived(selectedIdx != null ? edited[selectedIdx] ?? null : null);
  const selPreview = $derived(selectedIdx == null ? null : cachedCropPreview(selectedIdx));

  // Duplicate propagation (component-side): same predicted bee + near-identical
  // 16x16 grayscale crop thumbs. The core result API exposes no cluster id
  // (its internal cosine tying is unexposed), so grouping is computed here
  // from img+grid — the same inputs cropPreviewFor uses.
  const GROUP_DIST = 32;
  function cellThumb(idx: number): Uint8Array | null {
    syncCacheVersion();
    const hit = thumbCache.get(idx);
    if (hit) return hit;
    try {
      const { x, y } = cellCenter(idx, rows, grid);
      const s = 0.8 * grid.ch;
      const c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, x - s / 2, y - s / 2, s, s, 0, 0, 16, 16);
      const data = ctx.getImageData(0, 0, 16, 16).data;
      const out = new Uint8Array(256);
      for (let p = 0; p < 256; p++) {
        out[p] = (data[p * 4] + data[p * 4 + 1] + data[p * 4 + 2]) / 3;
      }
      thumbCache.set(idx, out);
      return out;
    } catch {
      return null;
    }
  }
  const selGroup = $derived.by((): number[] => {
    if (selectedIdx == null) return [];
    const pred = selRec?.bee ?? selCell?.bee;
    if (!pred) return [];
    const base = cellThumb(selectedIdx);
    if (!base) return [];
    const out: number[] = [];
    for (let i = 0; i < size; i++) {
      if (i === selectedIdx || manual[i]) continue;
      if ((recs[i]?.bee ?? edited[i]?.bee) !== pred) continue;
      const th = cellThumb(i);
      if (!th) continue;
      let sum = 0;
      for (let p = 0; p < 256; p++) sum += Math.abs(th[p] - base[p]);
      if (sum / 256 < GROUP_DIST) out.push(i);
    }
    return out;
  });

  const giftedUncertain = $derived.by(() => {
    const p = selRec?.giftedProb;
    if (p == null || !selCell) return false;
    return (p >= 0.35 && p <= 0.65) || (p >= 0.5) !== selCell.gifted;
  });
  const mutationUncertain = $derived.by(() => {
    const r = selRec;
    if (!r || !selCell) return false;
    if (r.mutationHint && r.mutationHint.confidence >= 0.3 && selCell.mutation !== r.mutationHint.group) {
      return true;
    }
    const mp = r.mutationProb;
    if (mp == null) return false;
    return (mp >= 0.4 && !selCell.mutation) || (mp < 0.4 && !!selCell.mutation);
  });
  const stateUncertain = $derived(giftedUncertain || mutationUncertain);

  // Cap at 3 color checks per selected cell; the shell caches by (idx, bee).
  const colorChecks = $derived.by(() => {
    const map: Record<string, ColorCheck | null> = {};
    if (selectedIdx == null) return map;
    const bees: string[] = [];
    const add = (bee: string | null | undefined) => {
      if (bee && !bees.includes(bee) && bees.length < 3) bees.push(bee);
    };
    add(selCell?.bee);
    for (const s of selRec?.top ?? []) add(s.bee);
    for (const bee of bees) map[bee] = colorCheckFor(selectedIdx, bee);
    return map;
  });
  const selColor = $derived(selCell ? colorChecks[selCell.bee] ?? null : null);
  const colorVerdict = $derived.by(() => {
    if (!selColor) return null;
    const bucket = colorCheckBucket(selColor.beeSim, selColor.boxSim);
    if (bucket === 'match') return { cls: 'is-match', icon: '✓', text: t('import.colorMatch') };
    if (bucket === 'mid') {
      return {
        cls: 'is-mid',
        icon: '≈',
        text: t('import.colorPartlyMatches'),
      };
    }
    const beeBad = selColor.beeSim < COLOR_MID;
    const boxBad = selColor.boxSim < COLOR_MID;
    const text =
      beeBad && boxBad
        ? t('import.colorBeeAndBoxDiffer')
        : beeBad
          ? t('import.colorBeeDiffers')
          : t('import.colorBoxDiffers');
    return { cls: 'is-bad', icon: '!', text };
  });

  const filledCount = $derived(edited.slice(0, size).filter(Boolean).length);
  const overlayCells = $derived.by(() => {
    const W = grid.cw / 0.75;
    const H = grid.ch;
    const out: { idx: number; points: string; x: number; y: number }[] = [];
    for (let idx = 0; idx < size; idx++) {
      const { x, y } = cellCenter(idx, rows, grid);
      out.push({ idx, points: hexPoints(x, y, W, H), x, y });
    }
    return out;
  });

  function rgbCss(c: [number, number, number]): string {
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  }
  function simLevel(v: number): SimLevel {
    return v >= COLOR_OK ? 'ok' : v >= COLOR_MID ? 'mid' : 'bad';
  }
  function levelMark(l: SimLevel): string {
    return l === 'ok' ? '✓' : l === 'mid' ? '≈' : '✕';
  }
  function bucketClass(b: 'match' | 'mid' | 'bad'): string {
    return b === 'match' ? 'ok' : b === 'mid' ? 'mid' : 'bad';
  }
</script>

<svelte:window onkeydown={onKey} />

<div bind:this={reviewEl} class="flex flex-col gap-3">
  <div class="flex flex-wrap items-center justify-between gap-2.5">
    <div class="flex min-w-0 flex-wrap items-center gap-2.5">
      <div
        class="min-w-[150px] flex-1"
        role="progressbar"
        aria-label={t('import.reviewProgressAria')}
        aria-valuenow={summary.reviewed}
        aria-valuemin={0}
        aria-valuemax={size}
        aria-valuetext={t('import.reviewProgress', { reviewed: summary.reviewed, size })}
      >
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[12px] font-extrabold text-text tabular-nums">
            {t('import.reviewProgress', { reviewed: summary.reviewed, size })}
          </span>
          <span class="inline-flex items-center gap-1 rounded-full border border-green-700/40 bg-green-100 px-2 py-0.5 text-[11px] font-extrabold text-green-900 tabular-nums">✓ {t('import.confident')} {summary.ok}</span>
          <span class="inline-flex items-center gap-1 rounded-full border border-amber-700/40 bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-900 tabular-nums">? {t('import.check')} {summary.check}</span>
          <span class="inline-flex items-center gap-1 rounded-full border border-danger/50 bg-panel-2 px-2 py-0.5 text-[11px] font-extrabold text-danger-soft tabular-nums">✕ {t('label.notRecognized')} {summary.none}</span>
          <span class="inline-flex items-center gap-1 rounded-full border border-line bg-panel-2/80 px-2 py-0.5 text-[11px] font-extrabold text-muted tabular-nums">— {t('label.empty')} {summary.empty}</span>
        </div>
        <div class="mt-1.5 h-[5px] w-full overflow-hidden rounded-full bg-text/15">
          <div class="h-full bg-gold transition-[width] duration-[120ms]" style="width:{size ? (summary.reviewed / size) * 100 : 0}%"></div>
        </div>
      </div>
      <label class="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted [@media(pointer:coarse)]:min-h-11">
        <input type="checkbox" class="size-5 flex-none accent-gold [@media(pointer:coarse)]:size-6" bind:checked={onlyProblems} />
        {t('import.highlightOnlyUncertain')}
      </label>
    </div>
    <div class="flex flex-wrap items-center gap-1.5">
      <button type="button" class={btnGhostSm} onclick={acceptConfident} title={t('import.acceptAllConfidentTitle')}>
        ✓ {t('import.acceptAllConfident')}
      </button>
      <button type="button" class={btnGhostSm} onclick={clearUncertain} title={t('import.clearUncertainTitle')}>
        ✕ {t('import.clearUncertain')}
      </button>
      <button type="button" class={btnGhostSm} onclick={undo} disabled={history.length === 0} title="Ctrl+Z">
        ↶ {t('hive.undo')}
      </button>
      <button type="button" class={btnGhostSm} onclick={onRerun}>
        ↻ {t('import.rerunRecognition')}
      </button>
    </div>
  </div>

  <div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_384px]">
    <div class="flex min-w-0 flex-col gap-2.5">
      <div class="flex items-center justify-between gap-2">
        <span class="eyebrow">{t('import.screenshotAlt')}</span>
        <button type="button" class={btnGhostSm} onclick={() => (imageOpen = !imageOpen)} aria-expanded={imageOpen}>
          {imageOpen ? t('import.hideScreenshot') : t('import.showScreenshot')}
        </button>
      </div>

      {#if imageOpen}
        <div class={importScreenshotFrameCls('review')}>
          <img
            src={imgUrl}
            alt={t('import.screenshotAlt')}
            draggable="false"
            class={importScreenshotImgCls('review')}
          />
          <svg
            bind:this={overlayEl}
            class={importScreenshotOverlayCls('review')}
            viewBox={`0 0 ${img.naturalWidth} ${img.naturalHeight}`}
            preserveAspectRatio="none"
            aria-hidden="true"
            role="presentation"
            onclick={onOverlayClick}
          >
            {#each overlayCells as c (c.idx)}
              {const st = $derived(slotStatus(c.idx))}
              {const selected = $derived(selectedIdx === c.idx)}
              {const dimmed = $derived(onlyProblems && st !== 'check' && st !== 'none' && !selected)}
              {const tone = $derived(
                st === 'ok'
                  ? 'var(--color-green)'
                  : st === 'check'
                    ? 'var(--color-hazard)'
                    : st === 'empty'
                      ? 'var(--color-muted)'
                      : 'var(--color-danger)',
              )}
              <g class="cursor-pointer" data-idx={c.idx}>
                <polygon
                  points={c.points}
                  fill={selected ? 'var(--color-text-bright)' : dimmed ? 'var(--color-bg)' : tone}
                  fill-opacity={selected ? 0.18 : dimmed ? 0.55 : st === 'ok' ? 0.1 : 0.22}
                  stroke={selected ? 'var(--color-text-bright)' : tone}
                  stroke-width={selected ? 4 : 2}
                  vector-effect="non-scaling-stroke"
                  stroke-linejoin="round"
                  opacity={dimmed ? 0.55 : 1}
                />
                <text
                  x={c.x}
                  y={c.y + grid.ch * 0.02}
                  text-anchor="middle"
                  dominant-baseline="central"
                  font-size={Math.max(10, grid.ch * 0.28)}
                  fill="var(--color-text-bright)"
                  stroke="var(--color-bg)"
                  stroke-width={Math.max(2, grid.ch * 0.055)}
                  paint-order="stroke"
                  font-weight="800"
                  class="pointer-events-none select-none tabular-nums"
                >{c.idx + 1}</text>
              </g>
            {/each}
          </svg>
        </div>
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
          <span class="inline-flex items-center gap-1.5"><i class="size-[10px] rounded-[2px] border border-green bg-green/20"></i>{t('import.confident')}</span>
          <span class="inline-flex items-center gap-1.5"><i class="size-[10px] rounded-[2px] border border-hazard bg-hazard/20"></i>{t('import.check')}</span>
          <span class="inline-flex items-center gap-1.5"><i class="size-[10px] rounded-[2px] border border-danger bg-danger/20"></i>{t('label.notRecognized')}</span>
          <span class="inline-flex items-center gap-1.5"><i class="size-[10px] rounded-[2px] border border-line-2 bg-panel-2"></i>{t('label.empty')}</span>
        </div>
      {/if}

      <div
        class="flex w-full flex-col gap-[7px] rounded-card border border-line-2 bg-panel p-2.5"
        role="group"
        aria-label={t('import.slotListAndSearch')}
      >
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="grid size-11 place-items-center rounded-control border border-line-2 bg-panel-2 text-text hover:border-gold/45 lg:size-7 lg:rounded-[8px]"
            onclick={() => stepSlot(-1)}
            title={t('import.prevSlotTitle')}
            aria-label={t('import.prevSlot')}
          >‹</button>
          <span class="min-w-[118px] flex-1 text-center text-xs font-extrabold text-gold-soft tabular-nums" aria-live="polite">
            {selectedIdx == null
              ? t('import.noSlotSelectedTotal', { size })
              : t('import.slotOfTotal', { slot: selectedIdx + 1, size })}
          </span>
          <button
            type="button"
            class="grid size-11 place-items-center rounded-control border border-line-2 bg-panel-2 text-text hover:border-gold/45 lg:size-7 lg:rounded-[8px]"
            onclick={() => stepSlot(1)}
            title={t('import.nextSlotTitle')}
            aria-label={t('import.nextSlot')}
          >›</button>
          <label class="w-full lg:w-auto lg:min-w-[130px] lg:flex-1">
            <span class="sr-only">{t('import.searchSlots')}</span>
            <input
              class={inputCls + ' w-full'}
              type="search"
              bind:value={slotQuery}
              onkeydown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (slotList.length > 0) selectedIdx = slotList[0];
                } else if (e.key === 'Escape') {
                  if (slotQuery) {
                    e.stopPropagation();
                    slotQuery = '';
                  } else {
                    e.currentTarget.blur();
                  }
                }
              }}
              placeholder={t('import.slotSearchPlaceholder')}
              aria-label={t('import.slotSearchAria')}
            />
          </label>
          <div class="flex flex-wrap items-center gap-1" role="group" aria-label={t('import.slotFilter')}>
            <button type="button" class={chipCls} data-active={slotFilter === 'all'} onclick={() => (slotFilter = 'all')}>
              {t('label.all')} <span class="tabular-nums opacity-80">{size}</span>
            </button>
            <button type="button" class={chipCls} data-active={slotFilter === 'problems'} onclick={() => (slotFilter = 'problems')}>
              {t('label.uncertain')} <span class="tabular-nums opacity-80">{summary.problem}</span>
            </button>
          </div>
          <div class="flex flex-wrap items-center gap-1" role="group" aria-label={t('import.orderAria')}>
            <button type="button" class={chipCls} data-active={orderMode === 'slot'} onclick={() => (orderMode = 'slot')}>
              {t('import.orderSlot')}
            </button>
            <button type="button" class={chipCls} data-active={orderMode === 'confidence'} onclick={() => (orderMode = 'confidence')}>
              {t('import.orderConfidence')}
            </button>
          </div>
        </div>
        <div class="flex max-h-[104px] flex-wrap gap-1 overflow-y-auto pr-0.5">
          {#if slotList.length === 0}
            <div class="flex items-center gap-2 text-xs text-muted">
              {t('import.noSlotMatches')}
              <button
                type="button"
                class="text-gold-pale underline underline-offset-2"
                onclick={() => {
                  slotQuery = '';
                  slotFilter = 'all';
                }}
              >{t('action.reset')}</button>
            </div>
          {:else}
            {#each slotList as i (i)}
              {const st = $derived(slotStatus(i))}
              {const cell = $derived(edited[i])}
              {const sel = $derived(selectedIdx === i)}
              {const name = $derived(cell ? beeName(cell.bee, i18n.lang) : t('label.empty'))}
              {const statusText = $derived(
                st === 'ok'
                  ? manual[i]
                    ? t('import.chosenManually')
                    : t('import.confident')
                  : st === 'check'
                    ? t('import.check')
                    : st === 'empty'
                      ? t('label.empty')
                      : t('label.notRecognized'),
              )}
              <button
                type="button"
                class="inline-flex min-h-11 items-center gap-[3px] rounded-[9px] border px-1.5 py-0.5 text-[11px] font-extrabold leading-none tabular-nums transition-colors lg:min-h-0 lg:px-1 {sel
                  ? 'border-text-bright bg-panel-3 text-text-bright'
                  : st === 'check'
                    ? 'border-hazard/55 bg-hazard/10 text-hazard-soft'
                    : st === 'none'
                      ? 'border-danger/55 bg-danger/10 text-danger-soft'
                      : st === 'empty'
                        ? 'border-line-2 bg-panel-2 text-muted'
                        : 'border-line-2 bg-panel-2 text-text hover:border-gold/40'}"
                data-slot={i + 1}
                onclick={() => (selectedIdx = i)}
                title={t('import.slotTooltip', {
                  slot: i + 1,
                  position: slotPosition(i, i18n.lang),
                  name,
                  gifted: cell?.gifted ? ' ★' : '',
                  status: statusText,
                })}
              >
                <span class="min-w-[15px] text-right text-text-bright">{i + 1}</span>
                {#if cell}
                  <BeeTile bee={cell.bee} gifted={cell.gifted} imgClass="bee-tile size-[18px] rounded-[5px] p-px object-contain" />
                {:else}
                  <span class="grid size-[18px] place-items-center text-[10px] text-muted" aria-hidden="true">—</span>
                {/if}
                <span class="w-[11px] text-center text-[10px]" aria-hidden="true">{st === 'ok' ? '✓' : st === 'check' ? '?' : st === 'empty' ? '—' : '✕'}</span>
                {#if st === 'check' && recs[i]}
                  <span class="text-[10px] font-bold tabular-nums opacity-80">{formatPercent(i18n.lang, recs[i].score)}</span>
                {/if}
              </button>
            {/each}
          {/if}
        </div>
      </div>
    </div>

    <aside class="flex min-w-0 flex-col gap-2.5 rounded-card border border-line-2 bg-panel p-3 lg:max-h-[68vh] lg:overflow-y-auto lg:[@media(max-height:720px)]:max-h-[54vh]">
      {#if selectedIdx == null}
        <div class="flex flex-col items-start gap-2 py-3">
          <div class="grid size-9 place-items-center rounded-control border border-green/40 bg-green/10 text-green-soft">✓</div>
          <h3 class="text-[15px] font-semibold text-text">{t('import.allCellsChecked')}</h3>
          <p class="text-[12.5px] leading-[1.5] text-muted">
            {t('import.allCheckedHint', { saveLabel: saveLabelText() })}
          </p>
          <button type="button" class={btnGhostSm} onclick={nextProblem}>
            {t('import.findUncertainCell')}
          </button>
        </div>
      {:else}
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="font-mono text-[15px] font-semibold text-text-bright tabular-nums">
              {t('import.slotNumber', { slot: selectedIdx + 1 })}
              <span class="font-body text-[11.5px] font-semibold text-muted"> · {slotPosition(selectedIdx, i18n.lang)}</span>
            </div>
            <div class="mt-1 flex flex-wrap items-center gap-1.5">
              {#if manual[selectedIdx]}
                <span class="inline-flex items-center rounded-full border border-gold/45 bg-gold/10 px-2 py-0.5 text-[11px] font-extrabold text-gold-soft">
                  {edited[selectedIdx] ? t('import.chosenManually') : t('import.clearedManually')}
                </span>
              {:else if selRec?.status === 'ok'}
                <span class="inline-flex items-center rounded-full border border-green/40 bg-green/10 px-2 py-0.5 text-[11px] font-extrabold text-green-soft tabular-nums">
                  {t('import.confidentMatch')} · {formatPercent(i18n.lang, selRec.score)}
                </span>
              {:else if selRec?.status === 'empty'}
                <span class="inline-flex items-center rounded-full border border-line-2 bg-panel-2 px-2 py-0.5 text-[11px] font-extrabold text-muted">— {t('label.empty')}</span>
              {:else if selRec?.status === 'check' && selRec.bee}
                <span class="inline-flex items-center rounded-full border border-hazard/45 bg-hazard/10 px-2 py-0.5 text-[11px] font-extrabold text-hazard-soft tabular-nums">
                  {t('import.uncertainGuess')} · {formatPercent(i18n.lang, selRec.score)}
                </span>
              {:else}
                <span class="inline-flex items-center rounded-full border border-danger/45 bg-danger/10 px-2 py-0.5 text-[11px] font-extrabold text-danger-soft">✕ {t('label.notRecognized')}</span>
              {/if}
            </div>
          </div>
          <button
            type="button"
            class={btnGhostSm}
            onclick={nextProblem}
            title={t('import.jumpToNextUncertainTitle')}
          >{t('import.uncertainArrow')}</button>
        </div>

        <div class="grid grid-cols-1 gap-2 xs:grid-cols-2">
          <div class="min-w-0 rounded-control border border-line-2 bg-bg p-[7px] text-center">
            <div class="mb-[5px] text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow">{t('import.inScreenshot')}</div>
            {#if selPreview}
              <img src={selPreview} alt={t('import.screenshotCrop')} class="mx-auto size-[112px] max-w-full rounded-[9px] object-cover" />
            {/if}
          </div>
          <div class="min-w-0 rounded-control border border-line-2 bg-bg p-[7px] text-center">
            <div class="mb-[5px] text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow">{t('import.inHive')}</div>
            <div class="flex min-h-[112px] items-center justify-center gap-2 text-left">
              {#if selCell}
                <BeeTile bee={selCell.bee} gifted={selCell.gifted} mutation={selCell.mutation} imgClass="bee-tile size-[54px] flex-none rounded-[11px] p-1 object-contain" />
                <div class="min-w-0">
                  <div class="truncate text-[13.5px] font-extrabold leading-[1.25]">{beeName(selCell.bee, i18n.lang)}</div>
                  <div class="text-[11px] text-muted tabular-nums">{selCell.bee}</div>
                </div>
              {:else}
                <span class="text-xs text-muted">— {t('label.empty')}</span>
              {/if}
            </div>
          </div>
        </div>

        {#if selRec && (selRec.giftedProb != null || selRec.mutationProb != null || selRec.mutationHint)}
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control border px-2.5 py-1.5 text-[11.5px] font-semibold text-muted tabular-nums {stateUncertain ? 'border-hazard/55 bg-hazard/[0.08]' : 'border-line-2 bg-bg'}">
            {#if selRec.giftedProb != null}
              <span>★ {t('import.giftedChance')} {formatPercent(i18n.lang, selRec.giftedProb)}</span>
            {/if}
            {#if selRec.mutationProb != null}
              <span>{t('import.mutationChance')} {formatPercent(i18n.lang, selRec.mutationProb)}</span>
            {/if}
            {#if selRec.mutationHint}
              <span>{t('import.hueHint')}: {mutationName(selRec.mutationHint.group, i18n.lang)} {formatPercent(i18n.lang, selRec.mutationHint.confidence)}</span>
            {/if}
            {#if stateUncertain}
              <span class="inline-flex items-center rounded-full border border-hazard/60 bg-hazard/15 px-2 py-px text-[10.5px] font-extrabold text-hazard-soft">⚠ {t('import.verifyState')}</span>
            {/if}
          </div>
        {/if}

        {#if selCell && selColor && colorVerdict}
          {const beeLvl = $derived(simLevel(selColor.beeSim))}
          {const boxLvl = $derived(simLevel(selColor.boxSim))}
          <div
            class="flex flex-col gap-1.5 rounded-[13px] border px-2.5 py-[9px] {colorVerdict.cls === 'is-match'
              ? 'border-green/45 bg-green/[0.08]'
              : colorVerdict.cls === 'is-mid'
                ? 'border-hazard/45 bg-hazard/[0.08]'
                : 'border-danger/50 bg-danger/[0.09]'}"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow">{t('import.colorCheckTitle')}</span>
              <span class="whitespace-nowrap text-[11.5px] font-extrabold {colorVerdict.cls === 'is-match' ? 'text-green-soft' : colorVerdict.cls === 'is-mid' ? 'text-hazard-soft' : 'text-danger-soft'}">
                {colorVerdict.icon} {colorVerdict.text}
              </span>
            </div>
            <div class="flex flex-col gap-1">
              <div class="flex items-center gap-2 text-xs font-bold text-text" title={t('import.inScreenshotArrowExpected')}>
                <span class="flex-none whitespace-nowrap text-[11.5px] text-muted">{t('import.beeLabel')}</span>
                <span class="inline-flex flex-none items-center gap-[5px]">
                  <i class="size-[18px] rounded-[5px] border border-text/80" style="background:{rgbCss(selColor.cropBee)}"></i>
                  <span class="text-[11px] text-muted" aria-hidden="true">→</span>
                  <i class="size-[18px] rounded-[5px] border border-text/80" style="background:{rgbCss(selColor.expectedBee)}"></i>
                </span>
                <span class="ml-auto whitespace-nowrap font-semibold text-muted tabular-nums"><b class="text-gold-soft">{formatPercent(i18n.lang, selColor.beeSim)}</b></span>
                <span class="grid size-[19px] flex-none place-items-center rounded-full text-[11px] font-black {beeLvl === 'ok' ? 'bg-green/20 text-green-soft' : beeLvl === 'mid' ? 'bg-hazard/20 text-hazard-soft' : 'bg-danger/20 text-danger-soft'}">{levelMark(beeLvl)}</span>
              </div>
              <div class="flex items-center gap-2 text-xs font-bold text-text" title={t('import.cellColorAroundBeeTitle')}>
                <span class="flex-none whitespace-nowrap text-[11.5px] text-muted">{t('import.boxRarity')}</span>
                <span class="inline-flex flex-none items-center gap-[5px]">
                  <i class="size-[18px] rounded-[5px] border border-text/80" style="background:{rgbCss(selColor.cropBox)}"></i>
                  <span class="text-[11px] text-muted" aria-hidden="true">→</span>
                  <i class="size-[18px] rounded-[5px] border border-text/80" style="background:{rgbCss(selColor.expectedBox)}"></i>
                </span>
                <span class="ml-auto whitespace-nowrap font-semibold text-muted tabular-nums"><b class="text-gold-soft">{formatPercent(i18n.lang, selColor.boxSim)}</b></span>
                <span class="grid size-[19px] flex-none place-items-center rounded-full text-[11px] font-black {boxLvl === 'ok' ? 'bg-green/20 text-green-soft' : boxLvl === 'mid' ? 'bg-hazard/20 text-hazard-soft' : 'bg-danger/20 text-danger-soft'}">{levelMark(boxLvl)}</span>
              </div>
            </div>
            <div class="text-[11px] leading-[1.4] text-muted">
              {t('import.colorCheckHelp')}
            </div>
          </div>
        {:else if selCell}
          <div class="rounded-[13px] border border-dashed border-line-2 px-2.5 py-[9px] text-[11px] leading-[1.4] text-muted">
            {t('import.noColorTemplate', { bee: beeName(selCell.bee, i18n.lang) })}
          </div>
        {/if}

        {#if selRec && selRec.top.length > 0}
          <div class="flex flex-col gap-1.5">
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow">{t('import.recognitionSuggestions')}</span>
              <span class="text-[10.5px] text-faint">{t('import.suggestionKeysHint')}</span>
            </div>
            {#if selGroup.length > 0}
              <div class="text-[11px] font-semibold text-muted">
                {t('import.similarCellsHint', { count: formatCount(i18n.lang, selGroup.length, CELL_FORMS[i18n.lang]) })}
                <span class="tabular-nums">{selGroup.map((g) => g + 1).join(', ')}</span>
              </div>
            {/if}
            <div class="flex flex-col gap-1.5">
              {#each selRec.top.slice(0, 3) as s, si (s.bee)}
                {const cc = $derived(colorChecks[s.bee] ?? null)}
                {const bucket = $derived(cc ? colorCheckBucket(cc.beeSim, cc.boxSim) : null)}
                {const colorHint = $derived(
                  cc
                    ? t('import.suggestionColorHint', {
                        beeSim: formatPercent(i18n.lang, cc.beeSim),
                        boxSim: formatPercent(i18n.lang, cc.boxSim),
                      })
                    : '',
                )}
                <button
                  type="button"
                  data-suggestion
                  class="flex min-h-11 w-full items-center gap-2 rounded-control border px-2 py-1.5 text-left text-text transition-colors duration-[120ms] hover:border-gold/40 {selCell?.bee === s.bee
                    ? 'border-gold bg-gold/10'
                    : 'border-line-2 bg-panel-2'}"
                  onclick={() => pickForSelected(s.bee)}
                  title={`${beeName(s.bee, i18n.lang)} (${s.bee}) · ${formatPercent(i18n.lang, s.score)}${colorHint}${s.source === 'shape' ? t('import.byIconShape') : ''}`}
                >
                  <BeeTile bee={s.bee} imgClass="bee-tile size-[34px] flex-none rounded-[7px] p-0.5 object-contain" />
                  <span class="min-w-0 flex-1 truncate text-[13px] font-bold">{beeName(s.bee, i18n.lang)}</span>
                  <span class="text-[12px] font-extrabold text-gold-soft tabular-nums">{formatPercent(i18n.lang, s.score)}</span>
                  {#if bucket}
                    <span
                      class="size-[9px] flex-none rounded-full {bucketClass(bucket) === 'ok'
                        ? 'bg-green'
                        : bucketClass(bucket) === 'mid'
                          ? 'bg-hazard'
                          : 'bg-danger'}"
                      title={cc
                        ? t('import.suggestionColorTooltip', {
                            beeSim: formatPercent(i18n.lang, cc.beeSim),
                            boxSim: formatPercent(i18n.lang, cc.boxSim),
                          })
                        : undefined}
                    ></span>
                  {/if}
                  <kbd class="rounded-[5px] border border-line-2 bg-panel px-[5px] py-px text-[11px] font-extrabold text-muted" aria-hidden="true">{si + 1}</kbd>
                </button>
              {/each}
            </div>
            {#if selRec.top.length > 3}
              <div class="flex flex-wrap gap-1.5">
                {#each selRec.top.slice(3) as s (s.bee)}
                  <button
                    type="button"
                    data-suggestion
                    class="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-control border border-line-2 bg-panel-2 py-1 pr-2 pl-[5px] text-text hover:border-gold/40 lg:min-h-0 {selCell?.bee === s.bee
                      ? 'border-gold bg-gold/10'
                      : ''}"
                    onclick={() => pickForSelected(s.bee)}
                    title={`${beeName(s.bee, i18n.lang)} (${s.bee}) · ${formatPercent(i18n.lang, s.score)}${s.source === 'shape' ? t('import.byIconShape') : ''}`}
                  >
                    <BeeTile bee={s.bee} imgClass="bee-tile size-[26px] flex-none rounded-[7px] p-0.5 object-contain" />
                    <span class="truncate whitespace-nowrap text-xs font-bold">{beeName(s.bee, i18n.lang)}</span>
                    <span class="text-[11px] font-extrabold text-gold-soft tabular-nums">{formatPercent(i18n.lang, s.score)}</span>
                  </button>
                {/each}
              </div>
            {/if}
          </div>
        {/if}

        {#if pendingApply}
          <div class="flex flex-wrap items-center gap-2 rounded-control border border-gold/50 bg-gold/10 px-2.5 py-2">
            <span class="min-w-0 flex-1 text-[12px] font-semibold leading-snug text-text">
              {t('import.similarCellsHint', { count: formatCount(i18n.lang, pendingApply.targets.length, CELL_FORMS[i18n.lang]) })}
              <b>{beeName(pendingApply.bee, i18n.lang)}</b>
              <span class="tabular-nums text-muted">{pendingApply.targets.map((g) => g + 1).join(', ')}</span>
            </span>
            <button type="button" class={btnGhostSm} onclick={applyPendingGroup}>
              {t('import.applyToSimilar', { count: formatCount(i18n.lang, pendingApply.targets.length) })}
            </button>
            <button
              type="button"
              class="grid size-8 flex-none place-items-center rounded-control border border-line-2 bg-panel-2 text-muted hover:text-text"
              onclick={() => (pendingApply = null)}
              aria-label={t('action.close')}
            >×</button>
          </div>
        {/if}
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class={chipCls + (giftedUncertain ? ' ring-2 ring-hazard/70' : '')}
            data-active={!!selCell?.gifted}
            onclick={() => updateSelected((c) => (c ? { ...c, gifted: !c.gifted } : c))}
            aria-pressed={!!selCell?.gifted}
            disabled={!selCell}
          >★ {t('label.gifted')}</button>
          <label class="flex flex-wrap items-center gap-1.5 text-[11.5px] font-bold text-muted {mutationUncertain ? 'rounded-control px-1.5 py-1 ring-2 ring-hazard/70' : ''}">
            <span class="uppercase tracking-[0.07em] text-eyebrow">{t('label.mutation')}</span>
            <select
              class={inputCls + ' cursor-pointer [&>option]:bg-panel'}
              value={selCell?.mutation ?? ''}
              onchange={(e) => updateSelected((c) => (c ? { ...c, mutation: e.currentTarget.value || null } : c))}
              disabled={!selCell}
            >
              <option value="">{t('label.none')}</option>
              {#each MUTATION_GROUPS as m (m.id)}
                <option value={m.id}>{mutationName(m.id, i18n.lang)}</option>
              {/each}
            </select>
          </label>
          <button type="button" class={btnGhostSm} onclick={clearSelected} disabled={!selCell}>
            {t('import.clearSlot')}
          </button>
        </div>
        <label class="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted [@media(pointer:coarse)]:min-h-11">
          <input type="checkbox" class="size-4 accent-gold [@media(pointer:coarse)]:size-6" bind:checked={autoNext} />
          {t('import.autoNextUncertain')}
        </label>
      {/if}

      <div class="flex flex-col gap-2 border-t border-line-strong bg-panel-2 px-3 pt-2.5 pb-3 lg:sticky lg:bottom-0 lg:-mx-3 lg:-mb-3 lg:rounded-b-card">
        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            class="inline-flex min-h-11 items-center gap-1.5 text-[12px] font-extrabold text-gold-soft hover:text-gold-pale lg:min-h-0"
            onclick={() => (paletteOpen = !paletteOpen)}
            aria-expanded={paletteOpen}
          >
            {paletteOpen ? '▾' : '▸'} {t('import.allBeesPlace', { count: BEES.length })}
          </button>
          <span class="text-[11px] text-muted tabular-nums">
            {selectedIdx == null
              ? t('import.noSlotSelected')
              : t('import.arrowSlot', { slot: selectedIdx + 1 })}
          </span>
        </div>
        {#if paletteOpen}
          <label class="relative min-w-[140px] flex-1">
            <span class="sr-only">{t('import.beeSearchAria')}</span>
            <input
              bind:this={paletteSearchEl}
              class={inputCls + ' w-full pr-8'}
              type="search"
              bind:value={beeQuery}
              onkeydown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (selectedIdx != null && paletteFiltered.length > 0) pickForSelected(paletteFiltered[0].id);
                } else if (e.key === 'Escape') {
                  if (beeQuery) {
                    e.stopPropagation();
                    beeQuery = '';
                  } else {
                    e.currentTarget.blur();
                  }
                }
              }}
              placeholder={t('import.beeSearchPlaceholder')}
              aria-label={t('import.beeSearchAria')}
            />
            <kbd
              class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-[5px] border border-line-2 bg-panel px-[5px] py-px text-[11px] font-extrabold text-muted"
              title={t('import.beeSearchShortcutTitle')}
            >/</kbd>
          </label>
          <div class="flex flex-wrap gap-1" role="group" aria-label={t('label.rarity')}>
            {#each rarityFilters as r (r.value)}
              <button type="button" class={chipCls} data-active={beeRarity === r.value} onclick={() => (beeRarity = r.value)}>
                {r.label}
              </button>
            {/each}
          </div>
          {#if paletteFiltered.length === 0}
            <div class="text-xs text-muted">
              {t('import.noBeeFound')}
              <button
                type="button"
                class="text-gold-pale underline underline-offset-2"
                onclick={() => {
                  beeQuery = '';
                  beeRarity = 'all';
                }}
              >{t('import.clearBeeSearch')}</button>
            </div>
          {:else}
            <div class="grid max-h-[40dvh] grid-cols-[repeat(auto-fill,minmax(66px,1fr))] gap-1 overflow-y-auto pr-0.5 lg:max-h-[190px]">
              {#each paletteFiltered as b (b.id)}
                <button
                  type="button"
                  class="flex min-h-11 min-w-0 flex-col items-center gap-0.5 rounded-[9px] border border-transparent bg-panel px-0.5 py-1 text-muted hover:bg-panel-3 hover:text-text disabled:opacity-40 lg:min-h-0 {selCell?.bee === b.id
                    ? 'border-gold bg-gold/10 text-gold-soft'
                    : ''}"
                  onclick={() => pickForSelected(b.id)}
                  disabled={selectedIdx == null}
                  title={`${beeName(b.id, i18n.lang)} (${b.id}) · ${rarityLabel(b.rarity, i18n.lang)}`}
                >
                  <BeeTile bee={b.id} alt={beeName(b.id, i18n.lang)} imgClass="bee-tile size-7 rounded-[7px] p-0.5 object-contain" />
                  <span class="max-w-full truncate text-[9px] font-bold">{beeName(b.id, i18n.lang)}</span>
                </button>
              {/each}
            </div>
          {/if}
          <div class="text-[11px] text-muted tabular-nums">
            {t('import.paletteCount', { shown: paletteFiltered.length, total: BEES.length })}{#if beeQuery || beeRarity !== 'all'}{t('import.paletteCountHint')}{/if}
            {#if selectedIdx == null}
              <span> · {t('import.selectSlotFirst')}</span>
            {/if}
          </div>
        {/if}
      </div>
    </aside>
  </div>

  <div
    class="sticky bottom-0 z-10 -mx-3 border-t border-line bg-panel px-3 py-3 md:-mx-5 md:px-5"
  >
    {#if summary.check > 0}
      <div
        id={gateHintId}
        class="mb-2.5 flex flex-wrap items-center gap-2 rounded-control border border-hazard/50 bg-hazard/10 px-2.5 py-2 text-[12px] font-bold text-hazard-soft"
        role="status"
        aria-live="polite"
      >
        <span>
          ⚠ {t('import.cellsNeedReview', {
            count: formatCount(i18n.lang, summary.check, CELL_FORMS[i18n.lang]),
          })}
        </span>
        {#if firstCheckIdx != null}
          <button type="button" class={btnGhostSm} onclick={() => (selectedIdx = firstCheckIdx)}>
            {t('import.reviewUncertainCell')}
          </button>
        {/if}
      </div>
    {/if}
    <div class="flex flex-wrap items-center gap-2.5">
      <p class="min-w-[210px] flex-1 text-[12.5px] leading-snug text-muted">
        {t('import.reviewDone', {
          count: formatCount(i18n.lang, filledCount, CELL_FORMS[i18n.lang]),
          side: slotWord(),
        })}
      </p>
      <button
        type="button"
        class={btnGhostSm + ' max-md:order-2 max-md:min-h-11'}
        onclick={onClose}
      >
        {t('import.closeWithoutSaving')}
      </button>
      <button
        type="button"
        class={btnPrimary + ' min-h-11 px-5 py-2.5 text-[14px] max-md:order-1 max-md:w-full'}
        onclick={apply}
        disabled={filledCount === 0 || summary.check > 0}
        aria-describedby={summary.check > 0 ? gateHintId : undefined}
        title={summary.check > 0
          ? t('import.resolveUncertainFirst')
          : undefined}
      >
        {saveLabelText()} ({filledCount})
      </button>
    </div>
  </div>
</div>
