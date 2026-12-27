<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import { importBtnPrimary as btnPrimary } from "../lib/uiStyle";

  interface Props {
    onFile: (file: File) => void;
  }

  let { onFile }: Props = $props();

  const kbdCls =
    "rounded-[5px] border border-line-2 bg-white/10 px-[5px] py-px text-[11px] font-extrabold";

  let dragOver = $state(false);
  let fileRef = $state<HTMLInputElement | undefined>();

  function onFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    if (f) onFile(f);
    input.value = "";
  }

  function onDropFile(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    const f = e.dataTransfer?.files?.[0];
    if (f) onFile(f);
  }
</script>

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
