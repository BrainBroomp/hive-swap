<script lang="ts">
  import { cellCenter, emptyCells } from "../lib/hive";
  import type { Cell } from "../lib/hive";
  import {
    autoDetectGrid,
    colorCheckForBee,
    defaultGrid,
    ensureRecognizerLoaded,
    recognizeGrid,
    refineGrid,
    summarizeRecognition,
  } from "../lib/recognize";
  import type {
    CellRecognition,
    ColorCheck,
    GridParams,
  } from "../lib/recognize";
  import { i18n, t, tr } from "../lib/i18n.svelte";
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

  type Step = "upload" | "calibrate" | "review";

  const MAX_FILE_BYTES = 25 * 1024 * 1024;
  const MAX_PIXELS = 40_000_000;
  const MAX_SIDE = 8192;
  const COLOR_CACHE_LIMIT = 50;

  const uid = $props.id();
  const titleId = "import-title-" + uid;

  const btnBase =
    "inline-flex items-center justify-center gap-1.5 rounded-control border border-transparent px-4 py-[9px] text-[13.5px] font-extrabold leading-[1.2] whitespace-nowrap no-underline transition duration-[120ms] hover:not-disabled:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed disabled:grayscale-[0.3] [@media(pointer:coarse)]:min-h-11";
  const btnPrimary =
    btnBase +
    " bg-gold text-gold-ink hover:not-disabled:brightness-105";
  const btnGhost =
    btnBase +
    " border-line-2 bg-panel-2 text-text hover:not-disabled:border-line-strong hover:not-disabled:text-text-bright";
  const btnGhostSm =
    btnGhost + " px-[11px] py-1.5 text-[12.5px] rounded-md";
  const btnDangerGhost =
    btnGhost + " text-rose-soft hover:not-disabled:border-rose/50";
  const iconBtn =
    "grid size-11 rotate-3 place-items-center rounded-full border-2 border-line bg-gold text-gold-ink transition duration-[120ms] hover:-rotate-3 hover:not-disabled:brightness-105 disabled:opacity-35";
  const kbdCls =
    "rounded-[5px] border border-line-2 bg-white/10 px-[5px] py-px text-[11px] font-extrabold";

  const openerEl =
    typeof document !== "undefined" &&
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  let step = $state<Step>("upload");
  let img = $state.raw<HTMLImageElement | null>(null);
  let imgUrl = $state<string | null>(null);
  let grid = $state<GridParams | null>(null);
  let recs = $state<(CellRecognition | null)[]>(new Array(50).fill(null));
  let edited = $state<Cell[]>(emptyCells());
  let busy = $state(false);
  let progress = $state({ done: 0, total: 0 });
  let dirty = $state(false);
  let gridDirty = $state(false);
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
  const natural = $derived(
    img ? { w: img.naturalWidth, h: img.naturalHeight } : { w: 0, h: 0 },
  );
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
    progress = { done: 0, total: 0 };
    dirty = false;
    gridDirty = false;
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
        tr(
          "Это не изображение. Нужен PNG/JPG/WebP со скриншотом хайва.",
          "That is not an image. A PNG/JPG/WebP screenshot of the hive is required.",
        ),
        "warn",
      );
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      notify(
        tr(
          "Файл больше 25 МБ — выберите меньший скриншот.",
          "File is larger than 25 MB — choose a smaller screenshot.",
        ),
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
          tr(
            "Слишком большое изображение: максимум 8192 px по стороне и 40 млн пикселей.",
            "Image is too large: max 8192 px per side and 40 million pixels.",
          ),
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
      // Only now that the new image decoded, passed limits and templates are
      // ready is it safe to release the previous object URL.
      revokePendingUrls(url);
      img = image;
      imgUrl = url;
      grid = autoDetectGrid(image, rows);
      templatesReady = true;
      recs = new Array(50).fill(null);
      edited = emptyCells();
      busy = false;
      progress = { done: 0, total: 0 };
      dirty = false;
      gridDirty = false;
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

  async function runRecognition() {
    if (!img || !grid || busy) return;
    const seq = loadSeq;
    busy = true;
    progress = { done: 0, total: size };
    statusMsg = "";
    colorCache.clear();
    try {
      await ensureRecognizerLoaded();
      templatesReady = true;
      if (seq !== loadSeq || !img || !grid) return;
      const outcome = await recognizeGrid(img, grid, size, (done, total) => {
        if (seq === loadSeq) progress = { done, total };
      });
      if (seq !== loadSeq) return;
      recs = outcome.recs;
      edited = outcome.edited;
      dirty = false;
      confirmClose = false;
      confirmRerun = false;
      const s = summarizeRecognition(outcome.recs, outcome.edited, size);
      statusMsg = tr(
        `Распознавание завершено: ${s.ok} уверенно, ${s.check} проверить, ${s.none} не распознано, ${s.empty} пусто.`,
        `Recognition complete: ${s.ok} confident, ${s.check} to check, ${s.none} not recognized, ${s.empty} empty.`,
      );
      notify(statusMsg, "ok");
      step = "review";
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error(err);
      notify(t("import.recognitionFailed"), "warn");
    } finally {
      if (seq === loadSeq) busy = false;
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
    if (busy) return;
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
            {tr(
              "Импорт из скриншота · " + hiveTitle,
              "Screenshot import · " + hiveTitle,
            )}
          </div>
          <h2
            bind:this={titleEl}
            id={titleId}
            tabindex="-1"
            class="mt-1 text-[20px] leading-tight font-semibold text-text outline-none"
          >
            {stepTitle}
          </h2>
          <ol class="mt-2 flex items-center gap-1.5" aria-label={tr('Шаги импорта', 'Import steps')}>
            <li class="flex items-center gap-1.5" aria-current={step === 'upload' ? 'step' : undefined}><span class="h-1.5 w-8 rounded-full {step === 'upload' ? 'bg-gold' : 'bg-text/25'}"></span><span class="text-[11px] font-bold {step === 'upload' ? 'text-text' : 'text-muted max-xs:hidden'}">{t('import.stepUpload')}</span></li>
            <li class="flex items-center gap-1.5" aria-current={step === 'calibrate' ? 'step' : undefined}><span class="h-1.5 w-8 rounded-full {(step === 'calibrate' || step === 'review') ? 'bg-gold' : 'bg-text/25'}"></span><span class="text-[11px] font-bold {(step === 'calibrate' || step === 'review') ? 'text-text' : 'text-muted max-xs:hidden'}">{t('import.stepCalibrate')}</span></li>
            <li class="flex items-center gap-1.5" aria-current={step === 'review' ? 'step' : undefined}><span class="h-1.5 w-8 rounded-full {step === 'review' ? 'bg-gold' : 'bg-text/25'}"></span><span class="text-[11px] font-bold {step === 'review' ? 'text-text' : 'text-muted max-xs:hidden'}">{t('import.stepReview')}</span></li>
          </ol>
        </div>
        <div class="flex items-center gap-2">
          <span class="chip !cursor-default tabular-nums max-xs:hidden">
            {tr(
              size + " слотов · " + rows + " рядов",
              size + " slots · " + rows + " rows",
            )}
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
          aria-label={tr("Подтверждение", "Confirmation")}
        >
          <span class="text-[12.5px] font-bold text-danger-soft">
            {confirmClose
              ? tr(
                  "Есть несохранённые правки. Отменить их и закрыть?",
                  "You have unsaved edits. Discard them and close?",
                )
              : tr(
                  "Отменить правки и вернуться к настройке сетки?",
                  "Discard edits and return to grid alignment?",
                )}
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
                ? tr("Отменить и закрыть", "Discard & close")
                : tr("Отменить и перейти к сетке", "Discard & recalibrate")}
            </button>
            <button
              type="button"
              class={btnGhostSm}
              onclick={() => {
                confirmClose = false;
                confirmRerun = false;
              }}
            >
              {tr("Оставить правки", "Keep editing")}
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
            aria-valuetext={tr(
              `Распознаём пчёлок… ${progressPct}%`,
              `Recognizing bees… ${progressPct}%`,
            )}
          >
            <div class="mb-1.5 text-xs font-bold tabular-nums text-text">
              {tr(
                `Распознаём пчёлок… ${progressPct}%`,
                `Recognizing bees… ${progressPct}%`,
              )}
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
                {tr(
                  "Как сделать скриншот, чтобы пчёлы распознались",
                  "How to take a screenshot so bees are recognized",
                )}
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
                      {tr(
                        "Снимите все биквипы с пчёл",
                        "Take off all beequips from your bees",
                      )}
                    </b>
                    <span
                      class="mt-0.5 block text-[11.5px] font-semibold text-gold-ink/70"
                    >
                      {tr(
                        "Биквипы закрывают морды пчёл, и распознавание ошибается.",
                        "Bequips cover bee faces and make recognition guess wrong.",
                      )}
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
                      {tr(
                        "Войдите в просмотр хайва (Hive View) и снимите весь экран",
                        "Enter Hive View and capture the whole screen",
                      )}
                    </b>
                    <span
                      class="mt-0.5 block text-[11.5px] font-semibold text-gold-ink/70"
                    >
                      {tr(
                        "Не одного окна и не части экрана — нужен весь экран целиком, как в игре.",
                        "Not a single window or a part of the screen — the full screen, straight from the game.",
                      )}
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
                      {tr(
                        "Не обрезайте хайв и заранее выберите число слотов",
                        "Do not crop the hive and pick the slot count first",
                      )}
                    </b>
                    <span
                      class="mt-0.5 block text-[11.5px] font-semibold text-gold-ink/70"
                    >
                      {tr(
                        "Число слотов (25–50) выбирается вверху планировщика — сетка строится по нижним рядам.",
                        "Pick the slot count (25–50) at the top of the planner — the grid is built from the bottom rows.",
                      )}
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
              aria-label={tr(
                "Выбрать файл скриншота",
                "Choose a screenshot file",
              )}
            />

            <div
              class="flex min-h-[190px] flex-col items-center justify-center gap-2 rounded-md border border-dashed border-line-2 px-[18px] py-5 text-center transition-colors duration-[120ms] hover:border-gold {dragOver
                ? 'border-gold bg-panel-3'
                : 'bg-panel-2'}"
              role="group"
              aria-label={tr(
                "Область загрузки скриншота",
                "Screenshot drop zone",
              )}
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
                {#if i18n.lang === "ru"}
                  или <span
                    class="text-gold-pale underline underline-offset-[3px]"
                    >выберите файл</span
                  >, или вставьте из буфера обмена (<kbd class={kbdCls}
                    >Ctrl</kbd
                  >+<kbd class={kbdCls}>V</kbd>)
                {:else}
                  or <span
                    class="text-gold-pale underline underline-offset-[3px]"
                    >choose a file</span
                  >, or paste from the clipboard (<kbd class={kbdCls}>Ctrl</kbd
                  >+<kbd class={kbdCls}>V</kbd>)
                {/if}
              </p>
              <button
                type="button"
                class={btnPrimary}
                onclick={() => fileRef?.click()}
              >
                {tr("Выбрать файл", "Choose file")}
              </button>
              <p class="text-muted max-w-[640px] text-[12px] leading-[1.45]">
                {tr(
                  "Лучше всего — полный скриншот вида хайва, как в игре (PNG, JPG, WebP, до 25 МБ). Картинка обрабатывается только в вашем браузере и никуда не загружается.",
                  "Best is a full Hive View screenshot straight from the game (PNG, JPG, WebP, up to 25 MB). The image is processed only in your browser and never uploaded.",
                )}
              </p>
            </div>
          </div>
        {:else if step === "calibrate" && img && imgUrl && grid}
          <ImportCalibration
            {imgUrl}
            {grid}
            {rows}
            {busy}
            onGridChange={(g) => {
              gridDirty = true;
              grid = g;
            }}
            onSnap={() => {
              if (img && grid) {
                gridDirty = true;
                grid = refineGrid(img, rows, grid);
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
              grid = autoDetectGrid(img, rows);
            }}
            onCenter={() => {
              gridDirty = true;
              grid = defaultGrid(natural.w, natural.h, rows);
            }}
            onRun={runRecognition}
            onClose={requestClose}
          />
        {:else if step === "review" && img && imgUrl && grid}
          <ImportReview
            {hiveId}
            {img}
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
