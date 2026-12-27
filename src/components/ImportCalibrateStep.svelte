<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { gridDelta } from "../lib/importFlow";
  import {
    autoDetectGrid,
    defaultGrid,
    ensureRecognizerLoaded,
    refineGrid,
    type GridParams,
    type ImageSource,
  } from "../lib/recognize";
  import type { ToastKind } from "../lib/uiTypes";
  import ImportCalibration from "./ImportCalibration.svelte";

  type NotifyKind = ToastKind | "error";

  interface Props {
    img: ImageSource;
    imgUrl: string;
    grid: GridParams;
    rows: number;
    natural: { w: number; h: number };
    busy: boolean;
    gridState: "auto" | "manual";
    loadSeq: number;
    onGridChange: (grid: GridParams, source: "auto" | "manual") => void;
    onTemplatesReady: () => void;
    onNotify: (msg: string, kind: NotifyKind) => void;
    onRun: () => void;
    onClose: () => void;
  }

  let {
    img,
    imgUrl,
    grid,
    rows,
    natural,
    busy,
    gridState,
    loadSeq,
    onGridChange,
    onTemplatesReady,
    onNotify,
    onRun,
    onClose,
  }: Props = $props();

  function onSnap() {
    const before = grid;
    const refined = refineGrid(img, rows, before);
    const delta = gridDelta(before, refined);
    if (delta < 0.5) {
      onNotify(t("importModal.snapNoChange"), "info");
      return;
    }
    onGridChange(refined, "auto");
  }

  async function onAutoDetect() {
    const seq = loadSeq;
    try {
      await ensureRecognizerLoaded();
      onTemplatesReady();
    } catch (err) {
      console.error(err);
      onNotify(t("import.recognitionFailed"), "warn");
      return;
    }
    if (seq !== loadSeq) return;
    onGridChange(autoDetectGrid(img, rows), "auto");
  }

  function onCenter() {
    onGridChange(defaultGrid(natural.w, natural.h, rows), "manual");
  }
</script>

<ImportCalibration
  {imgUrl}
  {grid}
  {rows}
  {busy}
  {gridState}
  onGridChange={(g) => onGridChange(g, "manual")}
  onSnap={onSnap}
  onAutoDetect={onAutoDetect}
  onCenter={onCenter}
  onRun={onRun}
  onClose={onClose}
/>
