<script lang="ts">
  import { MAX_SIZE } from "../lib/hive";
  import type { Cell } from "../lib/hive";
  import {
    cellsToNatro,
    hiveSizeForTotal,
    parseNatroBeeList,
  } from "../lib/natro";
  import type { NatroEntry, NatroParseResult } from "../lib/natro";
  import { BEE_ICON } from "../lib/beeAssets";
  import type { HiveId, ToastKind } from "../lib/uiTypes";
  import { beeName } from "../lib/i18n/index";
  import { i18n, t, tr } from "../lib/i18n.svelte";
  import { pushToast } from "../lib/toasts.svelte";

  interface Props {
    hiveId: HiveId;
    hiveTitle: string;
    currentSize: number;
    cells: Cell[];
    onClose: () => void;
    onApply: (entries: NatroEntry[]) => void;
    onToast?: (text: string, kind?: ToastKind) => void;
  }

  let {
    hiveId,
    hiveTitle,
    currentSize,
    cells,
    onClose,
    onApply,
    onToast,
  }: Props = $props();

  const EXAMPLE =
    '{"type":"natro","basic":{"amount":2,"gifted":true},"bumble":{"amount":1,"gifted":false},"honey":{"amount":1,"gifted":false},"vector":{"amount":16,"gifted":false},"precise":{"amount":8,"gifted":false}}';
  const MAX_FILE_BYTES = 256 * 1024;
  const MAX_INPUT_BYTES = MAX_FILE_BYTES;
  const uid = $props.id();
  const titleId = "natro-title-" + uid;
  const importTabId = "natro-tab-import-" + uid;
  const exportTabId = "natro-tab-export-" + uid;
  const importPanelId = "natro-panel-import-" + uid;
  const exportPanelId = "natro-panel-export-" + uid;
  const openerEl =
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  const textEncoder = new TextEncoder();
  const textDecoder = new TextDecoder();

  /** Caps pasted/typed text at MAX_INPUT_BYTES (UTF-8) before parsing. */
  function capInput(raw: string): { value: string; truncated: boolean } {
    if (new Blob([raw]).size <= MAX_INPUT_BYTES) {
      return { value: raw, truncated: false };
    }
    const buf = new Uint8Array(MAX_INPUT_BYTES);
    const { written } = textEncoder.encodeInto(raw, buf);
    let value = textDecoder.decode(buf.subarray(0, written));
    // A cut multi-byte character decodes to a trailing replacement character.
    if (value.endsWith("\uFFFD")) value = value.slice(0, -1);
    return { value, truncated: true };
  }

  const btnBase =
    "inline-flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-bold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] disabled:opacity-45 disabled:cursor-not-allowed [@media(pointer:coarse)]:min-h-11";
  const btnPrimary =
    btnBase + " border-gold bg-gold text-gold-ink hover:brightness-105";
  const btnGhost =
    btnBase + " border-line-2 bg-panel-2 text-text hover:border-line-strong";
  const btnGhostSm = btnGhost + " px-2.5 py-1.5 text-[12px] rounded-md";

  type NatroTab = "import" | "export";

  let tab = $state<NatroTab>("import");
  let text = $state("");
  let fileName = $state("");
  let fileError = $state<string | null>(null);
  let inputTruncated = $state(false);
  let busy = $state(false);
  let clipboardPending = $state(false);
  let confirmClose = $state(false);
  let parsed = $state<NatroParseResult>(parseNatroBeeList(""));
  let shellEl: HTMLDivElement | undefined = $state();
  let titleEl: HTMLHeadingElement | undefined = $state();
  let fileRef: HTMLInputElement | undefined = $state();
  let taRef: HTMLTextAreaElement | undefined = $state();
  let importTabEl: HTMLButtonElement | undefined = $state();
  let exportTabEl: HTMLButtonElement | undefined = $state();
  let generation = 0;

  const truncationNotice = $derived(
    tr(
      "Вставка длиннее 256 КБ — оставлены первые 256 КБ, остаток отброшен до разбора. Уменьшите список, чтобы импортировать его целиком.",
      "The pasted text is over 256 KB — only the first 256 KB were kept and the rest was dropped before parsing. Shorten the list to import it in full.",
    ),
  );

  // Debounce parsing so typing in the textarea does not re-scan on every keystroke.
  $effect(() => {
    const val = text;
    const tmr = window.setTimeout(() => {
      parsed = parseNatroBeeList(val);
    }, 200);
    return () => window.clearTimeout(tmr);
  });

  const tooMany = $derived(parsed.total > MAX_SIZE);
  const neededSize = $derived(
    parsed.total > 0 ? hiveSizeForTotal(parsed.total) : null,
  );
  const nextSize = $derived(
    neededSize ? Math.max(currentSize, neededSize) : null,
  );
  const dirty = $derived(text.trim().length > 0);
  const canApply = $derived(
    parsed.ok && parsed.total > 0 && !tooMany && nextSize !== null,
  );

  const exported = $derived(cellsToNatro(cells, currentSize));
  const exportedGiftedInJson = $derived(
    exported.entries.reduce((s, e) => s + (e.gifted ? e.count : 0), 0),
  );
  const exportEmpty = $derived(exported.total === 0);
  const exportFileName = $derived("hiveswap-" + hiveId + "-hive-natro.json");

  function notify(msg: string, kind: ToastKind = "info") {
    if (onToast) onToast(msg, kind);
    else pushToast(msg, kind === "ok" ? "info" : kind);
  }

  function finishClose() {
    generation++;
    if (openerEl && document.contains(openerEl)) openerEl.focus();
    onClose();
  }

  function requestClose() {
    if (dirty && !confirmClose) {
      confirmClose = true;
      return;
    }
    finishClose();
  }

  function apply() {
    if (busy || clipboardPending) return;
    const fresh = parseNatroBeeList(text);
    parsed = fresh;
    const freshTooMany = fresh.total > MAX_SIZE;
    const freshSize = fresh.total > 0 ? hiveSizeForTotal(fresh.total) : null;
    if (!fresh.ok || fresh.total === 0 || freshTooMany || !freshSize) return;
    generation++;
    onApply(fresh.entries);
  }

  $effect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  });

  $effect(() => {
    titleEl?.focus();
  });

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      if (confirmClose) {
        confirmClose = false;
        return;
      }
      requestClose();
    } else if (
      e.key === "Enter" &&
      (e.ctrlKey || e.metaKey) &&
      tab === "import"
    ) {
      e.preventDefault();
      apply();
    } else if (e.key === "Tab" && shellEl) {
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
  }

  function onTabKeyDown(e: KeyboardEvent) {
    let next: NatroTab | null = null;
    if (e.key === "ArrowLeft" || e.key === "Home") next = "import";
    else if (e.key === "ArrowRight" || e.key === "End") next = "export";
    if (!next) return;
    e.preventDefault();
    tab = next;
    (next === "import" ? importTabEl : exportTabEl)?.focus();
  }

  function clearDraft() {
    text = "";
    fileName = "";
    inputTruncated = false;
    parsed = parseNatroBeeList("");
  }

  async function readFile(file: File) {
    const gen = generation;
    if (file.size > MAX_FILE_BYTES) {
      clearDraft();
      fileError = tr(
        "Файл больше 256 КБ — уменьшите список или вставьте текст вручную.",
        "File is larger than 256 KB — shorten the list or paste the text manually.",
      );
      return;
    }
    fileError = null;
    busy = true;
    try {
      const raw = await file.text();
      if (gen !== generation) return;
      const capped = capInput(raw);
      text = capped.value;
      inputTruncated = capped.truncated;
      fileName = file.name;
      if (capped.truncated) notify(truncationNotice, "warn");
    } catch {
      if (gen !== generation) return;
      clearDraft();
      fileError = t("natro.readFileFailed");
    } finally {
      if (gen === generation) busy = false;
    }
  }

  // Clipboard permission prompts can hang; never lock the modal's cancel path.
  async function pasteFromClipboard() {
    const gen = generation;
    clipboardPending = true;
    try {
      const clip = await navigator.clipboard.readText();
      if (gen !== generation) return;
      if (!clip.trim()) {
        notify(t("natro.clipboardEmpty"), "info");
        return;
      }
      const capped = capInput(clip);
      text = capped.value;
      inputTruncated = capped.truncated;
      fileName = "";
      fileError = null;
      if (capped.truncated) notify(truncationNotice, "warn");
    } catch {
      if (gen !== generation) return;
      notify(t("natro.clipboardBlocked"), "warn");
      taRef?.focus();
    } finally {
      if (gen === generation) clipboardPending = false;
    }
  }

  function onTextareaPaste(e: ClipboardEvent) {
    const raw = e.clipboardData?.getData("text");
    if (raw === undefined) return;
    e.preventDefault();
    const ta = e.currentTarget as HTMLTextAreaElement;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? start;
    const capped = capInput(raw);
    const final = capInput(
      ta.value.slice(0, start) + capped.value + ta.value.slice(end),
    );
    text = final.value;
    inputTruncated = capped.truncated || final.truncated;
    fileName = "";
    fileError = null;
    if (inputTruncated) notify(truncationNotice, "warn");
    const caret = Math.min(start + capped.value.length, final.value.length);
    requestAnimationFrame(() => ta.setSelectionRange(caret, caret));
  }

  function onTextareaInput(e: Event) {
    const ta = e.currentTarget as HTMLTextAreaElement;
    const capped = capInput(ta.value);
    if (capped.truncated || capped.value !== text) {
      text = capped.value;
      if (ta.value !== capped.value) ta.value = capped.value;
      inputTruncated = capped.truncated;
      if (capped.truncated) notify(truncationNotice, "warn");
    }
    fileName = "";
    fileError = null;
  }

  async function copyExport() {
    if (exportEmpty) return;
    const okMsg = t("natro.copiedToClipboard");
    busy = true;
    try {
      await navigator.clipboard.writeText(exported.json);
      notify(okMsg, "ok");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = exported.json;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      ta.remove();
      notify(ok ? okMsg : t("natro.copyFailed"), ok ? "ok" : "warn");
    } finally {
      busy = false;
    }
  }

  function downloadExport() {
    if (exportEmpty) return;
    const blob = new Blob([exported.json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    notify(
      tr("Файл " + exportFileName + " скачан", exportFileName + " downloaded"),
      "ok",
    );
  }

  const errorText = $derived.by(() => {
    if (fileError) return fileError;
    if (!text.trim()) return null;
    const parts: string[] = [];
    // `parsed.unknown` already carries a single "+N more" entry when truncated.
    const names = (parsed.unknown ?? []).join(", ");
    switch (parsed.error) {
      case "invalid":
        parts.push(
          tr(
            "Не удалось разобрать JSON. Скопируйте список из Natro Macro целиком (вместе с фигурными скобками).",
            "Could not parse the JSON. Copy the whole list from Natro Macro (including the curly braces).",
          ),
        );
        break;
      case "unknown":
        parts.push(
          tr(
            "Неизвестные пчёлы (" +
              (parsed.unknownTotal ?? 0) +
              "): " +
              names +
              ". Проверьте названия.",
            "Unknown bees (" +
              (parsed.unknownTotal ?? 0) +
              "): " +
              names +
              ". Check the names.",
          ),
        );
        break;
      case "badAmount":
        parts.push(
          tr(
            "Непонятное количество у (" +
              (parsed.badAmountTotal ?? 0) +
              "): " +
              names +
              ". Нужны целые числа от 0 до " +
              MAX_SIZE +
              ".",
            "Bad amount for (" +
              (parsed.badAmountTotal ?? 0) +
              "): " +
              names +
              ". Counts must be whole numbers from 0 to " +
              MAX_SIZE +
              ".",
          ),
        );
        break;
      case "noneFound":
        parts.push(t("natro.noBeesFound"));
        break;
    }
    if (!parsed.ok && !parts.length) parts.push(t("natro.parseFailed"));
    if (tooMany) {
      parts.push(
        tr(
          "В списке " +
            parsed.total +
            " пчёл — хайв вмещает максимум " +
            MAX_SIZE +
            ". Уберите лишних из списка.",
          "The list has " +
            parsed.total +
            " bees — a hive holds at most " +
            MAX_SIZE +
            ". Remove the extra ones.",
        ),
      );
    }
    return parts.length ? parts.join(" ") : null;
  });
</script>

<svelte:window onkeydown={onKeyDown} />

<div
  class="bg-black/70 animate-backdrop-in fixed inset-0 z-[1000] flex items-center justify-center p-2 md:p-[18px]"
  role="presentation"
  onmousedown={(e) => {
    if (e.target === e.currentTarget) requestClose();
  }}
>
  <div
    bind:this={shellEl}
    class="panel-card animate-modal-in relative flex max-h-[calc(100dvh-36px)] w-[min(720px,100%)] flex-col overflow-hidden max-md:h-[calc(100dvh-16px)] max-md:max-h-[calc(100dvh-16px)]"
    role="dialog"
    aria-modal="true"
    aria-labelledby={titleId}
  >
    
    
    <header
      class="border-line flex items-start justify-between gap-3 border-b p-4 pt-[18px]"
    >
      <div>
        <div class="eyebrow">Natro Macro · {hiveTitle}</div>
        <h2
          bind:this={titleEl}
          id={titleId}
          tabindex="-1"
          class="mt-1 text-[20px] leading-tight font-semibold text-text outline-none"
        >
          {tab === "import"
            ? t("natro.titleImport")
            : tr(
                "Экспорт хайва в формате Natro",
                "Export the hive in Natro format",
              )}
        </h2>
      </div>
      <div class="flex items-center gap-2">
        <span class="chip !cursor-default tabular-nums"
          >{tr(currentSize + " слотов", currentSize + " slots")}</span
        >
        <button
          type="button"
          class="grid size-11 rotate-3 place-items-center rounded-full border-2 border-line bg-gold text-gold-ink transition hover:-rotate-3 hover:brightness-105"
          onclick={requestClose}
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

    {#if confirmClose}
      <div
        class="border-danger/50 bg-panel-2/70 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
        role="group"
        aria-label={tr("Подтверждение закрытия", "Close confirmation")}
      >
        <span class="text-[12.5px] font-bold text-danger-soft">
          {tr(
            "Неимпортированный список будет потерян. Сбросить и закрыть?",
            "The unimported list will be lost. Discard it and close?",
          )}
        </span>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class={btnGhostSm + " !border-danger/60 !text-danger-soft"}
            onclick={finishClose}
          >
            {tr("Сбросить и закрыть", "Discard & close")}
          </button>
          <button
            type="button"
            class={btnGhostSm}
            onclick={() => (confirmClose = false)}
          >
            {tr("Оставить список", "Keep editing")}
          </button>
        </div>
      </div>
    {/if}

    <div
      class="border-line flex flex-wrap gap-1.5 border-b px-4 py-2.5"
      role="tablist"
      tabindex="-1"
      aria-label={tr(
        "Natro Macro: импорт и экспорт",
        "Natro Macro: import and export",
      )}
      onkeydown={onTabKeyDown}
    >
      <button
        bind:this={importTabEl}
        type="button"
        role="tab"
        id={importTabId}
        aria-selected={tab === "import"}
        aria-controls={importPanelId}
        tabindex={tab === "import" ? 0 : -1}
        class="rounded-control inline-flex items-center gap-1.5 border px-3.5 py-[7px] text-[13px] font-bold transition-colors duration-[120ms] {tab ===
        'import'
          ? 'border-gold/70 bg-gold/15 text-text'
          : 'border-line bg-panel-2/60 text-muted hover:border-line-2 hover:text-text'} [@media(pointer:coarse)]:min-h-11"
        onclick={() => (tab = "import")}
      >
        <svg
          class="size-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3" />
        </svg>
        {t("natro.tabImport")}
      </button>
      <button
        bind:this={exportTabEl}
        type="button"
        role="tab"
        id={exportTabId}
        aria-selected={tab === "export"}
        aria-controls={exportPanelId}
        tabindex={tab === "export" ? 0 : -1}
        class="rounded-control inline-flex items-center gap-1.5 border px-3.5 py-[7px] text-[13px] font-bold transition-colors duration-[120ms] {tab ===
        'export'
          ? 'border-gold/70 bg-gold/15 text-text'
          : 'border-line bg-panel-2/60 text-muted hover:border-line-2 hover:text-text'} [@media(pointer:coarse)]:min-h-11"
        onclick={() => (tab = "export")}
      >
        <svg
          class="size-3.5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M12 21V9m0 0-4 4m4-4 4 4M4 7V4h16v3" />
        </svg>
        {tr("Экспорт в Natro", "Export to Natro")}
        <span
          class="bg-gold text-gold-ink grid min-w-5 place-items-center rounded-full px-[5px] text-[11px] leading-[18px] font-extrabold tabular-nums"
          >{exported.total}</span
        >
      </button>
    </div>

    {#if tab === "import"}
      <div
        class="flex flex-col gap-2.5 overflow-y-auto p-4"
        role="tabpanel"
        id={importPanelId}
        aria-labelledby={importTabId}
      >
        <div
          class="rounded-control border-gold/40 bg-panel-2/80 text-text border px-[11px] py-[9px] text-[12.5px] leading-[1.5]"
        >
          {#if i18n.lang === "ru"}
            В Natro Macro откройте <b class="text-gold"
              >Hive Tools → Export Hive Bee List (for Hive Builder)</b
            >, скопируйте JSON и вставьте его сюда. Понимает и простой текст:
            <code
              class="bg-text/85 text-gold-soft rounded px-[5px] py-px font-mono text-[11.5px]"
              >16 Vector</code
            >,
            <code
              class="bg-text/85 text-gold-soft rounded px-[5px] py-px font-mono text-[11.5px]"
              >Precise x8 gifted</code
            >,
            <code
              class="bg-text/85 text-gold-soft rounded px-[5px] py-px font-mono text-[11.5px]"
              >Basic: 2</code
            >.
          {:else}
            In Natro Macro open <b class="text-gold"
              >Hive Tools → Export Hive Bee List (for Hive Builder)</b
            >, copy the JSON and paste it here. Plain text works too:
            <code
              class="bg-text/85 text-gold-soft rounded px-[5px] py-px font-mono text-[11.5px]"
              >16 Vector</code
            >,
            <code
              class="bg-text/85 text-gold-soft rounded px-[5px] py-px font-mono text-[11.5px]"
              >Precise x8 gifted</code
            >,
            <code
              class="bg-text/85 text-gold-soft rounded px-[5px] py-px font-mono text-[11.5px]"
              >Basic: 2</code
            >.
          {/if}
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class={btnGhostSm}
            onclick={pasteFromClipboard}
            disabled={busy || clipboardPending}
          >
            <svg
              class="size-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="9" y="9" width="12" height="12" rx="2" /><path
                d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
              />
            </svg>
            {t("action.pasteFromClipboard")}
          </button>
          <button
            type="button"
            class={btnGhostSm}
            onclick={() => fileRef?.click()}
            disabled={busy}
          >
            <svg
              class="size-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3" />
            </svg>
            {tr("Из файла…", "From file…")}
          </button>
          <button
            type="button"
            class={btnGhostSm}
            onclick={() => {
              text = EXAMPLE;
              fileName = "";
              fileError = null;
              inputTruncated = false;
            }}
          >
            {tr("Пример", "Example")}
          </button>
          <input
            bind:this={fileRef}
            type="file"
            accept=".json,.txt,application/json,text/plain"
            class="hidden"
            onchange={(e) => {
              const f = e.currentTarget.files?.[0];
              if (f) void readFile(f);
              e.currentTarget.value = "";
            }}
          />
          {#if fileName}
            <span
              class="bg-text/85 text-gold-soft rounded px-1.5 py-px font-mono text-[11px]"
              >{fileName}</span
            >
          {/if}
        </div>

        {#if inputTruncated}
          <div
            class="rounded-control border-danger/60 bg-panel-2/80 text-danger-soft border px-[11px] py-2 text-[12.5px] font-semibold"
            role="status"
          >
            ⚠ {truncationNotice}
          </div>
        {/if}

        <textarea
          bind:this={taRef}
          bind:value={text}
          onpaste={onTextareaPaste}
          oninput={onTextareaInput}
          class="rounded-control border-line-2 bg-input text-text focus:border-gold min-h-[150px] w-full resize-y border px-3 py-2.5 font-mono text-xs leading-[1.5] outline-none"
          placeholder={EXAMPLE}
          spellcheck="false"
          rows={7}
          aria-label={t("natro.beeListPlaceholder")}></textarea>

        {#if !text.trim()}
          <div
            class="rounded-control border-line-2 bg-panel-2 text-muted border border-dashed px-[11px] py-2 text-[12.5px]"
          >
            {tr(
              "Вставьте экспорт из Natro Macro или текст вида «16 Vector» — HiveSwap покажет, что распознал, до импорта.",
              "Paste the Natro Macro export or text like “16 Vector” — HiveSwap previews what it parsed before importing.",
            )}
          </div>
        {/if}

        {#if errorText}
          <div
            class="rounded-control border-danger/60 bg-panel-2/80 text-danger-soft border px-[11px] py-2 text-[12.5px] font-semibold"
            role="alert"
          >
            ! {errorText}
          </div>
        {/if}

        {#if parsed.ok && !tooMany && nextSize !== null}
          <div class="flex flex-col gap-2">
            <div class="flex flex-wrap gap-1.5">
              <span
                class="chip border-green-700/40 bg-green-100 !cursor-default !text-green-900"
                >✓ {tr(
                  "Распознано: " + parsed.total + " пчёл",
                  "Recognized: " + parsed.total + " bees",
                )}</span
              >
              {#if parsed.giftedTotal > 0}
                <span
                  class="chip border-gold-deep/50 bg-gold/25 !cursor-default !text-text"
                  >★ {tr(
                    "подарочных: " + parsed.giftedTotal,
                    "gifted: " + parsed.giftedTotal,
                  )}</span
                >
              {/if}
              <span class="chip !cursor-default tabular-nums"
                >{tr(
                  "хайв: " + nextSize + " слотов",
                  "hive: " + nextSize + " slots",
                )}</span
              >
              {#if parsed.format}
                <span class="chip !cursor-default">
                  {parsed.format === "natro-json"
                    ? "Natro Macro JSON"
                    : parsed.format === "json"
                      ? t("natro.json")
                      : tr("текст", "text")}
                </span>
              {/if}
            </div>
            <div class="flex max-h-[150px] flex-wrap gap-1.5 overflow-y-auto">
              {#each parsed.entries as e (e.bee + "|" + (e.gifted ? 1 : 0))}
                <span
                  class="inline-flex items-center gap-[5px] rounded-full border py-[3px] pr-[9px] pl-1 text-xs font-bold tabular-nums {e.gifted
                    ? 'border-gold-deep/60 bg-gold/25 text-text'
                    : 'border-line-2 bg-panel-2 text-text'}"
                >
                  <img
                    class="bee-tile size-6 rounded-[6px] object-contain p-0.5"
                    src={BEE_ICON[e.bee]}
                    alt=""
                  />
                  <span
                    >{e.count}× {beeName(e.bee, i18n.lang)}{e.gifted
                      ? " ★"
                      : ""}</span
                  >
                </span>
              {/each}
            </div>
            <div
              class="text-muted flex flex-col gap-1 text-[12.5px] leading-[1.45]"
            >
              {#if nextSize > currentSize}
                <p class="font-semibold text-danger-soft">
                  {tr(
                    "Хайв будет увеличен с " +
                      currentSize +
                      " до " +
                      nextSize +
                      " слотов — список не помещается в текущий размер.",
                    "The hive will grow from " +
                      currentSize +
                      " to " +
                      nextSize +
                      " slots — the list does not fit the current size.",
                  )}
                </p>
              {/if}
              {#if parsed.total !== currentSize}
                <p>
                  {tr(
                    "В списке " +
                      parsed.total +
                      " пчёл при размере хайва " +
                      currentSize +
                      ": импорт заменит содержимое и число слотов.",
                    "The list has " +
                      parsed.total +
                      " bees for a " +
                      currentSize +
                      "-slot hive: import replaces the contents and slot count.",
                  )}
                </p>
              {/if}
              {#if nextSize > parsed.total}
                <p>
                  {tr(
                    "Слоты " +
                      (parsed.total + 1) +
                      "–" +
                      nextSize +
                      " останутся пустыми — их можно заполнить в конструкторе.",
                    "Slots " +
                      (parsed.total + 1) +
                      "–" +
                      nextSize +
                      " will stay empty — fill them in the builder.",
                  )}
                </p>
              {/if}
              <p>
                {tr(
                  "Natro Macro экспортирует только количество и подарочность, без позиций слотов. HiveSwap расставит пчёл по порядку списка, начиная со слота 1 (нижний левый); нужный порядок можно навести перетаскиванием или комбо.",
                  "Natro Macro exports only counts and gifted flags, no slot positions. HiveSwap places the bees in list order starting from slot 1 (bottom-left); rearrange them by dragging or with combos.",
                )}
              </p>
            </div>
          </div>
        {/if}
      </div>

      <footer
        class="border-line-2 flex flex-wrap items-center justify-between gap-2.5 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <span class="text-muted text-[12.5px] font-semibold"
          >{t("natro.importWarning")}</span
        >
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class={btnGhost}
            onclick={requestClose}>{t("action.cancel")}</button
          >
          <button
            type="button"
            class={btnPrimary}
            onclick={apply}
            disabled={!canApply || busy}
            title={canApply
              ? tr("Импортировать (Ctrl+Enter)", "Import (Ctrl+Enter)")
              : undefined}
          >
            {tr(
              "Импортировать в хайв (" + parsed.total + ")",
              "Import into hive (" + parsed.total + ")",
            )}
          </button>
        </div>
      </footer>
    {:else}
      <div
        class="flex flex-col gap-2.5 overflow-y-auto p-4"
        role="tabpanel"
        id={exportPanelId}
        aria-labelledby={exportTabId}
      >
        <div
          class="rounded-control border-gold/40 bg-panel-2/80 text-text border px-[11px] py-[9px] text-[12.5px] leading-[1.5]"
        >
          {#if i18n.lang === "ru"}
            Это тот же JSON, который копирует кнопка <b class="text-gold"
              >Hive Tools → Export Hive Bee List (for Hive Builder)</b
            >
            в Natro Macro. Вставьте его в команду
            <code
              class="bg-text/85 text-gold-soft rounded px-[5px] py-px font-mono text-[11.5px]"
              >/hive import</code
            > Hive Builder или сохраните файлом.
          {:else}
            This is the same JSON Natro Macro copies with <b
              class="text-gold"
              >Hive Tools → Export Hive Bee List (for Hive Builder)</b
            >. Paste it into Hive Builder’s
            <code
              class="bg-text/85 text-gold-soft rounded px-[5px] py-px font-mono text-[11.5px]"
              >/hive import</code
            > command or save it as a file.
          {/if}
        </div>

        {#if exportEmpty}
          <div
            class="rounded-control border-line-2 bg-panel-2 text-muted border border-dashed px-[11px] py-2 text-[12.5px]"
          >
            {tr(
              "Хайв пуст — добавьте пчёл, и здесь появится JSON для экспорта в Natro Macro.",
              "This hive is empty — add some bees and the JSON for Natro Macro will appear here.",
            )}
          </div>
        {:else}
          <div class="flex flex-col gap-2">
            <div class="flex flex-wrap gap-1.5">
              <span
                class="chip border-green-700/40 bg-green-100 !cursor-default !text-green-900"
                >✓ {tr(
                  "пчёл: " + exported.total,
                  "bees: " + exported.total,
                )}</span
              >
              <span
                class="chip border-gold-deep/50 bg-gold/25 !cursor-default !text-text"
                >★ {tr(
                  "подарочных в хайве: " + exported.gifted,
                  "gifted in hive: " + exported.gifted,
                )}</span
              >
              {#if exportedGiftedInJson !== exported.gifted}
                <span
                  class="chip border-danger/60 bg-panel-2/80 !cursor-default !text-danger-soft"
                  >⚠ {tr(
                    "в JSON подарочных: " + exportedGiftedInJson,
                    "gifted in JSON: " + exportedGiftedInJson,
                  )}</span
                >
              {/if}
              <span class="chip !cursor-default tabular-nums"
                >{tr(
                  "видов: " + exported.kinds,
                  "species: " + exported.kinds,
                )}</span
              >
              <span class="chip !cursor-default tabular-nums"
                >{tr(
                  "хайв: " + currentSize + " слотов",
                  "hive: " + currentSize + " slots",
                )}</span
              >
            </div>
            <div class="flex max-h-[150px] flex-wrap gap-1.5 overflow-y-auto">
              {#each exported.entries as e (e.bee)}
                <span
                  class="inline-flex items-center gap-[5px] rounded-full border py-[3px] pr-[9px] pl-1 text-xs font-bold tabular-nums {e.gifted
                    ? 'border-gold-deep/60 bg-gold/25 text-text'
                    : 'border-line-2 bg-panel-2 text-text'}"
                >
                  <img
                    class="bee-tile size-6 rounded-[6px] object-contain p-0.5"
                    src={BEE_ICON[e.bee]}
                    alt=""
                  />
                  <span
                    >{e.count}× {beeName(e.bee, i18n.lang)}{e.gifted
                      ? " ★"
                      : ""}</span
                  >
                </span>
              {/each}
            </div>
            <textarea
              class="rounded-control border-line-2 bg-input text-text focus:border-gold min-h-24 w-full resize-y border px-3 py-2.5 font-mono text-[11.5px] leading-[1.5] break-all outline-none"
              value={exported.json}
              readonly
              rows={6}
              spellcheck="false"
              onfocus={(e) => e.currentTarget.select()}
              onclick={(e) => e.currentTarget.select()}
              aria-label={tr(
                "JSON хайва в формате Natro Macro",
                "Hive JSON in Natro Macro format",
              )}></textarea>
          </div>
        {/if}

        <div
          class="text-muted flex flex-col gap-1.5 text-[12.5px] leading-[1.45]"
        >
          <div
            class="rounded-control border-gold-deep/50 bg-panel-2/80 border px-[11px] py-2"
            role="note"
          >
            <b class="text-text"
              >{tr(
                "Экспорт в Natro форматно неполный (по замыслу Natro Macro):",
                "Natro export is lossy by design of the Natro Macro format:",
              )}</b
            >
            {" "}
            {tr(
              "позиции и порядок слотов, мутации и смешанная подарочность внутри вида не сохраняются. При обратном импорте пчёлы расставляются по видам с слота 1, а виды с обычными и подарочными пчёлами записываются как обычные (gifted:false). Для точной копии хайва используйте импорт скриншота.",
              "slot positions/order, mutations and mixed gifted counts within a species are not preserved. On re-import, bees are laid out by species from slot 1, and species with both normal and gifted bees are written as normal (gifted:false). Use screenshot import for an exact copy of your hive.",
            )}
          </div>
          {#if exported.mixed.length > 0}
            <div
              class="rounded-control border-danger/60 bg-panel-2/80 text-danger-soft border px-[11px] py-2 font-semibold"
              role="alert"
            >
              ! {tr(
                "У вида " +
                  exported.mixed
                    .map(
                      (m) =>
                        beeName(m.bee, i18n.lang) +
                        " (" +
                        m.gifted +
                        " из " +
                        m.total +
                        " ★)",
                    )
                    .join(", ") +
                  " есть и обычные, и подарочные пчёлы — Natro хранит один флаг на вид, поэтому " +
                  exported.mixed.reduce((s, m) => s + m.gifted, 0) +
                  " подарочных пчёл записаны как обычные (gifted:false).",
                exported.mixed
                  .map(
                    (m) =>
                      beeName(m.bee, i18n.lang) +
                      " (" +
                      m.gifted +
                      " of " +
                      m.total +
                      " ★)",
                  )
                  .join(", ") +
                  " mix normal and gifted bees — Natro keeps one gifted flag per species, so " +
                  exported.mixed.reduce((s, m) => s + m.gifted, 0) +
                  " gifted bees are exported as normal (gifted:false).",
              )}
            </div>
          {/if}
          {#if !exportEmpty && exported.total < currentSize}
            <p>
              {tr(
                "Пустые слоты (" +
                  (currentSize - exported.total) +
                  ") в экспорт не входят.",
                "Empty slots (" +
                  (currentSize - exported.total) +
                  ") are not exported.",
              )}
            </p>
          {/if}
        </div>
      </div>

      <footer
        class="border-line-2 flex flex-wrap items-center justify-between gap-2.5 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <span class="text-muted text-[12.5px] font-semibold">
          {tr("Файл: ", "File: ")}<code
            class="bg-text/85 text-gold-soft rounded px-1.5 py-px font-mono text-[11px]"
            >{exportFileName}</code
          >
        </span>
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class={btnGhost}
            onclick={requestClose}>{t("action.close")}</button
          >
          <button
            type="button"
            class={btnGhost}
            onclick={downloadExport}
            disabled={exportEmpty || busy}
          >
            <svg
              class="size-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3" />
            </svg>
            {tr("Скачать .json", "Download .json")}
          </button>
          <button
            type="button"
            class={btnPrimary}
            onclick={copyExport}
            disabled={exportEmpty || busy}
          >
            <svg
              class="size-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="9" y="9" width="12" height="12" rx="2" /><path
                d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
              />
            </svg>
            {tr("Скопировать JSON", "Copy JSON")}
          </button>
        </div>
      </footer>
    {/if}
  </div>
</div>
