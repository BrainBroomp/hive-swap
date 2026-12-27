<script lang="ts">
  import { formatCount, i18n, PLURAL_FORMS, t } from "../lib/i18n.svelte";
  import { IMPORT_ROWS, type ImportStep } from "../lib/importFlow";
  import { importIconBtn as iconBtn } from "../lib/uiStyle";

  interface Props {
    titleId: string;
    step: ImportStep;
    hiveTitle: string;
    size: number;
    rows: number;
    busy: boolean;
    onClose: () => void;
    titleEl?: HTMLHeadingElement | undefined;
  }

  let {
    titleId,
    step,
    hiveTitle,
    size,
    rows,
    busy,
    onClose,
    titleEl = $bindable(),
  }: Props = $props();

  const stepTitle = $derived(
    step === "upload"
      ? t("import.stepUpload")
      : step === "calibrate"
        ? t("import.stepCalibrate")
        : t("import.stepReview"),
  );
</script>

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
      {t("importModal.sizeRows", { size: formatCount(i18n.lang, size, PLURAL_FORMS.slots[i18n.lang]), rows: formatCount(i18n.lang, rows, IMPORT_ROWS[i18n.lang]) })}
    </span>
    <button
      type="button"
      class={iconBtn}
      onclick={onClose}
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
