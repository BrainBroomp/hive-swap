<script lang="ts">
  import { untrack } from "svelte";
  import {
    BUILT_COMBOS,
    COMBOS,
    buildComboPlan,
    comboAvailability,
    comboFitsSize,
    comboNeeds,
    countBuildableCombos,
    countReachableCombos,
  } from "../lib/combos";
  import type { Combo } from "../lib/combos";
  import type { Cell } from "../lib/hive";
  import { BEE_BY_ID, MUTATION_BY_ID } from "../data/bees";
  import { BEE_ICON } from "../lib/beeAssets";
  import ComboShape from "./ComboShape.svelte";
  import {
    beeName,
    comboNeedsLabel,
    mutationName,
    plural,
    PLURAL_FORMS,
    searchHaystack,
  } from "../lib/i18n/index";
  import { i18n, t, tr } from "../lib/i18n.svelte";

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
    target: _target,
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
  const btnPrimary =
    btnBase + " border-gold bg-gold text-gold-ink hover:brightness-105";
  const btnGhost =
    btnBase + " border-line-2 bg-panel-2 text-text hover:border-gold/50";
  const btnGhostSm = btnGhost + " px-2.5 py-1.5 text-[12px] rounded-md";
  const btnPrimarySm = btnPrimary + " px-2.5 py-1.5 text-[12px] rounded-md";
  const inputCls =
    "rounded-control border border-line-2 bg-input px-3 py-2 text-[13px] text-text placeholder:text-placeholder outline-none focus:border-gold";
  const chipCls =
    "chip [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:py-2.5 data-[active=true]:border-gold-deep data-[active=true]:bg-gold/30 data-[active=true]:text-text";

  let query = $state("");
  let sizeFilter = $state(0);
  let giftedFilter = $state<"all" | "yes" | "no">("all");
  let mutationFilter = $state<"all" | "yes" | "no">("all");
  let onlyBuildable = $state(
    untrack(() => presetMode === "buildable" && hasCurrent),
  );
  let sort = $state<"default" | "size" | "name">("default");
  let highlight = $state<string | null>(null);

  const sizeFilters = $derived([
    { value: 0, label: t("catalog.anySize") },
    { value: 3, label: tr("3 пчелы", "3 bees") },
    { value: 4, label: tr("4 пчелы", "4 bees") },
    { value: 5, label: tr("5 пчёл", "5 bees") },
    { value: 6, label: tr("6 пчёл", "6 bees") },
  ]);

  function resetFilters() {
    query = "";
    sizeFilter = 0;
    giftedFilter = "all";
    mutationFilter = "all";
    onlyBuildable = false;
    sort = "default";
  }

  const anyFilter = $derived(
    !!query ||
      sizeFilter !== 0 ||
      giftedFilter !== "all" ||
      mutationFilter !== "all" ||
      onlyBuildable ||
      sort !== "default",
  );

  $effect(() => {
    const nonce = presetNonce;
    const mode = presetMode;
    if (!nonce) return;
    untrack(() => {
      query = "";
      sizeFilter = 0;
      giftedFilter = "all";
      mutationFilter = "all";
      sort = "default";
      onlyBuildable = mode === "buildable" && hasCurrent;
    });
  });

  $effect(() => {
    const code = focusCode;
    const nonce = focusNonce;
    if (!code || !nonce) return;
    untrack(() => {
      query = code;
      sizeFilter = 0;
      giftedFilter = "all";
      mutationFilter = "all";
      onlyBuildable = false;
      highlight = code;
    });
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

  function comboMatchesQuery(combo: Combo, q: string): boolean {
    if (!q) return true;
    const lang = i18n.lang;
    const mut = combo.mutation ? MUTATION_BY_ID[combo.mutation] : null;
    const hay = [
      combo.code,
      combo.name,
      combo.slug,
      ...combo.effect,
      ...combo.slots.map((s) => {
        const bee = BEE_BY_ID[s.bee];
        return [
          s.bee,
          bee?.ru ?? "",
          bee?.id ?? "",
          bee ? searchHaystack(bee, lang) : "",
        ].join(" ");
      }),
      mut ? mut.ru + " " + mut.en : "",
    ]
      .join(" ")
      .toLowerCase();
    return q
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .every((part) => hay.includes(part));
  }

  const availability = $derived.by(() => {
    const map = new Map<string, ReturnType<typeof comboAvailability>>();
    for (const c of COMBOS)
      map.set(c.code, comboAvailability(c, current, size));
    return map;
  });

  const readyCount = $derived(countBuildableCombos(current, size));
  const reachableCount = $derived(countReachableCombos(current, size));
  const upgradeableCount = $derived(reachableCount - readyCount);

  const filtered = $derived.by(() => {
    const list = BUILT_COMBOS.filter((b) => {
      const c = b.combo;
      if (!comboMatchesQuery(c, query)) return false;
      if (sizeFilter && c.slots.length !== sizeFilter) return false;
      const needGifted = c.slots.some((s) => s.gifted);
      if (giftedFilter === "yes" && !needGifted) return false;
      if (giftedFilter === "no" && needGifted) return false;
      if (mutationFilter === "yes" && !c.mutation) return false;
      if (mutationFilter === "no" && c.mutation) return false;
      if (onlyBuildable) {
        if (!comboFitsSize(c, size)) return false;
        const st = availability.get(c.code)?.status;
        if (st !== "ready" && st !== "upgradeable") return false;
      }
      return true;
    });
    if (sort === "size")
      list.sort((a, b) => b.slotCount - a.slotCount || a.index - b.index);
    else if (sort === "name")
      list.sort((a, b) => a.combo.name.localeCompare(b.combo.name));
    return list;
  });
</script>

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-start justify-between gap-4">
    <div class="min-w-0 flex-1">
      <div class="eyebrow">
        {tr(
          "Справочник · обновление 25.12.2026",
          "Catalog · December 25, 2026 update",
        )}
      </div>
      <h2 class="text-[26px] leading-tight font-semibold text-text">
        Hive Combo · {t("catalog.shapes204")}
      </h2>
      <p class="text-muted mt-2 max-w-[800px] text-sm leading-[1.55]">
        {#if i18n.lang === "ru"}
          Сложите пчёл в нужную фигуру в любом месте хайва — комбо включится.
          Форму <b class="text-gold-soft">нельзя поворачивать или отражать</b>,
          только сдвигать. Пчёлка может участвовать только в одном активном
          комбо. «+ В цель» собирает фигуру в целевом хайве.
        {:else}
          Arrange bees into a shape anywhere in the hive and the combo
          activates. Shapes <b class="text-gold-soft"
            >cannot be rotated or mirrored</b
          >, only moved. A bee can take part in one active combo at a time. “+
          To target” stamps a shape into the target hive.
        {/if}
      </p>
    </div>
    <div class="flex flex-wrap items-stretch gap-2">
      <div
        class="flex min-w-[86px] flex-col items-center justify-center rounded-[8px] border-2 border-line bg-panel-2 px-[13px] py-2 shadow-[2px_3px_0_rgba(0,0,0,0.35)]"
      >
        <b
          class="font-mono text-[20px] font-semibold tabular-nums text-gold"
          >204</b
        >
        <span class="max-w-32 text-center text-[11px] leading-[1.25] text-muted"
          >{tr("комбо", "combos")}</span
        >
      </div>
      <div
        class="flex min-w-[86px] rotate-1 flex-col items-center justify-center rounded-[8px] border-2 border-gold-deep/70 bg-panel-2 px-[13px] py-2 shadow-[2px_3px_0_rgba(0,0,0,0.35)]"
        title={tr(
          `Готово из ваших пчёл: ${readyCount}; ещё ${upgradeableCount} с угощениями (подарок/мутация на существующих пчёлах)`,
          `Ready from your bees: ${readyCount}; +${upgradeableCount} with treats (gift/mutation on existing bees)`,
        )}
      >
        <b
          class="font-mono text-[20px] font-semibold tabular-nums text-gold"
          >{readyCount}</b
        >
        <span class="max-w-32 text-center text-[11px] leading-[1.25] text-muted"
          >{t("catalog.buildableFromYourBees")}</span
        >
        <span class="text-center text-[10px] leading-[1.2] text-muted"
          >{tr(
            "+" + upgradeableCount + " с угощениями",
            "+" + upgradeableCount + " with treats",
          )}</span
        >
      </div>
      <div
        class="flex min-w-[86px] flex-col items-center justify-center rounded-[8px] border-2 border-line bg-panel-2 px-[13px] py-2 shadow-[2px_3px_0_rgba(0,0,0,0.35)]"
      >
        <b
          class="font-mono text-[20px] font-semibold tabular-nums text-gold"
          >{activeTargetCodes.size}</b
        >
        <span class="max-w-32 text-center text-[11px] leading-[1.25] text-muted"
          >{tr("активны в цели", "active in target")}</span
        >
      </div>
      <button type="button" class={btnGhostSm} onclick={onGoPlanner}>
        {tr("← К плану свапов", "← Back to swap plan")}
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
          placeholder={tr(
            "Поиск: название, код (HC306), эффект, пчёлка (Vector / Вектор)…",
            "Search: name, code (HC306), effect, bee (Vector / Вектор)…",
          )}
          bind:value={query}
          aria-label={t("catalog.searchCombos")}
        />
      </div>
      <select
        class={inputCls + " min-w-[190px] cursor-pointer max-md:w-full"}
        bind:value={sort}
        aria-label={tr("Сортировка", "Sorting")}
      >
        <option value="default"
          >{tr("Сортировка: по коду", "Sort: by code")}</option
        >
        <option value="size">{tr("Сначала большие", "Largest first")}</option>
        <option value="name">{tr("По названию (A→Z)", "By name (A→Z)")}</option>
      </select>
    </div>

    <div class="flex flex-wrap items-start gap-x-[22px] gap-y-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <span
          class=" text-[20px] leading-none font-semibold whitespace-nowrap text-muted max-md:text-[13px]"
          >{t("catalog.size")}</span
        >
        <div class="flex flex-wrap gap-[5px]">
          {#each sizeFilters as s (s.value)}
            <button
              type="button"
              class={chipCls}
              data-active={sizeFilter === s.value}
              onclick={() => (sizeFilter = s.value)}>{s.label}</button
            >
          {/each}
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          class=" text-[20px] leading-none font-semibold whitespace-nowrap text-muted max-md:text-[13px]"
          >{t("catalog.gifted")}</span
        >
        <div class="flex flex-wrap gap-[5px]">
          <button
            type="button"
            class={chipCls}
            data-active={giftedFilter === "all"}
            onclick={() => (giftedFilter = "all")}>{t("label.any")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={giftedFilter === "no"}
            onclick={() => (giftedFilter = "no")}
            >{tr("Без подарочных", "No gifted")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={giftedFilter === "yes"}
            onclick={() => (giftedFilter = "yes")}
            >★ {t("catalog.giftedRequired")}</button
          >
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          class=" text-[20px] leading-none font-semibold whitespace-nowrap text-muted max-md:text-[13px]"
          >{t("label.mutation")}</span
        >
        <div class="flex flex-wrap gap-[5px]">
          <button
            type="button"
            class={chipCls}
            data-active={mutationFilter === "all"}
            onclick={() => (mutationFilter = "all")}>{t("label.any")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={mutationFilter === "no"}
            onclick={() => (mutationFilter = "no")}
            >{t("catalog.noMutation")}</button
          >
          <button
            type="button"
            class={chipCls}
            data-active={mutationFilter === "yes"}
            onclick={() => (mutationFilter = "yes")}
            >{t("catalog.withMutation")}</button
          >
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span
          class=" text-[20px] leading-none font-semibold whitespace-nowrap text-muted max-md:text-[13px]"
          >{tr("Наличие", "Availability")}</span
        >
        <div class="flex flex-wrap gap-[5px]">
          <button
            type="button"
            class={chipCls}
            data-active={onlyBuildable}
            disabled={!hasCurrent}
            onclick={() => (onlyBuildable = !onlyBuildable)}
            title={hasCurrent
              ? tr(
                  "Показать готовые комбо и комбо, которые требуют только подарочность/мутацию на уже имеющихся пчёлах (новых пчёл не нужно)",
                  "Show ready combos and combos needing only gifted status/mutations on existing bees (no new bees needed)",
                )
              : tr(
                  "Сначала заполните текущий хайв",
                  "Fill the current hive first",
                )}
          >
            {onlyBuildable ? "✓ " : ""}{tr(
              "Из моих пчёл (+ угощения)",
              "From my bees (+ treats)",
            )}
          </button>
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
        {#if i18n.lang === "ru"}
          Показаны готовые комбо и комбо с угощениями <b class="text-gold-soft"
            >из пчёл текущего хайва</b
          >
          — подарочность и мутации применяются к уже имеющимся пчёлам, новых пчёл добавлять не нужно.
          Готово <b class="text-gold-soft tabular-nums">{readyCount}</b>,
          с угощениями <b class="text-gold-soft tabular-nums">{upgradeableCount}</b>
          из {COMBOS.length}.
        {:else}
          Showing ready combos and combos reachable with treats <b class="text-gold-soft"
            >from your current hive’s bees</b
          >
          — gifted status and mutations are applied to your existing bees, no new bees needed.
          Ready <b class="text-gold-soft tabular-nums">{readyCount}</b>,
          with treats <b class="text-gold-soft tabular-nums">{upgradeableCount}</b>
          of {COMBOS.length} available.
        {/if}
      </span>
      <button type="button" class={chipCls} onclick={resetFilters}
        >{t("catalog.showAll204")}</button
      >
    </div>
  {/if}

  <div class="text-muted px-[3px] text-[13px]">
    {#if i18n.lang === "ru"}
      Показано <b class="text-gold-soft tabular-nums">{filtered.length}</b> из {COMBOS.length}
    {:else}
      Showing <b class="text-gold-soft tabular-nums">{filtered.length}</b> of {COMBOS.length}
    {/if}
    {#if !hasCurrent}
      <span>
        · {tr(
          "заполните текущий хайв, чтобы видеть, какие комбо вам доступны",
          "fill the current hive to see which combos you can build",
        )}</span
      >
    {:else}
      <span>
        · {tr("готово", "ready")}:
        <b class="text-gold-soft tabular-nums">{readyCount}</b>
        · {tr("с угощениями", "with treats")}:
        <b class="text-gold-soft tabular-nums">{upgradeableCount}</b>
        {tr(
          "(для хайва на " + size + " слотов)",
          "(for a " + size + "-slot hive)",
        )}</span
      >
    {/if}
  </div>

  {#if filtered.length === 0}
    <div
      class="flex flex-col items-center gap-2 rounded-lg border-2 border-dashed border-line bg-panel-2 px-5 py-[30px] text-center text-text shadow-[3px_5px_0_rgba(0,0,0,0.3)]"
    >
      <svg
        class="size-8 text-muted"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
      </svg>
      <h3 class="text-[15px] font-semibold text-text">
        {t("catalog.nothingFound")}
      </h3>
      <p class="text-[13px] text-muted">
        {tr(
          "Попробуйте изменить запрос или сбросить фильтры.",
          "Try changing the query or resetting the filters.",
        )}
      </p>
      <button type="button" class={btnGhost} onclick={resetFilters}
        >{t("action.resetFilters")}</button
      >
    </div>
  {:else}
    <div
      class="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(440px,1fr))]"
    >
      {#each filtered as b (b.combo.code)}
        {const c = $derived(b.combo)}
        {const av = $derived(availability.get(c.code)!)}
        {const needs = $derived(comboNeeds(c))}
        {const fits = $derived(comboFitsSize(c, size))}
        {const mut = $derived(c.mutation ? MUTATION_BY_ID[c.mutation] : null)}
        {const inTarget = $derived(activeTargetCodes.has(c.code))}
        {const inCurrent = $derived(activeCurrentCodes.has(c.code))}
        {const needGifted = $derived(c.slots.some((s) => s.gifted))}
        {const missingMap = $derived(
          new Map(av.missing.map((m) => [m.bee + "|" + m.gifted, m.count])),
        )}
        {const plan = $derived(
          av.status === "ready" ? null : buildComboPlan(c, current, size),
        )}
        {const obtainCount = $derived(
          plan ? plan.steps.filter((s) => s.action === "obtain").length : 0,
        )}
        <article
          id="combo-card-{c.code}"
          class="panel-card relative flex min-w-0 scroll-mt-[90px] flex-col gap-2.5 p-3 [content-visibility:auto] [contain-intrinsic-size:auto_250px] data-[highlight=true]:outline-3 data-[highlight=true]:outline-gold data-[target=true]:outline-2 data-[target=true]:outline-green-700"
          data-highlight={highlight === c.code}
          data-target={inTarget}
        >
          
          <div class="flex flex-col gap-3 md:flex-row md:items-start">
            <div
              class="flex min-h-[92px] w-full flex-[0_0_126px] items-center justify-center rounded-control border-2 border-line bg-input p-1 shadow-[inset_0_0_0_2px_rgba(255,253,244,0.15)] md:w-auto"
              style="--cc: {b.color}"
            >
              <ComboShape
                combo={c}
                maxW={118}
                maxH={88}
                frame={b.color === "#ffffff" ? "var(--color-frame-a)" : b.color}
              />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="rounded-[7px] border border-gold-deep/60 bg-gold/25 px-[7px] py-0.5 text-[11px] font-extrabold tabular-nums text-gold"
                  >{c.code}</span
                >
                <h3 class=" text-[22px] leading-[1.05] font-semibold text-text">{c.name}</h3>
              </div>
              <div class="mt-1.5 flex flex-wrap gap-[5px]">
                <span class="chip !cursor-default tabular-nums"
                  >{plural(
                    i18n.lang,
                    c.slots.length,
                    PLURAL_FORMS.bees[i18n.lang],
                  )}</span
                >
                {#if needGifted}
                  <span
                    class="chip border-gold-deep/60 bg-gold/25 !cursor-default"
                    >★ {t("label.giftedRequired")}</span
                  >
                {/if}
                {#if mut}
                  <span
                    class="chip border-violet-700/40 bg-violet-100 !cursor-default !text-violet-900"
                    title={tr(
                      "Требуется мутация группы «" +
                        mut.ru +
                        "» у всех пчёл фигуры",
                      "Every bee of the shape needs the “" +
                        mut.en +
                        "” mutation group",
                    )}
                  >
                    {t("label.mutation")}: {mutationName(mut.id, i18n.lang)}
                  </span>
                {/if}
                {#if inCurrent}
                  <span
                    class="chip border-gold/50 bg-sky-100 !cursor-default !text-sky-900"
                    >{t("label.activeNow")}</span
                  >
                {/if}
                {#if inTarget}
                  <span
                    class="chip border-green-700/40 bg-green-100 !cursor-default !text-green-900"
                    >✓ {t("label.inTarget")}</span
                  >
                {/if}
              </div>
              <ul
                class="mt-2 list-disc pl-4 text-[12.5px] leading-[1.45] text-muted marker:text-gold-deep"
                lang="en"
              >
                {#each c.effect as e}
                  <li>{e}</li>
                {/each}
              </ul>
            </div>
          </div>

          <div class="flex flex-col gap-2 border-t border-line pt-2">
            <div class="flex flex-wrap gap-[5px]">
              {#each needs as n (n.bee + "|" + n.gifted)}
                {const miss = $derived(
                  missingMap.get(n.bee + "|" + n.gifted) ?? 0,
                )}
                <span
                  class="inline-flex items-center gap-1 rounded-[9px] border py-0.5 pr-1.5 pl-[3px] text-[11px] font-bold whitespace-nowrap tabular-nums {miss >
                  0
                    ? 'border-amber-700/50 bg-amber-100 text-amber-900'
                    : 'border-line bg-panel-2 text-text'}"
                  title={comboNeedsLabel(n, i18n.lang) +
                    (miss > 0
                      ? tr(" · не хватает " + miss, " · missing " + miss)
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
                      : ""}{n.mutation
                      ? " · " + mutationName(n.mutation, i18n.lang)
                      : ""}</span
                  >
                </span>
              {/each}
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              {#if hasCurrent}
                {#if av.status === "ready"}
                  <span
                    class="text-[11.5px] leading-[1.3] font-bold text-green-800"
                    title={tr(
                      "Все нужные пчёлы есть в текущем хайве",
                      "All required bees are in the current hive",
                    )}
                  >
                    ✓ {t("label.buildableFromYours")}
                  </span>
                {:else if av.status === "upgradeable"}
                  <span
                    class="text-[11.5px] leading-[1.3] font-bold text-gold"
                    title={tr(
                      "Все нужные виды пчёл есть — осталось одарить или применить мутацию",
                      "All required bee species are present — gift or apply mutations to finish",
                    )}
                  >
                    {av.upgradeSteps === 1
                      ? tr("1 шаг из ваших пчёл", "1 step from your bees")
                      : tr(
                          av.upgradeSteps + " шагов из ваших пчёл",
                          av.upgradeSteps + " steps from your bees",
                        )}
                  </span>
                {:else}
                  <span
                    class="text-[11.5px] leading-[1.3] font-bold text-amber-900"
                    title={av.missing
                      .map((m) => comboNeedsLabel(m, i18n.lang))
                      .join(", ")}
                  >
                    {tr("не хватает", "missing")}: {av.missing
                      .map((m) => comboNeedsLabel(m, i18n.lang))
                      .join(", ")}
                  </span>
                {/if}
              {:else}
                <span></span>
              {/if}
              <button
                type="button"
                class={btnPrimarySm}
                disabled={!fits}
                onclick={() => onApply(c.code)}
                title={fits
                  ? tr(
                      "Собрать фигуру в целевом хайве (размещение подберётся автоматически)",
                      "Stamp the shape into the target hive (a placement is picked automatically)",
                    )
                  : tr(
                      "Фигура не помещается в хайв на " + size + " слотов",
                      "The shape does not fit a " + size + "-slot hive",
                    )}
              >
                + {t("action.toTarget")}
              </button>
            </div>
            {#if plan && plan.steps.length > 0}
              <details class="border-t border-line pt-2">
                <summary
                  class="cursor-pointer text-[11.5px] leading-[1.3] font-bold text-gold"
                >
                  {#if av.status === "needs-bees"}
                    {obtainCount > 0 && plan.steps.length > obtainCount
                      ? tr(
                          "Шаги (" +
                            plan.steps.length +
                            "): нужны новые пчёлы и улучшения",
                          "Steps (" +
                            plan.steps.length +
                            "): needs new bees and upgrades",
                        )
                      : tr(
                          "Шаги (" + plan.steps.length + "): нужны новые пчёлы",
                          "Steps (" + plan.steps.length + "): needs new bees",
                        )}
                  {:else}
                    {tr(
                      "Шаги (" + plan.steps.length + "): из ваших пчёл",
                      "Steps (" + plan.steps.length + "): from your bees",
                    )}
                  {/if}
                </summary>
                <ol class="mt-1.5 list-none pl-0 text-[11.5px] leading-[1.45]">
                  {#each plan.steps as step (step.order)}
                    <li class="border-b border-line py-1 last:border-b-0">
                      <b class="tabular-nums text-gold">{step.order}.</b>
                      {#if step.action === "obtain"}
                        {tr("Достать", "Obtain")}
                        <span class="text-muted"
                          >({tr("нет в хайве", "not in hive")})</span
                        >
                      {:else if step.action === "gift"}
                        {tr("Одарить ★", "Gift ★")}
                      {:else if step.action === "apply-mutation"}
                        {tr("Применить мутацию", "Apply mutation")}
                      {:else if step.action === "reroll-mutation"}
                        {tr("Перекачать мутацию", "Reroll mutation")}
                      {:else}
                        {tr("Переставить", "Move")}
                      {/if}
                      · {tr("слот", "slot")} {step.slotIdx + 1}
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
                        · <b>{step.treat}</b>
                      {/if}
                      {#if step.action === "reroll-mutation"}
                        <span class="block pl-4 text-muted">
                          {tr(
                            "Другая группа: Bitterberries перекачивает мутацию; Neonberry даёт 1% шанс сменить группу",
                            "Different group: Bitterberries rerolls it; Neonberry has a 1% chance to change the group",
                          )}
                        </span>
                      {/if}
                    </li>
                  {/each}
                </ol>
              </details>
            {/if}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
