<script lang="ts">
  import type { Combo } from "../lib/combos";
  import { BEE_ICON } from "../lib/beeAssets";
  import { GIFTED_MARKER, cellBackground } from "../lib/beeVisual";

  interface Props {
    combo: Combo;
    maxW?: number;
    maxH?: number;
    frame?: string;
  }

  let {
    combo,
    maxW = 124,
    maxH = 92,
    frame = "var(--color-frame-a)",
  }: Props = $props();
  const uid = $props.id();

  // Geometry constants are shared by every instance; doubled row coordinate
  // matches combos.ts W(col1, row1). W grows toward the top of the hive
  // (combos.ts row1 is 1-based from the bottom), while SVG y grows downward,
  // so the icon y is the negated doubled coordinate. Negating W also keeps the
  // half-cell stagger: 1-based even columns have W+1 and thus sit H/2 higher
  // than odd columns at the same row, matching hive.ts cellCenter().
  const H = 44;
  const Wd = H * 1.442;
  const dx = 0.75 * Wd;
  const W = (col1: number, row1: number) =>
    col1 % 2 === 0 ? row1 * 2 + 1 : row1 * 2;

  interface GradientDef {
    angle: number;
    stops: { offset: string; color: string }[];
  }

  const DEFAULT_FRAME: GradientDef = {
    angle: 150,
    stops: [
      { offset: "0%", color: "var(--color-frame-a)" },
      { offset: "42%", color: "var(--color-frame-b)" },
      { offset: "100%", color: "var(--color-frame-c)" },
    ],
  };

  // SVG paint servers cannot take CSS linear-gradient() strings, so beeVisual's
  // game-data gradients are converted to <stop> elements once per bee id.
  function parseGradient(css: string): GradientDef {
    const m = /^linear-gradient\(\s*([\d.]+)deg\s*,(.+)\)$/.exec(css.trim());
    if (!m) return DEFAULT_FRAME;
    const parts = m[2].split(",").map((p) => p.trim());
    const stops: { offset: string; color: string }[] = [];
    for (const part of parts) {
      const s = /^(#[0-9a-f]{3,8})(?:\s+([\d.]+)%)?$/i.exec(part);
      if (s) stops.push({ offset: s[2] ? s[2] + "%" : "", color: s[1] });
    }
    if (stops.length < 2) return DEFAULT_FRAME;
    // Offset-less gradients (beeVisual's unknown-bee honey fallback) get even stops.
    if (stops.some((s) => !s.offset)) {
      const step = 100 / (stops.length - 1);
      return {
        angle: Number(m[1]),
        stops: stops.map((s, i) => ({
          offset: (s.offset ? parseFloat(s.offset) : i * step) + "%",
          color: s.color,
        })),
      };
    }
    return { angle: Number(m[1]), stops };
  }

  const gradientByBee = new Map<string, GradientDef>();
  function beeGradient(beeId: string): GradientDef {
    let grad = gradientByBee.get(beeId);
    if (!grad) {
      grad = parseGradient(cellBackground(beeId));
      gradientByBee.set(beeId, grad);
    }
    return grad;
  }

  function gradientCoords(angle: number) {
    const rad = (angle * Math.PI) / 180;
    const dx2 = Math.sin(rad) / 2;
    const dy2 = -Math.cos(rad) / 2;
    return { x1: 0.5 - dx2, y1: 0.5 - dy2, x2: 0.5 + dx2, y2: 0.5 + dy2 };
  }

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
      .map(([x, y]) => x.toFixed(2) + "," + y.toFixed(2))
      .join(" ");
  }

  const outerHex = hexPoints(0);
  const innerHex = hexPoints(3);
  const iconW = Wd * 0.7;
  const iconH = H * 0.76;
  const iconX = (Wd - iconW) / 2;
  const iconY = (H - iconH) / 2;

  const frameGrad = $derived<GradientDef>(
    frame === "var(--color-frame-a)"
      ? DEFAULT_FRAME
      : {
          angle: 150,
          stops: [
            { offset: "0%", color: frame },
            { offset: "42%", color: "var(--color-frame-b)" },
            { offset: "100%", color: "var(--color-frame-c)" },
          ],
        },
  );

  const points = $derived(
    combo.slots.map((slot) => ({
      x: (slot.col - 1) * dx,
      y: -W(slot.col, slot.row) * (H / 2),
      slot,
      bg: beeGradient(slot.bee),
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
      <polygon points={outerHex} fill="url(#frame-{uid})" />
      <polygon points={innerHex} fill="url(#bg-{uid}-{i})" />
      {#if Object.hasOwn(BEE_ICON, p.slot.bee)}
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
        <polygon
          points={innerHex}
          fill="none"
          stroke="var(--color-gold)"
          stroke-width="2"
        />
        <text
          x={Wd * 0.78}
          y={H * 0.3}
          text-anchor="middle"
          font-size="13"
          font-weight="900"
          fill="var(--color-gold)"
          stroke="var(--color-gold-ink)"
          stroke-width="0.6">{GIFTED_MARKER}</text
        >
      {/if}
    </g>
  {/each}
</svg>
