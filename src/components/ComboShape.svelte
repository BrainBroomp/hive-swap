<script lang="ts">
  import type { Combo } from '../lib/combos';
  import { BEE_ICON } from '../lib/beeAssets';
  import { cellBackground } from '../lib/beeVisual';
  import { beeLabel } from '../lib/i18n/index';
  import { i18n, t } from '../lib/i18n.svelte';

  interface Props {
    combo: Combo;
    maxW?: number;
    maxH?: number;
    frame?: string;
  }

  let { combo, maxW = 124, maxH = 92, frame = '#f3b31a' }: Props = $props();
  const uid = $props.id();

  // Same doubled-row geometry as combos.ts / legacy ComboShape (flat-top hexes).
  const H = 44;
  const Wd = H * 1.442;
  const dx = 0.75 * Wd;
  const W = (col1: number, row1: number) => (col1 % 2 === 0 ? row1 * 2 + 1 : row1 * 2);

  interface GradientDef {
    angle: number;
    stops: { offset: string; color: string }[];
  }

  const DEFAULT_FRAME: GradientDef = {
    angle: 150,
    stops: [
      { offset: '0%', color: '#ffdc60' },
      { offset: '42%', color: '#f1a71d' },
      { offset: '100%', color: '#c57a0b' },
    ],
  };

  /** Converts the CSS linear-gradient() strings from beeVisual into SVG paint servers. */
  function parseGradient(css: string, fallback: GradientDef): GradientDef {
    const m = /^linear-gradient\(\s*([\d.]+)deg\s*,(.+)\)$/.exec(css.trim());
    if (!m) return fallback;
    const stops: { offset: string; color: string }[] = [];
    for (const part of m[2].split(',')) {
      const s = /^(#[0-9a-f]{3,8})\s+([\d.]+)%/i.exec(part.trim());
      if (s) stops.push({ offset: s[2] + '%', color: s[1] });
    }
    return stops.length >= 2 ? { angle: Number(m[1]), stops } : fallback;
  }

  function shade(hex: string, factor: number): string {
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    const r = Math.round(((n >> 16) & 255) * factor);
    const g = Math.round(((n >> 8) & 255) * factor);
    const b = Math.round((n & 255) * factor);
    return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  }

  function gradientCoords(angle: number) {
    const rad = (angle * Math.PI) / 180;
    const dx2 = Math.sin(rad) / 2;
    const dy2 = -Math.cos(rad) / 2;
    return {
      x1: 0.5 - dx2,
      y1: 0.5 - dy2,
      x2: 0.5 + dx2,
      y2: 0.5 + dy2,
    };
  }

  const frameGrad = $derived<GradientDef>(
    frame === '#f3b31a'
      ? DEFAULT_FRAME
      : {
          angle: 150,
          stops: [
            { offset: '0%', color: frame },
            { offset: '42%', color: shade(frame, 0.78) },
            { offset: '100%', color: shade(frame, 0.52) },
          ],
        },
  );

  const points = $derived(
    combo.slots.map((slot) => ({
      x: (slot.col - 1) * dx,
      y: W(slot.col, slot.row) * (H / 2),
      slot,
      bg: parseGradient(cellBackground(slot.bee), DEFAULT_FRAME),
    })),
  );

  const bounds = $derived.by(() => {
    const minX = Math.min(...points.map((p) => p.x));
    const minY = Math.min(...points.map((p) => p.y));
    const maxX = Math.max(...points.map((p) => p.x)) + Wd;
    const maxY = Math.max(...points.map((p) => p.y)) + H;
    const rawW = maxX - minX;
    const rawH = maxY - minY;
    const k = Math.min(maxW / rawW, maxH / rawH, 1.35);
    return { minX, minY, rawW, rawH, k };
  });

  function hexPoints(inset: number): string {
    const w = Wd - inset * 2;
    const h = H - inset * 2;
    const ox = inset;
    const oy = inset;
    return [
      [ox + w * 0.25, oy],
      [ox + w * 0.75, oy],
      [ox + w, oy + h / 2],
      [ox + w * 0.75, oy + h],
      [ox + w * 0.25, oy + h],
      [ox, oy + h / 2],
    ]
      .map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2))
      .join(' ');
  }

  const outerHex = hexPoints(0);
  const innerHex = hexPoints(3);
  const iconW = Wd * 0.7;
  const iconH = H * 0.76;
  const iconX = (Wd - iconW) / 2;
  const iconY = (H - iconH) / 2;
</script>

<svg
  viewBox="{bounds.minX} {bounds.minY} {bounds.rawW} {bounds.rawH}"
  style="width: {bounds.rawW * bounds.k}px; height: {bounds.rawH * bounds.k}px"
  class="max-w-full shrink-0"
  aria-hidden="true"
  focusable="false"
>
  <defs>
    <linearGradient id="frame-{uid}" {...gradientCoords(frameGrad.angle)}>
      {#each frameGrad.stops as stop}
        <stop offset={stop.offset} stop-color={stop.color} />
      {/each}
    </linearGradient>
    {#each points as p, i}
      <linearGradient id="bg-{uid}-{i}" {...gradientCoords(p.bg.angle)}>
        {#each p.bg.stops as stop}
          <stop offset={stop.offset} stop-color={stop.color} />
        {/each}
      </linearGradient>
      <clipPath id="hex-{uid}-{i}">
        <polygon points={innerHex} />
      </clipPath>
    {/each}
  </defs>

  {#each points as p, i}
    <g transform="translate({p.x.toFixed(2)},{p.y.toFixed(2)})">
      <title>
        {beeLabel(p.slot.bee, i18n.lang)}{p.slot.gifted ? ' · ' + t('label.gifted') + ' ★' : ''}
      </title>
      <polygon points={outerHex} fill="url(#frame-{uid})" />
      <polygon points={innerHex} fill="url(#bg-{uid}-{i})" />
      {#if BEE_ICON[p.slot.bee]}
        <image
          href={BEE_ICON[p.slot.bee]}
          x={iconX}
          y={iconY}
          width={iconW}
          height={iconH}
          preserveAspectRatio="xMidYMid meet"
          clip-path="url(#hex-{uid}-{i})"
        />
      {/if}
      {#if p.slot.gifted}
        <polygon points={innerHex} fill="none" stroke="#ffd23f" stroke-width="2" />
        <text
          x={Wd * 0.78}
          y={H * 0.3}
          text-anchor="middle"
          font-size="13"
          font-weight="900"
          fill="#ffd23f"
          stroke="#6b3a00"
          stroke-width="0.6"
        >★</text>
      {/if}
    </g>
  {/each}
</svg>
