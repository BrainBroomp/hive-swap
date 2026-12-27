import {
  BUILT_COMBOS,
  COMBO_COLORS,
  comboNeeds,
  type AvailabilitySummary,
  type BuiltCombo,
  type Combo,
  type ComboNeed,
} from "./combos";
import { lookupBee, lookupMutation, type MutationGroup } from "../data/bees";
import { searchHaystack, type Lang } from "./i18n/index";

export type GiftedFilter = "all" | "yes" | "no";
export type MutationFilter = "all" | "yes" | "no";
export type CatalogSort =
  | "default"
  | "size"
  | "name"
  | "shape"
  | "color"
  | "stat";

export interface CatalogFilters {
  query: string;
  sizeFilter: number;
  giftedFilter: GiftedFilter;
  mutationFilter: MutationFilter;
  onlyBuildable: boolean;
  sort: CatalogSort;
}

export interface IndexedCombo {
  built: BuiltCombo;
  combo: Combo;
  needs: ComboNeed[];
  needGifted: boolean;
  mutation: MutationGroup | null;
  /** Lowercased search haystack, built once per combo and locale. */
  haystack: string;
}

export interface BannerCounts {
  ready: number;
  upgradeable: number;
  /** Number of combos actually displayed. */
  shown: number;
  total: number;
}

export interface CatalogUiState extends CatalogFilters {
  scrollTop: number;
}

const indexByLang = new Map<Lang, readonly IndexedCombo[]>();

/**
 * Static per-combo index: needs, gifted flag, mutation and one search haystack
 * per locale. Built lazily once per language instead of on every keystroke.
 */
export function buildComboIndex(lang: Lang): readonly IndexedCombo[] {
  const cached = indexByLang.get(lang);
  if (cached) return cached;
  const index: IndexedCombo[] = BUILT_COMBOS.map((built) => {
    const { combo } = built;
    const mut = combo.mutation
      ? (lookupMutation(combo.mutation) ?? null)
      : null;
    const haystack = [
      combo.code,
      combo.name,
      combo.slug,
      ...combo.effect,
      ...combo.slots.map((s) => {
        const bee = lookupBee(s.bee);
        return bee ? searchHaystack(bee, lang) : s.bee;
      }),
      mut ? mut.ru + " " + mut.en : "",
    ]
      .join(" ")
      .toLowerCase();
    return {
      built,
      combo,
      needs: comboNeeds(combo),
      needGifted: combo.slots.some((s) => s.gifted),
      mutation: mut,
      haystack,
    };
  });
  indexByLang.set(lang, index);
  return index;
}

/** Tokenize the query once; every haystack check is then a substring test. */
export function queryTokens(query: string): readonly string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesQuery(
  entry: IndexedCombo,
  tokens: readonly string[],
): boolean {
  for (const token of tokens) if (!entry.haystack.includes(token)) return false;
  return true;
}

export function anyFilterActive(filters: CatalogFilters): boolean {
  return (
    !!filters.query ||
    filters.sizeFilter !== 0 ||
    filters.giftedFilter !== "all" ||
    filters.mutationFilter !== "all" ||
    filters.onlyBuildable ||
    filters.sort !== "default"
  );
}

export function defaultCatalogFilters(
  presetMode: "all" | "buildable" = "all",
  hasCurrent = false,
): CatalogFilters {
  return {
    query: "",
    sizeFilter: 0,
    giftedFilter: "all",
    mutationFilter: "all",
    onlyBuildable: presetMode === "buildable" && hasCurrent,
    sort: "default",
  };
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Translation-invariant shape key: relative [dc, dw] offsets from the first
 * slot, sorted so slot order does not affect the key. Rotation-equivalent
 * shapes are not unified (v1).
 */
export function shapeSignature(
  steps: readonly (readonly [number, number])[],
): string {
  return steps
    .map(([dc, dw]) => `${dc},${dw}`)
    .sort()
    .join(";");
}

/**
 * Stat keyword lexicon, ordered specific → general. Categories are canonical
 * EN mutation group names where one exists, otherwise canonical EN stat names
 * taken from combo.effect values. Each effect string is scanned in order and
 * the first matching keyword determines the combo's primary stat category.
 */
const STAT_LEXICON: readonly (readonly [string, RegExp])[] = [
  ["Ability Rate", /ability rate/i],
  ["Ability Token Lifespan", /ability token lifespan|ability token duration/i],
  ["Attack Speed", /attack speed/i],
  ["Critical Chance", /critical chance|super crit chance/i],
  ["Critical Power", /critical power|super-crit power/i],
  ["Convert Rate", /convert rate/i],
  ["Instant Conversion", /instant .*conversion/i],
  ["Movespeed", /movespeed/i],
  ["Collector Speed", /collector speed/i],
  ["Attack", /\battack\b|damage to/i],
  ["Energy", /\benergy\b/i],
  ["Capacity", /capacity/i],
  ["Loot Luck", /loot luck/i],
  ["Honey", /honey (from|at|per)/i],
  ["Duration", /duration/i],
  ["Max Stacks", /max .*stacks/i],
  ["Lob Bounce", /lob .*bounce/i],
  ["Gather Amount", /pollen/i],
];

/**
 * Primary stat category: the canonical EN name of the combo's mutation group
 * when present, else the first lexicon keyword found in combo.effect, else
 * null (the trailing "none" group).
 */
export function comboStatCategory(combo: Combo): string | null {
  if (combo.mutation) {
    const mut = lookupMutation(combo.mutation);
    if (mut) return mut.en;
  }
  for (const effect of combo.effect) {
    for (const [category, pattern] of STAT_LEXICON) {
      if (pattern.test(effect)) return category;
    }
  }
  return null;
}

function compareStatCategory(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return compareAscii(a, b);
}

/** Pure filter + sort over the precomputed index and single-pass availability summary. */
export function filterAndSortCombos(
  index: readonly IndexedCombo[],
  availability: AvailabilitySummary,
  filters: CatalogFilters,
): IndexedCombo[] {
  const tokens = queryTokens(filters.query);
  const list = index.filter((entry) => {
    const { combo } = entry;
    if (tokens.length && !matchesQuery(entry, tokens)) return false;
    if (filters.sizeFilter && combo.slots.length !== filters.sizeFilter)
      return false;
    if (filters.giftedFilter === "yes" && !entry.needGifted) return false;
    if (filters.giftedFilter === "no" && entry.needGifted) return false;
    if (filters.mutationFilter === "yes" && !combo.mutation) return false;
    if (filters.mutationFilter === "no" && combo.mutation) return false;
    if (filters.onlyBuildable) {
      if (!availability.fitsByCode.get(combo.code)) return false;
      const status = availability.byCode.get(combo.code)?.status;
      if (status !== "ready" && status !== "upgradeable") return false;
    }
    return true;
  });
  if (filters.sort === "size") {
    list.sort(
      (a, b) =>
        b.built.slotCount - a.built.slotCount || a.built.index - b.built.index,
    );
  } else if (filters.sort === "name") {
    list.sort((a, b) => a.combo.name.localeCompare(b.combo.name));
  } else if (filters.sort === "shape") {
    const keyed = list.map((entry) => ({
      entry,
      sig: shapeSignature(entry.built.steps),
    }));
    keyed.sort(
      (a, b) =>
        compareAscii(a.sig, b.sig) ||
        b.entry.built.slotCount - a.entry.built.slotCount ||
        compareAscii(a.entry.combo.code, b.entry.combo.code),
    );
    return keyed.map((k) => k.entry);
  } else if (filters.sort === "color") {
    list.sort(
      (a, b) =>
        COMBO_COLORS.indexOf(a.built.color) -
          COMBO_COLORS.indexOf(b.built.color) ||
        compareAscii(a.combo.code, b.combo.code),
    );
  } else if (filters.sort === "stat") {
    const keyed = list.map((entry) => ({
      entry,
      cat: comboStatCategory(entry.combo),
    }));
    keyed.sort(
      (a, b) =>
        compareStatCategory(a.cat, b.cat) ||
        compareAscii(a.entry.combo.code, b.entry.combo.code),
    );
    return keyed.map((k) => k.entry);
  }
  return list;
}

/** Banner counts come from the displayed subset, never from the global catalog. */
export function summarizeBanner(
  filtered: readonly IndexedCombo[],
  availability: AvailabilitySummary,
): BannerCounts {
  let ready = 0;
  let upgradeable = 0;
  for (const entry of filtered) {
    if (!availability.fitsByCode.get(entry.combo.code)) continue;
    const status = availability.byCode.get(entry.combo.code)?.status;
    if (status === "ready") ready++;
    else if (status === "upgradeable") upgradeable++;
  }
  return {
    ready,
    upgradeable,
    shown: filtered.length,
    total: BUILT_COMBOS.length,
  };
}

interface PersistedCatalogState {
  filters: CatalogFilters;
  scrollTop: number;
  lastPresetNonce: number;
  lastFocusNonce: number;
}

/** Module-level UI state: survives ComboCatalog unmount/remount on tab switches. */
let persisted: PersistedCatalogState | null = null;

function state(): PersistedCatalogState {
  if (!persisted) {
    persisted = {
      filters: defaultCatalogFilters(),
      scrollTop: 0,
      lastPresetNonce: 0,
      lastFocusNonce: 0,
    };
  }
  return persisted;
}

/** Returns null until the catalog has been mounted once (first-visit defaults apply). */
export function loadCatalogUiState(): CatalogUiState | null {
  return persisted
    ? { ...persisted.filters, scrollTop: persisted.scrollTop }
    : null;
}

export function saveCatalogFilters(filters: CatalogFilters): void {
  state().filters = { ...filters };
}

export function saveCatalogScrollTop(top: number): void {
  state().scrollTop = Math.max(0, top);
}

/**
 * Applies an explicit App navigation command once per nonce pair, so remounting
 * the catalog on a plain tab switch does not replay an old reset/focus command.
 * Focus wins when openCombo bumps both nonces.
 */
export function consumeCatalogCommand(
  presetNonce: number,
  focusNonce: number,
): "focus" | "preset" | null {
  const s = state();
  const presetChanged = presetNonce !== s.lastPresetNonce;
  const focusChanged = focusNonce !== s.lastFocusNonce;
  if (!presetChanged && !focusChanged) return null;
  s.lastPresetNonce = presetNonce;
  s.lastFocusNonce = focusNonce;
  if (focusChanged && focusNonce > 0) return "focus";
  if (presetChanged && presetNonce > 0) return "preset";
  return null;
}

/** Clears module-level UI state (tests). */
export function resetCatalogUiState(): void {
  persisted = null;
}
