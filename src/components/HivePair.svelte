<script lang="ts">
  import type { ActiveCombo } from "../lib/combos";
  import type { Cell } from "../lib/hive";
  import { t } from "../lib/i18n.svelte";
  import type { HiveId, SelectedCell, SwapHint } from "../lib/uiTypes";
  import HivePanel from "./HivePanel.svelte";

  interface Props {
    current: Cell[];
    target: Cell[];
    size: number;
    activeCurrent: ActiveCombo[];
    activeTarget: ActiveCombo[];
    currentTitle: string;
    targetTitle: string;
    selected: SelectedCell | null;
    hintCurrent: SwapHint | null;
    hintTarget: SwapHint | null;
    boardMaxScale: number;
    possibleCombosCount: number;
    canUndo: boolean;
    onShowPossibleCombos: () => void;
    onUndo: () => void;
    onClearHive: (hive: HiveId) => void;
    onOpenImport: (hive: HiveId) => void;
    onOpenNatro: (hive: HiveId) => void;
    onGiftAll: (hive: HiveId) => void;
    onCopyFromCurrent: () => void;
    onCellClick: (hive: HiveId, idx: number, e: MouseEvent) => void;
    onCellContextMenu: (hive: HiveId, idx: number, e: MouseEvent) => void;
    onCellDrop: (hive: HiveId, idx: number, e: DragEvent) => void;
    onCellDragStart: (hive: HiveId, idx: number, e: DragEvent) => void;
    onClearCell: (hive: HiveId, idx: number) => void;
    onCellFocus: (hive: HiveId, idx: number) => void;
    onOpenCombo: (code: string) => void;
  }

  let {
    current,
    target,
    size,
    activeCurrent,
    activeTarget,
    currentTitle,
    targetTitle,
    selected,
    hintCurrent,
    hintTarget,
    boardMaxScale,
    possibleCombosCount,
    canUndo,
    onShowPossibleCombos,
    onUndo,
    onClearHive,
    onOpenImport,
    onOpenNatro,
    onGiftAll,
    onCopyFromCurrent,
    onCellClick,
    onCellContextMenu,
    onCellDrop,
    onCellDragStart,
    onClearCell,
    onCellFocus,
    onOpenCombo,
  }: Props = $props();

  const HIVES: readonly HiveId[] = ["current", "target"];
</script>

{#each HIVES as hive (hive)}
  <HivePanel
    id={hive}
    eyebrow={hive === "current" ? t("app.currentEyebrow") : t("app.targetEyebrow")}
    title={hive === "current" ? currentTitle : targetTitle}
    accent={hive}
    cells={hive === "current" ? current : target}
    {size}
    activeCombos={hive === "current" ? activeCurrent : activeTarget}
    selectedIdx={selected?.hive === hive ? selected.idx : null}
    {canUndo}
    canCopyFromCurrent={hive === "target"}
    hint={hive === "current" ? hintCurrent : hintTarget}
    {boardMaxScale}
    possibleCombosCount={hive === "current" ? possibleCombosCount : undefined}
    onShowPossibleCombos={hive === "current" ? onShowPossibleCombos : undefined}
    {onUndo}
    onClearAll={() => onClearHive(hive)}
    onOpenImport={() => onOpenImport(hive)}
    onOpenNatro={() => onOpenNatro(hive)}
    onGiftAll={() => onGiftAll(hive)}
    {onCopyFromCurrent}
    onCellClick={(idx, e) => onCellClick(hive, idx, e)}
    onCellContextMenu={(idx, e) => onCellContextMenu(hive, idx, e)}
    onCellDrop={(idx, e) => onCellDrop(hive, idx, e)}
    onCellDragStart={(idx, e) => onCellDragStart(hive, idx, e)}
    onCellAction={(idx, e) => onCellClick(hive, idx, e as unknown as MouseEvent)}
    onClearCell={(idx) => onClearCell(hive, idx)}
    onCellFocus={(idx) => onCellFocus(hive, idx)}
    {onOpenCombo}
  />
{/each}
