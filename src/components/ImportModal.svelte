<script lang="ts">
  import { cellCenter, emptyCells } from "../lib/hive";
  import { importBtnDangerGhost as btnDangerGhost, importBtnGhostSm as btnGhostSm, importBtnPrimary as btnPrimary, importIconBtn as iconBtn } from "../lib/uiStyle";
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
  import { formatCount, i18n, PLURAL_FORMS, t, type Lang, type PluralForms } from "../lib/i18n.svelte";
  import { pushToast } from "../lib/toasts.svelte";
  import type { ToastKind } from "../lib/uiTypes";
  import ImportCalibration from "./ImportCalibration.svelte";
  import ImportReview from "./ImportReview.svelte";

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

  const ROWS: Record<Lang, PluralForms> = {
    en: { one: 'row', other: 'rows' },
    ru: { one: 'ряд', few: 'ряда', many: 'рядов', other: 'рядов' },
  };

  type Step = "upload" | "calibrate" | "review";

  const MAX_FILE_BYTES = 25 * 1024 * 1024;
  // Coarse pointers get a tighter input cap; every device downscales to a
  // bounded working source before the RGBA snapshot (QR-14 / 24 F2).
  const coarsePointer =
    typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const MAX_PIXELS = coarsePointer ? 12_000_000 : 40_000_000;
  const MAX_SIDE = coarsePointer ? 4096 : 8192;
  const WORKING_MAX_SIDE = 2048;
  const WORKING_MAX_PIXELS = 4_000_000;
  const COLOR_CACHE_LIMIT = 50;

  const uid = $props.id();
  const titleId = "import-title-" + uid;

  const kbdCls =
    "rounded-[5px] border border-line-2 bg-white/10 px-[5px] py-px text-[11px] font-extrabold";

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
  let dragOver = $state(false);
  let confirmClose = $state(false);
  let confirmRerun = $state(false);
  let statusMsg = $state("");

  let shellEl = $state<HTMLDivElement | undefined>();
  let titleEl = $state<HTMLHeadingElement | undefined>();
  let fileRef = $state<HTMLInputElement | undefined>();

  const pendingUrls = new Set<string>();
  let currentUrl: string | null = null;
  let loadSeq = 0;
  const colorCache = new Map<string, ColorCheck | null>();

  const rows = $derived(Math.round(size / 5));
  const natural = $derived(img ? sourceSize(img) : { w: 0, h: 0 });
  const progressPct = $derived(
    progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0,
  );

  type NotifyKind = ToastKind | "error";

  function notify(msg: string, kind: NotifyKind = "info") {
    if (onToast) onToast(msg, kind === "error" ? "warn" : kind);
    else pushToast(msg, kind === "ok" ? "info" : kind);
  }

  function revokePendingUrls(keep?: string) {
    for (const u of pendingUrls) {
      if (u === keep) continue;
      URL.revokeObjectURL(u);
      pendingUrls.delete(u);
      if (currentUrl === u) currentUrl = null;
    }
  }

  function revokeUrl() {
    revokePendingUrls();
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
    dragOver = false;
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
    if (!file.type.startsWith("image/")) {
      notify(
        t("importModal.notAnImage"),
        "warn",
      );
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      notify(
        t("importModal.fileTooLarge"),
        "error",
      );
      return;
    }
    const seq = ++loadSeq;
    const url = URL.createObjectURL(file);
    pendingUrls.add(url);
    currentUrl = url;
    const image = new Image();
    const fail = (msg: string, kind: NotifyKind = "warn") => {
      if (seq !== loadSeq) return;
      // Consistent reset on failure: release the failed URL and the previous
      // one, then return to upload with no stale img/grid/step left behind.
      revokePendingUrls();
      resetState();
      notify(msg, kind);
    };
    image.onload = async () => {
      // Out-of-order load: let the active load or resetState own cleanup.
      if (seq !== loadSeq) return;
      const w = image.naturalWidth;
      const h = image.naturalHeight;
      if (w * h > MAX_PIXELS || w > MAX_SIDE || h > MAX_SIDE) {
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
      const working = prepareImageSource(image, WORKING_MAX_SIDE, WORKING_MAX_PIXELS);
      // Only now that the new image decoded, passed limits and templates are
      // ready is it safe to release the previous object URL.
      revokePendingUrls(url);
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
    const el = e.target as HTMLElement | null;
    if (
      el &&
      (el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        el.isContentEditable)
    ) {
      return;
    }
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const it of items) {
      if (it.kind === "file" && it.type.startsWith("image/")) {
        const f = it.getAsFile();
        if (f) {
          e.preventDefault();
          loadFile(f);
          break;
        }
      }
    }
  }

  function onDropFile(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    const f = e.dataTransfer?.files?.[0];
    if (f) loadFile(f);
  }

  function onFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    if (f) loadFile(f);
    input.value = "";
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
    dragOver = false;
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
    if (colorCache.size >= COLOR_CACHE_LIMIT) {
      const oldest = colorCache.keys().next().value;
      if (oldest !== undefined) colorCache.delete(oldest);
    }
    colorCache.set(key, result);
    return result;
  }

  function cropPreviewFor(idx: number): string | null {
    if (!img || !grid) return null;
    const { x, y } = cellCenter(idx, rows, grid);
    const c = document.createElement("canvas");
    c.width = 132;
    c.height = 132;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    const s = 0.8 * grid.ch;
    ctx.fillStyle = "#20160a";
    ctx.fillRect(0, 0, 132, 132);
    ctx.drawImage(img, x - s / 2, y - s / 2, s, s, 0, 0, 132, 132);
    return c.toDataURL("image/png");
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
    const items = [
      ...shellEl.querySelectorAll<HTMLElement>(
        'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((el) => el.offsetParent !== null || el === document.activeElement);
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

  const stepTitle = $derived(
    step === "upload"
      ? t("import.stepUpload")
      : step === "calibrate"
        ? t("import.stepCalibrate")
        : t("import.stepReview"),
  );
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
      
      

      <header
        class="border-line flex items-start justify-between gap-3 border-b px-3 pt-[18px] pb-3 md:px-5"
      >
        <div class="min-w-0">
          <div class="eyebrow">
            {t("importModal.eyebrow", { title: hiveTitle })}
          </div>
          <h2
            bind:this={titleEl}
            id={titleId}
            tabindex="-1"
            class="mt-1 text-[20px] leading-tight font-semibold text-text outline-none"
          >
            {stepTitle}
          </h2>
          <ol class="mt-2 flex items-center gap-1.5" aria-label={t("importModal.stepsAria")}>
            <li class="flex items-center gap-1.5" aria-current={step === 'upload' ? 'step' : undefined}><span class="h-1.5 w-8 rounded-full {step === 'upload' ? 'bg-gold' : 'bg-text/25'}"></span><span class="text-[11px] font-bold {step === 'upload' ? 'text-text' : 'text-muted max-xs:hidden'}">{t('import.stepUpload')}</span></li>
            <li class="flex items-center gap-1.5" aria-current={step === 'calibrate' ? 'step' : undefined}><span class="h-1.5 w-8 rounded-full {(step === 'calibrate' || step === 'review') ? 'bg-gold' : 'bg-text/25'}"></span><span class="text-[11px] font-bold {(step === 'calibrate' || step === 'review') ? 'text-text' : 'text-muted max-xs:hidden'}">{t('import.stepCalibrate')}</span></li>
            <li class="flex items-center gap-1.5" aria-current={step === 'review' ? 'step' : undefined}><span class="h-1.5 w-8 rounded-full {step === 'review' ? 'bg-gold' : 'bg-text/25'}"></span><span class="text-[11px] font-bold {step === 'review' ? 'text-text' : 'text-muted max-xs:hidden'}">{t('import.stepReview')}</span></li>
          </ol>
        </div>
        <div class="flex items-center gap-2">
          <span class="chip !cursor-default tabular-nums max-xs:hidden">
            {t("importModal.sizeRows", { size: formatCount(i18n.lang, size, PLURAL_FORMS.slots[i18n.lang]), rows: formatCount(i18n.lang, rows, ROWS[i18n.lang]) })}
          </span>
          <button
            type="button"
            class={iconBtn}
            onclick={requestClose}
            disabled={busy}
            title={t("action.close")}
            aria-label={t("action.close")}
          >
            <svg
              class="size-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </header>

      {#if confirmClose || confirmRerun}
        <div
          class="border-danger/50 bg-panel-2/70 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 md:px-5"
          role="group"
          aria-label={t("import.confirmation")}
        >
          <span class="text-[12.5px] font-bold text-danger-soft">
            {confirmClose
              ? t("importModal.discardCloseWarning")
              : t("importModal.discardRecalibrateWarning")}
          </span>
          <div class="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              class={btnDangerGhost +
                " rounded-md px-[11px] py-1.5 text-[12.5px]"}
              onclick={() => {
                if (confirmClose) finishClose();
                else {
                  confirmRerun = false;
                  colorCache.clear();
                  dirty = false;
                  step = "calibrate";
                }
              }}
            >
              {confirmClose
                ? t("importModal.discardClose")
                : t("importModal.discardRecalibrate")}
            </button>
            <button
              type="button"
              class={btnGhostSm}
              onclick={() => {
                confirmClose = false;
                confirmRerun = false;
              }}
            >
              {t("importModal.keepEditing")}
            </button>
          </div>
        </div>
      {/if}

      {#if step === "calibrate" && busy}
        <div class="border-line border-b px-3 py-2 md:px-5">
          <div
            class="rounded-control border-line border bg-panel-2/70 px-[11px] py-[9px]"
            role="progressbar"
            aria-label={t("import.recognizing")}
            aria-valuenow={progress.done}
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuetext={t("importModal.recognizingPct", { pct: formatCount(i18n.lang, progressPct) })}
          >
            <div class="mb-1.5 flex items-center justify-between gap-2 text-xs font-bold tabular-nums text-text">
              <span>{t("importModal.recognizingPct", { pct: formatCount(i18n.lang, progressPct) })}</span>
              <button
                type="button"
                class={btnGhostSm}
                onclick={cancelRecognition}
              >
                {t("action.cancel")}
              </button>
            </div>
            <div class="h-[7px] overflow-hidden rounded-full bg-text/15">
              <div
                class="h-full rounded-full bg-gold transition-[width] duration-[120ms]"
                style="width:{progressPct}%"
              ></div>
            </div>
          </div>
        </div>
      {/if}

      <div class="overflow-y-auto px-3 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] md:px-5">
        {#if step === "upload"}
          <div class="flex flex-col gap-3">
            <div
              class="relative rounded-md border border-gold/50 bg-gold/10 px-4 py-3.5 text-text"
            >
              
              <div
                class="flex items-center gap-2 pt-1 text-[15px] leading-snug font-semibold text-gold-soft"
              >
                <svg class="size-5 flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h3l2-2h6l2 2h3v12H4V7Z" /><circle cx="12" cy="13" r="3.5" /></svg>
                {t("importModal.guideTitle")}
              </div>
              <ol
                class="mt-2.5 grid list-none grid-cols-1 gap-2 p-0 lg:grid-cols-3"
              >
                <li
                  class="flex items-start gap-[9px] rounded-md border border-line-2 bg-panel-2 px-2.5 py-[9px] text-[12.5px] leading-[1.4] text-muted"
                >
                  <span
                    class=" grid size-[26px] flex-none place-items-center rounded-full bg-gold-ink text-[19px] font-semibold leading-none text-gold-pale"
                    >1</span
                  >
                  <span>
                    <b class="block text-[13px] font-extrabold text-gold-ink">
                      {t("importModal.guideStep1Title")}
                    </b>
                    <span
                      class="mt-0.5 block text-[11.5px] font-semibold text-gold-ink/70"
                    >
                      {t("importModal.guideStep1Detail")}
                    </span>
                  </span>
                </li>
                <li
                  class="flex items-start gap-[9px] rounded-md border border-line-2 bg-panel-2 px-2.5 py-[9px] text-[12.5px] leading-[1.4] text-muted"
                >
                  <span
                    class=" grid size-[26px] flex-none place-items-center rounded-full bg-gold-ink text-[19px] font-semibold leading-none text-gold-pale"
                    >2</span
                  >
                  <span>
                    <b class="block text-[13px] font-extrabold text-gold-ink">
                      {t("importModal.guideStep2Title")}
                    </b>
                    <span
                      class="mt-0.5 block text-[11.5px] font-semibold text-gold-ink/70"
                    >
                      {t("importModal.guideStep2Detail")}
                    </span>
                  </span>
                </li>
                <li
                  class="flex items-start gap-[9px] rounded-md border border-line-2 bg-panel-2 px-2.5 py-[9px] text-[12.5px] leading-[1.4] text-muted"
                >
                  <span
                    class=" grid size-[26px] flex-none place-items-center rounded-full bg-gold-ink text-[19px] font-semibold leading-none text-gold-pale"
                    >3</span
                  >
                  <span>
                    <b class="block text-[13px] font-extrabold text-gold-ink">
                      {t("importModal.guideStep3Title")}
                    </b>
                    <span
                      class="mt-0.5 block text-[11.5px] font-semibold text-gold-ink/70"
                    >
                      {t("importModal.guideStep3Detail")}
                    </span>
                  </span>
                </li>
              </ol>
            </div>

            <input
              bind:this={fileRef}
              type="file"
              accept="image/*"
              class="hidden"
              onchange={onFileChange}
              aria-label={t("importModal.chooseScreenshotAria")}
            />

            <div
              class="flex min-h-[190px] flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line-2 px-[18px] py-5 text-center transition-colors duration-[120ms] hover:border-gold {dragOver
                ? 'border-gold bg-panel-3'
                : 'bg-panel-2'}"
              role="group"
              aria-label={t("importModal.dropZoneAria")}
              data-over={dragOver}
              ondragover={(e) => {
                e.preventDefault();
                dragOver = true;
              }}
              ondragleave={() => (dragOver = false)}
              ondrop={onDropFile}
            >
              <div
                class="grid size-[70px] place-items-center rounded-md border border-line-2 bg-panel text-gold-soft"
              >
                <svg
                  width="40"
                  height="40"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M4 15.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5M12 4v11m0-11L8 8m4-4 4 4"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </div>
              <h3 class="text-text-bright text-[17px] font-bold">
                {t("import.dropScreenshot")}
              </h3>
              <p class="text-[13.5px] text-muted">
                {t("importModal.dropOrLead")}<span
                  class="text-gold-pale underline underline-offset-[3px]"
                  >{t("importModal.dropOrFile")}</span
                >{t("importModal.dropOrTail")}<kbd class={kbdCls}>Ctrl</kbd
                >+<kbd class={kbdCls}>V</kbd>)
              </p>
              <button
                type="button"
                class={btnPrimary}
                onclick={() => fileRef?.click()}
              >
                {t("importModal.chooseFile")}
              </button>
              <p class="text-muted max-w-[640px] text-[12px] leading-[1.45]">
                {t("importModal.uploadHint")}
              </p>
            </div>
          </div>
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
                const delta = Math.max(
                  Math.abs(refined.cx - before.cx),
                  Math.abs(refined.cy - before.cy),
                  Math.abs(refined.cw - before.cw),
                  Math.abs(refined.ch - before.ch),
                );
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
