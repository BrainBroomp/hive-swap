<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import {
    importBtnDangerGhost as btnDangerGhost,
    importBtnGhostSm as btnGhostSm,
  } from "../lib/uiStyle";

  interface Props {
    confirmClose: boolean;
    confirmRerun: boolean;
    onDiscardClose: () => void;
    onDiscardRerun: () => void;
    onKeepEditing: () => void;
  }

  let {
    confirmClose,
    confirmRerun,
    onDiscardClose,
    onDiscardRerun,
    onKeepEditing,
  }: Props = $props();
</script>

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
        onclick={confirmClose ? onDiscardClose : onDiscardRerun}
      >
        {confirmClose
          ? t("importModal.discardClose")
          : t("importModal.discardRecalibrate")}
      </button>
      <button
        type="button"
        class={btnGhostSm}
        onclick={onKeepEditing}
      >
        {t("importModal.keepEditing")}
      </button>
    </div>
  </div>
{/if}
