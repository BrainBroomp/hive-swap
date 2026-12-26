# HiveSwap visual redesign — Svelte 5 + Tailwind CSS 4 spec

Status: final visual spec for the Svelte component lanes. Source of truth for
tokens is `src/app.css` (`@theme`, `@layer base`, `@utility` primitives).
Legacy `src/styles.css` still drives the interim React app and is deleted at
cutover — do not copy its class names; use the mappings in §9.

Conventions used below: token names are Tailwind v4 utilities generated from
`--color-*` / `--radius-*` / `--shadow-*` / `--animate-*` (e.g. `--color-panel`
→ `bg-panel`, `border-line`, `text-muted`, `rounded-panel`, `shadow-pop`,
`animate-toast-in`). Arbitrary values are only for one-off legacy literals
(spacing in px, data-driven colours, rgba tints with no token).

---

## 1. Design principles

- **Honey on violet, always dark.** Every surface is a deep violet panel; the
  only loud colours are honey/gold (primary action, gifted, combo) and the
  two hint colours (cyan A / rose B). If a new element needs a colour, it
  borrows one of those jobs — it does not invent a hue.
- **The hive board is the product.** Hex cells carry state by ring + glow,
  never by shrinking the bee face. Motion is reserved for exactly two things:
  the hinted swap pair and toasts/modals entering.
- **One card recipe everywhere.** Hive cards, plan panel, combo cards, help
  cards and toolbars share `panel-card` + a `--color-line` border; hierarchy
  comes from padding/radius/accent bar, not new surface colours.
- **Desktop-dense, phone-simple.** Dense data (palette, slot finder) keeps its
  density ≥861px; below that, the same controls become ≥44px, horizontally
  scrollable or a bottom sheet — never just smaller.
- **State is never colour alone.** Hint A/B also get a letter badge, review
  status also gets ✓/!/✕ marks, gifted also gets ★. Colour is the fast
  channel, glyph + text is the reliable one.

## 2. Palette

All tokens live in `@theme` in `src/app.css`. Hexes evolve the legacy
`styles.css :root` values (same hues); semantic aliases were added where the
one legacy hue did two jobs (hint A vs Natro cyan, rose hint vs danger red).

| Token | Hex | Usage |
|---|---|---|
| `--color-bg` | `#0c0813` | App background base (under the body gradient, §3) |
| `--color-bg-2` | `#130d1f` | Deep gradient stop; modal textarea surround |
| `--color-ink` | `#05030a` | Modal backdrop at 80% (`bg-ink/80`) |
| `--color-panel` | `#1a1328` | Default card/panel surface tint |
| `--color-panel-2` | `#211834` | Raised panel tint, sticky sub-panels |
| `--color-panel-3` | `#2a2042` | Hover/raised tint inside panels |
| `--color-input` | `#0f0a1a` | Textarea/code input fill |
| `--color-line` | `rgba(255,220,140,.13)` | Card borders, topbar rule |
| `--color-line-2` | `rgba(255,255,255,.08)` | Inner borders, chip borders, dividers |
| `--color-line-strong` | `rgba(255,210,120,.26)` | Dock top border, modal border |
| `--color-text` | `#f5efe2` | Body text |
| `--color-text-bright` | `#fff8ea` | Headings (`h1–h4` base) |
| `--color-muted` | `#a99dbb` | Secondary text, labels, inactive tabs/chips |
| `--color-faint` | `#9a8fb0` | Tertiary hints (board hint line, scores) — raised from legacy `#9186a3` |
| `--color-placeholder` | `#b8acd6` | Input placeholders — raised from legacy `#867b98` (see §8) |
| `--color-gold` | `#ffc83d` | PRIMARY accent: focus ring, active borders, range, gifted glow |
| `--color-gold-2` | `#ff9f2e` | Gradient end (buttons, hero number) |
| `--color-gold-deep` | `#f3a71f` | Gradient end (active tab/segmented fill) |
| `--color-gold-soft` | `#ffe6a6` | Pale gold *text* on dark (stats, captions, active chip text) |
| `--color-gold-pale` | `#ffd970` | Links, combo code pill text |
| `--color-gold-ink` | `#251600` | Text on gold fills (primary buttons, active tab) |
| `--color-eyebrow` | `#d9b96f` | Eyebrow/section-label text (§4) |
| `--color-violet` | `#7c5cff` | Current-hive accent, body-gradient blob |
| `--color-violet-2` | `#8b7bff` | Current-hive card accent bar; combos-from-mine gradient start |
| `--color-violet-soft` | `#d6c8ff` | Mutation badge text |
| `--color-green` | `#4ade80` | Success dots/borders, pulse dot |
| `--color-green-soft` | `#86efac` | Success *text* on dark |
| `--color-rose` | `#fb7185` | Hint B; danger-ghost button tint family |
| `--color-rose-soft` | `#ffb3bf` | Danger text on dark |
| `--color-danger` | `#f87171` | Review "no match" / bad colour-check state |
| `--color-danger-soft` | `#fca5a5` | Danger text on dark |
| `--color-amber` / `--color-hazard` | `#fbbf24` | "check" state, missing-bee diff, toast warn dot |
| `--color-hazard-soft` | `#fcd34d` | Hazard/warn *text* on dark |
| `--color-cyan` | `#4bf6e0` | Toast info dot (legacy accent cyan) |
| `--color-mint-soft` | `#9ff5ea` | "on/active" badge text |
| `--color-hint-a` | `#22d3ee` | Swap-hint slot A (ring, badge, step pill) |
| `--color-hint-b` | `#fb7185` | Swap-hint slot B (same hex as `--color-rose`, separate name) |
| `--color-natro` | `#22d3ee` | Natro Macro buttons/tabs/borders (same hex as hint A, separate job) |
| `--color-natro-soft` | `#a5f3fc` | Natro button text on dark |
| `--color-frame-a/b/c` | `#ffdc60` / `#f1a71d` / `#c57a0b` | Occupied hex frame gradient stops (150°) |
| `--color-frame-empty-a/b/c` | `#b98a2c` / `#85601c` / `#604510` | Empty hex frame gradient stops (150°) |
| `--color-bee-tile-a/b` | `#ffe995` / `#ffd257` | Bee-icon backing tile gradient (160°) — `bee-tile` utility |

Data-driven colours that stay **inline style, not tokens** (they come from
data): bee cell background per bee (`cellBackground()` in `lib/beeVisual`),
mutation chip background (`MUTATION_COLORS`), rarity dot (`RARITY_COLOR`),
combo accent dot (`--rar`/combo colour), and the `--hc` hint colour var.

### Gradients & atmosphere (body, §3 base layer)

Body background (in `@layer base`, restores the legacy look at cutover):
violet radial top-left `rgba(124,92,255,.26)`, honey radial top-right
`rgba(255,176,44,.16)`, ember radial bottom `rgba(255,120,70,.08)`, over
`linear-gradient(180deg,#0f0a19,#0b0713)`, `background-attachment: fixed`.
Do not add per-component background blobs except: board wrap glow
(`radial-gradient(ellipse at 50% 30%, rgba(255,190,70,.10), transparent 64%)`),
plan hero (`radial-gradient(circle at 0% 0%, rgba(255,200,61,.25), transparent 60%)`
over `linear-gradient(135deg, rgba(255,200,61,.13), rgba(124,92,255,.18))`),
dropzone top glow, and the bright shot-guide card (§5.8, the one light surface).

Primary-button gradient: `linear-gradient(180deg,#ffd65a,#f6aa22)`, text
`--color-gold-ink`. Active tab/segment gradient: `linear-gradient(180deg,#ffd45a,#f2a51f)`.
Hero number / grad text: `linear-gradient(95deg,#ffe68f,#ffbe36 45%,#ff8e3c)`
(planner headline span) or vertical `linear-gradient(180deg,#fff5cf,#ffc83d 52%,#ff9d2e)`
(plan number) — applied as `bg-gradient-to-b … bg-clip-text text-transparent`.

## 3. Typography, spacing, radius, shadow, breakpoints, motion

### Type

Fonts (loaded in `app.css`, unchanged): display **Unbounded Variable**
(`font-display`), body **Manrope Variable** (`font-body`), mono
`font-mono`. Base `font-size: 14px`, `line-height: 1.45` on `body`.

| Role | Classes | Token |
|---|---|---|
| Page headline (planner) | `font-display text-hero font-bold tracking-[-0.015em] text-text-bright` | `--text-hero: clamp(24px,2.6vw,36px)` / 1.12 |
| Section headline (catalog/help) | `font-display text-section font-bold …` | `--text-section: clamp(22px,2.4vw,30px)` / 1.15 |
| Card/panel headings | `font-display text-[19px] font-bold` (hive/plan), `text-[15.5px]` (help card), `text-sm` (steps head) | — |
| Brand name | `font-display text-[19px] font-extrabold tracking-[-0.02em]`, "Swap" span `text-gold` | — |
| Eyebrow | `eyebrow` utility (11px/800/0.13em/uppercase/`--color-eyebrow`) | §4 |
| Plan hero number | `font-display text-plan-num font-extrabold text-center min-w-14` + gradient clip | `--text-plan-num: 46px` (40px <520px) |
| Body / lead | `text-sm leading-relaxed text-[#c9bdd9]`–`text-[#d5c9e2]` | — |
| Secondary/meta | `text-[12.5px] font-semibold text-muted` | — |
| Tiny labels (filter group, preview label) | `text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow` | — |
| Micro (slot no, palette names) | `text-[11px]` / `text-[9.5px] font-bold truncate` | — |

### Spacing

Tailwind default 4px scale only. Page gutter `px-[22px]` (12px <861px),
page `py-5` (14px <861px), card padding 15px, panel/modal-body padding
`px-5 pt-4 pb-5` (12px <861px), gaps 6/8/12/16px. No new spacing tokens.

### Radius (`--radius-*` → `rounded-*`)

| Token | Value | Use |
|---|---|---|
| `--radius-panel` | 22px | Hive cards, plan panel, modal, dock sheet top |
| `--radius-modal` | 22px | Modal shell (same value, separate name so modals can diverge) |
| `--radius-card` | 18px | Combo cards, help cards, catalog toolbar, board wrap |
| `--radius-control` | 12px | Buttons, inputs, step items, seg container (11px legacy ≈ 12) |
| `--radius-chip` | 999px | `chip` utility, badges, pills |

### Shadow (`--shadow-*` → `shadow-*`)

| Token | Value | Use |
|---|---|---|
| `--shadow-panel` | `0 20px 55px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,255,255,.05)` | `panel-card` |
| `--shadow-panel-raised` | same at .42 alpha | Plan panel (sticky, floats over boards) |
| `--shadow-pop` | `0 30px 90px rgba(0,0,0,.62)` | Modal shell |
| `--shadow-toast` | `0 14px 40px rgba(0,0,0,.5)` | Toasts |
| `--shadow-dock` | `0 -16px 44px rgba(0,0,0,.5)` | Palette dock |
| `--shadow-gold` | `0 8px 20px rgba(255,170,30,.26), inset 0 1px 0 rgba(255,255,255,.4)` | Primary buttons |
| `--shadow-gold-sm` | `0 4px 14px rgba(255,180,40,.32)` | Active tab |
| `--shadow-gold-glow` | `0 0 0 1px rgba(255,200,61,.32), 0 16px 40px rgba(0,0,0,.35)` | Highlighted combo card |
| `--shadow-hex-gifted` | `0 0 6px rgba(255,200,60,.55)` | Gifted hex outer glow (filter drop-shadow) |

### Breakpoints (project scale — replaces Tailwind defaults)

Defined in `@theme`; these are the legacy `styles.css` thresholds re-expressed
mobile-first. **Below `md` (861px) = stacked/phone layout; below `sm` (700px)
= compact phone.**

| Token | Min-width | Legacy `max-width` it replaces | Layout effect |
|---|---|---|---|
| `xs` | 520px | 520px | ≥520 normal; below: tabs wrap, compare stacks, hero number 40px |
| `sm` | 700px | — (task-required phone tier) | <700: single-col page already stacked; dock sheet peek; review stepper condensed |
| `md` | 861px | 860px | ≥861: 2-col workspace, dock inline bar, horizontal palette→grid; below: 1-col, dock bottom-sheet, palette horizontal scroll |
| `lg` | 981px | 980px | ≥981: modal 2-col calibrate/review, combo grid multi-col, shot-guide 3 steps; below: stack |
| `xl` | 1281px | 1280px | ≥1281: 3-col workspace (plan sticky right), topbar note visible; below: plan full-width under boards |
| `2xl` | 1600px | page max 1560/1600 | Container caps only (`max-w-[1560px]` on page is the binding value) |

In Svelte markup write mobile-first (`md:` = phone-and-up adjustments are the
*inverse* of legacy): e.g. legacy `@media(max-width:1280px){.workspace{2 col}}`
becomes `grid md:grid-cols-2 xl:grid-cols-3 grid-cols-1`.
Short-viewport rules (legacy `@media(max-height:720px)`) become arbitrary
variants: `[@media(max-height:720px)]:max-h-[27vh]` on dock body,
`[@media(max-height:720px)]:max-h-[50vh]` on calibrate/review images.

### Motion (`--animate-*` → `animate-*`, keyframes `hs-*` in `@theme`)

| Token | Animation | Use |
|---|---|---|
| `--animate-hint-pulse` | `hs-hint-pulse .85s ease-in-out infinite alternate` (drop-shadow 2px→15px in `--hc`) | Hinted hex pair only (2 elements) |
| `--animate-hl-pulse` | `hs-hl-pulse 1.1s ease-in-out infinite alternate` | Player highlight cells |
| `--animate-toast-in` | `hs-toast-in .22s ease-out both` (−8px Y, .98 scale → none) | Toasts |
| `--animate-pulse-dot` | `hs-pulse-dot 2.2s infinite` (green ring 0→7px) | Topbar "works offline" dot |
| `--animate-modal-in` | `hs-modal-in .18s ease-out both` (8px Y + .985 scale) | Modal shell |
| `--animate-backdrop-in` | `hs-backdrop-in .18s ease-out both` | Modal backdrop |
| `--animate-sheet-in` | `hs-sheet-in .22s ease-out both` (24px Y) | Mobile dock sheet expanding |

Transitions elsewhere: 120–150ms (`duration-150`), hover only. Hover lifts
use `motion-safe:hover:-translate-y-px`. Reduced motion: base layer kills
all animation/transition (see §8); hint/highlight rings are static shadows,
so state survives with motion off.

## 4. Utilities added (`@utility`) — and deliberately not added

Only patterns repeating at >6 call sites earned a utility; each is a *base
shape* — variants/sizes stay as plain utilities in markup.

| Utility | Justification (call sites) | Definition sketch |
|---|---|---|
| `panel-card` | Hive cards ×2, plan panel, combo cards (204), help cards (8+), catalog toolbar, catalog-preset banner — >200 instances | `position:relative; border:1px solid var(--color-line); background-image: linear-gradient(180deg, rgba(33,24,53,.94), rgba(19,13,32,.94)); box-shadow: var(--shadow-panel)` + markup `rounded-panel p-[15px]` etc. |
| `chip` | Filter chips, rarity chips, toggle chips, rev pills, badges, need-chips, slot chips, natro chips — >8 patterns | Inline-flex pill base (see `app.css`); active state in markup: `data-[active=true]:border-gold/60 data-[active=true]:bg-gold/15 data-[active=true]:text-gold-soft` |
| `bee-tile` | Step icons, diff tokens, palette thumbs, suggest-btn icons, rev-picked icon, need-chip icons, natro-chip icons, brush chip — 8 patterns | `background-image: linear-gradient(160deg, var(--color-bee-tile-a), var(--color-bee-tile-b))` + markup size/radius/padding |
| `hex-clip` | Board frame+inner, mini-hex frame+inner, player board — every cell of every board (>6 per board) | `clip-path: polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)` |
| `eyebrow` | Planner, both hive heads, plan head, catalog head, help head, modal heads, import steps — 8 patterns | 11px/800/uppercase/0.13em/`--color-eyebrow` |

**No button utility.** Button variants differ enough (primary gradient,
gold-ghost, ghost, danger, natro, violet) that a utility would grow variant
classes anyway; copy the recipes in §5.1 instead. Same reasoning rejects
`grad-text` (2 call sites), `input` (markup recipe below), and `seg` (one
component owns it).

### 5.1 Button & control recipes (copy into markup)

Base (all buttons): `inline-flex items-center justify-center gap-1.5 rounded-control border border-transparent px-4 py-[9px] text-[13.5px] font-extrabold leading-[1.2] whitespace-nowrap no-underline transition duration-150 hover:not-disabled:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed disabled:grayscale-[0.3]`
Small: swap `px-[11px] py-1.5 text-[12.5px] rounded-[10px]`.

| Variant | Extra classes |
|---|---|
| Primary | `bg-[linear-gradient(180deg,#ffd65a,#f6aa22)] text-gold-ink shadow-gold hover:not-disabled:-translate-y-px` |
| Gold-ghost | `border-gold/45 text-gold-soft bg-[linear-gradient(180deg,rgba(255,208,92,.22),rgba(255,160,40,.12))] hover:not-disabled:border-gold-pale/70` |
| Ghost | `border-line-2 bg-white/[0.045] text-[#e8ddf2] hover:not-disabled:bg-white/10 hover:not-disabled:border-gold/30` |
| Danger-ghost | ghost + `text-rose-soft hover:not-disabled:border-rose/50` |
| Natro | `border-natro/45 text-natro-soft bg-[linear-gradient(180deg,rgba(34,211,238,.18),rgba(34,211,238,.08))] hover:not-disabled:border-natro-soft/75` |
| Violet ("from my bees") | `border-violet-2/50 text-[#e9e3ff] bg-[linear-gradient(180deg,rgba(139,123,255,.26),rgba(124,92,255,.10))]` + count pill `bg-black/40 text-gold-soft rounded-full px-1.5` |
| Icon button | `grid place-items-center size-8 rounded-[10px] border border-line-2 bg-white/[0.04] text-[#e8ddf2] hover:not-disabled:bg-white/10 hover:not-disabled:border-gold/35 disabled:opacity-35` (44px touch variant §7) |
| Segmented (`seg`) | Wrap: `inline-flex gap-0.5 rounded-[11px] border border-line-2 bg-black/30 p-[3px]`; btn `rounded-lg px-[11px] py-[5px] text-[12.5px] font-bold text-muted hover:text-text data-[active=true]:bg-[linear-gradient(180deg,#ffd45a,#f2a51f)] data-[active=true]:text-gold-ink data-[active=true]:shadow-gold-sm` |
| Lang switch | Same shell as segmented, `rounded-[11px] p-[3px] gap-0.5`; btn `px-[9px] py-[5px] text-xs text-muted data-[active=true]:text-gold-ink data-[active=true]:bg-[linear-gradient(180deg,#ffd65a,#f3a71f)]` |
| Text input | `rounded-[11px] border border-line-2 bg-black/30 px-3 py-[9px] text-[13.5px] text-text placeholder:text-placeholder outline-none focus:border-gold/60 focus:shadow-[0_0_0_3px_rgba(255,200,61,.14)]` (small: `py-1.5 px-2.5 text-[12.5px] rounded-[10px]`; select adds `cursor-pointer [&>option]:bg-panel`) |
| Range | `w-full accent-gold cursor-pointer` (Tailwind `accent-gold` from `--color-gold`) |

Badges (non-interactive, use `chip` + tint or plain spans):
gifted `border-gold/40 bg-gold/15 text-gold-pale`; mutation
`border-violet-2/40 bg-violet-soft/15 text-violet-soft` (legacy used
`rgba(167,139,250,…)` alpha); on/active `border-cyan/40 bg-cyan/10 text-mint-soft`;
target/ok `border-green/40 bg-green/10 text-green-soft`; code pill
`rounded-[7px] border border-gold/30 bg-gold/10 px-[7px] py-0.5 text-[11px] font-extrabold text-gold-pale`.

## 5. Per-surface specs

### 5.0 App shell / topbar

- Root: `min-h-screen font-body text-text` (body base already sets bg/text).
- Topbar: `sticky top-0 z-[300] border-b border-line bg-[#0c0814]/82 backdrop-blur-[18px] backdrop-saturate-[1.4]`.
  Inner: `mx-auto flex min-h-[66px] max-w-[1600px] flex-wrap items-center gap-x-[22px] gap-y-2 px-[22px] py-2`; <md: `flex-nowrap gap-x-3.5 px-3.5`, tabs pushed right (`ml-auto`); <xs: wrap, tabs full-width row (`order-3 w-full`, each tab `flex-1 justify-center`), brand sub hidden.
- Brand: `flex items-center gap-2.5 text-left` button; logo `grid place-items-center [filter:drop-shadow(0_4px_10px_rgba(255,180,40,.35))]`; name per §3; sub `text-[10.5px] text-muted mt-[3px]` (hidden <xs).
- Tabs: shell `inline-flex gap-1 rounded-[14px] border border-line-2 bg-white/[0.04] p-1`; tab `inline-flex items-center gap-1.5 rounded-[10px] border-0 bg-transparent px-[15px] py-2 text-[13.5px] font-bold text-muted hover:bg-white/5 hover:text-text data-[active=true]:bg-[linear-gradient(180deg,#ffd65a,#f3a71f)] data-[active=true]:text-gold-ink data-[active=true]:shadow-gold-sm`; badge `rounded-full bg-black/20 px-1.5 py-px text-[10.5px] font-extrabold`.
- Topbar note (offline): `ml-auto hidden xl:flex items-center gap-[7px] whitespace-nowrap text-xs text-muted`; dot `size-[7px] rounded-full bg-green animate-pulse-dot`. Hidden below `xl` (legacy 1280 rule).
- Page wrap: `mx-auto max-w-[1560px] px-[22px] pt-5 pb-6` (12px sides <md). Main bottom padding = dock height var, §7 — never a literal.
- Planner header: eyebrow + `h1` (`text-hero`, gradient span on the key phrase:
  `bg-[linear-gradient(95deg,#ffe68f,#ffbe36_45%,#ff8e3c)] bg-clip-text text-transparent`),
  lead `max-w-[690px] text-sm leading-[1.55] text-[#c9bdd9]`; tools column
  right-aligned (`items-start` <md): size segmented picker + ghost small buttons
  (Demo = ghost, Clear = danger-ghost).
- Workspace: `grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 items-start`.
- Footnote: `mt-3.5 rounded-2xl border border-dashed border-line bg-white/[0.035] px-4 py-[11px] text-[13px] leading-[1.5] text-[#cdc1dc]`, its `<b>` `text-gold-soft`.

### 5.1 HiveBoard (hex cells)

Board container: `relative w-full overflow-hidden` (board-fit) → inner
`relative origin-top-left select-none` with JS transform scale; wrap glow
`rounded-[18px] bg-[radial-gradient(ellipse_at_50%_30%,rgba(255,190,70,.10),transparent_64%)] px-0.5 pt-2 pb-1`. Hint arrow: one absolutely-positioned
`<svg>` overlay (`overflow-visible pointer-events-none z-[12]`) per board
with the A↔B curved arrow — keep as SVG, never per-cell.

**Rendering decision — interactive boards: DOM + `clip-path` (keep legacy
approach).** Each cell is a real `<button>` (focus, aria-label, drag handlers
for free) with exactly two clipped layers: frame div + inner div. 50 cells =
100 clipped elements, fine on modern phones **if** only the ≤2 hint cells
animate. Static previews (ComboShape, §5.5) must be one SVG instead.
Perf rules: scale via transform on the board wrapper only; `will-change` only
on the transformed wrapper; never animate `filter` on all cells (hint pulse
touches 2 cells); bee `<img draggable={false}>` (drag is board-level).

Cell anatomy (all `absolute`, positioned in px by layout code):

```
<button class="hex-clip group absolute cursor-pointer transition-[filter,opacity] duration-150
               [background:linear-gradient(150deg,var(--color-frame-a)_0%,var(--color-frame-b)_42%,var(--color-frame-c)_100%)]">
  <span class="hex-clip absolute inset-[4.5px] flex items-center justify-center overflow-hidden"
        style="background:{cellBackground(cell.bee)}">
    <img class="h-[76%] w-[70%] object-contain pointer-events-none select-none [filter:drop-shadow(0_2px_2px_rgba(0,0,0,.28))]">
    badges…
  </span>
</button>
```

State matrix (exact treatments; legacy class → Svelte equivalent):

| State | Frame (outer) | Inner / extra | Z |
|---|---|---|---|
| Normal occupied | gradient above (frame-a/b/c) | `cellBackground(bee)` inline | auto |
| Empty | `[background:linear-gradient(150deg,var(--color-frame-empty-a),var(--color-frame-empty-b)_48%,var(--color-frame-empty-c))]` | stripes: `[background:repeating-linear-gradient(135deg,rgba(255,205,80,.06)_0_6px,transparent_6px_12px),linear-gradient(160deg,#2b1e10,#1a1208)]` + centred `+` `text-[30px] font-light text-gold/30` (→ `hover:text-gold-pale` when interactive) | auto |
| Gifted | `shadow-hex-gifted` on outer (drop-shadow follows clip) | inner ring `[box-shadow:inset_0_0_0_2px_rgba(255,224,110,.92),inset_0_0_18px_rgba(255,196,60,.32)]`; ★ span `absolute right-[14%] top-[9%] text-[18px] leading-none text-[#ffd23f] [text-shadow:0_1px_0_#6b3a00,0_0_8px_rgba(255,200,50,.85)]` | auto |
| Mutation badge | — | pill `absolute bottom-[13%] left-[12%] rounded-[5px] px-1 py-px text-[8.5px] font-extrabold leading-[1.15] text-[#1a0f00] shadow-[0_1px_2px_rgba(0,0,0,.45)]`, `style="background:{MUTATION_COLORS[mut]}"` | 3 |
| Combo member | frame unchanged | inner `inset-[5.5px]` + `[box-shadow:inset_0_0_0_1px_rgba(0,0,0,.25),inset_0_0_18px_rgba(255,255,255,.14)]` (white inner glow = combo, distinct from gold gifted ring) | auto |
| Hint A | `animate-hint-pulse` + `style="--hc:var(--color-hint-a)"` | inner `[box-shadow:inset_0_0_0_3.5px_var(--hc),inset_0_0_0_6.5px_#140c04,inset_0_0_26px_var(--hc)]` | 11 |
| Hint B | same, `--hc:var(--color-hint-b)` | same; badge `bg-hint-b` | 11 |
| Hint A/B badge | — | `absolute right-[9%] bottom-[11%] z-[4] grid size-[23px] place-items-center rounded-full border-[2.5px] border-[#140c04] text-[12.5px] font-black leading-none text-[#140c04] shadow-[0_2px_8px_rgba(0,0,0,.55)] bg-hint-a` (B: `bg-hint-b`) | 4 in cell |
| Non-hint cells while hint active | — | board gets `data-has-hint`; each non-hinted inner: `[filter:saturate(.6)_brightness(.8)]` unless selected/hl/dragover (conditional class in markup, not a CSS descendant rule) | auto |
| Selected (editor) | `[filter:drop-shadow(0_0_9px_rgba(255,255,255,.9))]` | inner `[box-shadow:inset_0_0_0_2.5px_#ffffff,inset_0_0_20px_rgba(255,255,255,.25)]` | 6 |
| Player highlight (`is-hl`) | `animate-hl-pulse` | inner `[box-shadow:inset_0_0_0_2.5px_#ffffff,inset_0_0_22px_rgba(255,255,255,.32)]` | 7 |
| Dim (other bees while combo preview etc.) | `opacity-70` on outer | — | auto |
| Hover (interactive) | `hover:brightness-110 hover:saturate-105` | empty-cell `+` turns `text-gold-pale` | 3 |
| Drag-over | `brightness-[1.28] [filter:drop-shadow(0_0_8px_rgba(255,225,130,.95))]` | — | 8 |
| Keyboard focus | `focus-visible:outline-none` (global outline is square — clipped away) + `z-[9]`; inner via `group-focus-visible:` ring: `[box-shadow:inset_0_0_0_2.5px_var(--color-gold),inset_0_0_20px_rgba(255,200,61,.35)]` and outer gold drop-shadow | 9 |

Slot number: `absolute left-[13%] top-[12%] rounded-md bg-black/45 px-1 text-[11px] font-extrabold leading-[15px] text-[#fff8e4] [text-shadow:0_1px_1px_rgba(0,0,0,.7)]`. Face img as in anatomy above. All badge spans: `pointer-events-none`.

ComboShape/mini-hex rendering is §5.5.

### 5.2 HivePanel (current / target cards)

- Card: `panel-card rounded-panel p-[15px] pb-[13px] min-w-0 scroll-mt-[86px]`
  (scroll-margin clears the sticky topbar).
- Accent bar (markup span, not `::before`): `absolute -top-px left-[22px] right-[22px] h-0.5 rounded-full bg-gradient-to-r from-transparent via-[var(--card-accent)] to-transparent opacity-85`, card sets `style="--card-accent:#8b7bff"` (current) or `style="--card-accent:var(--color-gold)"` (target).
- Head: `flex flex-wrap items-start justify-between gap-2.5`; eyebrow;
  `h2` `font-display text-[19px] mt-[3px] mb-[3px]`; meta row
  `flex flex-wrap items-center gap-[7px] text-[12.5px] font-semibold text-muted`
  (gifted count span `text-gold-soft font-extrabold`, combo-on `text-gold-soft font-extrabold`, separator `opacity-50`).
- Actions row: `flex flex-wrap items-center gap-1.5` — Copy ghost-sm,
  Gift-all ghost-sm (`data-[active=true]:border-gold/65 data-[active=true]:bg-gold/20 data-[active=true]:text-gold-soft`),
  Natro button (§5.1 recipe), violet "combos from my bees" (§5.1) with count pill,
  icon-btns (undo/clear, danger clear `hover:border-rose/50 hover:text-rose-soft`).
- Board wrap + hint line: hint `mt-1 mb-[9px] text-center text-[11.5px] leading-[1.35] text-faint`.
- Combos strip: `mt-2.5 border-t border-line-2 pt-2.5 flex flex-col gap-[7px]`;
  title `text-[11px] font-extrabold uppercase tracking-[0.08em] text-[#d9c9a8]`;
  empty row `flex items-center gap-2 text-[12.5px] text-muted`.
- <xs: head stacks (`flex-col` base, `sm:` row), actions full-width wrap.

### 5.3 PaletteDock

Desktop (≥861px): `fixed inset-x-0 bottom-0 z-[500] border-t border-line-strong bg-[#0f0a19]/95 backdrop-blur-[18px] backdrop-saturate-[1.4] shadow-dock px-[18px] pt-[9px] pb-[11px]`.
Top row: `mx-auto flex max-w-[1560px] flex-wrap items-center justify-between gap-x-3.5 gap-y-2`;
left group `flex flex-wrap items-center gap-2`: dock title `flex items-center gap-[7px] whitespace-nowrap text-[13px] font-extrabold text-gold-soft` + dot `size-2 rounded-full bg-gold shadow-[0_0_10px_var(--color-gold)]` (hidden <md); brush chip `inline-flex min-h-[34px] max-w-[210px] items-center gap-1.5 overflow-hidden rounded-[11px] border border-line-2 bg-white/5 py-0.5 pr-2 pl-[3px] text-[12.5px] font-bold` (img `bee-tile size-[27px] rounded-lg p-0.5 object-contain`, empty-name `text-muted font-semibold text-xs`, star `text-[#ffd23f]`); tool toggle-chips (`chip` + `rounded-[11px] px-2.5 py-1.5 text-xs`, active `border-gold/60 bg-gold/15 text-gold-soft shadow-[inset_0_0_12px_rgba(255,200,61,.12)]`); gifted/mutation toggles same recipe; target select (input recipe small, `max-w-[170px]`).
Right group `flex flex-1 flex-wrap items-center justify-end gap-2 min-w-[260px]`: search input `w-[250px]`, rarity chips row (`flex gap-1 flex-wrap`), collapse icon-btn.
Body: `mx-auto mt-[7px] max-w-[1560px] max-h-[44vh] overflow-y-auto pr-0.5` (27vh short viewport). Cell-editor strip (when a cell is selected): `mb-[7px] flex flex-wrap items-center gap-x-2.5 gap-y-2 rounded-[13px] border border-gold/40 bg-[linear-gradient(90deg,rgba(255,200,61,.14),rgba(124,92,255,.12))] px-2.5 py-[7px]` with 30px bee-tile icon, name `text-sm font-extrabold`, empty hint `text-gold-soft text-[12.5px] font-bold`, controls (gifted/mutation selects + clear-erased icon btn).
Palette grid: `grid grid-cols-[repeat(auto-fill,minmax(54px,1fr))] gap-1 py-0.5`; item `relative flex min-w-0 flex-col items-center gap-0.5 rounded-[11px] border border-transparent bg-white/[0.035] px-0.5 pt-1 pb-[3px] text-muted transition hover:border-gold/25 hover:bg-white/10 hover:text-text data-[active=true]:border-gold data-[active=true]:bg-gold/15 data-[active=true]:text-gold-soft data-[active=true]:shadow-[0_0_0_1px_rgba(255,200,61,.3),0_6px_16px_rgba(0,0,0,.3)]`; img `bee-tile size-[33px] rounded-[9px] p-0.5 object-contain pointer-events-none`; name `pal-name` truncate `text-[9.5px] font-bold leading-[1.15]`; rarity dot `absolute right-1 top-1 size-[7px] rounded-full border border-black/40` + `style="background:{RARITY_COLOR[bee.rarity]}"`.
Collapsed line: `mx-auto mt-[5px] flex max-w-[1560px] items-center gap-1.5 text-[12.5px] text-muted` (22px thumb `bg-[#ffd666] rounded-md p-px`, name `<b>` gold-soft).

**Mobile bottom sheet (<md / 861px):** dock becomes a sheet anchored to the
bottom (still `fixed inset-x-0 bottom-0 z-[500]`).
- Peek state (collapsed): one row, `min-h-14` (touch), drag handle centred
  (`mx-auto mb-1 h-1 w-10 rounded-full bg-white/20`), brush chip + bee name
  left, expand icon-btn (chevron-up, ≥44px) right; dock title hidden; filters
  row wraps full-width: search `flex-1` + rarity chips `max-w-[56%] flex-nowrap overflow-x-auto`.
- Expanded: `rounded-t-panel border-t border-line-strong shadow-dock animate-sheet-in`, body `max-h-[60dvh]` scroll; palette becomes horizontal snap scroll:
  `flex flex-nowrap gap-1 overflow-x-auto py-0.5 pb-1.5 snap-x`, items `flex-[0_0_58px] snap-start`, name max-w-[54px].
- Safe area: bottom padding `pb-[max(11px,env(safe-area-inset-bottom))]` on the dock root (all sizes).
- Height accounting: **no magic padding** — see §7 (`--dock-h` measured).

### 5.4 PlanPanel

- Shell: `panel-card rounded-panel shadow-panel-raised flex min-w-0 flex-col gap-3 p-[15px] pt-[15px] pb-4 xl:sticky xl:top-[82px] xl:max-h-[calc(100dvh-98px)] xl:overflow-y-auto [&>*]:flex-none` — the `[&>*]:flex-none` is load-bearing (legacy bug: steps list collapsed inside the scrollable panel). Below `xl` it is static full-width.
- Head: eyebrow + `h2` 19px; right side small ghost buttons (catalog link).
- Empty state: §5.8.
- Hero: `flex items-center gap-[13px] rounded-[18px] border border-gold/40 px-[15px] py-[13px] [background:radial-gradient(circle_at_0%_0%,rgba(255,200,61,.25),transparent_60%),linear-gradient(135deg,rgba(255,200,61,.13),rgba(124,92,255,.18))] shadow-[inset_0_1px_0_rgba(255,255,255,.1)]`;
  number `font-display text-plan-num font-extrabold text-center min-w-14 bg-[linear-gradient(180deg,#fff5cf,#ffc83d_52%,#ff9d2e)] bg-clip-text text-transparent [filter:drop-shadow(0_4px_12px_rgba(255,170,30,.3))]` (40px <xs via `max-xs:text-[40px]` — Tailwind v4 supports `max-xs:`);
  title `text-[14.5px] font-extrabold leading-[1.25] text-[#fff5df]`; sub = status pills (below).
- **Min/exact badges:** render the hero sub as two `chip`-based pills, never
  free text alone: `minimum` pill `border-gold/35 bg-gold/10 text-gold-soft`;
  `exact target` pill (only when `plan.exact`) `border-green/40 bg-green/10 text-green-soft`;
  when **not** exact, replace the second pill with a hazard pill
  `border-hazard/45 bg-hazard/10 text-hazard-soft` ("sets differ") and the
  existing diff callout below explains. Never claim exact when `!plan.exact`
  (0 swaps + exact → green "already matches" callout instead of hero pills).
- Stat row: `grid grid-cols-3 gap-[7px]`; stat `flex flex-col items-center gap-px rounded-[13px] border border-line-2 bg-white/[0.04] px-1 py-[7px] pb-1.5`; num `font-display text-[17px] font-bold leading-[1.2] text-gold-soft`; label `text-[11px] text-muted`.
- Callouts: base `rounded-[14px] border px-[13px] py-[11px] text-[13px] leading-[1.45]`; ok `border-green/35 bg-green/10 text-[#d7f7e0]`; bad `border-rose/40 bg-rose/10 text-[#ffe1e5]` + title `font-display text-sm font-bold text-[#ffd0d7] mb-[5px]`; `<b class="text-white">`.
- Player: `flex flex-col gap-[7px] rounded-2xl border border-line-2 bg-[#090611]/55 px-2.5 pt-2 pb-[11px]`; board `mx-auto w-full max-w-[322px]` (HiveBoard scaled, `pointer-events-none`); caption `text-center text-[12.5px] text-muted` with `<b class="text-gold-soft">`, combos span `font-bold text-green-soft`; range input §5.1; buttons row `flex flex-wrap justify-center gap-1.5` (Start ghost-sm, Play/Pause primary-sm, Step ghost-sm) — each `min-h-11` <md.
- Steps head: `flex flex-wrap items-baseline justify-between gap-2`; `h3` `font-display text-sm`.
- Steps list: `flex max-h-[318px] flex-col gap-1.5 overflow-y-auto pr-[3px]` (360px <xl).
  Step item (button): `flex w-full items-center gap-2 rounded-control border border-line-2 bg-white/[0.035] px-2 py-1.5 text-left transition hover:border-gold/30 hover:bg-gold/[0.08] data-[active=true]:border-gold data-[active=true]:bg-gold/15 data-[active=true]:shadow-[0_0_0_1px_rgba(255,200,61,.32)] data-[done=true]:opacity-75 data-[hoverhint=true]:border-gold-pale data-[hoverhint=true]:bg-gold/10`;
  step-no `grid size-[25px] flex-none place-items-center rounded-lg bg-white/10 text-xs font-extrabold text-gold-soft` (active: `bg-[linear-gradient(180deg,#ffd65a,#f3a71f)] text-gold-ink`; hover-hint same);
  body `flex min-w-0 flex-1 items-center gap-[5px]`; slot box `flex min-w-0 flex-1 items-center gap-1 overflow-hidden rounded-[9px] bg-black/25 px-1 py-0.5 pl-1` (+ hint ring `shadow-[inset_0_0_0_1.5px_rgba(34,211,238,.55)]` A / rose B);
  slot pill `flex-none whitespace-nowrap rounded-md bg-[linear-gradient(180deg,#ffe18a,#ffc23d)] px-[5px] py-px text-[10.5px] font-extrabold text-[#2a1a00]`;
  bee icon `bee-tile size-[23px] flex-none rounded-md p-0.5 object-contain` (+ hint `shadow-[0_0_0_2px_var(--color-hint-a)]` / hint-b);
  bee name `truncate whitespace-nowrap text-[11.5px] font-bold` (10.5px <xs);
  arrow `flex-none text-[15px] font-extrabold text-gold` (→);
  hint letter chip `grid size-[17px] flex-none place-items-center rounded-full border-[1.5px] border-[#140c04] text-[10px] font-black leading-none text-[#140c04] shadow-[0_1px_3px_rgba(0,0,0,.4)] bg-hint-a` (B: `bg-hint-b`).
- Why `<details>`: `border-t border-dashed border-line pt-[9px] text-[12.5px] leading-[1.5] text-muted`; summary `cursor-pointer select-none text-[13px] font-extrabold text-gold-soft`; `<b class="text-text">`; warn text `text-hazard-soft`.
- Diff blocks: missing `rounded-[14px] border border-hazard/35 bg-hazard/[0.08] p-[9px] px-2.5 flex flex-col gap-1.5`, extra same with rose; head `text-[11px] font-extrabold uppercase tracking-[0.07em] text-gold-soft`; item `flex items-center justify-between gap-2 rounded-[10px] bg-black/25 px-2 py-[5px]`; qty `whitespace-nowrap text-xs font-extrabold text-gold-pale`; token row `flex min-w-0 flex-wrap items-center gap-1.5`, icon `bee-tile size-7 rounded-lg p-0.5 object-contain` (muted: `grayscale-[0.45] brightness-[0.88]`), name `text-[13px] font-bold`, count `text-gold-pale`; mini-chips gifted `border border-gold/40 bg-gold/20 text-gold-pale`, mutation inline-style bg.
- Combos summary: `border-t border-dashed border-line pt-[11px] flex flex-col gap-2`; count badge `font-display rounded-full border border-gold/35 bg-gold/15 px-[9px] py-0.5 text-xs font-bold text-gold-soft`; combo chips `chip` + `text-text font-semibold normal-case` (dot `size-[9px] rounded-full shadow-[0_0_7px_currentColor]`, off `bg-[#5b4f70] shadow-none`).

### 5.5 ComboCatalog + ComboShape

- Head: eyebrow + `h2 text-section`; lead `max-w-[800px] text-sm leading-[1.55] text-[#cbbfd9]` (`<b class="text-gold-soft">`); stats row `flex flex-wrap items-stretch gap-2`: stat card `flex min-w-[86px] flex-col items-center justify-center rounded-[14px] border border-line-2 bg-white/[0.04] px-[13px] py-2`, num `font-display text-[21px] font-bold leading-[1.15] text-gold-soft`, label `max-w-32 text-center text-[11px] leading-[1.25] text-muted`.
- Preset banner (from-my-bees): `mb-2.5 flex flex-wrap items-center gap-2.5 rounded-[14px] border border-violet-2/45 bg-[linear-gradient(180deg,rgba(139,123,255,.18),rgba(124,92,255,.08))] px-3 py-2.5 text-[13px] leading-[1.45] text-[#e9e3ff]` (icon 18px, text `<b class="text-[#fff3c4]">` + clear ghost icon-btn).
- Toolbar: `panel-card rounded-card flex flex-col gap-[11px] p-3 px-3.5` (radius-card 18px); search row `flex flex-wrap gap-2` (search `flex-1 min-w-[220px]`, select `min-w-[190px]`); filter groups `flex flex-wrap items-start gap-x-[22px] gap-y-2.5`, group `flex flex-wrap items-center gap-2`, label `whitespace-nowrap text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow`, chips row `flex flex-wrap gap-[5px]` (active chip per §4).
- Result line: `px-[3px] text-[13px] text-[#d8cce6]`, `<b class="text-gold-soft">`.
- Grid: `grid grid-cols-1 gap-3 lg:grid-cols-[repeat(auto-fill,minmax(440px,1fr))] items-start` (single col below lg).
- Card: `panel-card rounded-card flex min-w-0 flex-col gap-2.5 p-3 px-[13px] scroll-mt-[90px] transition duration-150 hover:border-gold/30 motion-safe:hover:-translate-y-px data-[highlight=true]:border-gold data-[highlight=true]:shadow-gold-glow data-[target=true]:border-green/45`.
  Top row `flex items-start gap-3` (stacks <md: `flex-col`, shape wrap full width).
  Shape wrap: `flex min-h-[92px] flex-[0_0_126px] items-center justify-center overflow-hidden rounded-[14px] border border-line-2 bg-[radial-gradient(circle_at_50%_45%,rgba(255,255,255,.07),rgba(0,0,0,.24))] p-1` (<md: `flex-none w-full`).
  Main: code pill (§5.1) + `h3 text-[14.5px] leading-[1.28]`; badges row `flex flex-wrap gap-[5px]`; effects `list-disc pl-4 text-[12.5px] leading-[1.45] text-[#e7dccb] marker:text-gold`.
  Bottom: `flex flex-col gap-2 border-t border-dashed border-line-2 pt-2`; needs `flex flex-wrap gap-[5px]`: need-chip `inline-flex items-center gap-1 whitespace-nowrap rounded-[9px] border border-line-2 bg-black/25 py-0.5 pr-1.5 pl-[3px] text-[11px] font-bold text-[#eadfce]` (icon `bee-tile size-5 rounded-[5px] p-px object-contain`; missing: `border-rose/45 bg-rose/10 text-[#ffc9d0]`); actions `flex flex-wrap items-center justify-between gap-2`: availability `text-[11.5px] font-bold leading-[1.3]` (ok `text-green-soft`, no `text-hazard-soft`) + Add button (primary-sm; when in target → ghost-sm "In target ✓" + remove).
- **ComboShape rendering: one inline SVG per card.** Compute pointy-top hex
  centres from the combo slots (same `W(col,row)` math as legacy), then:
  `<svg viewBox="{minX} {minY} {rawW} {rawH}" class="h-[92px] w-auto max-w-full" aria-hidden="true">`
  with a `<defs>`: one `linearGradient#frame-{uid}` (frame-a→b→c, 150°) and one
  `<clipPath id="hex-{uid}-{i}">` per slot (polygon points in slot-local coords,
  applied via `transform="translate(x,y)"` group). Per slot: outer
  `<polygon fill="url(#frame)">`, inner `<polygon>` scaled to inset 3px with
  `fill="{cellBackground}"` (SVG fills accept CSS gradients — pass the same
  gradient string), `<image href preserveAspectRatio="xMidYMid meet" clip-path>` at
  72% centred, gifted `<text>` ★ at top-right (`fill #ffd23f`, font-size ~13/44 of cell).
  No per-cell DOM, no transform-scale wrapper: `viewBox` does the fitting
  (cap scale at 1.35 only by sizing the svg box). Cards are static preview —
  the whole card keeps one `<title>`/aria-label from the card itself.
  (Why not DOM here: 204 cards × up to ~12 slots of nested clipped divs is the
  heaviest DOM in the app; SVG is one element per card and repaints once.)

### 5.6 Modals — shared shell, ImportModal, NatroModal

**Shared Modal shell** (all modals):
- Backdrop: `fixed inset-0 z-[1000] flex items-center justify-center bg-ink/80 p-[18px] backdrop-blur-[8px] animate-backdrop-in` (8px padding <md).
- Shell: `flex max-h-[calc(100dvh-36px)] w-[min(1180px,100%)] flex-col overflow-hidden rounded-modal border border-line-strong bg-[linear-gradient(180deg,#1c142c,#130d20)] shadow-pop animate-modal-in`.
- Head: `flex items-start justify-between gap-3 border-b border-line-2 px-5 pt-[15px] pb-3` (12px sides <md); eyebrow + `h2 font-display text-[19px] mt-[3px]`; right group `flex items-center gap-2` (step indicator / hint text desktop-only + close button).
- Close: icon-btn recipe, **44px** (`size-11`) — modals are primary-action
  surfaces. Behaviour (component lane owns wiring, visual spec only):
  `role="dialog" aria-modal="true" aria-labelledby={titleId}`, focus moves to
  the shell/close on open and traps inside, Esc + backdrop-self-click close,
  focus returns to the opener. Backdrop click must check `e.target === currentTarget`.
- Body: `overflow-y-auto px-5 pt-4 pb-5` (12px <md). Optional foot:
  `flex flex-wrap items-center justify-between gap-2.5 border-t border-line-2 px-5 pt-3 pb-3.5`.

**ImportModal — steps.** Before calibrate: dropzone
`flex min-h-[270px] cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed border-gold/40 px-[18px] py-[26px] text-center transition hover:border-gold data-[over=true]:border-gold [background:radial-gradient(circle_at_50%_0%,rgba(255,200,61,.10),transparent_65%),rgba(255,255,255,.025)]` (inside import modal: `min-h-[190px] py-5`, over-state glow .20 alpha);
icon tile `grid size-[70px] place-items-center rounded-[20px] border border-gold/30 bg-[linear-gradient(160deg,rgba(255,200,61,.24),rgba(124,92,255,.18))] text-gold-soft`;
`h3 text-[17px]`, `p text-[13.5px] text-[#d2c6e0]`, link-like `text-gold-pale underline underline-offset-[3px]`, `kbd` recipe `rounded-[5px] border border-line-2 bg-white/10 px-[5px] py-px text-[11px] font-extrabold`.
Upload tips: `mt-3 grid grid-cols-1 gap-[9px] lg:grid-cols-3`; tip `rounded-[13px] border border-line-2 bg-white/[0.035] px-[11px] py-[9px] text-[12.5px] leading-[1.45] text-[#cdc1dc]` (`<b class="text-gold-soft">`).
Bright shot-guide (only light surface in the app): `relative mb-3 rounded-[18px] border-2 border-[#ffd24a] bg-[linear-gradient(135deg,#fff8d6,#ffe27a_48%,#ffc53a)] px-4 py-3.5 text-[#2a1a04] shadow-[0_12px_30px_rgba(255,180,40,.34),inset_0_1px_0_rgba(255,255,255,.78)]`; title `font-display flex items-center gap-2 text-base font-bold leading-[1.25] text-[#2a1a04]` (emoji 21px);
steps `grid grid-cols-1 gap-2 lg:grid-cols-3` list-none; step card `flex items-start gap-[9px] rounded-[13px] border border-[#5a3d0a]/20 bg-white/[0.66] px-2.5 py-[9px] text-[12.5px] leading-[1.4] text-[#2a1a04] shadow-[0_2px_6px_rgba(120,75,0,.1)]` (`<b class="block text-[13px] font-extrabold text-[#1f1202]">`, sub `block mt-0.5 text-[11.5px] font-semibold text-[#5a3d0a]`);
number disc `grid size-[26px] flex-none place-items-center rounded-full bg-[#2a1a04] font-display text-[13px] font-black text-[#ffd65a] shadow-[0_2px_5px_rgba(0,0,0,.25)]`.

**Calibrate:** grid `grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_318px]`.
Stage wrap `flex min-w-0 flex-col items-center gap-2`; stage `relative inline-block max-w-full overflow-hidden rounded-[14px] border border-line-2 bg-bg leading-none`;
img `block h-auto w-auto max-w-full max-h-[66vh] pointer-events-none select-none` (52vh <lg);
overlay svg `absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing`;
caption `flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-xs leading-[1.4]` + file-chip `max-w-[260px] truncate rounded-full border border-line-2 bg-white/[0.06] px-[9px] py-0.5 text-[11.5px] font-bold`.
Controls col `flex min-w-0 flex-col gap-3`: tip `rounded-[13px] border border-gold/25 bg-gold/[0.09] px-3 py-2.5 text-[12.5px] leading-[1.5] text-[#f0e4c8]` (`<b class="text-gold-soft">`);
slider rows `flex flex-col gap-[5px] text-[12.5px] text-muted` (`<b class="text-gold-soft">`, input `accent-gold`, ≥44px hit height <md);
progress box `rounded-control border border-line-2 bg-black/30 px-[11px] py-[9px]`, label `mb-1.5 text-xs font-bold text-gold-soft`, bar `h-[7px] overflow-hidden rounded-full bg-white/[0.08]`, fill `h-full rounded-full bg-[linear-gradient(90deg,#ffcf4a,#ff9d2e)] transition-[width] duration-150`;
actions `mt-auto flex flex-wrap justify-between gap-2` (Back ghost, Recognise primary).

**Review:** topline `flex flex-wrap items-center justify-between gap-2.5`;
summary pills (base `inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-extrabold whitespace-nowrap`):
ok `border-green/40 bg-green/10 text-green-soft`; check `border-hazard/45 bg-hazard/10 text-hazard-soft`;
none `border-danger/45 bg-danger/10 text-danger-soft`; gifted `border-gold/45 bg-gold/10 text-gold-soft`;
neutral `border-line-2 bg-white/[0.06] text-[#d8cce6]`.
"Only uncertain" checkbox label `inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted` (input `accent-gold size-4`).
Grid `grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_384px]`.
Stage like calibrate (`max-h-[62vh]` img, 52vh <lg, overlay svg non-interactive);
legend `inline-flex items-center gap-[5px] text-xs font-semibold text-[#d8cce6]`; swatch `size-[11px] rounded border-2` ok `border-green bg-green/20`, check `border-hazard bg-hazard/25`, none `border-danger bg-danger/25`.
Review panel: `flex max-h-[68vh] min-w-0 flex-col gap-2.5 overflow-y-auto rounded-2xl border border-line-2 bg-black/25 p-3` (no max-h <lg; 54vh short viewport).
Slot finder block: `flex w-full flex-col gap-[7px] rounded-[14px] border border-line-2 bg-black/25 p-2 px-2.5 text-left`:
bar `flex flex-wrap items-center gap-1.5`; step buttons 28px desktop → **44px <md** (`size-7 md:size-11` inverted: `size-11 lg:size-7`); position `min-w-[118px] whitespace-nowrap text-xs font-extrabold text-gold-soft` (min-w-0 <xs); search wrap `min-w-[130px] flex-1`; filter chips `chip` + `chip-xs` sizing `px-2 py-[3px] text-[11px]` (+ count `<span class="font-extrabold opacity-80">`);
slot list `flex max-h-[104px] flex-wrap gap-1 overflow-y-auto pr-0.5`; slot chip `inline-flex items-center gap-[3px] rounded-lg border border-line-2 bg-white/[0.04] px-1 py-0.5 pl-1 text-[11px] font-extrabold leading-none text-[#e6dcf2] hover:border-gold/40 hover:bg-white/10` (img `bee-tile size-[18px] rounded-[5px] p-px object-contain`; no. `min-w-[15px] text-right text-white tabular-nums`; star `text-[9px] text-gold-pale`; mark `w-[11px] text-center text-[10px]`);
status: ok mark `text-green`; check `border-hazard/55 bg-hazard/10` + `text-hazard-soft`; none `border-danger/55 bg-danger/10` + `text-danger-soft`; selected `border-white bg-white/15 shadow-[0_0_0_2px_rgba(255,255,255,.22)]`.
Selected-cell head: title `font-display text-[15px] font-bold`, status pill below.
Compare: `grid grid-cols-1 gap-2 xs:grid-cols-2`; preview card `min-w-0 rounded-control border border-line-2 bg-black/30 p-[7px] text-center`; label `rev-label` recipe (`mb-[5px] text-[11px] font-extrabold uppercase tracking-[0.07em] text-eyebrow`);
preview img `size-[112px] max-w-full rounded-[10px] object-cover`; picked cell `flex min-h-[112px] items-center justify-center gap-2 text-left` with `bee-tile size-[54px] flex-none rounded-xl p-1 object-contain` + name `text-[13.5px] font-extrabold leading-[1.25]`.
Colour-check block: `flex flex-col gap-1.5 rounded-[13px] border border-line-2 bg-white/[0.035] px-2.5 py-[9px]`;
match `border-green/45 bg-green/[0.08]`; mid `border-hazard/45 bg-hazard/[0.08]`; bad `border-danger/50 bg-danger/[0.09]`; unknown `border-dashed`;
head `flex flex-wrap items-center justify-between gap-2` (label + verdict `whitespace-nowrap text-[11.5px] font-extrabold` tinted ok/mid/bad as above);
rows `flex items-center gap-2 text-xs font-bold text-[#e6dcf2]`: row label `flex-none whitespace-nowrap text-[11.5px] font-bold text-[#cdbfdd]`;
swatch pair `inline-flex flex-none items-center gap-[5px]`, swatch `size-[18px] rounded-md border-[1.5px] border-white/80 shadow-[0_1px_3px_rgba(0,0,0,.45)]` (inline `style="background:…"`), arrow `text-[11px] text-muted`, score `ml-auto whitespace-nowrap font-semibold text-muted` (`<b class="text-[#fff3cf]">`);
mark disc `grid size-[19px] flex-none place-items-center rounded-full text-[11px] font-black` ok `bg-green/20 text-green-soft`, mid `bg-hazard/20 text-hazard-soft`, bad `bg-danger/20 text-danger-soft`;
note `text-[11px] leading-[1.4] text-[#b9adc9]`.
Suggestions: label + row `flex flex-wrap gap-1.5`; btn `inline-flex max-w-full items-center gap-1.5 rounded-[11px] border border-line-2 bg-white/5 py-1 pr-2 pl-[5px] text-text hover:border-gold/35 hover:bg-gold/10 data-[current=true]:border-gold data-[current=true]:bg-gold/15` (img `bee-tile size-[26px] flex-none rounded-[7px] p-0.5 object-contain`; name `truncate whitespace-nowrap text-xs font-bold`; score `text-[11px] font-extrabold text-gold-soft`; colour dot `size-[9px] flex-none rounded-full shadow-[0_0_0_1.5px_rgba(0,0,0,.4)]` ok green / mid hazard / bad danger).
Review controls row: auto-next checkbox (same recipe), gifted/mutation toggles; prev/next always visible.
Review bee palette: desktop sticky footer inside panel `sticky bottom-[-12px] z-[3] mx-0 -mt-0.5 border-t border-line-2 bg-[linear-gradient(180deg,rgba(27,19,44,.98),#171125)] px-3 pt-[9px] pb-[11px] shadow-[0_-10px_18px_rgba(0,0,0,.35)] [border-radius:0_0_15px_15px]` — implement as panel footer with negative margins matching panel padding (`-mx-3 -mb-3`).
**Mobile review stepper (<lg):** panel stacks below stage; the slot-finder
bar becomes the stepper: prev/next `size-11`, position text centred
(`flex-1 text-center`), search full-width second row. Palette below the lg
breakpoint is **static** (not sticky — it would cover the stepper): normal
block, grid `grid-cols-[repeat(auto-fill,minmax(66px,1fr))] max-h-[40dvh] overflow-y-auto`,
search row with `/` kbd hint (`rev-kbd` recipe above), rarity chips wrap.
Palette item: `flex min-w-0 flex-col items-center gap-0.5 rounded-[9px] border border-transparent bg-white/[0.04] px-0.5 py-1 text-muted hover:bg-white/10 hover:text-text data-[current=true]:border-gold data-[current=true]:text-gold-soft disabled:opacity-40` (img `bee-tile size-7 rounded-[7px] p-0.5 object-contain`, name `max-w-full truncate text-[9px] font-bold`).
Foot actions: `flex flex-wrap items-center justify-between gap-2` (Apply to hive primary, Cancel ghost) — sticky to modal foot on mobile is **not** used; the modal foot is the commit point.

**NatroModal:** shell width override `w-[min(720px,100%)]`. Tabs bar `flex flex-wrap gap-1.5 border-b border-line-2 bg-black/[0.16] px-5 py-2.5` (12px sides <xs);
tab `inline-flex items-center gap-1.5 rounded-[10px] border border-line-2 bg-white/[0.04] px-3.5 py-[7px] text-[13px] font-extrabold text-muted hover:border-natro/45 hover:text-text data-[active=true]:border-natro/65 data-[active=true]:bg-natro/20 data-[active=true]:text-natro-soft data-[active=true]:shadow-[0_4px_14px_rgba(34,211,238,.16)]`; arrow `text-sm`, count pill `grid min-w-5 place-items-center rounded-full bg-black/35 px-[5px] text-[11px] font-extrabold leading-[18px] text-gold-soft`.
Body `flex flex-col gap-2.5`: help box `rounded-[13px] border border-natro/30 bg-natro/[0.08] px-[11px] py-[9px] text-[12.5px] leading-[1.5] text-[#d6eef5]` (`code` `rounded-[5px] bg-black/30 px-[5px] py-px font-mono text-[11.5px] text-gold-soft`);
hint row (file picker ghost-sm + "or paste" text); textarea `min-h-[150px] w-full resize-y rounded-[13px] border border-line-2 bg-input px-3 py-2.5 font-mono text-xs leading-[1.5] text-[#f3ecff] outline-none focus:border-gold focus:shadow-[0_0_0_3px_rgba(255,200,61,.18)]` (export variant `min-h-24 text-[11.5px] break-all`);
target segmented (Current/Target hive); messages: info `rounded-control border border-dashed border-line-2 bg-white/[0.04] px-[11px] py-2 text-[12.5px] text-muted`, bad `border-danger/45 bg-danger/10 text-danger-soft font-semibold`;
preview: summary `flex flex-wrap gap-1.5`, chips `inline-flex items-center gap-[5px] rounded-full border border-line-2 bg-white/[0.06] py-[3px] pr-[9px] pl-1 text-xs font-bold` (img `bee-tile size-6 rounded-full p-0.5 object-contain`; gifted `border-gold/55 bg-gold/10 text-gold-soft`), list `max-h-[150px] overflow-y-auto`;
notes `text-[12.5px] leading-[1.45]` (mixed-dataset note `text-hazard-soft`, filename chip `rounded-[5px] bg-black/35 px-1.5 py-px font-mono text-[11px] text-gold-soft`);
foot = shared modal foot (Copy ghost, Download ghost, Apply primary).

### 5.7 HelpPage

Head like catalog (eyebrow + `text-section` + lead). Grid
`grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(360px,1fr))]`.
Card: `panel-card rounded-card flex flex-col gap-2 p-4 px-[17px]`; icon tile
`grid size-[38px] place-items-center rounded-xl border border-gold/30 bg-[linear-gradient(160deg,rgba(255,200,61,.25),rgba(124,92,255,.2))] text-[19px] text-gold-soft`;
`h3 text-[15.5px]`; copy `text-[13.5px] leading-[1.55] text-[#d5c9e2]` (`<b class="text-gold-soft">`);
lists `list-disc pl-[18px] flex flex-col gap-[5px] marker:text-gold`.
Wide card `md:col-span-full` (breaks the fill grid — shot-guide order card).
Foot: `rounded-[18px] border border-dashed border-line bg-white/[0.035] px-[17px] py-[15px] flex flex-col gap-1.5` (`h3 text-sm`, `p max-w-[1050px] text-[13px] leading-[1.55] text-[#d5c9e2]`, `<b class="text-gold-soft">`).

### 5.8 Toasts & empty/onboarding states

Toasts: container `pointer-events-none fixed right-[18px] top-[78px] z-[2000] flex max-w-[min(430px,calc(100vw-36px))] flex-col gap-2` (mobile: `right-2.5 top-[112px]` <md — below the wrapped topbar);
toast `pointer-events-auto flex items-start gap-2 rounded-[13px] border border-gold/30 bg-[#160f24]/97 px-[13px] py-2.5 text-[13px] leading-[1.4] text-text shadow-toast animate-toast-in`;
dot `mt-[5px] size-2 flex-none rounded-full` tinted bg + `shadow-[0_0_8px_currentColor]`: ok `bg-green text-green`, warn `bg-hazard text-hazard`, info `bg-cyan text-cyan`. Container keeps `aria-live="polite"`.
Catalog empty: `flex flex-col items-center gap-2 rounded-[18px] border border-dashed border-line bg-white/[0.035] px-5 py-[30px] text-center` (🔍 32px icon, copy, Clear-filters ghost).

**Onboarding / both-hives-empty (PlanPanel) and planner first-run.** This is
the first thing a new user sees, so it carries the three primary CTAs —
stacked, full-width, ≥44px, in this priority order:

```
<div class="flex flex-col items-start gap-[9px] px-0.5 py-1.5">
  <span class="text-[32px] leading-none" aria-hidden="true">🐝</span>
  <h3 class="font-display text-base font-bold">Start with your hives</h3>
  <p class="text-[13px] leading-[1.55] text-[#cfc3de]">Left is your <b class="text-gold-soft">current</b> hive,
     right is the <b class="text-gold-soft">target</b>. …</p>
  <div class="mt-1 flex w-full flex-col gap-2">
    <button class="btn-primary w-full min-h-11">🐝 Load demo hive</button>        <!-- primary -->
    <button class="btn-gold w-full min-h-11">📸 Import screenshot</button>          <!-- gold-ghost -->
    <button class="btn-ghost w-full min-h-11">✋ Build manually</button>             <!-- ghost; focuses palette -->
  </div>
  <p class="text-[12.5px] text-muted">Quick start: “Demo” above, or open the combo catalog…</p>
  <button class="btn-ghost">Open 204 combos</button>   <!-- retained secondary -->
</div>
```

(Button class names above are the §5.1 recipes, not real classes.)
"Build manually" visual job: scroll/focus the PaletteDock brush + select
tool — no new surface. Empty *individual* hive: board shows empty cells with
`+` (§5.1) and the hint line under the board (`text-faint`); hive-combos strip
shows its empty row (§5.2). Natro export empty state: dashed info message
(`border-dashed` recipe §5.6) — reuse, don't invent.

## 6. Responsive rules (summary)

- Breakpoints §3. Workspace: 1 col → 2 col ≥md (861) → 3 col ≥xl (1281),
  plan panel sticky only ≥xl. Modal calibrate/review: stack <lg (981).
  Combo grid: 1 col <lg, auto-fill ≥440px cards ≥lg. Help grid stacks <md.
  Shot-guide steps: 1 col <lg. Topbar note hidden <xl; brand sub hidden <xs;
  tabs full-width row <xs.
- **Touch targets ≥44px** for every actionable control: buttons, tabs,
  segment buttons, icon buttons, steppers, selects, range rows, palette
  cells (58px wide, ~56px tall on mobile), modal close. Dense exceptions
  (filter chips, review slot chips, palette rarity chips) keep 28–36px visual
  height on desktop but get `[@media(pointer:coarse)]:min-h-11` (and
  `[@media(pointer:coarse)]:py-2.5`) so the hit area reaches 44px on touch.
  Desktop mouse density is unchanged.
- **Dock height, no magic numbers:** the dock is `fixed`; the app must not
  guess its height. PaletteDock measures itself
  (`bind:clientHeight` in Svelte) and writes `--dock-h` (px) on `:root`;
  the scroll container below the topbar uses `pb-[var(--dock-h,96px)]`.
  Collapsing/expanding the dock (or rotating the phone) updates the spacer
  automatically. The legacy `padding-bottom: 290/280/330px` breakpoints are
  deleted, not ported. Initial fallback 96px only pre-mount.
- Review modal mobile stepper: §5.6 (slot-finder bar becomes 44px stepper,
  palette static below lg). Calibrate/review images cap at 52vh <lg
  (50vh short viewports) so controls stay reachable.
- Short landscape phones (`max-height:720px`): dock body 27vh, modal images
  50vh, review panel 54vh — via `[@media(max-height:720px)]:` arbitrary variants.

## 7. Accessibility (visual requirements)

- **Focus-visible ring:** global `outline: 2px solid var(--color-gold);
  outline-offset: 2px` (`@layer base`). Text inputs additionally get
  `border-gold/60 + shadow-[0_0_0_3px_rgba(255,200,61,.14)]` on `:focus`
  (not just focus-visible, so mouse users clicking a field also see state).
  Hex cells are the one exception: square outline is clipped away, so the
  ring moves inside the hex (§5.1 keyboard-focus row) — gold inset ring +
  outer glow + z-9. Never remove the inner ring to "use the global one".
- **Contrast floors** (computed on `--color-panel #1a1328` unless noted):
  normal text ≥4.5:1, large text (≥24px, or ≥18.66px bold) ≥3:1,
  placeholders ≥4.5:1.
  Current token pairs: `text` 15.7:1 · `muted #a99dbb` 7.05:1 (6.61:1 on
  panel-2) · `faint #9a8fb0` 5.93:1 · `placeholder #b8acd6` 8.49:1 ·
  `gold-soft` 14.7:1 · `gold-pale` 13.2:1 · `green-soft`, `hazard-soft`,
  `danger-soft`, `mint-soft` all ≥7:1 by construction (pale tints on dark).
  Legacy placeholder `#867b98` measured only 4.54:1 on panel — technically
  passing, practically invisible at 13px; the token raises it to 8.49:1.
  Legacy board-hint `#9186a3` (5.26:1) is replaced by `--color-faint`.
  Text on gold fills (`gold-ink #251600` on `#ffc83d`) is 11.4:1.
  Rule for lanes: any new text colour must be checked against the darkest
  panel it sits on (`panel-2`); if it fails 4.5:1, lighten toward the
  `*-soft` token, don't shrink it.
- **State not by colour alone** (§1): hint letters, ★, ✓/!/✕ marks, status
  pills always accompany colour.
- **Reduced motion:** base layer `@media (prefers-reduced-motion: reduce)`
  sets `animation/transition-duration: 0.01ms !important`,
  `animation-iteration-count: 1`, `scroll-behavior: auto`. Consequences lanes
  must respect: hint/highlight states are static rings (visible with no
  animation), hover lifts gated with `motion-safe:`, the dot's pulse simply
  stops. Don't add JS-driven animation that bypasses CSS.
- Scrollbars: thin, gold-tinted (`scrollbar-color` + 8px webkit) from base —
  keep on `.steps-list`, review panel, dock body, palette grids.

## 8. Interim safety (why the React app doesn't change)

`main.tsx` imports `styles.css` (unlayered) then `app.css`. Unlayered CSS
outranks layered CSS, so every legacy `styles.css` rule beats the matching
`@layer base` rule here (body bg, focus ring, headings all duplicate the
legacy values anyway). Tokens/utilities generate no markup the React app
uses, so its layout is pixel-identical until cutover, when `styles.css` is
deleted and the base layer becomes the only reset. Keep base rules minimal
for exactly this reason — no element restyles beyond §7/§3 basics.

## 9. Migration mapping (legacy → Tailwind, top 30)

| # | Legacy selector group | Tailwind / token equivalent |
|---|---|---|
| 1 | `:root` vars (`--bg…--cyan`) | `--color-*` in `@theme` (§2) → `bg-panel text-muted border-line …` |
| 2 | `body` bg gradients + font | `@layer base` body (already in `app.css`) — delete with styles.css |
| 3 | `:focus-visible` gold outline | base layer (already) + hex exception §5.1 |
| 4 | scrollbar rules | base layer (already) |
| 5 | `.topbar` / `.topbar-inner` | `sticky top-0 z-[300] border-b border-line bg-[#0c0814]/82 backdrop-blur-[18px]…` / inner flex recipe §5.0 |
| 6 | `.brand*`, `.brand-name span` | flex recipe §5.0; span `text-gold` |
| 7 | `.tabs` / `.tab.is-active` / `.tab-badge` | shell + `data-[active=true]:…` recipe §5.0 |
| 8 | `.lang-switch` / `.lang-btn` | segmented recipe §5.1 |
| 9 | `.pulse-dot` + `@keyframes pulse` | `size-[7px] rounded-full bg-green animate-pulse-dot` |
| 10 | `.page` / `.main` pb-290px | `max-w-[1560px] px-[22px]…` + `pb-[var(--dock-h)]` (§6) |
| 11 | `.eyebrow` | `eyebrow` utility |
| 12 | `.grad-text` | `bg-[linear-gradient(95deg,…)] bg-clip-text text-transparent` |
| 13 | `.workspace` grid + 1280/860 media | `grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3` |
| 14 | `.btn` + `-primary/-gold/-ghost/-danger-ghost/-natro`, `.btn-sm` | §5.1 recipes (no utility) |
| 15 | `.icon-btn` (+danger) | §5.1 icon recipe; `size-11` in modals/mobile |
| 16 | `.chip` (+`.is-active`, `.chip-xs`) | `chip` utility + `data-[active=true]:…` (§4) |
| 17 | `.badge*` (gifted/mut/on/target) | §5.1 badge tints |
| 18 | `.seg` / `.seg-btn` | §5.1 segmented recipe |
| 19 | `.input` (+`-sm`, select, placeholder) | §5.1 input recipe (`placeholder:text-placeholder`) |
| 20 | `.hive-card` (+`::before` accent, current/target) | `panel-card rounded-panel` + accent-bar span §5.2 |
| 21 | `.hex*` states (empty/gifted/combo/selected/hl/dim/dragover) | §5.1 state matrix (`hex-clip` + ring shadows) |
| 22 | `.hex.is-hint-a/b`, `.hex-hint-badge`, `@keyframes hintPulse`, `.board.has-hint` dim | `--hc` + `animate-hint-pulse` + badge pill §5.1 |
| 23 | `.plan-panel` (+sticky, `> *` flex fix) | `xl:sticky … [&>*]:flex-none` §5.4 |
| 24 | `.plan-hero*`, `.stat*`, `.callout*` | gradient hero + stat + callout recipes §5.4 |
| 25 | `.player*`, `.range`, `.step-*`, `.slot-pill`, `.hint-letter` | §5.4 player/steps recipes; slider `accent-gold` |
| 26 | `.diff-*`, `.token*`, `.mini-chip`, `.chip-gifted/-mut` | §5.4 diff recipes (mutation chip inline bg) |
| 27 | `.dock*`, `.brush-*`, `.toggle-chip`, `.palette`, `.pal-*`, `.cell-editor*` | §5.3 dock recipes + sheet + `--dock-h` |
| 28 | `.catalog-*`, `.filter-*`, `.combo-grid/-card*`, `.combo-shape*`, `.mini-hex*`, `.need-chip`, `.avail*` | §5.5 recipes; ComboShape = single SVG (not `.mini-hex` divs) |
| 29 | `.help*`, `.toasts`/`.toast*`, `.modal*`, `.dropzone`, `.upload-tip*`, `.shot-guide*` | §5.6–5.8 recipes |
| 30 | `.cal-*`, `.rev-*` (incl. `.rev-color*`, `.swatch*`, `.rev-slot-*`, `.rev-pal-*`), `.natro-*`, `@keyframes hlPulse/toastIn`, all `@media` blocks | §5.6 recipes; animations §3; breakpoints §3/§6 (media blocks become `md:/lg:/xl:` + `[@media(max-height:720px)]:`) |

## 10. Lane checklist (visual)

- [ ] No legacy class names (`btn`, `chip` as a *class* — the utility is
      `chip` but styling comes from the utility, that's fine), no `styles.css`
      imports, no new hex colours outside §2 without checking §7 floors.
- [ ] `panel-card` + radius token on every card surface; accent bar only on
      hive cards.
- [ ] Hexes: `hex-clip` ×2 layers, focus ring inside the hex, `bg-hint-a/b`
      badges, ≤2 animated cells.
- [ ] Dock height via `--dock-h`, sheet <md, `env(safe-area-inset-bottom)`.
- [ ] All interactive controls ≥44px on touch (§6 coarse-pointer rule).
- [ ] Modals: shared shell §5.6, 44px close, `animate-modal-in/backdrop-in`.
- [ ] Empty states carry the three CTAs (§5.8) in priority order.
---

## 11. Anti-slop amendments (2026-12-26)

Second designer pass. **Token and utility names are unchanged** — component
lanes keep coding against '--color-*', '--font-*', '--radius-*',
'--shadow-*', '--animate-*' and 'panel-card' / 'chip' / 'bee-tile' /
'hex-clip' / 'eyebrow' / 'hex-texture'. Only **values and recipes** moved.
Where this section conflicts with §§1–10 (body gradients §2, shadow table
§3, 'panel-card' gradient §4, plan-hero gradient §5.4, radii values §3),
**this section and the current 'app.css' values win.** The earlier text is
kept as history; do not build new work to it.

Goal: kill the generic dark-violet SaaS look of the first pass. The app now
reads as a warm, flat, dense pro tool whose colour lives in the bees, hex
frames and rarity data — not in the chrome.

### What changed, in one paragraph

Surfaces went from violet-tinted ('#1a1328' family) to warm near-black
neutrals (brown-charcoal). Violet left the chrome entirely: it now appears
only where data calls for it (mutation badges, lilac/mythic rarity). Honey
gold is a restrained accent — solid fills, focus, active borders, data
glows — never a background wash or gradient. Panels are flat colour + a
1px line; the nine-token shadow stack collapsed to three elevation levels.
The only texture is a faint honeycomb ('hex-texture', 3% stroke) on the
body and empty states. Radii tightened a notch, display sizes capped
tighter with '-0.02em' tracking.

### Palette before → after

| Token | Before (pass 1) | After (this pass) | Job now |
|---|---|---|---|
| '--color-bg' | '#0c0813' | '#12100e' | App base (warm near-black) |
| '--color-bg-2' | '#130d1f' | '#1a1714' | Deep stop / surrounds |
| '--color-ink' | '#05030a' | '#0a0807' | Backdrop at 80% |
| '--color-panel' | '#1a1328' | '#1f1a16' | Default flat panel fill ('panel-card') |
| '--color-panel-2' | '#211834' | '#28231e' | Raised/sub-panel fill |
| '--color-panel-3' | '#2a2042' | '#332c25' | Hover/raised tint inside panels |
| '--color-input' | '#0f0a1a' | '#171310' | Input fill (sunk vs panel) |
| '--color-line' | 'rgba(255,220,140,.13)' | 'rgba(243,214,160,.13)' | 1px warm card borders |
| '--color-line-2' | 'rgba(255,255,255,.08)' | 'rgba(244,238,227,.09)' | Inner borders, dividers |
| '--color-line-strong' | 'rgba(255,210,120,.26)' | 'rgba(247,200,110,.28)' | Dock/modal borders, hover borders |
| '--color-text' | '#f5efe2' | '#f4eee3' | Body text |
| '--color-text-bright' | '#fff8ea' | '#fbf7ee' | Headings |
| '--color-muted' | '#a99dbb' (lavender) | '#bcae94' (warm taupe) | Secondary text — **≥4.5:1, see ratios** |
| '--color-faint' | '#9a8fb0' | '#ab9c83' | Tertiary hints |
| '--color-placeholder' | '#b8acd6' | '#d0c0a2' | Placeholders — **≥7:1 on panel** |
| '--color-gold' | '#ffc83d' | '#f7be3d' | Primary *solid* fill, focus, active border |
| '--color-gold-2' | '#ff9f2e' | '#ee9a2c' | Deep gold stop (data/frame contexts) |
| '--color-gold-deep' | '#f3a71f' | '#e79a1d' | Pressed/active gold |
| '--color-gold-ink' | '#251600' | '#241500' | Text on gold fills |
| '--color-eyebrow' | '#d9b96f' | '#d4af5e' | Eyebrow labels |
| '--color-violet' | '#7c5cff' (chrome accent) | '#8a6fe8' | **Mythic/lilac rarity + mutation data only** |
| '--color-violet-2' | '#8b7bff' | '#9c86f2' | Same data-only job |
| '--color-violet-soft' | '#d6c8ff' | '#d9ceff' | Mutation badge text on dark |

Unchanged on purpose (they are data/status colours, not chrome): semantic
'green/rose/danger/hazard/cyan' families and their '*-soft' tints,
'hint-a/hint-b', 'natro/natro-soft', hex-frame golds ('frame-*',
'frame-empty-*'), 'bee-tile-a/b', 'gold-soft', 'gold-pale'. Rarity colours
(bronze/white/yellow/aqua/lilac/green, bee blue/red) stay inline data
colours (§2) — they belong to hex cells and badges, never to surfaces.

Rules that follow from the table:

- **No violet chrome.** No violet panels, borders, gradients, active-tab
  tints or "current hive" accents. Current/target hive (or any selection
  state) is told apart by the 1px gold line / 'gold' fill and text labels.
  The old "combos from my bees" violet banner recipe (§5.5) becomes a
  flat 'panel-2' surface with a 'line-strong' border and a lilac
  (violet-soft) *text* accent only.
- **No gold washes.** No radial/linear gold (or violet, or ember)
  background blobs anywhere — body included. Gold appears as solid fills,
  1px borders, small text, dots and data glows. The §2 gradient recipes
  (primary-button gradient, active-tab gradient, plan-hero/plan-number
  gradient text, drag-strip gradient) are **superseded**: buttons and tabs
  are flat solids (recipes below); the plan hero number is solid
  'text-gold-soft' (or 'text-gold'), no 'bg-clip-text' gradient. Hex-frame
  and bee-cell gradients in SVG/cell data are data rendering, not chrome,
  and stay.
- **Flat + 1px lines.** 'panel-card' is now 'background-color: panel' +
  'border: 1px solid line' + 'shadow-panel' (= none). Depth comes from
  fill steps ('panel' → 'panel-2' → 'panel-3', 'input' sunk darker) and
  lines, not from inset highlights or shadow stacks.

### Shadows: nine tokens → three elevation levels

All names kept; values remapped. L1 *flat* = 'none'; L2 *raised* =
'0 8px 24px rgba(0,0,0,.38)'; L3 *modal* = '0 16px 48px rgba(0,0,0,.52)'.

| Token | Before | After | Level |
|---|---|---|---|
| '--shadow-panel' | '0 20px 55px …, inset …' | 'none' | L1 |
| '--shadow-panel-raised' | '0 20px 55px …' at .42 | '0 8px 24px rgba(0,0,0,.38)' | L2 |
| '--shadow-pop' | '0 30px 90px rgba(0,0,0,.62)' | '0 16px 48px rgba(0,0,0,.52)' | L3 |
| '--shadow-toast' | '0 14px 40px rgba(0,0,0,.5)' | '0 8px 24px rgba(0,0,0,.38)' | L2 |
| '--shadow-dock' | '0 -16px 44px rgba(0,0,0,.5)' | '0 -8px 24px rgba(0,0,0,.38)' | L2 reversed |
| '--shadow-gold' | gold glow + inset highlight | 'none' | L1 (cut) |
| '--shadow-gold-sm' | gold glow | 'none' | L1 (cut) |
| '--shadow-gold-glow' | ring + '0 16px 40px …' stack | '0 0 0 1px rgba(247,190,61,.30)' | ring only* |
| '--shadow-hex-gifted' | '0 0 6px rgba(255,200,60,.55)' | '0 0 6px rgba(247,190,61,.45)' | data glow* |

Cut list: both panel inset highlights, both gold button/tab glows, the
'gold-glow' drop stack, and the oversized pop/dock/toast blurs. *'gold-glow'
(surviving as a 1px selection ring for highlighted cards) and 'hex-gifted'
(a data glow on gifted cells) are not elevation levels and don't count
toward the three.

### Honeycomb texture ('hex-texture' utility)

New '@utility hex-texture' in 'app.css': a pointy-top honeycomb SVG
data-URI (tile 31.177×54px, 1px honey stroke at **3% opacity**, no fill).
It must be '@utility' — not a plain class — to survive as a composable
Tailwind v4 utility in markup. The 'body' base rule carries the same
pattern inline (keep the two in sync). Use ONLY on: the page body (already)
and empty-state surfaces (e.g. an empty plan panel / no-results block,
applied to the empty container, not to cards with text density). Never on
content panels, modals, the dock, or anywhere text sits directly on it —
at 3% it is atmosphere, and it must stay boring enough to ignore.

### Typography tightening

- Tokens: hero 'clamp(23px,2.4vw,33px)'/1.08/'-0.02em'; section
  'clamp(21px,2.2vw,28px)'/1.12/'-0.015em'; plan number 44px
  (was 46px). Base 'h1–h4' letter-spacing is now '-0.02em'.
- Unbounded stays display-only (headings, brand, plan number, stat
  numbers). Never set body/UI text in Unbounded, and never letterspace it
  positively — tight or normal only.
- Manrope base stays **14px / 1.45**; density comes from the 4px rhythm
  below, not from shrinking text.
- **Tabular numbers:** apply 'tabular-nums' wherever digits align or tick:
  slot numbers, step numbers, scores/counts, plan hero/stat numbers,
  palette counts, review positions. It costs nothing and stops jitter.

### Density (4px rhythm, tightened padding)

- Spacing stays on the Tailwind 4px scale; no new spacing tokens.
- Panel padding scale tightens: **12px default** ('p-3') for panels/cards,
  **16px** ('p-4') only for the big spacious surfaces (plan panel, modal
  body at desktop). This supersedes the §3/§5 'p-[15px]' / 'px-5' card
  defaults — don't reintroduce 15px/22px one-off paddings. Page gutter
  'px-4' (12px <md), page 'py-4'. Internal gaps: 4/8/12px steps.
- Radii tightened (names unchanged): panel/modal 22→**18px**, card
  18→**14px**, control 12→**10px**, chip stays pill. 'rounded-panel' etc.
  in existing markup pick the new values up automatically.

### Button & chip recipes (flat, no gradients)

Supersede the §5.1 gradient recipes. Hover = border and/or brightness
shift only — no shadow, no translate lift, no gradient swap. Active
(pressed/selected) state must read at a glance without motion.

| Recipe | Fill / border / text | Hover | Active / selected | Disabled |
|---|---|---|---|---|
| Primary | 'bg-gold border-gold text-gold-ink font-extrabold' | 'hover:brightness-105' | 'active:brightness-95' | 'disabled:opacity-45' (keep fill) |
| Ghost / secondary | 'border-line-2 text-text' on transparent/'bg-panel-2' | 'hover:border-line-strong hover:text-text-bright' | 'active:bg-panel-3' | 'disabled:opacity-45' |
| Danger ghost | 'border-rose/40 text-rose-soft' flat | 'hover:border-rose' | 'active:bg-rose/10' | 'disabled:opacity-45' |
| Natro | 'border-natro/50 text-natro-soft' flat (data hue, hint family) | 'hover:border-natro hover:brightness-110' | 'active:bg-natro/15' | 'disabled:opacity-45' |
| Chip (utility + markup) | chip base in 'app.css' | 'hover:border-line-strong hover:text-text' (in utility) | 'data-[active=true]:border-gold/60 data-[active=true]:bg-gold/15 data-[active=true]:text-gold-soft' | 'disabled:opacity-45' (in utility) |
| Toggle/segmented option | ghost fill + 'line-2' border | 'hover:border-line-strong' | selected = **solid** 'bg-gold text-gold-ink border-gold' (not a pale tint wash) | 'disabled:opacity-45' |

Keep 1px borders on every button/chip (flat fill alone reads as a blob on
'panel-2'); keep 'focus-visible' gold outline from base. Small sizes
('-sm') change padding/font only — never add a shadow or gradient to make
them feel "primary".

### Iconography

- Icons are **inline stroke SVG only**: stroke='currentColor',
  stroke-width 1.5–2, 24×24 viewBox, fill='none' (except tiny solid
  dots/stars that are data marks). Sizing via 'size-*' classes in markup.
- **No emoji as icons** anywhere. Bee faces are bee artwork ('bee-tile'
  imgs), not emoji.
- The typographic state marks already in the spec — ✓ / ! / ✕ status,
  ★ gifted, hint A/B letters — are text glyphs paired with colour +
  label (§1 "state is never colour alone"), not icons; they stay. Anything
  new that needs a pictogram gets an inline SVG.

### Motion

Tokens kept, easing calmed. There is **no bouncy/overshoot easing**
anywhere: entrances are 'ease-out' with short travel (toast −4px, modal
6px, sheet 12px — no scale bounce). Pulses are **subtle opacity only**:
'hint-pulse' (1.2s alternate, .72→1), 'hl-pulse' (.78→1), 'pulse-dot'
(1→.45 alternate) — the old glow-breathing drop-shadows and the expanding
dot ring are gone. Hint/highlight state must still read with animation
fully off (reduced-motion base layer, §7): opacity pulsing is decoration;
the ring/badge/letter carries the state. Hover lifts ('hover:-translate-y')
are dropped — hover is border/brightness only (above).

### Contrast (recomputed for changed text colours)

WCAG relative-luminance ratios on the new warm panels. Floors: normal
text ≥4.5:1 (checked on the darkest panel a colour sits on, 'panel-2'),
placeholders ≥7:1 on 'panel'. All changed text colours pass with margin.

| Pair | On 'panel #1f1a16' | On 'panel-2 #28231e' |
|---|---|---|
| 'text #f4eee3' | 14.94:1 | 13.48:1 |
| 'text-bright #fbf7ee' | 16.13:1 | 14.56:1 |
| 'muted #bcae94' | 7.90:1 | 7.13:1 |
| 'faint #ab9c83' | 6.42:1 | 5.79:1 |
| 'placeholder #d0c0a2' | **9.64:1** | 8.70:1 |
| 'eyebrow #d4af5e' | 8.29:1 | 7.48:1 |
| 'gold #f7be3d' (as text) | 10.17:1 | 9.18:1 |
| 'gold-soft #ffe6a6' | 14.06:1 | 12.69:1 |
| 'gold-pale #ffd970' | 12.66:1 | 11.42:1 |
| 'violet-soft #d9ceff' | 11.68:1 | 10.54:1 |
| 'gold-ink #241500' on solid 'gold #f7be3d' | 10.48:1 | — |

Placeholder sits on 'input #171310' (darker than panel), so its effective
ratio is higher than the panel figure. Unchanged '*-soft' status tints all
remain ≥9:1 on the new panels. Rule unchanged from §7: if a new text
colour fails 4.5:1 on 'panel-2', lighten it — don't shrink it.
