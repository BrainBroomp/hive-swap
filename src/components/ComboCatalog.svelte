<script lang="ts">
  import { untrack } from "svelte";
  import { catalogBtnGhost as btnGhost, catalogBtnGhostSm as btnGhostSm } from "../lib/uiStyle";
  import {
    COMBOS,
    applyComboToCells,
    buildComboPlan,
    builtCombo,
    summarizeAvailability,
    type Combo,
    type ComboPlan,
  } from "../lib/combos";
  import {
    anyFilterActive,
    buildComboIndex,
    consumeCatalogCommand,
    filterAndSortCombos,
    loadCatalogUiState,
    saveCatalogFilters,
    saveCatalogScrollTop,
    summarizeBanner,
    type CatalogFilters,
    type GiftedFilter,
    type IndexedCombo,
    type MutationFilter,
  } from "../lib/comboCatalogModel";
  import type { Cell } from "../lib/hive";
  import CatalogToolbar from "./CatalogToolbar.svelte";
  import ComboCard from "./ComboCard.svelte";
  import { plural, PLURAL_FORMS } from "../lib/i18n/index";
  import { i18n, t } from "../lib/i18n.svelte";

  interface Props {
    current: Cell[];
    target: Cell[];
    size: number;
    activeCurrentCodes: Set<string>;
    activeTargetCodes: Set<string>;
    hasCurrent: boolean;
    focusCode: string | null;
    focusNonce: number;
    /** 'buildable' opens the catalog pre-filtered to combos buildable from the current hive's bees only. */
    presetMode: "all" | "buildable";
    presetNonce: number;
    onApply: (code: string) => void;
    onGoPlanner: () => void;
  }

  let {
    current,
    target,
    size,
    activeCurrentCodes,
    activeTargetCodes,
    hasCurrent,
    focusCode,
    focusNonce,
    presetMode,
    presetNonce,
    onApply,
    onGoPlanner,
  }: Props = $props();

  // Non-interactive status pills: same look as .chip without its hover affordance.

  // Filter + scroll state lives in the model module so a tab switch (which
  // unmounts this component) does not wipe the user's catalog position.
  const initial = loadCatalogUiState();
  let query = $state(initial?.query ?? "");
  let sizeFilter = $state(initial?.sizeFilter ?? 0);
  let giftedFilter = $state<GiftedFilter>(initial?.giftedFilter ?? "all");
  let mutationFilter = $state<MutationFilter>(initial?.mutationFilter ?? "all");
  let onlyBuildable = $state(
    initial
      ? initial.onlyBuildable
      : untrack(() => presetMode === "buildable" && hasCurrent),
  );
  let sort = $state<CatalogFilters["sort"]>(initial?.sort ?? "default");
  let highlight = $state<string | null>(null);
  let announcement = $state("");
  let blockedStamp = $state<{ code: string; message: string } | null>(null);
  let expandedCodes = $state<Set<string>>(new Set());
  let planCache = $state<Map<string, ComboPlan>>(new Map());



  const filters = $derived<CatalogFilters>({
    query,
    sizeFilter,
    giftedFilter,
    mutationFilter,
    onlyBuildable,
    sort,
  });
  const anyFilter = $derived(anyFilterActive(filters));

  // Static index (one haystack per combo/locale) + single-pass availability.
  const index = $derived(buildComboIndex(i18n.lang));
  const availability = $derived(summarizeAvailability(current, size));
  const filtered = $derived(filterAndSortCombos(index, availability, filters));
  const banner = $derived(summarizeBanner(filtered, availability));

  $effect(() => {
    saveCatalogFilters(filters);
  });

  // Restore scroll after remount, beating App's smooth scroll-to-top on tab switch.
  $effect(() => {
    const saved = loadCatalogUiState()?.scrollTop ?? 0;
    const focused = untrack(() => !!focusCode && focusNonce > 0);
    let restored = false;
    let raf1 = 0;
    let raf2 = 0;
    if (saved > 0 && !focused) {
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          window.scrollTo({ top: saved, behavior: "instant" });
          restored = true;
        });
      });
    } else {
      restored = true;
    }
    const onScroll = () => {
      if (restored) saveCatalogScrollTop(window.scrollY);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener("scroll", onScroll);
    };
  });

  // One merged command effect: focus wins when openCombo bumps both nonces.
  $effect(() => {
    const preset = presetNonce;
    const focus = focusNonce;
    const code = focusCode;
    const cmd = consumeCatalogCommand(preset, focus);
    if (!cmd) return;
    untrack(() => {
      if (cmd === "focus" && code) {
        query = code;
        sizeFilter = 0;
        giftedFilter = "all";
        mutationFilter = "all";
        onlyBuildable = false;
        sort = "default";
        highlight = code;
        announcement = t("catalog.focusedCombo", { code });
        saveCatalogScrollTop(0);
      } else if (cmd === "preset") {
        query = "";
        sizeFilter = 0;
        giftedFilter = "all";
        mutationFilter = "all";
        sort = "default";
        onlyBuildable = presetMode === "buildable" && hasCurrent;
        highlight = null;
        announcement = "";
        saveCatalogScrollTop(0);
      }
    });
    if (cmd !== "focus" || !code) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const scrollTmr = window.setTimeout(() => {
      const el = document.getElementById("combo-card-" + code);
      if (el)
        el.scrollIntoView({
          behavior: reduced ? "auto" : "smooth",
          block: "center",
        });
    }, 80);
    const hlTmr = window.setTimeout(() => {
      if (highlight === code) highlight = null;
    }, 3200);
    return () => {
      window.clearTimeout(scrollTmr);
      window.clearTimeout(hlTmr);
    };
  });

  // Cached plans are only built for expanded <details>, and refreshed when the hive changes.
  function togglePlan(code: string, open: boolean, combo: Combo) {
    const nextExpanded = new Set(expandedCodes);
    const nextPlans = new Map(planCache);
    if (open) {
      nextExpanded.add(code);
      nextPlans.set(code, buildComboPlan(combo, current, size));
    } else {
      nextExpanded.delete(code);
      nextPlans.delete(code);
    }
    expandedCodes = nextExpanded;
    planCache = nextPlans;
  }

  $effect(() => {
    current;
    size;
    untrack(() => {
      if (!planCache.size) return;
      const nextPlans = new Map<string, ComboPlan>();
      for (const code of expandedCodes) {
        const built = builtCombo(code);
        if (built)
          nextPlans.set(code, buildComboPlan(built.combo, current, size));
      }
      planCache = nextPlans;
    });
  });

  $effect(() => {
    target;
    size;
    untrack(() => {
      if (blockedStamp) blockedStamp = null;
    });
  });

  function clearHighlight() {
    highlight = null;
  }

  function resetFilters() {
    query = "";
    sizeFilter = 0;
    giftedFilter = "all";
    mutationFilter = "all";
    onlyBuildable = false;
    sort = "default";
    highlight = null;
    blockedStamp = null;
  }

  /** Pre-check activation so an inactive stamp never produces a false "added" toast. */
  function handleApply(entry: IndexedCombo) {
    const c = entry.combo;
    const res = applyComboToCells(target, c, size);
    if (!res || !res.active || res.lostCombos.length > 0) {
      blockedStamp = {
        code: c.code,
        message: !res
          ? t("catalog.doesNotFitLong", { size })
          : res.lostCombos.length > 0
            ? t("catalog.blockedByCombos", {
                name: c.name,
                list: res.lostCombos
                  .map((code) => COMBOS.find((x) => x.code === code)?.name ?? code)
                  .join(", "),
              })
            : t("catalog.blockedOverlap"),
      };
      return;
    }
    blockedStamp = null;
    onApply(c.code);
  }

</script>

<div class="flex flex-col gap-3">
  <div class="sr-only" aria-live="polite">{announcement}</div>
  <div class="flex flex-wrap items-start justify-between gap-4">
    <div class="min-w-0 flex-1">
      <div class="eyebrow">
        {t("catalog.eyebrowUpdate")}
      </div>
      <h2 class="text-text text-[26px] leading-tight font-semibold">
        Hive Combo · {t("catalog.shapes204")}
      </h2>
      <p class="text-muted mt-2 max-w-[800px] text-sm leading-[1.55]">
        {t("catalog.howItWorksLead")}<b class="text-gold-soft"
          >{t("catalog.howItWorksEmphasis")}</b
        >{t("catalog.howItWorksTail")}
      </p>
    </div>
    <div class="flex flex-wrap items-stretch gap-2">
      <div
        class="border-line bg-panel-2 flex min-w-[86px] flex-col items-center justify-center rounded-[8px] border-2 px-[13px] py-2 shadow-[2px_3px_0_rgba(0,0,0,0.35)]"
      >
        <b class="text-gold font-mono text-[20px] font-semibold tabular-nums"
          >{COMBOS.length}</b
        >
        <span class="text-muted max-w-32 text-center text-[11px] leading-[1.25]"
          >{plural(
            i18n.lang,
            COMBOS.length,
            PLURAL_FORMS.combos[i18n.lang],
          )}</span
        >
      </div>
      <div
        class="border-gold-deep/70 bg-panel-2 flex min-w-[86px] rotate-1 flex-col items-center justify-center rounded-[8px] border-2 px-[13px] py-2 shadow-[2px_3px_0_rgba(0,0,0,0.35)]"
        title={t("catalog.readyFromYourBeesTitle", {
          ready: availability.readyCount,
          upgradeable: availability.upgradeableCount,
        })}
      >
        <b class="text-gold font-mono text-[20px] font-semibold tabular-nums"
          >{availability.readyCount}</b
        >
        <span class="text-muted max-w-32 text-center text-[11px] leading-[1.25]"
          >{t("catalog.buildableFromYourBees")}</span
        >
        <span class="text-muted text-center text-[10px] leading-[1.2]"
          >{t("catalog.plusWithTreats", {
            count: availability.upgradeableCount,
          })}</span
        >
      </div>
      <div
        class="border-line bg-panel-2 flex min-w-[86px] flex-col items-center justify-center rounded-[8px] border-2 px-[13px] py-2 shadow-[2px_3px_0_rgba(0,0,0,0.35)]"
      >
        <b class="text-gold font-mono text-[20px] font-semibold tabular-nums"
          >{activeTargetCodes.size}</b
        >
        <span class="text-muted max-w-32 text-center text-[11px] leading-[1.25]"
          >{t("catalog.activeInTarget")}</span
        >
      </div>
      <button type="button" class={btnGhostSm} onclick={onGoPlanner}>
        {t("catalog.backToSwapPlan")}
      </button>
    </div>
  </div>

  <CatalogToolbar
    {query}
    {sort}
    {sizeFilter}
    {giftedFilter}
    {mutationFilter}
    {onlyBuildable}
    {hasCurrent}
    {anyFilter}
    bannerReady={banner.ready}
    bannerUpgradeable={banner.upgradeable}
    bannerShown={banner.shown}
    shownCount={filtered.length}
    totalCount={COMBOS.length}
    readyCount={availability.readyCount}
    upgradeableCount={availability.upgradeableCount}
    {size}
    onQueryChange={(v) => {
      query = v;
      clearHighlight();
    }}
    onSortChange={(v) => {
      sort = v;
      clearHighlight();
    }}
    onSizeFilter={(v) => {
      sizeFilter = v;
      clearHighlight();
    }}
    onGiftedFilter={(v) => {
      giftedFilter = v;
      clearHighlight();
    }}
    onMutationFilter={(v) => {
      mutationFilter = v;
      clearHighlight();
    }}
    onToggleOnlyBuildable={() => {
      onlyBuildable = !onlyBuildable;
      clearHighlight();
    }}
    onResetFilters={resetFilters}
  />

  {#if filtered.length === 0}
    <div
      class="border-line bg-panel-2 text-text flex flex-col items-center gap-2 rounded-lg border-2 border-dashed px-5 py-[30px] text-center shadow-[3px_5px_0_rgba(0,0,0,0.3)]"
    >
      <svg
        class="text-muted size-8"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
      </svg>
      <h3 class="text-text text-[15px] font-semibold">
        {t("catalog.nothingFound")}
      </h3>
      <p class="text-muted text-[13px]">
        {t("catalog.tryResetFilters")}
      </p>
      <button type="button" class={btnGhost} onclick={resetFilters}
        >{t("action.resetFilters")}</button
      >
    </div>
  {:else}
    <div
      class="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(440px,1fr))]"
    >
      {#each filtered as entry (entry.combo.code)}
        <ComboCard
          {entry}
          av={availability.byCode.get(entry.combo.code)!}
          fits={availability.fitsByCode.get(entry.combo.code) === true}
          inCurrent={activeCurrentCodes.has(entry.combo.code)}
          inTarget={activeTargetCodes.has(entry.combo.code)}
          highlighted={highlight === entry.combo.code}
          plan={planCache.get(entry.combo.code)}
          {size}
          {hasCurrent}
          blockedMessage={blockedStamp?.code === entry.combo.code
            ? blockedStamp.message
            : null}
          onTogglePlan={(open) => togglePlan(entry.combo.code, open, entry.combo)}
          onApply={() => handleApply(entry)}
          {onGoPlanner}
        />
      {/each}
    </div>
  {/if}
</div>
