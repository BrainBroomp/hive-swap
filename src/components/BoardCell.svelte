<script lang="ts">
  import { cellBackground, COMBO_HUES, mutationDotLabel } from '../lib/beeVisual';
  import BeeTile from './BeeTile.svelte';
  import type { ActiveCombo } from '../lib/combos';
  import { COLS } from '../lib/hive';
  import type { Cell } from '../lib/hive';
  import { beeLabel, beeName, i18n, mutationName, slotPosition, t, type Lang } from '../lib/i18n.svelte';

  interface Props {
    idx: number;
    cell: Cell | null;
    combo: ActiveCombo | undefined;
    /** Position of this cell's combo in the board's active list (badge number = index + 1). */
    comboIndex?: number;
    /** Render the combo number badge (one representative cell per cluster). */
    showComboBadge?: boolean;
    isSelected: boolean;
    isHl: boolean;
    hintRole: "a" | "b" | null;
    dimNonHint: boolean;
    comboDim: boolean;
    pos: { x: number; y: number };
    cellW: number;
    cellH: number;
    preview: boolean;
    interactive: boolean;
    showNumbers: boolean;
    isFocusTabbable: boolean;
    isDragOver: boolean;
    /** Button element, bindable so the board shell can move DOM focus (F20). */
    el?: HTMLButtonElement | undefined;
    onCellClick?: (idx: number, e: MouseEvent) => void;
    onCellContextMenu?: (idx: number, e: MouseEvent) => void;
    onCellDragStart?: (idx: number, e: DragEvent) => void;
    onFocusCell?: (idx: number) => void;
    onDragOverCell?: (idx: number) => void;
    onDragLeaveCell?: (idx: number) => void;
    onDropCell?: (idx: number, e: DragEvent) => void;
    /** Hover/focus combo-emphasis channel (HivePanel owns the state). */
    onComboHover?: (code: string | null) => void;
  }

  let {
    idx,
    cell,
    combo,
    comboIndex,
    showComboBadge = false,
    isSelected,
    isHl,
    hintRole,
    dimNonHint,
    comboDim,
    pos,
    cellW,
    cellH,
    preview,
    interactive,
    showNumbers,
    isFocusTabbable,
    isDragOver,
    el = $bindable(undefined),
    onCellClick,
    onCellContextMenu,
    onCellDragStart,
    onFocusCell,
    onDragOverCell,
    onDragLeaveCell,
    onDropCell,
    onComboHover,
  }: Props = $props();

  const isEmpty = $derived(!cell);
  const comboHue = $derived(
    comboIndex != null ? COMBO_HUES[comboIndex % COMBO_HUES.length] : null,
  );

  function cellAria(idx: number, cell: Cell, combo: ActiveCombo | undefined, lang: Lang): string {
    const parts = [t('hive.slotLabel', { n: idx + 1 }), slotPosition(idx, lang)];
    if (cell) {
      parts.push(beeLabel(cell.bee, lang));
      if (cell.gifted) parts.push(t('hive.giftedBee'));
      if (cell.mutation) parts.push(`${t('label.mutation')}: ${mutationName(cell.mutation, lang)}`);
      if (combo) parts.push(t('board.ariaCombo', { name: combo.combo.name }));
    } else {
      parts.push(t('label.empty'));
    }
    if (hintRole) {
      parts.push(hintRole === 'a' ? t('board.ariaSlotA') : t('board.ariaSlotB'));
    }
    return parts.join(', ');
  }

  function cellTitle(idx: number, cell: Cell): string {
    if (!cell) return t('board.emptySlotTitle', { slot: t('hive.slotLabel', { n: idx + 1 }) });
    return t('board.title', { slot: t('hive.slotLabel', { n: idx + 1 }), position: slotPosition(idx, i18n.lang), name: beeName(cell.bee, i18n.lang), id: cell.bee, gifted: cell.gifted ? ' · ' + t('board.titleGifted') : '', mutation: cell.mutation ? ' · ' + t('board.titleMutation', { name: mutationName(cell.mutation, i18n.lang) }) : '' });
  }
</script>


{#snippet cellInner()}
      <span
        aria-hidden="true"
        class="hex-clip absolute {combo && !hintRole ? 'inset-[3px]' : 'inset-[2px]'} {cell?.gifted && combo && !hintRole ? 'bg-gold' : isEmpty ? 'bg-bg-2' : 'bg-panel-3'}"
      ></span>
      <span
        class="hex-clip absolute flex items-center justify-center overflow-hidden transition-[filter] duration-[120ms]
          {hintRole || isSelected || isHl ? 'inset-[3px]' : combo ? 'inset-[5px]' : 'inset-[2px]'}
          group-focus-visible:[box-shadow:inset_0_0_0_2px_var(--color-gold)]
          {isEmpty ? 'bg-panel-2' : '[filter:saturate(0.62)_brightness(0.74)]'}"
        style:background={isEmpty ? undefined : cellBackground(cell!.bee)}
      >
        {#if combo}
          <span
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 z-[2]"
            style="background:{combo.color};opacity:0.12"
          ></span>
        {/if}
        {#if showNumbers && !preview}
          <span
            class="pointer-events-none absolute left-[15%] top-[12%] z-[3] font-mono text-[10px] leading-none text-white/60 tabular-nums"
          >
            {idx + 1}
          </span>
        {/if}
        {#if cell}
          <BeeTile
            bee={cell.bee}
            gifted={cell.gifted}
            mutation={cell.mutation}
            class="absolute inset-0 inline-flex items-center justify-center"
            imgClass="pointer-events-none h-[76%] w-[70%] select-none object-contain"
            mutationClass="pointer-events-none absolute bottom-[14%] left-[14%] z-[3] flex gap-[3px]"
            dotClass="block size-[5px] rounded-full"
            giftedClass="pointer-events-none absolute right-[12%] bottom-[10%] z-[5] text-[15px] leading-none text-gold [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]"
            mutationTitle={cell.mutation ? (preview ? undefined : t('board.mutationDotAria', { name: mutationName(cell.mutation, i18n.lang), dot: mutationDotLabel(cell.mutation) })) : undefined}
            hintRole={hintRole}
            hintTitle={preview || !hintRole ? undefined : hintRole === 'a' ? t('board.hintA') : t('board.hintB')}
          />
        {:else if interactive && !preview}
          <svg
            class="pointer-events-none size-7 text-white/25 group-hover:text-gold-pale transition-colors duration-[120ms]"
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
        {#if combo && comboIndex != null && comboHue && !preview && showComboBadge}
          <span
            aria-hidden="true"
            class="pointer-events-none absolute top-[11%] right-[15%] z-[6] grid size-[21px] place-items-center rounded-full text-[12px] leading-none font-extrabold tabular-nums"
            style="background:{comboHue.bg};color:{comboHue.fg};box-shadow:inset 0 0 0 1.5px rgba(0,0,0,0.4)"
            >{comboIndex + 1}</span>
        {/if}
      </span>
{/snippet}

      {#if preview}
        <div
          aria-hidden="true"
          class="hex-clip group absolute transition-[opacity,background-color] duration-[120ms] {hintRole === 'a' ? 'bg-gold z-[11]' : hintRole === 'b' ? 'bg-text z-[11]' : combo ? '' : cell?.gifted ? 'bg-gold' : isSelected ? 'bg-text' : 'bg-line-2'}"
          style:left="{pos.x}px"
          style:top="{pos.y}px"
          style:width="{cellW}px"
          style:height="{cellH}px"
          style:background={combo && !hintRole ? combo.color : undefined}
        >
          {@render cellInner()}
        </div>
      {:else}
        <button
          bind:this={el}
          type="button"
          role="gridcell"
          aria-rowindex={Math.floor(idx / COLS) + 1}
          aria-colindex={(idx % COLS) + 1}
          tabindex={isFocusTabbable ? 0 : -1}
          aria-disabled={!interactive || undefined}
          aria-label={cellAria(idx, cell, combo, i18n.lang)}
          title={cellTitle(idx, cell)}
          draggable={interactive && !isEmpty}
          class="hex-clip group absolute transition-[opacity,background-color] duration-[120ms] {hintRole === 'a' ? 'bg-gold z-[11]' : hintRole === 'b' ? 'bg-text z-[11]' : isDragOver ? 'bg-gold z-[8]' : combo ? '' : cell?.gifted ? 'bg-gold' : isSelected ? 'bg-text' : 'bg-line-2'} {interactive ? 'cursor-pointer' : 'cursor-default'}
            focus-visible:outline-none focus-visible:z-[9]
            {isHl ? 'z-[7]' : ''}
            {isSelected ? 'z-[6]' : ''}
            {(dimNonHint && !isDragOver) || comboDim ? 'opacity-45' : ''}"
          style:left="{pos.x}px"
          style:top="{pos.y}px"
          style:width="{cellW}px"
          style:height="{cellH}px"
          style:background={combo && !hintRole && !isDragOver ? combo.color : undefined}
          onclick={(e) => { if (interactive) onCellClick?.(idx, e); }}
          oncontextmenu={(e) => { if (interactive) onCellContextMenu?.(idx, e); }}
          onfocus={() => {
            if (!interactive) return;
            onFocusCell?.(idx);
            onComboHover?.(combo?.code ?? null);
          }}
          onblur={() => onComboHover?.(null)}
          onmouseenter={() => onComboHover?.(combo?.code ?? null)}
          onmouseleave={() => onComboHover?.(null)}
          ondragstart={(e) => {
            if (!interactive || isEmpty) { e.preventDefault(); return; }
            onCellDragStart?.(idx, e);
          }}
          ondragover={(e) => {
            if (!interactive) return;
            e.preventDefault();
            onDragOverCell?.(idx);
          }}
          ondragleave={() => onDragLeaveCell?.(idx)}
          ondrop={(e) => {
            if (!interactive) return;
            e.preventDefault();
            onDropCell?.(idx, e);
          }}
        >
          {@render cellInner()}
        </button>
      {/if}
