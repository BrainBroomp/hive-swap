import { beforeEach, describe, expect, it } from "bun:test";
import {
  BUILT_COMBOS,
  COMBOS,
  comboNeeds,
  summarizeAvailability,
  type AvailabilitySummary,
  type ComboAvailability,
} from "./combos";
import { buildDemo } from "./demo";
import {
  anyFilterActive,
  buildComboIndex,
  consumeCatalogCommand,
  defaultCatalogFilters,
  filterAndSortCombos,
  loadCatalogUiState,
  matchesQuery,
  queryTokens,
  resetCatalogUiState,
  saveCatalogFilters,
  saveCatalogScrollTop,
  summarizeBanner,
  type CatalogFilters,
} from "./comboCatalogModel";

const demo = buildDemo();
const realAvailability: AvailabilitySummary = {
  byCode: new Map(),
  fitsByCode: new Map(),
  readyCount: 0,
  reachableCount: 0,
  upgradeableCount: 0,
};
for (const b of BUILT_COMBOS) {
  realAvailability.fitsByCode.set(b.combo.code, true);
}

function av(status: ComboAvailability["status"]): ComboAvailability {
  return {
    buildable: status === "ready",
    status,
    missing: [],
    haveSlots: 3,
    upgradeSteps: status === "upgradeable" ? 2 : 0,
    totalSlots: 3,
    assignment: [null, null, null],
  };
}

function syntheticAvailability(
  statuses: Record<string, ComboAvailability["status"]>,
  unfitCodes: readonly string[] = [],
): AvailabilitySummary {
  const byCode = new Map<string, ComboAvailability>();
  const fitsByCode = new Map<string, boolean>();
  let readyCount = 0;
  let reachableCount = 0;
  for (const b of BUILT_COMBOS) {
    const fits = !unfitCodes.includes(b.combo.code);
    fitsByCode.set(b.combo.code, fits);
    const status = statuses[b.combo.code] ?? "needs-bees";
    byCode.set(b.combo.code, av(status));
    if (fits) {
      if (status === "ready") readyCount++;
      if (status !== "needs-bees") reachableCount++;
    }
  }
  return {
    byCode,
    fitsByCode,
    readyCount,
    reachableCount,
    upgradeableCount: reachableCount - readyCount,
  };
}

describe("comboCatalogModel", () => {
  beforeEach(() => resetCatalogUiState());

  it("builds a static index once per locale with precomputed needs and haystacks", () => {
    const en = buildComboIndex("en");
    const ru = buildComboIndex("ru");
    expect(en).toBe(buildComboIndex("en"));
    expect(ru).toBe(buildComboIndex("ru"));
    expect(en.length).toBe(COMBOS.length);
    expect(en.length).toBe(204);
    const first = en[0];
    expect(first.combo).toBe(BUILT_COMBOS[0].combo);
    expect(first.needs).toEqual(comboNeeds(first.combo));
    expect(first.needGifted).toBe(first.combo.slots.some((s) => s.gifted));
    expect(first.haystack).toBe(first.haystack.toLowerCase());
    expect(first.haystack).toContain(first.combo.code.toLowerCase());
    expect(en.some((e) => e.mutation !== null)).toBe(true);
    expect(en.some((e) => e.needGifted)).toBe(true);
    // Russian bee names appear in the RU haystack, not the EN one.
    const ruHaystacks = new Set(ru.map((e) => e.haystack));
    const enHaystacks = new Set(en.map((e) => e.haystack));
    expect(ruHaystacks.size).toBe(ru.length);
    expect(enHaystacks.size).toBe(en.length);
    expect([...ruHaystacks].some((h) => /[а-яё]/.test(h))).toBe(true);
  });

  it("tokenizes queries once and matches all tokens against the static haystack", () => {
    const index = buildComboIndex("en");
    expect(queryTokens("  HC  306 ")).toEqual(["hc", "306"]);
    expect(queryTokens("   ")).toEqual([]);
    const entry = index[0];
    expect(matchesQuery(entry, [])).toBe(true);
    expect(matchesQuery(entry, [entry.combo.code.toLowerCase()])).toBe(true);
    expect(
      matchesQuery(entry, [entry.combo.code.toLowerCase(), "zzzz-no-match"]),
    ).toBe(false);
  });

  it("reports whether any filter is active", () => {
    const base = defaultCatalogFilters();
    expect(anyFilterActive(base)).toBe(false);
    expect(anyFilterActive({ ...base, query: "x" })).toBe(true);
    expect(anyFilterActive({ ...base, sizeFilter: 5 })).toBe(true);
    expect(anyFilterActive({ ...base, giftedFilter: "yes" })).toBe(true);
    expect(anyFilterActive({ ...base, mutationFilter: "no" })).toBe(true);
    expect(anyFilterActive({ ...base, onlyBuildable: true })).toBe(true);
    expect(anyFilterActive({ ...base, sort: "name" })).toBe(true);
  });

  it("defaults onlyBuildable from preset mode and current-hive presence", () => {
    expect(defaultCatalogFilters()).toEqual({
      query: "",
      sizeFilter: 0,
      giftedFilter: "all",
      mutationFilter: "all",
      onlyBuildable: false,
      sort: "default",
    });
    expect(defaultCatalogFilters("buildable", false).onlyBuildable).toBe(false);
    expect(defaultCatalogFilters("buildable", true).onlyBuildable).toBe(true);
  });

  it("filters by query, size, gifted, mutation and onlyBuildable", () => {
    const index = buildComboIndex("en");
    const base = defaultCatalogFilters();
    expect(filterAndSortCombos(index, realAvailability, base).length).toBe(204);

    const code = COMBOS[3].code;
    expect(
      filterAndSortCombos(index, realAvailability, {
        ...base,
        query: code,
      }).map((e) => e.combo.code),
    ).toEqual([code]);

    const size5 = filterAndSortCombos(index, realAvailability, {
      ...base,
      sizeFilter: 5,
    });
    expect(size5.length).toBeGreaterThan(0);
    expect(size5.every((e) => e.combo.slots.length === 5)).toBe(true);

    const giftedYes = filterAndSortCombos(index, realAvailability, {
      ...base,
      giftedFilter: "yes",
    });
    expect(giftedYes.every((e) => e.needGifted)).toBe(true);
    const giftedNo = filterAndSortCombos(index, realAvailability, {
      ...base,
      giftedFilter: "no",
    });
    expect(giftedNo.every((e) => !e.needGifted)).toBe(true);
    expect(giftedYes.length + giftedNo.length).toBe(204);

    const mutYes = filterAndSortCombos(index, realAvailability, {
      ...base,
      mutationFilter: "yes",
    });
    expect(mutYes.every((e) => !!e.combo.mutation)).toBe(true);
    const mutNo = filterAndSortCombos(index, realAvailability, {
      ...base,
      mutationFilter: "no",
    });
    expect(mutNo.every((e) => !e.combo.mutation)).toBe(true);
    expect(mutYes.length + mutNo.length).toBe(204);

    const target = COMBOS[0].code;
    const other = COMBOS[1].code;
    const avail = syntheticAvailability(
      { [target]: "ready", [other]: "upgradeable" },
      [COMBOS[2].code],
    );
    const buildable = filterAndSortCombos(index, avail, {
      ...base,
      onlyBuildable: true,
    });
    expect(buildable.map((e) => e.combo.code)).toEqual([target, other]);
    // A combo that fits but needs new bees is excluded; an unfit ready combo is excluded too.
    const unfitReady = syntheticAvailability({ [COMBOS[2].code]: "ready" }, [
      COMBOS[2].code,
    ]);
    expect(
      filterAndSortCombos(index, unfitReady, { ...base, onlyBuildable: true }),
    ).toEqual([]);
  });

  it("sorts by default code order, size descending, and name", () => {
    const index = buildComboIndex("en");
    const base = defaultCatalogFilters();
    const def = filterAndSortCombos(index, realAvailability, base);
    expect(def.map((e) => e.built.index)).toEqual([...def.keys()]);
    const bySize = filterAndSortCombos(index, realAvailability, {
      ...base,
      sort: "size",
    });
    for (let i = 1; i < bySize.length; i++) {
      expect(bySize[i - 1].built.slotCount).toBeGreaterThanOrEqual(
        bySize[i].built.slotCount,
      );
    }
    const byName = filterAndSortCombos(index, realAvailability, {
      ...base,
      sort: "name",
    });
    const names = byName.map((e) => e.combo.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("computes banner counts from the filtered subset, not the whole catalog", () => {
    const index = buildComboIndex("en");
    const readyCode = COMBOS[0].code;
    const upCode = COMBOS[1].code;
    const needsCode = COMBOS[2].code;
    const unfitCode = COMBOS[3].code;
    const avail = syntheticAvailability(
      {
        [readyCode]: "ready",
        [upCode]: "upgradeable",
        [needsCode]: "needs-bees",
        [unfitCode]: "ready",
      },
      [unfitCode],
    );
    const base: CatalogFilters = {
      ...defaultCatalogFilters(),
      onlyBuildable: true,
    };
    const filtered = filterAndSortCombos(index, avail, base);
    expect(filtered.map((e) => e.combo.code)).toEqual([readyCode, upCode]);
    expect(summarizeBanner(filtered, avail)).toEqual({
      ready: 1,
      upgradeable: 1,
      shown: 2,
      total: 204,
    });
    // Narrowing with a query narrows the banner counts too (qa14 F3 regression).
    const narrowed = filterAndSortCombos(index, avail, {
      ...base,
      query: readyCode,
    });
    expect(summarizeBanner(narrowed, avail)).toEqual({
      ready: 1,
      upgradeable: 0,
      shown: 1,
      total: 204,
    });
    // Unfit combos are never counted even if passed directly.
    const unfitOnly = index.filter((e) => e.combo.code === unfitCode);
    expect(summarizeBanner(unfitOnly, avail).ready).toBe(0);
  });

  it("persists filter and scroll state across remounts and applies commands once", () => {
    expect(loadCatalogUiState()).toBeNull();
    const filters: CatalogFilters = {
      ...defaultCatalogFilters(),
      query: "vector",
      sizeFilter: 5,
      sort: "size",
    };
    saveCatalogFilters(filters);
    saveCatalogScrollTop(1234);
    saveCatalogScrollTop(-5);
    const loaded = loadCatalogUiState();
    expect(loaded).toEqual({ ...filters, scrollTop: 0 });
    saveCatalogScrollTop(640);
    expect(loadCatalogUiState()?.scrollTop).toBe(640);
    // Mutating the returned copy must not change persisted state.
    loaded!.query = "other";
    expect(loadCatalogUiState()?.query).toBe("vector");

    expect(consumeCatalogCommand(0, 0)).toBeNull();
    expect(consumeCatalogCommand(1, 0)).toBe("preset");
    expect(consumeCatalogCommand(1, 0)).toBeNull();
    // openCombo bumps both nonces: focus wins over preset.
    expect(consumeCatalogCommand(2, 7)).toBe("focus");
    expect(consumeCatalogCommand(2, 7)).toBeNull();
    // openCatalog clears focusNonce to 0 while bumping presetNonce.
    expect(consumeCatalogCommand(3, 0)).toBe("preset");
    expect(consumeCatalogCommand(3, 0)).toBeNull();
    // Nonces reset to 0 (no command) must not apply anything.
    expect(consumeCatalogCommand(0, 0)).toBeNull();

    resetCatalogUiState();
    expect(loadCatalogUiState()).toBeNull();
  });

  it("agrees with the core single-pass summary on the demo hive", () => {
    const summary = summarizeAvailability(demo.current, 50);
    const index = buildComboIndex("en");
    const filtered = filterAndSortCombos(index, summary, {
      ...defaultCatalogFilters(),
      onlyBuildable: true,
    });
    const banner = summarizeBanner(filtered, summary);
    expect(banner.ready).toBe(summary.readyCount);
    expect(banner.upgradeable).toBe(summary.upgradeableCount);
    expect(banner.shown).toBe(summary.reachableCount);
    expect(banner.total).toBe(COMBOS.length);
  });
});
