<script lang="ts">
  import { untrack } from "svelte";
  import {
    COMBOS,
    GIFT_TREAT,
    MUTATION_TREAT,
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
  import { BEE_ICON } from "../lib/beeAssets";
  import ComboShape from "./ComboShape.svelte";
  import {
    beeName,
    comboNeedsLabel,
    formatCount,
    mutationName,
    plural,
    PLURAL_FORMS,
  } from "../lib/i18n/index";
  import type { Lang, PluralForms } from "../lib/i18n/index";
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

  const btnBase =
    "inline-flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-bold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] disabled:opacity-40 disabled:cursor-not-allowed [@media(pointer:coarse)]:min-h-11";
  const btnGhost =
    btnBase + " border-line-2 bg-panel-2 text-text hover:border-gold/50";
  const btnGhostSm = btnGhost + " px-2.5 py-1.5 text-[12px] rounded-md";
  const btnTarget =
    btnBase +
    " border-gold/40 px-2.5 py-1.5 text-[12px] rounded-md text-gold-soft hover:border-gold hover:bg-gold hover:text-gold-ink";
  const inputCls =
    "rounded-control border border-line-2 bg-input px-3 py-2 text-[13px] text-text placeholder:text-placeholder outline-none focus:border-gold";
  const chipCls =
    "chip [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:py-2.5 data-[active=true]:border-gold-deep data-[active=true]:bg-gold/30 data-[active=true]:text-text";
  // Non-interactive status pills: same look as .chip without its hover affordance.
  const statusChip =
    "inline-flex items-center gap-0.375rem rounded-[6px] border px-2.5 py-1 text-[12px] font-semibold leading-[1.25] whitespace-nowrap cursor-default";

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

  const STEP_FORMS: Record<Lang, PluralForms> = {
    en: { one: "step", other: "steps" },
    ru: { one: "шаг", few: "шага", many: "шагов", other: "шагов" },
  };

  const sizeFilters = $derived([
    { value: 0, label: t("catalog.anySize") },
    {
      value: 3,
      label: formatCount(i18n.lang, 3, PLURAL_FORMS.bees[i18n.lang]),
    },
    {
      value: 4,
      label: formatCount(i18n.lang, 4, PLURAL_FORMS.bees[i18n.lang]),
    },
    {
      value: 5,
      label: formatCount(i18n.lang, 5, PLURAL_FORMS.bees[i18n.lang]),
    },
    {
      value: 6,
      label: formatCount(i18n.lang, 6, PLURAL_FORMS.bees[i18n.lang]),
    },
  ]);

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
    if (!res || !res.active) {
      blockedStamp = {
        code: c.code,
        message: !res
          ? t("catalog.doesNotFitLong", { size })
          : t("catalog.blockedOverlap"),
      };
      return;
    }
    blockedStamp = null;
    onApply(c.code);
  }

  function treatLabel(treat: string | null): string {
    if (treat === GIFT_TREAT) return t("catalog.treatStar");
    if (treat === MUTATION_TREAT) return t("catalog.treatBitterberries");
    return treat ?? "";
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

  <div class="panel-card relative flex flex-col gap-3 p-3 pt-4">
    <div class="flex flex-wrap gap-2">
      <div class="relative min-w-[220px] flex-1">
        <svg
          class="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
        </svg>
        <input
          class={inputCls + " w-full pl-9"}
          type="search"
          placeholder={t("catalog.searchPlaceholder")}
          bind:value={query}
          oninput={clearHighlight}
          aria-label={t("catalog.searchCombos")}
        />
      </div>
      <select
        class={inputCls + " min-w-[190px] cursor-pointer max-md:w-full"}
        bind:value={sort}
        onchange={clearHighlight}
        aria-label={t("catalog.sortingAria")}
      >
        <option value="default">{t("catalog.sortByCode")}</option>
        <option value="size">{t("catalog.sortLargest")}</option>
        <option value="name">{t("catalog.sortByName")}</option>
      </select>
    </div>

    <div class="flex flex-wrap items-start gap-x-[22px] gap-y-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <span
          id="catalog-group-size"
          class=" text-muted text-[20px] leading-none font-semibold whitespace-nowrap max-md:text-[13px]"
          >{t("catalog.size")}</span
        >
        <div
          class="flex flex-wrap gap-[5px]"
          role="group"
          aria-labelledby="catalog-group-size"
        >
          {#each sizeFilters as s (s.value)}
            <button
              type="button"
              class={chipCls}
              data-active={sizeFilter === s.value}
              aria-pressed={sizeFilter === s.value}
              onclick={() => {
                sizeFilter = s.value;
                clearHighlight();
              }}>{s.label}</button
            >
          {/each}
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          id="catalog-group-gifted"
          class=" text-muted text-[20px] leading-none font-semibold whitespace-nowrap max-md:text-[13px]"
          >{t("catalog.gifted")}</span
        >
        <div
          class="flex flex-wrap gap-[5px]"
          role="group"
          aria-labelledby="catalog-group-gifted"
        >
          <button
            type="button"
            class={chipCls}
            data-active={giftedFilter === "all"}
            aria-pressed={giftedFilter === "all"}
            onclick={() => {
              giftedFilter = "all";
              clearHighlight();
            }}>{t("label.any")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={giftedFilter === "no"}
            aria-pressed={giftedFilter === "no"}
            onclick={() => {
              giftedFilter = "no";
              clearHighlight();
            }}>{t("catalog.noGifted")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={giftedFilter === "yes"}
            aria-pressed={giftedFilter === "yes"}
            onclick={() => {
              giftedFilter = "yes";
              clearHighlight();
            }}>★ {t("catalog.giftedRequired")}</button
          >
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          id="catalog-group-mutation"
          class=" text-muted text-[20px] leading-none font-semibold whitespace-nowrap max-md:text-[13px]"
          >{t("label.mutation")}</span
        >
        <div
          class="flex flex-wrap gap-[5px]"
          role="group"
          aria-labelledby="catalog-group-mutation"
        >
          <button
            type="button"
            class={chipCls}
            data-active={mutationFilter === "all"}
            aria-pressed={mutationFilter === "all"}
            onclick={() => {
              mutationFilter = "all";
              clearHighlight();
            }}>{t("label.any")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={mutationFilter === "no"}
            aria-pressed={mutationFilter === "no"}
            onclick={() => {
              mutationFilter = "no";
              clearHighlight();
            }}>{t("catalog.noMutation")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={mutationFilter === "yes"}
            aria-pressed={mutationFilter === "yes"}
            onclick={() => {
              mutationFilter = "yes";
              clearHighlight();
            }}>{t("catalog.withMutation")}</button
          >
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          id="catalog-group-availability"
          class=" text-muted text-[20px] leading-none font-semibold whitespace-nowrap max-md:text-[13px]"
          >{t("catalog.availability")}</span
        >
        <div
          class="flex flex-wrap gap-[5px]"
          role="group"
          aria-labelledby="catalog-group-availability"
        >
          <button
            type="button"
            class={chipCls}
            data-active={onlyBuildable}
            aria-pressed={onlyBuildable}
            aria-describedby={hasCurrent
              ? undefined
              : "catalog-only-buildable-hint"}
            disabled={!hasCurrent}
            onclick={() => {
              onlyBuildable = !onlyBuildable;
              clearHighlight();
            }}
            title={hasCurrent ? t("catalog.fromMyBeesTitle") : undefined}
          >
            {onlyBuildable ? "✓ " : ""}{t("catalog.fromMyBeesWithTreats")}
          </button>
          {#if !hasCurrent}
            <span
              id="catalog-only-buildable-hint"
              class="text-muted text-[11px] leading-[1.3]"
              >{t("catalog.fillCurrentFirst")}</span
            >
          {/if}
          {#if anyFilter}
            <button type="button" class={chipCls} onclick={resetFilters}
              >✕ {t("action.resetFilters")}</button
            >
          {/if}
        </div>
      </div>
    </div>
  </div>

  {#if onlyBuildable && hasCurrent}
    <div
      class="rounded-control border-line-strong bg-panel-2 text-text mb-2.5 flex flex-wrap items-center gap-2.5 border px-3 py-2.5 text-[13px] leading-[1.45]"
      role="note"
    >
      <svg
        class="text-gold size-[18px] shrink-0"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 2 20 6.5v11L12 22 4 17.5v-11L12 2Z" /><path
          d="M12 7v10M7.5 9.5l9 5M16.5 9.5l-9 5"
        />
      </svg>
      <span class="flex-1">
        {t("catalog.bannerLead")}<b class="text-gold-soft"
          >{t("catalog.bannerEmphasis")}</b
        >{t("catalog.bannerMiddle")}<b class="text-gold-soft tabular-nums"
          >{t("catalog.bannerReady", { ready: banner.ready })}</b
        >{t("catalog.bannerWithTreats")}<b class="text-gold-soft tabular-nums"
          >{t("catalog.bannerUpgradeable", {
            upgradeable: banner.upgradeable,
          })}</b
        >{t("catalog.bannerTail", { shown: banner.shown })}
      </span>
      <button type="button" class={chipCls} onclick={resetFilters}
        >{t("catalog.showAll204")}</button
      >
    </div>
  {/if}

  <div class="text-muted px-[3px] text-[13px]">
    {t("catalog.shownLead")}<b class="text-gold-soft tabular-nums"
      >{filtered.length}</b
    >{t("catalog.shownOfTotal", { total: COMBOS.length })}
    {#if !hasCurrent}
      <span> · {t("catalog.fillCurrentHint")}</span>
    {:else}
      <span>
        · {t("catalog.ready")}:
        <b class="text-gold-soft tabular-nums">{availability.readyCount}</b>
        · {t("catalog.withTreats")}:
        <b class="text-gold-soft tabular-nums"
          >{availability.upgradeableCount}</b
        >
        {t("catalog.forHiveSize", { size })}</span
      >
    {/if}
  </div>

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
        {const c = $derived(entry.combo)}
        {const av = $derived(availability.byCode.get(c.code)!)}
        {const fits = $derived(availability.fitsByCode.get(c.code) === true)}
        {const mut = $derived(entry.mutation)}
        {const inTarget = $derived(activeTargetCodes.has(c.code))}
        {const inCurrent = $derived(activeCurrentCodes.has(c.code))}
        {const missingMap = $derived(
          new Map(av.missing.map((m) => [m.bee + "|" + m.gifted, m.count])),
        )}
        {const plan = $derived(planCache.get(c.code))}
        <article
          id="combo-card-{c.code}"
          class="panel-card hover:border-gold/40 data-[highlight=true]:outline-gold relative flex min-w-0 scroll-mt-[90px] flex-col gap-2.5 p-3 transition-colors [contain-intrinsic-size:auto_250px] [content-visibility:auto] data-[highlight=true]:outline-3 data-[target=true]:outline-2 data-[target=true]:outline-green-700"
          data-highlight={highlight === c.code}
          data-target={inTarget && highlight !== c.code}
        >
          <div class="flex flex-col gap-3 md:flex-row md:items-start">
            <div
              class="rounded-control border-line-2 bg-input flex min-h-[92px] w-full flex-[0_0_126px] items-center justify-center border p-1 max-md:min-h-[68px] max-md:flex-[0_0_auto] md:w-auto"
              role="img"
              aria-label={t("catalog.shapeAria", {
                name: c.name,
                needs: entry.needs
                  .map((n) => beeName(n.bee, i18n.lang) + " ×" + n.count)
                  .join(", "),
              })}
            >
              <ComboShape
                combo={c}
                maxW={118}
                maxH={88}
                frame={entry.built.color === "#ffffff"
                  ? "var(--color-frame-a)"
                  : entry.built.color}
              />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="text-faint font-mono text-[11px] font-semibold tabular-nums"
                  >{c.code}</span
                >
                <h3 class=" text-text text-[22px] leading-[1.05] font-semibold">
                  {c.name}
                </h3>
              </div>
              <div class="mt-1.5 flex flex-wrap gap-[5px]">
                <span
                  class="text-faint text-[11.5px] font-semibold tabular-nums"
                  >{plural(
                    i18n.lang,
                    c.slots.length,
                    PLURAL_FORMS.bees[i18n.lang],
                  )}</span
                >
                {#if entry.needGifted}
                  <span
                    class={statusChip +
                      " border-gold-deep/50 !text-gold-soft !bg-transparent"}
                    >★ {t("label.giftedRequired")}</span
                  >
                {/if}
                {#if mut}
                  <span
                    class={statusChip +
                      " border-violet/40 !bg-violet/10 !text-violet-soft"}
                    title={t("catalog.mutationGroupTitle", {
                      group: i18n.lang === "ru" ? mut.ru : mut.en,
                    })}
                  >
                    {t("label.mutation")}: {mutationName(mut.id, i18n.lang)}
                  </span>
                {/if}
                {#if inCurrent}
                  <span
                    class={statusChip +
                      " border-cyan/30 !bg-cyan/10 !text-mint-soft"}
                    >{t("label.activeNow")}</span
                  >
                {/if}
                {#if inTarget}
                  <span
                    class={statusChip +
                      " border-green/40 !bg-green/10 !text-green-soft"}
                    >✓ {t("label.inTarget")}</span
                  >
                {/if}
              </div>
              <ul
                class="text-muted marker:text-gold-deep mt-2 list-disc pl-4 text-[12.5px] leading-[1.45]"
                lang="en"
              >
                {#each c.effect as e}
                  <li>{e}</li>
                {/each}
              </ul>
            </div>
          </div>

          <div class="border-line flex flex-col gap-2 border-t pt-2">
            <div class="flex flex-wrap gap-[5px]">
              {#each entry.needs as n (n.bee + "|" + n.gifted)}
                {const miss = $derived(
                  missingMap.get(n.bee + "|" + n.gifted) ?? 0,
                )}
                <span
                  class="inline-flex items-center gap-1 rounded-[9px] border py-0.5 pr-1.5 pl-[3px] text-[11px] font-bold whitespace-nowrap tabular-nums {miss >
                  0
                    ? 'border-hazard/40 bg-hazard/10 text-hazard-soft'
                    : 'border-line bg-panel-2 text-text'}"
                  title={comboNeedsLabel(n, i18n.lang) +
                    (miss > 0
                      ? t("catalog.missingCount", { count: miss })
                      : "")}
                >
                  <img
                    class="bee-tile size-5 rounded-[5px] object-contain p-px"
                    src={BEE_ICON[n.bee]}
                    alt=""
                  />
                  <span
                    >{n.count}× {beeName(n.bee, i18n.lang)}{n.gifted
                      ? " ★"
                      : ""}</span
                  >
                </span>
              {/each}
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              {#if hasCurrent}
                {#if !fits}
                  <span
                    class="text-hazard-soft text-[11.5px] leading-[1.3] font-bold"
                    >{t("catalog.doesNotFitShort", { size })}</span
                  >
                {:else if av.status === "ready"}
                  <span
                    class="text-[11.5px] leading-[1.3] font-bold text-green-800"
                    title={t("catalog.allBeesInHive")}
                  >
                    ✓ {t("label.buildableFromYours")}
                  </span>
                {:else if av.status === "upgradeable"}
                  <span
                    class="text-gold text-[11.5px] leading-[1.3] font-bold"
                    title={t("catalog.allSpeciesInHive")}
                  >
                    {t("catalog.upgradeSteps", {
                      count: formatCount(
                        i18n.lang,
                        av.upgradeSteps,
                        STEP_FORMS[i18n.lang],
                      ),
                    })}
                  </span>
                {:else}
                  <span
                    class="text-hazard-soft text-[11.5px] leading-[1.3] font-bold"
                    title={av.missing
                      .map((m) => comboNeedsLabel(m, i18n.lang))
                      .join(", ")}
                  >
                    {t("catalog.missing")}: {av.missing
                      .map((m) => comboNeedsLabel(m, i18n.lang))
                      .join(", ")}
                  </span>
                {/if}
              {:else}
                <span></span>
              {/if}
              <button
                type="button"
                class={btnTarget}
                disabled={!fits}
                onclick={() => handleApply(entry)}
                title={fits
                  ? t("catalog.stampTitle")
                  : t("catalog.doesNotFitLong", { size })}
              >
                + {t("action.toTarget")}
              </button>
            </div>
            {#if blockedStamp?.code === c.code}
              <div
                class="rounded-control border-hazard/40 bg-hazard/10 text-hazard-soft border px-2.5 py-2 text-[11.5px] leading-[1.4]"
                role="alert"
              >
                <span>{blockedStamp.message}</span>
                <button
                  type="button"
                  class={btnGhostSm + " mt-1.5"}
                  onclick={onGoPlanner}>{t("catalog.openSwapPlan")}</button
                >
              </div>
            {/if}
            {#if av.status !== "ready"}
              <details
                class="border-line border-t pt-2"
                ontoggle={(e) => togglePlan(c.code, e.currentTarget.open, c)}
              >
                <summary
                  class="text-faint hover:text-gold-soft cursor-pointer text-[11.5px] leading-[1.3] font-bold"
                >
                  {#if plan}
                    {#if av.status === "needs-bees"}
                      {plan.steps.filter((s) => s.action === "obtain").length >
                        0 &&
                      plan.steps.length >
                        plan.steps.filter((s) => s.action === "obtain").length
                        ? t("catalog.stepsNeedBeesAndUpgrades", {
                            count: plan.steps.length,
                          })
                        : t("catalog.stepsNeedBees", {
                            count: plan.steps.length,
                          })}
                    {:else}
                      {t("catalog.stepsFromYourBees", {
                        count: plan.steps.length,
                      })}
                    {/if}
                  {:else}
                    {t("catalog.stepsEllipsis")}
                  {/if}
                </summary>
                {#if plan}
                  <ol
                    class="mt-1.5 list-none pl-0 text-[11.5px] leading-[1.45]"
                  >
                    {#each plan.steps as step (step.order)}
                      <li class="border-line border-b py-1 last:border-b-0">
                        <b class="text-gold tabular-nums">{step.order}.</b>
                        {#if step.action === "obtain"}
                          {t("catalog.actionObtain")}
                          <span class="text-muted"
                            >({t("catalog.notInHive")})</span
                          >
                        {:else if step.action === "gift"}
                          {t("catalog.actionGift")}
                        {:else if step.action === "apply-mutation"}
                          {t("catalog.actionApplyMutation")}
                        {:else if step.action === "reroll-mutation"}
                          {t("catalog.actionRerollMutation")}
                        {/if}
                        · {t("catalog.slot")}
                        {step.slotIdx + 1}
                        · {beeName(step.bee, i18n.lang)}
                        {#if step.from && step.to && step.from !== step.to}
                          · {mutationName(step.from, i18n.lang)} → {mutationName(
                            step.to,
                            i18n.lang,
                          )}
                        {:else if step.to}
                          · {mutationName(step.to, i18n.lang)}
                        {/if}
                        {#if step.treat}
                          · <b>{treatLabel(step.treat)}</b>
                        {/if}
                        {#if step.action === "reroll-mutation"}
                          <span class="text-muted block pl-4">
                            {t("catalog.rerollHint")}
                          </span>
                        {/if}
                      </li>
                    {/each}
                  </ol>
                {/if}
              </details>
            {/if}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
