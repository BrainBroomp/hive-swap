<script lang="ts">
  import { emptyCells } from "../lib/hive";
  import type { Cell } from "../lib/hive";
  import {
    autoDetectGrid,
    ensureRecognizerLoaded,
    prepareImageSource,
    recognizeGrid,
    sourceSize,
    summarizeRecognition,
  } from "../lib/recognize";
  import { executeRecognitionRun } from "../lib/importRecognition";
  import type {
    CellRecognition,
    GridParams,
    ImageSource,
  } from "../lib/recognize";
  import { formatCount, i18n, t } from "../lib/i18n.svelte";
  import {
    importCapsForPointer,
    PendingObjectUrls,
    progressPercent,
    trapFocus,
    type ImportStep,
  } from "../lib/importFlow";
  import { decodeImportImage } from "../lib/importLoad";
  import { ImportPreview } from "../lib/importPreview";
  import { pushToast } from "../lib/toasts.svelte";
  import type { ToastKind } from "../lib/uiTypes";
  import ImportCalibrateStep from "./ImportCalibrateStep.svelte";
  import ImportModalConfirm from "./ImportModalConfirm.svelte";
  import ImportModalHeader from "./ImportModalHeader.svelte";
  import ImportModalProgress from "./ImportModalProgress.svelte";
  import ImportModalWindowEvents from "./ImportModalWindowEvents.svelte";
  import ImportReview from "./ImportReview.svelte";
  import ImportUploadStep from "./ImportUploadStep.svelte";

  interface Props {
    /** Parent may control visibility via mounting or via this prop (defaults to true). */
    open?: boolean;
    /** Hive slot the import will be saved into on apply ("current" | "target"). */
    hiveId?: "current" | "target";
    hiveTitle: string;
    size: number;
    onClose: () => void;
    onApply: (cells: Cell[]) => void;
    /** Optional toast callback; defaults to the toast store. */
    onToast?: (text: string, kind?: ToastKind) => void;
  }

  let {
    open = true,
    hiveId = "current",
    hiveTitle,
    size,
    onClose,
    onApply,
    onToast,
  }: Props = $props();

  // Coarse pointers get a tighter input cap; every device downscales to a
  // bounded working source before the RGBA snapshot (QR-14 / 24 F2).
  const coarsePointer =
    typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const CAPS = importCapsForPointer(coarsePointer);

  const uid = $props.id();
  const titleId = "import-title-" + uid;

  const openerEl =
    typeof document !== "undefined" &&
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  let step = $state<ImportStep>("upload");
  let img = $state.raw<ImageSource | null>(null);
  let imgUrl = $state<string | null>(null);
  let grid = $state<GridParams | null>(null);
  let recs = $state<(CellRecognition | null)[]>(new Array(50).fill(null));
  let edited = $state<Cell[]>(emptyCells());
  let busy = $state(false);
  let progress = $state({ done: 0, total: 0 });
  let activeAbort: AbortController | null = null;
  let dirty = $state(false);
  let gridDirty = $state(false);
  // Whether the grid placement came from auto-detect/snap or the user's hand.
  let gridSource = $state<'auto' | 'manual'>('auto');
  let templatesReady = $state(false);
  let confirmClose = $state(false);
  let confirmRerun = $state(false);
  let statusMsg = $state("");

  let shellEl = $state<HTMLDivElement | undefined>();
  let titleEl = $state<HTMLHeadingElement | undefined>();

  const pendingUrls = new PendingObjectUrls();
  let loadSeq = 0;
  const preview = new ImportPreview(
    () => ({ img, grid, rows, templatesReady }),
    CAPS.COLOR_CACHE_LIMIT,
  );

  const rows = $derived(Math.round(size / 5));
  const natural = $derived(img ? sourceSize(img) : { w: 0, h: 0 });
  const progressPct = $derived(progressPercent(progress.done, progress.total));

  type NotifyKind = ToastKind | "error";

  function notify(msg: string, kind: NotifyKind = "info") {
    if (onToast) onToast(msg, kind === "error" ? "warn" : kind);
    else pushToast(msg, kind === "ok" ? "info" : kind);
  }

  function resetLoadedFields() {
    recs = new Array(50).fill(null);
    edited = emptyCells();
    busy = false;
    progress = { done: 0, total: 0 };
    dirty = false;
    gridDirty = false;
    gridSource = 'auto';
    confirmClose = false;
    confirmRerun = false;
    statusMsg = "";
    preview.clear();
  }

  function resetState() {
    pendingUrls.clear();
    loadSeq++;
    step = "upload";
    img = null;
    imgUrl = null;
    grid = null;
    activeAbort?.abort();
    activeAbort = null;
    templatesReady = false;
    resetLoadedFields();
  }

  // Object URLs are released on replace, on error, on close and on unmount.
  $effect(() => {
    if (!open) {
      resetState();
      return;
    }
    return () => pendingUrls.clear();
  });

  $effect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  });

  $effect(() => {
    if (open) titleEl?.focus();
  });

  async function loadFile(file: File) {
    const result = await decodeImportImage(file, {
      caps: CAPS,
      urls: pendingUrls,
      beginLoad: () => ++loadSeq,
      isCurrent: (seq) => seq === loadSeq,
      createObjectURL: (f) => URL.createObjectURL(f),
      makeImage: () => new Image(),
      ensureTemplates: ensureRecognizerLoaded,
      prepare: (image) =>
        prepareImageSource(image, CAPS.WORKING_MAX_SIDE, CAPS.WORKING_MAX_PIXELS),
      messages: {
        notImage: t("importModal.notAnImage"),
        tooLarge: t("importModal.fileTooLarge"),
        imageTooLarge: t("importModal.imageTooLarge"),
        recognitionFailed: t("import.recognitionFailed"),
        openImageFailed: t("import.openImageFailed"),
      },
    });
    if (!result.ok) {
      if (result.reason === "failure") {
        resetState();
        notify(result.msg, result.kind);
      } else if (result.reason === "validation") {
        notify(result.msg, result.kind);
      }
      return;
    }
    if (result.seq !== loadSeq) return;
    img = result.image;
    imgUrl = result.url;
    grid = autoDetectGrid(result.image, rows);
    templatesReady = true;
    resetLoadedFields();
    step = "calibrate";
  }

  function cancelRecognition() {
    activeAbort?.abort();
  }

  async function runRecognition() {
    if (!img || !grid || busy) return;
    const seq = loadSeq;
    const controller = new AbortController();
    activeAbort = controller;
    busy = true;
    progress = { done: 0, total: size };
    statusMsg = "";
    preview.clear();
    const result = await executeRecognitionRun({
      img,
      grid,
      size,
      signal: controller.signal,
      isCurrent: () => seq === loadSeq,
      onTemplatesReady: () => (templatesReady = true),
      onProgress: (done, total) => (progress = { done, total }),
      ensureLoaded: ensureRecognizerLoaded,
      recognize: recognizeGrid,
    });
    if (result.ok) {
      recs = result.outcome.recs;
      edited = result.outcome.edited;
      dirty = false;
      confirmClose = false;
      confirmRerun = false;
      const s = summarizeRecognition(result.outcome.recs, result.outcome.edited, size);
      statusMsg = t("importModal.recognitionSummary", { ok: formatCount(i18n.lang, s.ok), check: formatCount(i18n.lang, s.check), none: formatCount(i18n.lang, s.none), empty: formatCount(i18n.lang, s.empty) });
      notify(statusMsg, "ok");
      step = "review";
    } else if (result.reason === "error") {
      console.error(result.err);
      notify(t("import.recognitionFailed"), "warn");
    }
    if (seq === loadSeq) {
      busy = false;
      activeAbort = null;
    }
  }

  function finishClose() {
    resetState();
    if (openerEl && document.contains(openerEl)) openerEl.focus();
    onClose();
  }

  function requestClose() {
    if (busy) return;
    if (dirty || gridDirty) {
      confirmRerun = false;
      confirmClose = true;
      return;
    }
    finishClose();
  }

  function requestRerun() {
    if (busy) return;
    if (dirty) {
      confirmClose = false;
      confirmRerun = true;
      return;
    }
    preview.clear();
    dirty = false;
    step = "calibrate";
  }

  function onEscape() {
    if (confirmClose || confirmRerun) {
      confirmClose = false;
      confirmRerun = false;
      return;
    }
    if (busy) {
      cancelRecognition();
      return;
    }
    requestClose();
  }

  function onShellKeyDown(e: KeyboardEvent) {
    if (!shellEl) return;
    trapFocus(e, shellEl, document.activeElement);
  }
</script>

<ImportModalWindowEvents
  {open}
  {busy}
  {step}
  onFile={loadFile}
  onEscape={onEscape}
/>

{#if open}
  <div
    class="animate-backdrop-in bg-black/70 fixed inset-0 z-[1000] flex items-center justify-center p-2 md:p-[18px]"
    role="presentation"
    onmousedown={(e) => {
      if (!busy && e.target === e.currentTarget) requestClose();
    }}
  >
    <div
      bind:this={shellEl}
      class="panel-card animate-modal-in relative flex max-h-[calc(100dvh-36px)] w-[min(1180px,100%)] flex-col overflow-hidden max-md:h-[calc(100dvh-16px)] max-md:max-h-[calc(100dvh-16px)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabindex="-1"
      onkeydown={onShellKeyDown}
    >
      <div class="sr-only" role="status" aria-live="polite">{statusMsg}</div>
      
      

      <ImportModalHeader
        {titleId}
        {step}
        {hiveTitle}
        {size}
        {rows}
        {busy}
        onClose={requestClose}
        bind:titleEl
      />

      <ImportModalConfirm
        {confirmClose}
        {confirmRerun}
        onDiscardClose={finishClose}
        onDiscardRerun={() => {
          confirmRerun = false;
          preview.clear();
          dirty = false;
          step = "calibrate";
        }}
        onKeepEditing={() => {
          confirmClose = false;
          confirmRerun = false;
        }}
      />

      {#if step === "calibrate" && busy}
        <ImportModalProgress {progress} {progressPct} onCancel={cancelRecognition} />
      {/if}

      <div class="overflow-y-auto px-3 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:px-5">
        {#if step === "upload"}
          <ImportUploadStep onFile={loadFile} />
        {:else if step === "calibrate" && img && imgUrl && grid}
          <ImportCalibrateStep
            {img}
            {imgUrl}
            {grid}
            {rows}
            {natural}
            {busy}
            gridState={gridSource}
            {loadSeq}
            onGridChange={(g, source) => {
              gridDirty = true;
              gridSource = source;
              grid = g;
            }}
            onTemplatesReady={() => (templatesReady = true)}
            onNotify={notify}
            onRun={runRecognition}
            onClose={requestClose}
          />
        {:else if step === "review" && img && imgUrl && grid}
          <ImportReview
            {hiveId}
            img={img as HTMLImageElement}
            {imgUrl}
            {grid}
            {size}
            {recs}
            initialEdited={edited}
            onApply={(cells) => {
              onApply(cells);
              finishClose();
            }}
            onClose={requestClose}
            onRerun={requestRerun}
            colorCheckFor={(idx, bee) => preview.colorCheckFor(idx, bee)}
            cropPreviewFor={(idx) => preview.cropPreviewFor(idx)}
            onDirtyChange={(v) => (dirty = v)}
          />
        {/if}
      </div>
    </div>
  </div>
{/if}
