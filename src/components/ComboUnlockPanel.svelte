<script lang="ts">
  import { catalogChipCls, planBtnPrimarySm } from "../lib/uiStyle";
  import BeeTile from "./BeeTile.svelte";
  import type { Rarity } from "../data/bees";
  import { builtCombo } from "../lib/combos";
  import {
    DEFAULT_HONEY_PER_ROYAL_JELLY,
    planComboUnlock,
    type UnlockBlocker,
    type UnlockPlan,
    type UnlockStep,
  } from "../lib/comboUnlock";
  import type { Cell, CellData } from "../lib/hive";
  import { cellKey, countBees } from "../lib/hive";
  import { beeName, formatCount, mutationName, plural, PLURAL_FORMS, rarityLabel } from "../lib/i18n/index";
  import { i18n, t } from "../lib/i18n.svelte";

  interface Props {
    current: Cell[];
    size: number;
    /** Combo codes active in the current hive right now (assumption source). */
    activeCodes: string[];
    onOpenCombo?: (code: string) => void;
  }

  let { current, size, activeCodes, onOpenCombo }: Props = $props();

  const PRESETS = [5, 20, 30, 50] as const;
  const KNOWN_RARITIES = new Set(["Common", "Rare", "Epic", "Legendary", "Mythic", "Event"]);

  let open = $state(false);
  let busy = $state(false);
  let target = $state(30);
  let targetText = $state("30");
  let countActive = $state(true);
  let giftedChannel = $state<"starTreat" | "royalJelly">("starTreat");
  let sacrifice = $state(false);
  let rjText = $state(formatGrouped(DEFAULT_HONEY_PER_ROYAL_JELLY));
  let ticketText = $state("0");
  let treatText = $state("0");
  let plan = $state<UnlockPlan | null>(null);
  let elapsedMs = $state(0);
  let lastSnapshot = $state("");

  const start = $derived(current.slice(0, size));
  const filled = $derived(countBees(current, size));
  const activeKey = $derived(activeCodes.join(","));

  function formatGrouped(n: number): string {
    return new Intl.NumberFormat(i18n.lang).format(Math.max(0, Math.floor(n) || 0));
  }
  function parseGrouped(text: string, fallback: number): number {
    const digits = text.replace(/[^0-9]/g, "");
    if (!digits) return fallback;
    const n = Number(digits);
    return Number.isFinite(n) ? n : fallback;
  }
  function formatHoney(n: number): string {
    if (!Number.isFinite(n)) return "∞";
    const lang = i18n.lang;
    const trim = (v: number) => parseFloat(v.toFixed(2)).toString();
    const abs = Math.abs(n);
    if (abs >= 1e9) return `${trim(n / 1e9)}${lang === "ru" ? " млрд" : "B"}`;
    if (abs >= 1e6) return `${trim(n / 1e6)}${lang === "ru" ? " млн" : "M"}`;
    if (abs >= 1e3) return `${trim(n / 1e3)}${lang === "ru" ? " тыс." : "K"}`;
    return formatGrouped(Math.round(n));
  }
  function formatRolls(n: number): string {
    if (!Number.isFinite(n)) return "∞";
    if (n >= 1000) return formatGrouped(Math.round(n));
    return new Intl.NumberFormat(i18n.lang, { maximumFractionDigits: 1 }).format(n);
  }
  function pluralSwaps(n: number): string {
    return plural(i18n.lang, n, PLURAL_FORMS.swaps[i18n.lang]);
  }
  function fullHoney(n: number): string {
    return Number.isFinite(n) ? new Intl.NumberFormat(i18n.lang).format(Math.round(n)) : "∞";
  }

  // Snapshot of everything the route depends on; edits after a run mark it stale.
  const snapshot = $derived(
    JSON.stringify([
      start.map((c) => cellKey(c)).join(";"),
      countActive ? activeKey : "",
      target,
      giftedChannel,
      sacrifice,
      parseGrouped(rjText, DEFAULT_HONEY_PER_ROYAL_JELLY),
      parseGrouped(ticketText, 0),
      parseGrouped(treatText, 0),
    ]),
  );
  const stale = $derived(plan !== null && snapshot !== lastSnapshot);

  async function run() {
    if (busy || filled === 0) return;
    busy = true;
    // Core is synchronous (~250 ms at X=30 on the demo hive): yield once so
    // the busy state paints before the blocking computation.
    await new Promise((r) => setTimeout(r, 30));
    const t0 = performance.now();
    const already = countActive ? new Set(activeCodes) : new Set<string>();
    plan = planComboUnlock(start as CellData[], already, target, {
      honeyPerRoyalJelly: parseGrouped(rjText, DEFAULT_HONEY_PER_ROYAL_JELLY),
      honeyPerTicket: parseGrouped(ticketText, 0),
      honeyPerStarTreat: parseGrouped(treatText, 0),
      giftedChannel,
      allowSacrificeProtected: sacrifice,
    });
    elapsedMs = Math.max(1, Math.round(performance.now() - t0));
    lastSnapshot = JSON.stringify([
      start.map((c) => cellKey(c)).join(";"),
      countActive ? activeKey : "",
      target,
      giftedChannel,
      sacrifice,
      parseGrouped(rjText, DEFAULT_HONEY_PER_ROYAL_JELLY),
      parseGrouped(ticketText, 0),
      parseGrouped(treatText, 0),
    ]);
    busy = false;
  }

  // First open on a filled hive: compute the default route right away.
  let autoRan = false;
  $effect(() => {
    if (open && !autoRan && filled > 0) {
      autoRan = true;
      void run();
    }
  });

  function setTarget(n: number) {
    const v = Math.max(1, Math.min(204, Math.floor(n) || 1));
    target = v;
    targetText = String(v);
  }
  function commitTargetText() {
    setTarget(parseInt(targetText.replace(/[^0-9]/g, ""), 10));
  }

  // ----- step condensation / leg grouping -----

  type StepRow =
    | { kind: "acquire"; step: Extract<UnlockStep, { kind: "acquire" }> }
    | { kind: "gift"; step: Extract<UnlockStep, { kind: "gift" }> }
    | { kind: "mutate"; step: Extract<UnlockStep, { kind: "mutate" }> }
    | { kind: "discover"; step: Extract<UnlockStep, { kind: "discover" }> }
    | { kind: "restore"; step: Extract<UnlockStep, { kind: "restore" }> };
  type Row = StepRow | { kind: "swaps"; swaps: { a: number; b: number }[] };

  function condense(steps: UnlockStep[]): Row[] {
    const rows: Row[] = [];
    let runSwaps: { a: number; b: number }[] | null = null;
    const flush = () => {
      if (runSwaps && runSwaps.length) rows.push({ kind: "swaps", swaps: runSwaps });
      runSwaps = null;
    };
    for (const s of steps) {
      if (s.kind === "swap") {
        (runSwaps ??= []).push({ a: s.a, b: s.b });
      } else {
        flush();
        rows.push({ kind: s.kind, step: s } as StepRow);
      }
    }
    flush();
    return rows;
  }

  interface Leg {
    rows: Row[];
  }

  function splitReturn(steps: UnlockStep[]): { journey: UnlockStep[]; home: UnlockStep[] } {
    const firstRestore = steps.findIndex((s) => s.kind === "restore");
    if (firstRestore >= 0) {
      return { journey: steps.slice(0, firstRestore), home: steps.slice(firstRestore) };
    }
    // No restores: trailing swaps after the last discovery belong to the way back.
    let lastDiscover = -1;
    steps.forEach((s, i) => {
      if (s.kind === "discover") lastDiscover = i;
    });
    if (lastDiscover >= 0) {
      const tail = steps.slice(lastDiscover + 1);
      if (tail.length > 0 && tail.every((s) => s.kind === "swap")) {
        return { journey: steps.slice(0, lastDiscover + 1), home: tail };
      }
    }
    return { journey: steps, home: [] };
  }

  function journeyLegs(steps: UnlockStep[]): Leg[] {
    const legs: Leg[] = [];
    let buffer: UnlockStep[] = [];
    for (const s of steps) {
      buffer.push(s);
      if (s.kind === "discover") {
        legs.push({ rows: condense(buffer) });
        buffer = [];
      }
    }
    if (buffer.length) legs.push({ rows: condense(buffer) });
    return legs;
  }

  const segments = $derived(plan ? splitReturn(plan.steps) : { journey: [], home: [] });
  const legs = $derived(journeyLegs(segments.journey));
  const homeRows = $derived(condense(segments.home));

  function extraBits(gifted: boolean, mutation: string | null): string {
    let extra = "";
    if (gifted) extra += ` · ${t("unlock.giftedWord")}`;
    if (mutation) extra += t("unlock.mutationSuffix", { mutation: mutationName(mutation, i18n.lang) });
    return extra;
  }

  function swapPairs(swaps: { a: number; b: number }[]): string {
    const pairs = swaps.map((s) => `${s.a + 1}↔${s.b + 1}`);
    if (pairs.length <= 8) return pairs.join(", ");
    return `${pairs.slice(0, 8).join(", ")} … +${pairs.length - 8}`;
  }

  function blockerText(b: UnlockBlocker): string {
    switch (b.code) {
      case "unobtainable-bee": {
        const rarity = KNOWN_RARITIES.has(b.rarity)
          ? rarityLabel(b.rarity as Rarity, i18n.lang)
          : b.rarity;
        return t("unlock.blockerUnobtainable", {
          bee: beeName(b.bee, i18n.lang),
          rarity,
          combo: builtCombo(b.comboId)?.combo.name ?? b.comboId,
        });
      }
      case "protected-fodder":
        return t("unlock.blockerProtected");
      case "budget-exhausted":
        return t("unlock.blockerBudget", { evaluations: formatGrouped(b.evaluations) });
      case "no-feasible-combo":
        return t("unlock.blockerNoFeasible", { remaining: b.remaining });
    }
  }
</script>

{#snippet stepRow(row: Row)}
  {#if row.kind === "swaps"}
    <div class="flex items-baseline gap-2 px-2 py-1 text-[12px] leading-snug" title={row.swaps.map((s) => `${s.a + 1}↔${s.b + 1}`).join(", ")}>
      <span class="text-faint font-mono text-[11px] select-none">⇄</span>
      <span class="text-muted min-w-0">
        {#if row.swaps.length === 1}
          {t("unlock.swapStep", { a: row.swaps[0].a + 1, b: row.swaps[0].b + 1 })}
        {:else}
          {t("unlock.swapsStep", {
            count: formatCount(i18n.lang, row.swaps.length, PLURAL_FORMS.swaps[i18n.lang]),
            pairs: swapPairs(row.swaps),
          })}
        {/if}
      </span>
    </div>
  {:else if row.kind === "acquire"}
    <div class="flex items-center gap-2 px-2 py-1 text-[12px] leading-snug">
      <BeeTile bee={row.step.bee} imgClass="bee-tile size-6 shrink-0 rounded-md object-contain p-0.5" />
      <span class="text-text min-w-0">
        {t("unlock.acquireStep", {
          bee: beeName(row.step.bee, i18n.lang),
          slot: row.step.fodderCellIdx != null ? row.step.fodderCellIdx + 1 : "—",
          rj: formatRolls(row.step.expectedRoyalJellies),
          extra: extraBits(row.step.gifted, row.step.mutation),
        })}
      </span>
    </div>
  {:else if row.kind === "restore"}
    <div class="flex items-center gap-2 px-2 py-1 text-[12px] leading-snug">
      <BeeTile bee={row.step.bee} imgClass="bee-tile size-6 shrink-0 rounded-md object-contain p-0.5" />
      <span class="text-text min-w-0">
        {t("unlock.restoreStep", {
          bee: beeName(row.step.bee, i18n.lang),
          slot: row.step.fodderCellIdx != null ? row.step.fodderCellIdx + 1 : "—",
          rj: formatRolls(row.step.expectedRoyalJellies),
          extra: extraBits(row.step.gifted, row.step.mutation),
        })}
      </span>
    </div>
  {:else if row.kind === "gift"}
    <div class="px-2 py-1 text-[12px] leading-snug">
      <span class="text-muted">{t("unlock.giftStep", { slot: row.step.cellIdx + 1 })}</span>
    </div>
  {:else if row.kind === "mutate"}
    <div class="px-2 py-1 text-[12px] leading-snug">
      <span class="text-muted">
        {t("unlock.mutateStep", {
          slot: row.step.cellIdx + 1,
          mutation: mutationName(row.step.mutation, i18n.lang),
        })}
      </span>
    </div>
  {:else if row.kind === "discover"}
    <div class="border-gold/60 my-1 border-l-2 py-1 pr-2 pl-2.5">
      {#if onOpenCombo}
        <button
          type="button"
          class="text-text hover:text-gold-soft text-left text-[12.5px] leading-snug font-bold transition-colors duration-[120ms]"
          onclick={() => onOpenCombo?.(row.step.comboId)}
          title={row.step.comboId}
        >
          ★ {t("unlock.discoverStep", { n: row.step.cumulativeCount, name: row.step.name })}
        </button>
      {:else}
        <span class="text-text text-[12.5px] leading-snug font-bold">
          ★ {t("unlock.discoverStep", { n: row.step.cumulativeCount, name: row.step.name })}
        </span>
      {/if}
      <span class="text-faint ml-1.5 font-mono text-[10.5px]">{row.step.comboId}</span>
    </div>
  {/if}
{/snippet}

<section
  data-testid="combo-unlock-panel"
  class="border-line-2 bg-panel-2 rounded-md border px-3 py-2.5 xl:order-8 {busy ? 'cursor-wait' : ''}"
  aria-label={t("unlock.toggleAria")}
>
  <button
    type="button"
    data-testid="combo-unlock-toggle"
    class="flex w-full items-start justify-between gap-2 text-left"
    aria-expanded={open}
    onclick={() => (open = !open)}
  >
    <span class="min-w-0">
      <span class="text-text block text-[13.5px] leading-tight font-bold">{t("unlock.title")}</span>
      <span class="text-muted mt-0.5 block text-[11.5px] leading-snug">{t("unlock.subtitle")}</span>
    </span>
    <span class="text-faint mt-0.5 inline-block shrink-0 transition-transform duration-[120ms] {open ? 'rotate-180' : ''}" aria-hidden="true">▾</span>
  </button>

  {#if open}
    <div class="mt-3 flex flex-col gap-3">
      {#if filled === 0}
        <p class="border-rose/40 bg-panel-2 text-rose-soft rounded-control border px-3 py-2 text-[12.5px] leading-snug">
          {t("unlock.emptyHive")}
        </p>
      {:else}
        <!-- target -->
        <div>
          <div class="flex flex-wrap items-baseline justify-between gap-1">
            <label class="text-muted text-[12px] font-bold" for="unlock-target">{t("unlock.targetLabel")}</label>
            <span class="text-faint text-[11px]">{t("unlock.targetHint")}</span>
          </div>
          <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
            {#each PRESETS as p (p)}
              <button
                type="button"
                class={catalogChipCls + " font-mono tabular-nums"}
                data-active={target === p}
                aria-pressed={target === p}
                aria-label={t("unlock.presetAria", { count: p })}
                onclick={() => setTarget(p)}
              >{p}</button>
            {/each}
            <input
              id="unlock-target"
              type="number"
              min="1"
              max="204"
              inputmode="numeric"
              class="border-line-2 bg-input text-text focus:border-gold w-[76px] rounded-[6px] border px-2 py-1.5 font-mono text-[13px] tabular-nums outline-none"
              aria-label={t("unlock.targetAria")}
              bind:value={targetText}
              onchange={commitTargetText}
              onblur={commitTargetText}
            />
            <span class="text-faint text-[11.5px] font-semibold">
              {formatCount(i18n.lang, target, PLURAL_FORMS.combos[i18n.lang])}
            </span>
          </div>
        </div>

        <!-- already-discovered assumption -->
        <div>
          <div class="text-muted text-[12px] font-bold">{t("unlock.discoveredLabel")}</div>
          <div class="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={t("unlock.discoveredLabel")}>
            <button
              type="button"
              class={catalogChipCls}
              data-active={countActive}
              aria-pressed={countActive}
              onclick={() => (countActive = true)}
            >{t("unlock.discoveredActive", { count: activeCodes.length })}</button>
            <button
              type="button"
              class={catalogChipCls}
              data-active={!countActive}
              aria-pressed={!countActive}
              onclick={() => (countActive = false)}
            >{t("unlock.discoveredNone")}</button>
          </div>
          <p class="text-faint mt-1.5 text-[11px] leading-snug">{t("unlock.discoveredNote")}</p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="combo-unlock-find"
            class={planBtnPrimarySm + " min-h-11 md:min-h-0"}
            disabled={busy}
            onclick={() => void run()}
          >
            {busy ? t("unlock.computing") : plan ? t("unlock.recalculate") : t("unlock.find")}
          </button>
          {#if busy}
            <span class="text-muted text-[12px]" aria-live="polite">{t("unlock.computing")}</span>
          {:else if stale}
            <span class="text-hazard-soft text-[11.5px] font-semibold">{t("unlock.staleNote")}</span>
          {/if}
        </div>

        <details class="border-line text-muted border-t pt-2 text-[12.5px]">
          <summary class="text-muted hover:text-text cursor-pointer text-[12.5px] font-bold select-none">
            {t("unlock.advanced")}
          </summary>
          <div class="mt-2 flex flex-col gap-2.5">
            <label class="flex items-center justify-between gap-2 text-[12px] font-semibold">
              <span>{t("unlock.honeyPerRJ")}</span>
              <input
                type="text"
                inputmode="numeric"
                class="border-line-2 bg-input text-text focus:border-gold w-[130px] rounded-[6px] border px-2 py-1.5 text-right font-mono text-[12.5px] tabular-nums outline-none"
                bind:value={rjText}
                onblur={() => (rjText = formatGrouped(parseGrouped(rjText, DEFAULT_HONEY_PER_ROYAL_JELLY)))}
              />
            </label>
            <label class="flex items-center justify-between gap-2 text-[12px] font-semibold">
              <span>{t("unlock.honeyPerTicket")}</span>
              <input
                type="text"
                inputmode="numeric"
                class="border-line-2 bg-input text-text focus:border-gold w-[130px] rounded-[6px] border px-2 py-1.5 text-right font-mono text-[12.5px] tabular-nums outline-none"
                bind:value={ticketText}
                onblur={() => (ticketText = formatGrouped(parseGrouped(ticketText, 0)))}
              />
            </label>
            <p class="text-faint -mt-1.5 text-[11px]">{t("unlock.honeyPerTicketHint")}</p>
            <label class="flex items-center justify-between gap-2 text-[12px] font-semibold">
              <span>{t("unlock.honeyPerStarTreat")}</span>
              <input
                type="text"
                inputmode="numeric"
                class="border-line-2 bg-input text-text focus:border-gold w-[130px] rounded-[6px] border px-2 py-1.5 text-right font-mono text-[12.5px] tabular-nums outline-none"
                bind:value={treatText}
                onblur={() => (treatText = formatGrouped(parseGrouped(treatText, 0)))}
              />
            </label>
            <div class="flex items-center justify-between gap-2">
              <span class="text-[12px] font-semibold">{t("unlock.giftedChannel")}</span>
              <span class="flex gap-1.5" role="group" aria-label={t("unlock.giftedChannel")}>
                <button
                  type="button"
                  class={catalogChipCls}
                  data-active={giftedChannel === "starTreat"}
                  aria-pressed={giftedChannel === "starTreat"}
                  onclick={() => (giftedChannel = "starTreat")}
                >{t("unlock.channelStarTreat")}</button>
                <button
                  type="button"
                  class={catalogChipCls}
                  data-active={giftedChannel === "royalJelly"}
                  aria-pressed={giftedChannel === "royalJelly"}
                  onclick={() => (giftedChannel = "royalJelly")}
                >{t("unlock.channelRoyalJelly")}</button>
              </span>
            </div>
            <div class="rounded-control border px-2.5 py-2 {sacrifice ? 'border-hazard/60 bg-hazard/10' : 'border-line-2'}">
              <label class="flex cursor-pointer items-start gap-2 text-[12px] leading-snug font-semibold {sacrifice ? 'text-hazard-soft' : ''}">
                <input
                  type="checkbox"
                  class="accent-gold mt-0.5 size-4 shrink-0"
                  checked={sacrifice}
                  onchange={(e) => (sacrifice = (e.currentTarget as HTMLInputElement).checked)}
                />
                <span>{t("unlock.sacrifice")}</span>
              </label>
              {#if sacrifice}
                <p class="text-danger-soft mt-1.5 text-[11.5px] leading-snug font-semibold">
                  ⚠ {t("unlock.sacrificeWarning")}
                </p>
              {/if}
            </div>
          </div>
        </details>
      {/if}

      {#if plan}
        <div data-testid="combo-unlock-result" class="border-line flex flex-col gap-2.5 border-t pt-3">
          <!-- totals: honey is the one loud element -->
          <div>
            <div class="eyebrow">{t("unlock.expectedTotal")}</div>
            <div class="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span class="text-gold-soft font-mono text-[30px] leading-none font-semibold tabular-nums" title={fullHoney(plan.totalExpectedHoney)}>
                {formatHoney(plan.totalExpectedHoney)}
              </span>
              <span class="text-faint font-mono text-[10.5px] tabular-nums">
                {formatCount(i18n.lang, plan.discoveries.length, PLURAL_FORMS.combos[i18n.lang])} · {t("unlock.computedIn", { ms: elapsedMs })}
              </span>
            </div>
          </div>
          <div class="grid grid-cols-3 gap-[7px]">
            <div class="border-line-2 bg-panel flex flex-col items-center gap-px rounded-md border px-1 py-[7px] pb-1.5">
              <span class="text-text font-mono text-[13px] leading-[1.2] font-semibold tabular-nums">{formatRolls(plan.journeyRoyalJellies)}</span>
              <span class="text-faint text-[11px]">{t("unlock.journeyRJ")}</span>
            </div>
            <div class="border-line-2 bg-panel flex flex-col items-center gap-px rounded-md border px-1 py-[7px] pb-1.5">
              <span class="text-text font-mono text-[13px] leading-[1.2] font-semibold tabular-nums">{formatRolls(plan.restoreRoyalJellies)}</span>
              <span class="text-faint text-[11px]">{t("unlock.restoreRJ")}</span>
            </div>
            <div class="border-line-2 bg-panel flex flex-col items-center gap-px rounded-md border px-1 py-[7px] pb-1.5">
              <span class="text-text font-mono text-[13px] leading-[1.2] font-semibold tabular-nums">{plan.totalSwaps}</span>
              <span class="text-faint text-[11px]">{pluralSwaps(plan.totalSwaps)}</span>
            </div>
          </div>

          {#if !plan.feasible}
            <div class="rounded-control border-rose/40 bg-panel px-3 py-2.5">
              <div class="text-rose-soft mb-1 text-[12.5px] font-bold">{t("unlock.blockersHeading")}</div>
              <ul class="text-text flex list-disc flex-col gap-1 pl-4 text-[12px] leading-snug">
                {#each plan.blockers as b (b.code + ("bee" in b ? b.bee : "") + ("comboId" in b ? b.comboId : ""))}
                  <li>{blockerText(b)}</li>
                {/each}
              </ul>
              {#if plan.discoveries.length > 0}
                <p class="text-muted mt-1.5 text-[12px] leading-snug">
                  {t("unlock.partialNote", { done: plan.discoveries.length, target })}
                </p>
              {:else}
                <p class="text-muted mt-1.5 text-[12px] leading-snug">{t("unlock.noDiscoveriesYet")}</p>
              {/if}
            </div>
          {/if}

          {#if legs.length > 0}
            <div>
              <h4 class="text-muted text-[12px] font-bold tracking-[0.04em] uppercase">{t("unlock.journeyHeading")}</h4>
              <div class="mt-1 flex max-h-[420px] flex-col gap-1 overflow-y-auto pr-[3px]">
                {#each legs as leg, li (li)}
                  <div class="flex flex-col">
                    {#each leg.rows as row, ri (ri)}
                      {@render stepRow(row)}
                    {/each}
                  </div>
                {/each}
              </div>
            </div>
          {/if}

          <!-- return home -->
          <div data-testid="combo-unlock-return" class="rounded-control border-gold/40 bg-panel px-2.5 py-2.5">
            <div class="flex items-baseline gap-2">
              <span class="text-gold-soft" aria-hidden="true">⌂</span>
              <h4 class="text-text text-[13px] font-bold">{t("unlock.returnHeading")}</h4>
            </div>
            {#if homeRows.length === 0}
              <p class="text-muted mt-1 text-[12px] leading-snug">{t("unlock.noReturnNeeded")}</p>
            {:else}
              <p class="text-muted mt-0.5 text-[11.5px] leading-snug">{t("unlock.returnLead")}</p>
              <div class="mt-1 flex flex-col">
                {#each homeRows as row, ri (ri)}
                  {@render stepRow(row)}
                {/each}
              </div>
            {/if}
            <p class="mt-2 flex items-start gap-1.5 text-[12.5px] leading-snug font-semibold {plan.finalHiveEqualsStart ? 'text-green-soft' : 'text-rose-soft'}">
              <span aria-hidden="true">{plan.finalHiveEqualsStart ? "✓" : "⚠"}</span>
              <span>
                {#if !plan.finalHiveEqualsStart}
                  {t("unlock.notHomeLine")}
                {:else if plan.feasible}
                  {t("unlock.homeLine")}
                {:else}
                  {t("unlock.homeLinePartial")}
                {/if}
              </span>
            </p>
          </div>

          <p class="text-faint text-[10.5px] leading-relaxed">{t("unlock.assumptions")}</p>
        </div>
      {/if}
    </div>
  {/if}
</section>
