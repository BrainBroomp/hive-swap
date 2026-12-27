<script lang="ts">
  interface HintArrow {
    path: string;
    headA: string;
    headB: string;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }

  interface Props {
    arrow: HintArrow | null;
    boardW: number;
    boardH: number;
  }

  let { arrow, boardW: BASE_BOARD_W, boardH: baseH }: Props = $props();

  const uid = $props.id();
  const gradId = 'hint-grad-' + uid;
</script>


    {#if arrow}
      <svg
        class="pointer-events-none absolute inset-0 z-[12] overflow-visible"
        width={BASE_BOARD_W}
        height={baseH}
        viewBox="0 0 {BASE_BOARD_W} {baseH}"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1={arrow.x1} y1={arrow.y1} x2={arrow.x2} y2={arrow.y2}>
            <stop offset="0" stop-color="var(--color-hint-a)" />
            <stop offset="1" stop-color="var(--color-hint-b)" />
          </linearGradient>
        </defs>
        <path d={arrow.path} fill="none" stroke="var(--color-bg)" stroke-width="10" stroke-linecap="round" opacity="0.85" />
        <path d={arrow.path} fill="none" stroke="url(#{gradId})" stroke-width="5" stroke-linecap="round" />
        <polygon points={arrow.headA} fill="url(#{gradId})" stroke="var(--color-bg)" stroke-width="2.5" stroke-linejoin="round" />
        <polygon points={arrow.headB} fill="url(#{gradId})" stroke="var(--color-bg)" stroke-width="2.5" stroke-linejoin="round" />
      </svg>
    {/if}
