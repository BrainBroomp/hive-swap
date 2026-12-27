<script lang="ts">
  import { t } from "../lib/i18n.svelte";
  import type { Toast } from "../lib/toasts.svelte";

  interface Props {
    toasts: Toast[];
    onDismiss: (id: number) => void;
  }

  let { toasts, onDismiss }: Props = $props();

  const toastDot: Record<"info" | "warn" | "error", string> = {
    info: "bg-gold text-gold",
    warn: "bg-gold-deep text-gold-deep",
    error: "bg-danger text-danger",
  };
</script>

  <div
    class="pointer-events-none fixed right-[18px] bottom-[18px] z-[2000] flex max-w-[min(430px,calc(100vw-36px))] flex-col gap-2 max-md:right-2.5 max-md:bottom-[max(10px,env(safe-area-inset-bottom))]"
    aria-live="polite"
    aria-atomic="false"
  >
    {#each toasts as tm (tm.id)}
      <div
        class="animate-toast-in pointer-events-auto relative flex items-start gap-2 rounded-md border border-line-2 bg-panel-3 px-[13px] py-3 text-text shadow-toast {tm.kind === 'error' ? 'border-danger' : ''}"
      >
        <span
          class="mt-[5px] size-2 flex-none rounded-full border border-line {toastDot[
            tm.kind
          ]}"
          aria-hidden="true"
        ></span>
        <span class="min-w-0 flex-1 text-[13px] leading-snug font-medium">{tm.msg}</span>
        <button
          type="button"
          class="text-muted hover:text-text grid size-8 flex-none place-items-center rounded [@media(pointer:coarse)]:size-11"
          onclick={() => onDismiss(tm.id)}
          aria-label={t("app.dismissNotification")}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    {/each}
  </div>
