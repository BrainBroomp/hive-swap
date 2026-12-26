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
    hiveTitle: string;
    size: number;
    onClose: () => void;
    onApply: (cells: Cell[]) => void;
    /** Kept for compatibility with the React caller; defaults to the toast store. */
    onToast?: (text: string, kind?: ToastKind) => void;
  }

  let {
    open = true,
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
    "inline-flex items-center justify-center gap-1.5 rounded-control border border-transparent px-4 py-[9px] text-[13.5px] font-extrabold leading-[1.2] whitespace-nowrap no-underline transition duration-150 hover:not-disabled:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed disabled:grayscale-[0.3] [@media(pointer:coarse)]:min-h-11";
  const btnPrimary =
    btnBase +
    " bg-[linear-gradient(180deg,#ffd65a,#f6aa22)] text-gold-ink shadow-gold hover:not-disabled:-translate-y-px";
  const btnGhost =
    btnBase +
    " border-line-2 bg-white/[0.045] text-[#e8ddf2] hover:not-disabled:bg-white/10 hover:not-disabled:border-gold/30";
  const btnGhostSm =
    btnGhost + " px-[11px] py-1.5 text-[12.5px] rounded-[10px]";
  const btnDangerGhost =
    btnGhost + " text-rose-soft hover:not-disabled:border-rose/50";
  const iconBtn =
    "grid size-11 place-items-center rounded-[10px] border border-line-2 bg-white/[0.04] text-[#e8ddf2] transition duration-150 hover:not-disabled:bg-white/10 hover:not-disabled:border-gold/35 disabled:opacity-35";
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
  let fileName = $state("");
  let grid = $state<GridParams | null>(null);
  let recs = $state<(CellRecognition | null)[]>(new Array(50).fill(null));
  let edited = $state<Cell[]>(emptyCells());
  let busy = $state(false);
  let progress = $state({ done: 0, total: 0 });
  let dirty = $state(false);
  let dragOver = $state(false);
  let confirmClose = $state(false);
  let confirmRerun = $state(false);
  let statusMsg = $state("");

  let shellEl = $state<HTMLDivElement | undefined>();
  let titleEl = $state<HTMLHeadingElement | undefined>();
  let fileRef = $state<HTMLInputElement | undefined>();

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

  function revokeUrl() {
    if (currentUrl) {
      URL.revokeObjectURL(currentUrl);
      currentUrl = null;
    }
  }

  function resetState() {
    revokeUrl();
    loadSeq++;
    step = "upload";
    img = null;
    imgUrl = null;
    fileName = "";
    grid = null;
    recs = new Array(50).fill(null);
    edited = emptyCells();
    busy = false;
    progress = { done: 0, total: 0 };
    dirty = false;
    dragOver = false;
    confirmClose = false;
    confirmRerun = false;
    statusMsg = "";
    colorCache.clear();
  }

  // Object URL is released on replace, on error, on close and on unmount.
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
    revokeUrl();
    const seq = ++loadSeq;
    const url = URL.createObjectURL(file);
    currentUrl = url;
    const image = new Image();
    image.onload = () => {
      if (seq !== loadSeq) {
        URL.revokeObjectURL(url);
        return;
      }
      const w = image.naturalWidth;
      const h = image.naturalHeight;
      if (w * h > MAX_PIXELS || w > MAX_SIDE || h > MAX_SIDE) {
        URL.revokeObjectURL(url);
        currentUrl = null;
        notify(
          tr(
            "Слишком большое изображение: максимум 8192 px по стороне и 40 млн пикселей.",
            "Image is too large: max 8192 px per side and 40 million pixels.",
          ),
          "error",
        );
        return;
      }
      img = image;
      imgUrl = url;
      fileName = file.name || tr("скриншот из буфера", "clipboard screenshot");
      grid = autoDetectGrid(image, rows);
      recs = new Array(50).fill(null);
      edited = emptyCells();
      busy = false;
      progress = { done: 0, total: 0 };
      dirty = false;
      confirmClose = false;
      confirmRerun = false;
      statusMsg = "";
      colorCache.clear();
      step = "calibrate";
    };
    image.onerror = () => {
      if (seq !== loadSeq) {
        URL.revokeObjectURL(url);
        return;
      }
      URL.revokeObjectURL(url);
      currentUrl = null;
      notify(t("import.openImageFailed"), "warn");
    };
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

  async function runRecognition() {
    if (!img || !grid || busy) return;
    busy = true;
    progress = { done: 0, total: size };
    statusMsg = "";
    colorCache.clear();
    try {
      await ensureRecognizerLoaded();
      const outcome = await recognizeGrid(img, grid, size, (done, total) => {
        progress = { done, total };
      });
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
      console.error(err);
      notify(t("import.recognitionFailed"), "warn");
    } finally {
      busy = false;
    }
  }

  function colorCheckFor(idx: number, bee: string): ColorCheck | null {
    if (!img || !grid) return null;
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
    if (dirty && step === "review") {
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

<svelte:window onkeydown={onWindowKeyDown} onpaste={onPaste} />

{#if open}
  <div
    class="animate-backdrop-in bg-ink/80 fixed inset-0 z-[1000] flex items-center justify-center p-2 backdrop-blur-[8px] md:p-[18px]"
    role="presentation"
    onmousedown={(e) => {
      if (!busy && e.target === e.currentTarget) requestClose();
    }}
  >
    <div
      bind:this={shellEl}
      class="animate-modal-in rounded-modal border-line-strong shadow-pop flex max-h-[calc(100dvh-36px)] w-[min(1180px,100%)] flex-col overflow-hidden border bg-[linear-gradient(180deg,#1c142c,#130d20)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabindex="-1"
      onkeydown={onShellKeyDown}
    >
      <div class="sr-only" role="status" aria-live="polite">{statusMsg}</div>

      <header
        class="border-line-2 flex items-start justify-between gap-3 border-b px-3 pt-[15px] pb-3 md:px-5"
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
            class="font-display mt-[3px] text-[19px] outline-none"
          >
            {stepTitle}
          </h2>
        </div>
        <div class="flex items-center gap-2">
          <span class="chip !cursor-default tabular-nums">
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
          class="border-hazard/40 bg-hazard/10 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5 md:px-5"
          role="group"
          aria-label={tr("Подтверждение", "Confirmation")}
        >
          <span class="text-hazard-soft text-[12.5px] font-bold">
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
                " rounded-[10px] px-[11px] py-1.5 text-[12.5px]"}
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
        <div class="border-line-2 border-b px-3 py-2 md:px-5">
          <div
            class="rounded-control border-line-2 border bg-black/30 px-[11px] py-[9px]"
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
            <div class="text-gold-soft mb-1.5 text-xs font-bold tabular-nums">
              {tr(
                `Распознаём пчёлок… ${progressPct}%`,
                `Recognizing bees… ${progressPct}%`,
              )}
            </div>
            <div class="h-[7px] overflow-hidden rounded-full bg-white/[0.08]">
              <div
                class="h-full rounded-full bg-[linear-gradient(90deg,#ffcf4a,#ff9d2e)] transition-[width] duration-150"
                style="width:{progressPct}%"
              ></div>
            </div>
          </div>
        </div>
      {/if}

      <div class="overflow-y-auto px-3 pt-4 pb-5 md:px-5">
        {#if step === "upload"}
          <div class="flex flex-col gap-3">
            <div
              class="relative rounded-[18px] border-2 border-[#ffd24a] bg-[linear-gradient(135deg,#fff8d6,#ffe27a_48%,#ffc53a)] px-4 py-3.5 text-[#2a1a04] shadow-[0_12px_30px_rgba(255,180,40,.34),inset_0_1px_0_rgba(255,255,255,.78)]"
            >
              <div
                class="font-display flex items-center gap-2 text-base leading-[1.25] font-bold text-[#2a1a04]"
              >
                <span class="text-[21px]" aria-hidden="true">📸</span>
                {tr(
                  "Как сделать скриншот, чтобы пчёлы распознались",
                  "How to take a screenshot so bees are recognized",
                )}
              </div>
              <ol
                class="mt-2.5 grid list-none grid-cols-1 gap-2 p-0 lg:grid-cols-3"
              >
                <li
                  class="flex items-start gap-[9px] rounded-[13px] border border-[#5a3d0a]/20 bg-white/[0.66] px-2.5 py-[9px] text-[12.5px] leading-[1.4] text-[#2a1a04] shadow-[0_2px_6px_rgba(120,75,0,.1)]"
                >
                  <span
                    class="font-display grid size-[26px] flex-none place-items-center rounded-full bg-[#2a1a04] text-[13px] font-black text-[#ffd65a] shadow-[0_2px_5px_rgba(0,0,0,.25)]"
                    >1</span
                  >
                  <span>
                    <b class="block text-[13px] font-extrabold text-[#1f1202]">
                      {tr(
                        "Снимите все биквипы с пчёл",
                        "Take off all beequips from your bees",
                      )}
                    </b>
                    <span
                      class="mt-0.5 block text-[11.5px] font-semibold text-[#5a3d0a]"
                    >
                      {tr(
                        "Биквипы закрывают морды пчёл, и распознавание ошибается.",
                        "Bequips cover bee faces and make recognition guess wrong.",
                      )}
                    </span>
                  </span>
                </li>
                <li
                  class="flex items-start gap-[9px] rounded-[13px] border border-[#5a3d0a]/20 bg-white/[0.66] px-2.5 py-[9px] text-[12.5px] leading-[1.4] text-[#2a1a04] shadow-[0_2px_6px_rgba(120,75,0,.1)]"
                >
                  <span
                    class="font-display grid size-[26px] flex-none place-items-center rounded-full bg-[#2a1a04] text-[13px] font-black text-[#ffd65a] shadow-[0_2px_5px_rgba(0,0,0,.25)]"
                    >2</span
                  >
                  <span>
                    <b class="block text-[13px] font-extrabold text-[#1f1202]">
                      {tr(
                        "Войдите в просмотр хайва (Hive View) и снимите весь экран",
                        "Enter Hive View and capture the whole screen",
                      )}
                    </b>
                    <span
                      class="mt-0.5 block text-[11.5px] font-semibold text-[#5a3d0a]"
                    >
                      {tr(
                        "Не одного окна и не части экрана — нужен весь экран целиком, как в игре.",
                        "Not a single window or a part of the screen — the full screen, straight from the game.",
                      )}
                    </span>
                  </span>
                </li>
                <li
                  class="flex items-start gap-[9px] rounded-[13px] border border-[#5a3d0a]/20 bg-white/[0.66] px-2.5 py-[9px] text-[12.5px] leading-[1.4] text-[#2a1a04] shadow-[0_2px_6px_rgba(120,75,0,.1)]"
                >
                  <span
                    class="font-display grid size-[26px] flex-none place-items-center rounded-full bg-[#2a1a04] text-[13px] font-black text-[#ffd65a] shadow-[0_2px_5px_rgba(0,0,0,.25)]"
                    >3</span
                  >
                  <span>
                    <b class="block text-[13px] font-extrabold text-[#1f1202]">
                      {tr(
                        "Не обрезайте хайв и заранее выберите число слотов",
                        "Do not crop the hive and pick the slot count first",
                      )}
                    </b>
                    <span
                      class="mt-0.5 block text-[11.5px] font-semibold text-[#5a3d0a]"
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
              class="hex-texture border-gold/40 hover:border-gold flex min-h-[190px] flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed px-[18px] py-5 text-center transition {dragOver
                ? 'border-gold [background:radial-gradient(circle_at_50%_0%,rgba(255,200,61,.20),transparent_65%),rgba(255,255,255,.025)]'
                : '[background:radial-gradient(circle_at_50%_0%,rgba(255,200,61,.10),transparent_65%),rgba(255,255,255,.025)]'}"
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
                class="border-gold/30 text-gold-soft grid size-[70px] place-items-center rounded-[20px] border bg-[linear-gradient(160deg,rgba(255,200,61,.24),rgba(124,92,255,.18))]"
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
              <p class="text-[13.5px] text-[#d2c6e0]">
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

            <div class="grid grid-cols-1 gap-[9px] lg:grid-cols-3">
              <div
                class="border-line-2 rounded-[13px] border bg-white/[0.035] px-[11px] py-[9px] text-[12.5px] leading-[1.45] text-[#cdc1dc]"
              >
                <b class="text-gold-soft"
                  >{tr("1 · Снимите биквипы", "1 · Remove beequips")}</b
                >
                {tr(
                  " — шляпы и инструменты закрывают морды пчёл.",
                  " — hats and tools cover bee faces.",
                )}
              </div>
              <div
                class="border-line-2 rounded-[13px] border bg-white/[0.035] px-[11px] py-[9px] text-[12.5px] leading-[1.45] text-[#cdc1dc]"
              >
                <b class="text-gold-soft"
                  >{tr("2 · Весь экран", "2 · Full screen")}</b
                >
                {tr(
                  " — скриншот Hive View целиком, без обрезки.",
                  " — the whole Hive View, uncropped.",
                )}
              </div>
              <div
                class="border-line-2 rounded-[13px] border bg-white/[0.035] px-[11px] py-[9px] text-[12.5px] leading-[1.45] text-[#cdc1dc]"
              >
                <b class="text-gold-soft"
                  >{tr("3 · Число слотов", "3 · Slot count")}</b
                >
                {tr(
                  " — выберите заранее вверху планировщика.",
                  " — pick it at the top of the planner first.",
                )}
              </div>
            </div>
          </div>
        {:else if step === "calibrate" && img && imgUrl && grid}
          <ImportCalibration
            {imgUrl}
            {grid}
            {rows}
            {busy}
            onGridChange={(g) => (grid = g)}
            onSnap={() => {
              if (img && grid) grid = refineGrid(img, rows, grid);
            }}
            onAutoDetect={() => {
              if (img) grid = autoDetectGrid(img, rows);
            }}
            onCenter={() => {
              grid = defaultGrid(natural.w, natural.h, rows);
            }}
            onRun={runRecognition}
            onClose={requestClose}
          />
        {:else if step === "review" && img && imgUrl && grid}
          <ImportReview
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
