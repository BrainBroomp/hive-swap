<script lang="ts">
  import type { Cell } from "../lib/hive";
  import type { NatroEntry } from "../lib/natro";
  import type { PublicHive } from "../lib/publicHives";
  import type { HiveId } from "../lib/uiTypes";
  import ImportModal from "./ImportModal.svelte";
  import NatroModal from "./NatroModal.svelte";
  import PublishHiveModal from "./PublishHiveModal.svelte";

  type Modal = { kind: "import" | "natro"; hive: HiveId } | { kind: "publish" };

  interface Props {
    modal: Modal | null;
    currentTitle: string;
    targetTitle: string;
    size: number;
    current: Cell[];
    target: Cell[];
    onClose: () => void;
    onApplyImport: (hive: HiveId, cells: Cell[]) => void;
    onApplyNatro: (hive: HiveId, entries: NatroEntry[]) => void;
    onPublished: (h: PublicHive) => void;
  }

  let {
    modal,
    currentTitle,
    targetTitle,
    size,
    current,
    target,
    onClose,
    onApplyImport,
    onApplyNatro,
    onPublished,
  }: Props = $props();
</script>

  {#if modal?.kind === "import"}
    <ImportModal
      hiveId={modal.hive}
      hiveTitle={modal.hive === "current" ? currentTitle : targetTitle}
      {size}
      onClose={onClose}
      onApply={(cells) => {
        if (modal?.kind === "import") onApplyImport(modal.hive, cells);
      }}
    />
  {/if}

  <PublishHiveModal
    open={modal?.kind === "publish"}
    hiveCells={current}
    targetCells={target}
    {size}
    onClose={onClose}
    onPublished={onPublished}
  />

  {#if modal?.kind === "natro"}
    <NatroModal
      hiveId={modal.hive}
      hiveTitle={modal.hive === "current" ? currentTitle : targetTitle}
      currentSize={size}
      cells={modal.hive === "current" ? current : target}
      onClose={onClose}
      onApply={(entries) => {
        if (modal?.kind === "natro") onApplyNatro(modal.hive, entries);
      }}
    />
  {/if}

