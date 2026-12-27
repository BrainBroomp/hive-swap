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
    /** Base cell width; stroke widths scale with it (~7.5% core). */
    cellW: number;
  }

  let { outlines, boardW, boardH, cellW }: Props = $props();

  // Triple-stroke per perimeter: wide translucent halo (glow), dark casing
  // (contrast so light hues survive pale/yellow hexes), bright core on top.
  // Core is ~3x the original 3-unit stroke and scales with the cell.
  const coreW = $derived(cellW * 0.075);
  const emphCoreW = $derived(cellW * 0.1);
  const layered = $derived(
    outlines.map((o) => ({
      ...o,
      d: o.segments.map((s) => `M ${s[0]} ${s[1]} L ${s[2]} ${s[3]}`).join(' '),
      hue: COMBO_HUES[o.index % COMBO_HUES.length].bg,
      core: o.state === 'emphasized' ? emphCoreW : coreW,
    })),
  );
</script>

{#if layered.length}
  <svg
    class="pointer-events-none absolute inset-0 z-[5] overflow-visible"
    width={boardW}
    height={boardH}
    aria-hidden="true"
  >
    {#each layered as o (o.index)}
      <path
        d={o.d}
        fill="none"
        stroke={o.hue}
        stroke-width={o.core * (o.state === 'emphasized' ? 2.2 : 2.5)}
        stroke-linecap="round"
        opacity={o.state === 'emphasized' ? 0.5 : o.state === 'dimmed' ? 0.1 : 0.3}
      />
    {/each}
    {#each layered as o (o.index)}
      <path
        d={o.d}
        fill="none"
        stroke="#120e06"
        stroke-width={o.core * 1.5}
        stroke-linecap="round"
        opacity={o.state === 'emphasized' ? 0.9 : o.state === 'dimmed' ? 0.2 : 0.75}
      />
    {/each}
    {#each layered as o (o.index)}
      <path
        d={o.d}
        fill="none"
        stroke={o.hue}
        stroke-width={o.core}
        stroke-linecap="round"
        opacity={o.state === 'emphasized' ? 1 : o.state === 'dimmed' ? 0.22 : 0.97}
      />
    {/each}
  </svg>
{/if}
