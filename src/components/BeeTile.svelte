<script lang="ts">
  import { BEE_ICON } from '../lib/beeAssets';
  import { giftedMarker, mutationDotColor, mutationDotLabel } from '../lib/beeVisual';

  interface Props {
    bee: string;
    /** Gifted star, rendered through beeVisual.giftedMarker. */
    gifted?: boolean;
    /** Mutation id; the three dots take their colour/label from beeVisual. */
    mutation?: string | null;
    alt?: string;
    /** Outer wrapper classes; replaces the default relative inline-flex wrapper. */
    class?: string;
    title?: string;
    /** Img classes; defaults to the flat bee-tile backing. */
    imgClass?: string;
    giftedClass?: string;
    mutationClass?: string;
    dotClass?: string;
    mutationTitle?: string;
    /** Swap-hint role badge (A/B), as drawn on HiveBoard cells. */
    hintRole?: 'a' | 'b' | null;
    hintTitle?: string;
    /** Dim the whole tile (opacity) for non-emphasized states. */
    dimmed?: boolean;
    draggable?: boolean;
  }

  let {
    bee,
    gifted = false,
    mutation = null,
    alt = '',
    class: className = 'relative inline-flex flex-none items-center justify-center',
    title,
    imgClass = 'bee-tile object-contain p-0.5',
    giftedClass = 'pointer-events-none absolute -top-[3px] -right-[3px] z-[5] text-[10px] leading-none text-gold [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]',
    mutationClass = 'pointer-events-none absolute -bottom-[3px] left-0 z-[3] flex gap-[2px]',
    dotClass = 'block size-[4px] rounded-full',
    mutationTitle,
    hintRole = null,
    hintTitle,
    dimmed = false,
    draggable = false,
  }: Props = $props();

  const star = $derived(giftedMarker(gifted ? { gifted: true } : null));
  const mutLabel = $derived(mutation ? mutationDotLabel(mutation) : '');
</script>

<span
  class="{className} {dimmed ? 'opacity-45' : ''}"
  {title}
  aria-hidden={alt === '' ? true : undefined}
>
  <img src={BEE_ICON[bee]} {alt} {draggable} class={imgClass} />
  {#if mutation}
    <span
      class={mutationClass}
      title={mutationTitle ?? mutLabel}
      aria-hidden="true"
    >
      <i class={dotClass} style:background={mutationDotColor(mutation)}></i>
      <i class={dotClass} style:background={mutationDotColor(mutation)}></i>
      <i class={dotClass} style:background={mutationDotColor(mutation)}></i>
    </span>
  {/if}
  {#if star}
    <span class={giftedClass} aria-hidden="true">{star}</span>
  {/if}
  {#if hintRole}
    <span
      class="pointer-events-none absolute right-[17%] top-[13%] z-[4] grid size-[22px] place-items-center rounded-full font-mono text-[11px] font-semibold leading-none {hintRole === 'a'
        ? 'bg-gold text-gold-ink'
        : 'bg-text text-bg'}"
      title={hintTitle}
    >{hintRole.toUpperCase()}</span>
  {/if}
</span>