<script lang="ts">
  import { formatCount, i18n, t } from "../lib/i18n.svelte";
  import { importBtnGhostSm as btnGhostSm } from "../lib/uiStyle";

  interface Props {
    progress: { done: number; total: number };
    progressPct: number;
    onCancel: () => void;
  }

  let { progress, progressPct, onCancel }: Props = $props();
</script>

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
        onclick={onCancel}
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
