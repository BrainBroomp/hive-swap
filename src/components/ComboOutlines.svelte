<script lang="ts">
  import { COMBO_HUES } from '../lib/beeVisual';

  interface ComboOutline {
    index: number;
    segments: readonly (readonly [number, number, number, number])[];
    state: 'normal' | 'emphasized' | 'dimmed';
  }

  interface Props {
    outlines: ComboOutline[];
    boardW: number;
    boardH: number;
  }

  let { outlines, boardW, boardH }: Props = $props();
</script>

{#if outlines.length}
  <svg
    class="pointer-events-none absolute inset-0 z-[5] overflow-visible"
    width={boardW}
    height={boardH}
    aria-hidden="true"
  >
    {#each outlines as o (o.index)}
      <path
        d={o.segments
          .map((s) => `M ${s[0]} ${s[1]} L ${s[2]} ${s[3]}`)
          .join(' ')}
        fill="none"
        stroke={COMBO_HUES[o.index % COMBO_HUES.length].bg}
        stroke-width={o.state === 'emphasized' ? 4.5 : 3}
        stroke-linecap="round"
        opacity={o.state === 'emphasized' ? 1 : o.state === 'dimmed' ? 0.18 : 0.9}
      />
    {/each}
  </svg>
{/if}
