<script lang="ts">
  import { cellCenter, emptyCells } from "../lib/hive";
  import type { Cell } from "../lib/hive";
  import {
    autoDetectGrid,
    colorCheckForBee,
    defaultGrid,
    ensureRecognizerLoaded,
    prepareImageSource,
    recognizeGrid,
    refineGrid,
    sourceSize,
    summarizeRecognition,
  } from "../lib/recognize";
  import type {
    CellRecognition,
    ColorCheck,
    GridParams,
    ImageSource,
  } from "../lib/recognize";
  import { formatCount, i18n, t } from "../lib/i18n.svelte";
  import {
    BoundedCache,
    clipboardImageFile,
    cropPreviewDataUrl,
    exceedsImageCaps,
    focusableIn,
    gridDelta,
    importCapsForPointer,
    isEditableTarget,
    PendingObjectUrls,
    progressPercent,
    validateImportFile,
    type ImportStep,
  } from "../lib/importFlow";
  import { pushToast } from "../lib/toasts.svelte";
  import type { ToastKind } from "../lib/uiTypes";
  import ImportCalibration from "./ImportCalibration.svelte";
  import ImportModalConfirm from "./ImportModalConfirm.svelte";
  import ImportModalHeader from "./ImportModalHeader.svelte";
  import ImportModalProgress from "./ImportModalProgress.svelte";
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

  type Step = ImportStep;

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

  let step = $state<Step>("upload");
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
  const colorCache = new BoundedCache<string, ColorCheck | null>(CAPS.COLOR_CACHE_LIMIT);

  const rows = $derived(Math.round(size / 5));
  const natural = $derived(img ? sourceSize(img) : { w: 0, h: 0 });
  const progressPct = $derived(progressPercent(progress.done, progress.total));

  type NotifyKind = ToastKind | "error";

  function notify(msg: string, kind: NotifyKind = "info") {
    if (onToast) onToast(msg, kind === "error" ? "warn" : kind);
    else pushToast(msg, kind === "ok" ? "info" : kind);
  }

  function revokeUrl() {
    pendingUrls.clear();
  }

  function resetState() {
    revokeUrl();
    loadSeq++;
    step = "upload";
    img = null;
    imgUrl = null;
    grid = null;
    recs = new Array(50).fill(null);
    edited = emptyCells();
    busy = false;
    activeAbort?.abort();
    activeAbort = null;
    progress = { done: 0, total: 0 };
    dirty = false;
    gridDirty = false;
    gridSource = 'auto';
    templatesReady = false;
    confirmClose = false;
    confirmRerun = false;
    statusMsg = "";
    colorCache.clear();
  }

  // Object URLs are released on replace, on error, on close and on unmount.
  $effect(() => {
    if (!open) {
      resetState();
      return;
    }
    return () => revokeUrl();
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

  function loadFile(file: File) {
    const kind = validateImportFile(file, CAPS.MAX_FILE_BYTES);
    if (kind === "notImage") {
      notify(t("importModal.notAnImage"), "warn");
      return;
    }
    if (kind === "tooLarge") {
      notify(t("importModal.fileTooLarge"), "error");
      return;
    }
    const seq = ++loadSeq;
    const url = URL.createObjectURL(file);
    pendingUrls.add(url);
    const image = new Image();
    const fail = (msg: string, kind: NotifyKind = "warn") => {
      if (seq !== loadSeq) return;
      // Consistent reset on failure: release the failed URL and the previous
      // one, then return to upload with no stale img/grid/step left behind.
      pendingUrls.clear();
      resetState();
      notify(msg, kind);
    };
    image.onload = async () => {
      // Out-of-order load: let the active load or resetState own cleanup.
      if (seq !== loadSeq) return;
      const w = image.naturalWidth;
      const h = image.naturalHeight;
      if (exceedsImageCaps(w, h, CAPS)) {
        fail(
          t("importModal.imageTooLarge"),
          "error",
        );
        return;
      }
      // Templates must be decoded before any template-dependent auto-detection;
      // otherwise autoDetectGrid scores every hypothesis 0 and falls back to
      // the shape-agnostic default grid.
      try {
        await ensureRecognizerLoaded();
      } catch (err) {
        console.error(err);
        fail(t("import.recognitionFailed"), "error");
        return;
      }
      if (seq !== loadSeq) return;
      // Downscale before any RGBA snapshot so the working set stays bounded.
      const working = prepareImageSource(image, CAPS.WORKING_MAX_SIDE, CAPS.WORKING_MAX_PIXELS);
      // Only now that the new image decoded, passed limits and templates are
      // ready is it safe to release the previous object URL.
      pendingUrls.revokeExcept(url);
      img = working;
      imgUrl = url;
      grid = autoDetectGrid(working, rows);
      templatesReady = true;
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
      colorCache.clear();
      step = "calibrate";
    };
    image.onerror = () => fail(t("import.openImageFailed"), "warn");
    image.src = url;
  }

  function onPaste(e: ClipboardEvent) {
    if (!open || busy || (step !== "upload" && step !== "calibrate")) return;
    if (isEditableTarget(e.target)) return;
    const f = clipboardImageFile(e.clipboardData?.items ?? null);
    if (f) {
      e.preventDefault();
      loadFile(f);
    }
  }

  function onWindowDragOver(e: DragEvent) {
    if (!open) return;
    // Prevent the browser from navigating to a file dropped outside the zone.
    e.preventDefault();
  }

  function onWindowDrop(e: DragEvent) {
    if (!open) return;
    // The upload drop zone handles its own drop; elsewhere just swallow it.
    e.preventDefault();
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
    colorCache.clear();
    try {
      await ensureRecognizerLoaded();
      templatesReady = true;
      if (seq !== loadSeq || !img || !grid) return;
      const outcome = await recognizeGrid(
        img,
        grid,
        size,
        (done, total) => {
          if (seq === loadSeq) {
            progress = { done, total };
          }
        },
        { signal: controller.signal },
      );
      if (seq !== loadSeq) return;
      recs = outcome.recs;
      edited = outcome.edited;
      dirty = false;
      confirmClose = false;
      confirmRerun = false;
      const s = summarizeRecognition(outcome.recs, outcome.edited, size);
      statusMsg = t("importModal.recognitionSummary", { ok: formatCount(i18n.lang, s.ok), check: formatCount(i18n.lang, s.check), none: formatCount(i18n.lang, s.none), empty: formatCount(i18n.lang, s.empty) });
      notify(statusMsg, "ok");
      step = "review";
    } catch (err) {
      if (seq !== loadSeq) return;
      if (controller.signal.aborted) return;
      console.error(err);
      notify(t("import.recognitionFailed"), "warn");
    } finally {
      if (seq === loadSeq) {
        busy = false;
        activeAbort = null;
      }
    }
  }

  function colorCheckFor(idx: number, bee: string): ColorCheck | null {
    if (!img || !grid || !templatesReady) return null;
    const key = `${idx}|${bee}`;
    if (colorCache.has(key)) return colorCache.get(key) ?? null;
    const { x, y } = cellCenter(idx, rows, grid);
    const result = colorCheckForBee(img, x, y, grid.ch, bee);
    colorCache.set(key, result);
    return result;
  }

  function cropPreviewFor(idx: number): string | null {
    if (!img || !grid) return null;
    const { x, y } = cellCenter(idx, rows, grid);
    return cropPreviewDataUrl(img, x, y, grid.ch);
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
    colorCache.clear();
    dirty = false;
    step = "calibrate";
  }

  function onWindowKeyDown(e: KeyboardEvent) {
    if (!open || e.key !== "Escape") return;
    if (confirmClose || confirmRerun) {
      e.preventDefault();
      confirmClose = false;
      confirmRerun = false;
      return;
    }
    if (busy) {
      e.preventDefault();
      cancelRecognition();
      return;
    }
    e.preventDefault();
    requestClose();
  }

  function onShellKeyDown(e: KeyboardEvent) {
    if (e.key !== "Tab" || !shellEl) return;
    const items = focusableIn(shellEl, document.activeElement);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !shellEl.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !shellEl.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  }

</script>

<svelte:window
  onkeydown={onWindowKeyDown}
  onpaste={onPaste}
  ondragover={onWindowDragOver}
  ondrop={onWindowDrop}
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
          colorCache.clear();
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
          <ImportCalibration
            {imgUrl}
            {grid}
            {rows}
            {busy}
            gridState={gridSource}
            onGridChange={(g) => {
              gridDirty = true;
              gridSource = 'manual';
              grid = g;
            }}
            onSnap={() => {
              if (img && grid) {
                const before = grid;
                const refined = refineGrid(img, rows, before);
                const delta = gridDelta(before, refined);
                if (delta < 0.5) {
                  notify(t('importModal.snapNoChange'), 'info');
                  return;
                }
                gridDirty = true;
                gridSource = 'auto';
                grid = refined;
              }
            }}
            onAutoDetect={async () => {
              if (!img) return;
              const seq = loadSeq;
              try {
                await ensureRecognizerLoaded();
                templatesReady = true;
              } catch (err) {
                console.error(err);
                notify(t("import.recognitionFailed"), "warn");
                return;
              }
              if (seq !== loadSeq || !img) return;
              gridDirty = true;
              gridSource = 'auto';
              grid = autoDetectGrid(img, rows);
            }}
            onCenter={() => {
              gridDirty = true;
              gridSource = 'manual';
              grid = defaultGrid(natural.w, natural.h, rows);
            }}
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
            {colorCheckFor}
            {cropPreviewFor}
            onDirtyChange={(v) => (dirty = v)}
          />
        {/if}
      </div>
    </div>
  </div>
{/if}
