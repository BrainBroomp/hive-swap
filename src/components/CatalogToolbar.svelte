<script lang="ts">
  import { catalogChipCls as chipCls, catalogInputCls as inputCls } from "../lib/uiStyle";
  import { formatCount, PLURAL_FORMS } from "../lib/i18n/index";
  import { i18n, t } from "../lib/i18n.svelte";
  import type { CatalogSort, GiftedFilter, MutationFilter } from "../lib/comboCatalogModel";

  interface Props {
    query: string;
    sort: CatalogSort;
    sizeFilter: number;
    giftedFilter: GiftedFilter;
    mutationFilter: MutationFilter;
    onlyBuildable: boolean;
    hasCurrent: boolean;
    anyFilter: boolean;
    bannerReady: number;
    bannerUpgradeable: number;
    bannerShown: number;
    shownCount: number;
    totalCount: number;
    readyCount: number;
    upgradeableCount: number;
    size: number;
    onQueryChange: (value: string) => void;
    onSortChange: (value: CatalogSort) => void;
    onSizeFilter: (value: number) => void;
    onGiftedFilter: (value: GiftedFilter) => void;
    onMutationFilter: (value: MutationFilter) => void;
    onToggleOnlyBuildable: () => void;
    onResetFilters: () => void;
  }

  let {
    query,
    sort,
    sizeFilter,
    giftedFilter,
    mutationFilter,
    onlyBuildable,
    hasCurrent,
    anyFilter,
    bannerReady,
    bannerUpgradeable,
    bannerShown,
    shownCount,
    totalCount,
    readyCount,
    upgradeableCount,
    size,
    onQueryChange,
    onSortChange,
    onSizeFilter,
    onGiftedFilter,
    onMutationFilter,
    onToggleOnlyBuildable,
    onResetFilters,
  }: Props = $props();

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
</script>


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
          value={query}
          oninput={(e) => onQueryChange(e.currentTarget.value)}
          aria-label={t("catalog.searchCombos")}
        />
      </div>
      <select
        class={inputCls + " min-w-[190px] cursor-pointer max-md:w-full"}
        value={sort}
        onchange={(e) => onSortChange(e.currentTarget.value as CatalogSort)}
        aria-label={t("catalog.sortingAria")}
      >
        <option value="default">{t("catalog.sortByCode")}</option>
        <option value="size">{t("catalog.sortLargest")}</option>
        <option value="name">{t("catalog.sortByName")}</option>
        <option value="shape">{t("catalog.sortByShape")}</option>
        <option value="color">{t("catalog.sortByColor")}</option>
        <option value="stat">{t("catalog.sortByStat")}</option>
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
              onclick={() => onSizeFilter(s.value)}>{s.label}</button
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
            onclick={() => onGiftedFilter("all")}>{t("label.any")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={giftedFilter === "no"}
            aria-pressed={giftedFilter === "no"}
            onclick={() => onGiftedFilter("no")}>{t("catalog.noGifted")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={giftedFilter === "yes"}
            aria-pressed={giftedFilter === "yes"}
            onclick={() => onGiftedFilter("yes")}>★ {t("catalog.giftedRequired")}</button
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
            onclick={() => onMutationFilter("all")}>{t("label.any")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={mutationFilter === "no"}
            aria-pressed={mutationFilter === "no"}
            onclick={() => onMutationFilter("no")}>{t("catalog.noMutation")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={mutationFilter === "yes"}
            aria-pressed={mutationFilter === "yes"}
            onclick={() => onMutationFilter("yes")}>{t("catalog.withMutation")}</button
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
            onclick={onToggleOnlyBuildable}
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
            <button type="button" class={chipCls} onclick={onResetFilters}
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
          >{t("catalog.bannerReady", { ready: bannerReady })}</b
        >{t("catalog.bannerWithTreats")}<b class="text-gold-soft tabular-nums"
          >{t("catalog.bannerUpgradeable", {
            upgradeable: bannerUpgradeable,
          })}</b
        >{t("catalog.bannerTail", { shown: bannerShown })}
      </span>
      <button type="button" class={chipCls} onclick={onResetFilters}
        >{t("catalog.showAll204")}</button
      >
    </div>
  {/if}

  <div class="text-muted px-[3px] text-[13px]">
    {t("catalog.shownLead")}<b class="text-gold-soft tabular-nums"
      >{shownCount}</b
    >{t("catalog.shownOfTotal", { total: totalCount })}
    {#if !hasCurrent}
      <span> · {t("catalog.fillCurrentHint")}</span>
    {:else}
      <span>
        · {t("catalog.ready")}:
        <b class="text-gold-soft tabular-nums">{readyCount}</b>
        · {t("catalog.withTreats")}:
        <b class="text-gold-soft tabular-nums"
          >{upgradeableCount}</b
        >
        {t("catalog.forHiveSize", { size })}</span
      >
    {/if}
  </div>

