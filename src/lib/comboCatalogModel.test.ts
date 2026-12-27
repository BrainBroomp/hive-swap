import { beforeEach, describe, expect, it } from "bun:test";
import {
  BUILT_COMBOS,
  COMBO_COLORS,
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
  comboStatCategory,
  consumeCatalogCommand,
  defaultCatalogFilters,
  filterAndSortCombos,
  loadCatalogUiState,
  matchesQuery,
  queryTokens,
  resetCatalogUiState,
  saveCatalogFilters,
  saveCatalogScrollTop,
  shapeSignature,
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
    for (const sort of ["name", "shape", "color", "stat"] as const) {
      expect(anyFilterActive({ ...base, sort })).toBe(true);
    }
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
    expect(def.map((e) => e.combo.code)).toEqual(COMBOS.map((c) => c.code));
    const bySize = filterAndSortCombos(index, realAvailability, {
      ...base,
      sort: "size",
    });
    for (let i = 1; i < bySize.length; i++) {
      expect(bySize[i - 1].built.slotCount).toBeGreaterThanOrEqual(
        bySize[i].built.slotCount,
      );
      if (bySize[i - 1].built.slotCount === bySize[i].built.slotCount) {
        expect(bySize[i - 1].built.index).toBeLessThan(bySize[i].built.index);
      }
    }
    const byName = filterAndSortCombos(index, realAvailability, {
      ...base,
      sort: "name",
    });
    const names = byName.map((e) => e.combo.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("sorts by shape signature, grouping identical shapes adjacently", () => {
    const index = buildComboIndex("en");
    const byShape = filterAndSortCombos(index, realAvailability, {
      ...defaultCatalogFilters(),
      sort: "shape",
    });
    expect(byShape.length).toBe(COMBOS.length);
    const sigs = byShape.map((e) => shapeSignature(e.built.steps));
    expect(sigs).toEqual([...sigs].sort());
    const seen = new Set<string>();
    for (let i = 0; i < byShape.length; ) {
      let j = i + 1;
      while (j < byShape.length && sigs[j] === sigs[i]) j++;
      expect(seen.has(sigs[i])).toBe(false);
      seen.add(sigs[i]);
      for (let k = i + 1; k < j; k++) {
        expect(byShape[k - 1].built.slotCount).toBeGreaterThanOrEqual(
          byShape[k].built.slotCount,
        );
        if (byShape[k - 1].built.slotCount === byShape[k].built.slotCount) {
          expect(byShape[k - 1].combo.code < byShape[k].combo.code).toBe(true);
        }
      }
      i = j;
    }
    expect(seen.size).toBeGreaterThan(10);
    // Synthetic tie-break: same signature, slotCount desc then code asc.
    const sample = index[0];
    const synth = (code: string, slotCount: number) => ({
      ...sample,
      built: { ...sample.built, slotCount },
      combo: { ...sample.combo, code },
    });
    const synthetic = [synth("HC999", 3), synth("HC500", 5), synth("HC100", 5)];
    expect(
      filterAndSortCombos(synthetic, realAvailability, {
        ...defaultCatalogFilters(),
        sort: "shape",
      }).map((e) => e.combo.code),
    ).toEqual(["HC100", "HC500", "HC999"]);
  });

  it("sorts by color palette position, then code", () => {
    const index = buildComboIndex("en");
    const byColor = filterAndSortCombos(index, realAvailability, {
      ...defaultCatalogFilters(),
      sort: "color",
    });
    expect(byColor.length).toBe(COMBOS.length);
    const positions = byColor.map((e) => COMBO_COLORS.indexOf(e.built.color));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions[0]).toBe(0);
    expect(positions[positions.length - 1]).toBe(COMBO_COLORS.length - 1);
    for (let i = 1; i < byColor.length; i++) {
      if (positions[i] === positions[i - 1]) {
        expect(byColor[i - 1].combo.code < byColor[i].combo.code).toBe(true);
      }
    }
  });

  it("derives primary stat categories from mutations, effect keywords, or none", () => {
    const byCode = new Map(
      buildComboIndex("en").map((e) => [e.combo.code, e.combo]),
    );
    const pinned: Record<string, string | null> = {
      // Mutation group canonical EN name wins over effect text.
      HC311: "Energy",
      HC368: "Convert Rate",
      HC374: "Attack",
      HC416: "Gather Amount",
      HC426: "Critical Chance",
      HC452: "Movespeed",
      HC469: "Instant Conversion",
      HC445: "Ability Rate",
      // Effect lexicon (first keyword in effect order).
      HC301: "Attack Speed",
      HC302: "Lob Bounce",
      HC303: "Max Stacks",
      HC306: "Gather Amount",
      HC313: "Instant Conversion",
      HC318: "Honey",
      HC323: "Critical Power",
      HC328: "Duration",
      HC342: "Capacity",
      HC344: "Collector Speed",
      HC399: "Attack",
      HC404: "Loot Luck",
      HC497: "Ability Token Lifespan",
      // Pure mechanic combos with no stat keyword.
      HC304: null,
      HC307: null,
      HC321: null,
      HC489: null,
    };
    for (const [code, category] of Object.entries(pinned)) {
      expect(comboStatCategory(byCode.get(code)!)).toBe(category);
    }
  });

  it("sorts by stat category asc with none trailing, then code", () => {
    const index = buildComboIndex("en");
    const byStat = filterAndSortCombos(index, realAvailability, {
      ...defaultCatalogFilters(),
      sort: "stat",
    });
    expect(byStat.length).toBe(COMBOS.length);
    const cats = byStat.map((e) => comboStatCategory(e.combo));
    const named = cats.filter((c): c is string => c !== null);
    expect(named).toEqual([...named].sort());
    const firstNone = cats.indexOf(null);
    expect(firstNone).toBeGreaterThan(0);
    expect(cats.slice(firstNone).every((c) => c === null)).toBe(true);
    for (let i = 1; i < byStat.length; i++) {
      if (cats[i] === cats[i - 1]) {
        expect(byStat[i - 1].combo.code < byStat[i].combo.code).toBe(true);
      }
    }
    // Full coverage audit: every category's combo count (sum = 204).
    const counts: Record<string, number> = {};
    for (const c of cats) {
      const key = c ?? "none";
      counts[key] = (counts[key] ?? 0) + 1;
    }
    expect(counts).toEqual({
      "Ability Rate": 11,
      "Ability Token Lifespan": 1,
      Attack: 9,
      "Attack Speed": 2,
      Capacity: 16,
      "Collector Speed": 1,
      "Convert Rate": 13,
      "Critical Chance": 5,
      "Critical Power": 3,
      Duration: 2,
      Energy: 3,
      "Gather Amount": 53,
      Honey: 5,
      "Instant Conversion": 12,
      "Lob Bounce": 8,
      "Loot Luck": 1,
      "Max Stacks": 7,
      Movespeed: 5,
      none: 47,
    });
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
    for (const sort of ["shape", "color", "stat"] as const) {
      saveCatalogFilters({ ...defaultCatalogFilters(), sort });
      expect(loadCatalogUiState()?.sort).toBe(sort);
    }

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
