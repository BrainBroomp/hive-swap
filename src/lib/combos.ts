import rawCombos from '../data/combos.json';
import { BEES, MUTATION_GROUPS } from '../data/bees';
import type { Cell } from './hive';
import { COLS, MAX_ROWS } from './hive';

export interface ComboSlot {
  /** 1-based column (1..5), as in the game / BSS Tools data. */
  col: number;
  /** 1-based row from the bottom (1..10). */
  row: number;
  bee: string;
  gifted?: boolean;
}

export interface Combo {
  code: string;
  slug: string;
  name: string;
  effect: string[];
  slots: ComboSlot[];
  mutation?: string | null;
}

const BEE_IDS = new Set(BEES.map((b) => b.id));
const MUTATION_IDS = new Set(MUTATION_GROUPS.map((m) => m.id));

/**
 * Validates the raw combos JSON at module load. Fails loud on malformed data
 * instead of letting an unchecked cast leak broken shapes into every consumer.
 */
export function validateCombos(data: unknown): Combo[] {
  if (!Array.isArray(data)) throw new Error('combos.json: expected an array');
  const codes = new Set<string>();
  const slugs = new Set<string>();
  return data.map((raw, idx) => {
    const at = `combos.json[${idx}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${at}: expected an object`);
    const c = raw as Record<string, unknown>;
    if (typeof c.code !== 'string' || !c.code) throw new Error(`${at}: invalid code`);
    if (codes.has(c.code)) throw new Error(`${at}: duplicate code ${c.code}`);
    codes.add(c.code);
    if (typeof c.slug !== 'string' || !c.slug) throw new Error(`${at}: invalid slug`);
    if (slugs.has(c.slug)) throw new Error(`${at}: duplicate slug ${c.slug}`);
    slugs.add(c.slug);
    if (typeof c.name !== 'string' || !c.name) throw new Error(`${at}: invalid name`);
    if (!Array.isArray(c.effect) || !c.effect.every((e) => typeof e === 'string')) {
      throw new Error(`${at}: invalid effect`);
    }
    if (
      c.mutation !== undefined &&
      c.mutation !== null &&
      (typeof c.mutation !== 'string' || !MUTATION_IDS.has(c.mutation))
    ) {
      throw new Error(`${at}: invalid mutation`);
    }
    if (!Array.isArray(c.slots) || c.slots.length === 0) throw new Error(`${at}: invalid slots`);
    const slots: ComboSlot[] = c.slots.map((s, si) => {
      const sat = `${at}.slots[${si}]`;
      if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error(`${sat}: expected an object`);
      const slot = s as Record<string, unknown>;
      if (typeof slot.bee !== 'string' || !BEE_IDS.has(slot.bee)) {
        throw new Error(`${sat}: invalid bee ${String(slot.bee)}`);
      }
      if (!Number.isInteger(slot.col) || (slot.col as number) < 1 || (slot.col as number) > COLS) {
        throw new Error(`${sat}: invalid col ${String(slot.col)}`);
      }
      if (!Number.isInteger(slot.row) || (slot.row as number) < 1 || (slot.row as number) > MAX_ROWS) {
        throw new Error(`${sat}: invalid row ${String(slot.row)}`);
      }
      if (slot.gifted !== undefined && typeof slot.gifted !== 'boolean') {
        throw new Error(`${sat}: invalid gifted`);
      }
      return {
        col: slot.col as number,
        row: slot.row as number,
        bee: slot.bee,
        ...(slot.gifted !== undefined ? { gifted: slot.gifted } : {}),
      };
    });
    // Spread preserves the JSON's original key order; slots are normalized copies.
    return { ...c, slots } as unknown as Combo;
  });
}

export const COMBOS: Combo[] = validateCombos(rawCombos);

/** Same palette as BSS Tools (white, red, blue, green, yellow, orange, lilac, pink, cyan). */
export const COMBO_COLORS = [
  '#ffffff',
  '#f3492d',
  '#3b8ed1',
  '#6eff60',
  '#ffdd33',
  '#ff9632',
  '#bda4ff',
  '#ff82c8',
  '#4bf6e0',
];

export interface ComboPlacement {
  /** 1-based anchor column / row (anchor = first slot's coordinates translated). */
  col: number;
  row: number;
  /** 0-based cell indices, in the same order as combo.slots. */
  cells: number[];
}

export interface BuiltCombo {
  combo: Combo;
  index: number;
  color: string;
  steps: [number, number][];
  placements: ComboPlacement[];
  slotCount: number;
  /** Smallest max cell index over all placements (O(1) hive-size fit check). */
  minMaxCell: number;
}

/** Doubled row coordinate: even columns (1-based) are shifted down by half a cell. */
function W(col1: number, row1: number): number {
  return col1 % 2 === 0 ? row1 * 2 + 1 : row1 * 2;
}

/**
 * Exact port of BSS Tools' placement routine `_t`: translates a combo shape by
 * an anchor (1-based col/row) and returns 0-based cell indices (row 0 = bottom).
 */
function placeSteps(steps: [number, number][], col1: number, row1: number): number[] | null {
  const r = W(col1, row1);
  const out: number[] = [];
  for (const [dc, dw] of steps) {
    const e = col1 + dc;
    let o = r + dw;
    if (e % 2 === 0) o -= 1;
    if (o % 2 !== 0) return null;
    const s = o / 2;
    if (e < 1 || e > COLS || s < 1 || s > MAX_ROWS) return null;
    out.push((s - 1) * COLS + (e - 1));
  }
  return out;
}

export const BUILT_COMBOS: BuiltCombo[] = COMBOS.map((combo, index) => {
  const [first] = combo.slots;
  const r0 = W(first.col, first.row);
  const steps: [number, number][] = combo.slots.map((s) => [s.col - first.col, W(s.col, s.row) - r0]);
  const placements: ComboPlacement[] = [];
  for (let row = 1; row <= MAX_ROWS; row++) {
    for (let col = 1; col <= COLS; col++) {
      const cells = placeSteps(steps, col, row);
      if (cells) placements.push({ col, row, cells });
    }
  }
  let minMaxCell = Infinity;
  for (const pl of placements) {
    let maxCell = 0;
    for (const c of pl.cells) if (c > maxCell) maxCell = c;
    if (maxCell < minMaxCell) minMaxCell = maxCell;
  }
  return {
    combo,
    index,
    color: COMBO_COLORS[index % COMBO_COLORS.length],
    steps,
    placements,
    slotCount: combo.slots.length,
    minMaxCell,
  };
});

const BUILT_BY_CODE = new Map(BUILT_COMBOS.map((b) => [b.combo.code, b]));
export function builtCombo(code: string): BuiltCombo | undefined {
  return BUILT_BY_CODE.get(code);
}

export interface ActiveCombo {
  combo: Combo;
  code: string;
  color: string;
  cells: number[];
}

export type SlotFitStatus =
  | 'none'
  | 'exact'
  | 'gift'
  | 'mutate'
  | 'reroll'
  | 'gift+mutate'
  | 'gift+reroll';

export interface SlotFit {
  status: SlotFitStatus;
  /** Bee species matches the slot (gifted/mutation can be supplied by treats). */
  species: boolean;
  /** A Star Treat is needed (slot requires gifted, cell is not). */
  gift: boolean;
  /** Bitterberries are needed: 'apply' when unmuted, 'reroll' when replacing a mutation. */
  mutation: 'apply' | 'reroll' | null;
  /** No treat needed: exact giftedness and mutation match. */
  exact: boolean;
  /** Treat cost (4 gift, 8 mutate, 10 reroll, 12/14 gift+mutation); null when species differs. */
  cost: number | null;
}

/**
 * Single source of truth for slot satisfaction: bee species + gifted superset +
 * exact mutation group. All activation, cost, upgrade and stamping predicates
 * derive from this.
 */
export function slotFit(slot: ComboSlot, cell: Cell | undefined, needMut: string | null): SlotFit {
  if (!cell || cell.bee !== slot.bee) {
    return { status: 'none', species: false, gift: false, mutation: null, exact: false, cost: null };
  }
  const gift = !!slot.gifted && !cell.gifted;
  const mutation: 'apply' | 'reroll' | null = !needMut
    ? null
    : cell.mutation === needMut
      ? null
      : cell.mutation
        ? 'reroll'
        : 'apply';
  const exact = !gift && mutation === null;
  const status: SlotFitStatus = exact
    ? 'exact'
    : gift
      ? mutation === 'apply'
        ? 'gift+mutate'
        : mutation === 'reroll'
          ? 'gift+reroll'
          : 'gift'
      : mutation === 'apply'
        ? 'mutate'
        : 'reroll';
  const cost = (gift ? 4 : 0) + (mutation === 'apply' ? 8 : mutation === 'reroll' ? 10 : 0);
  return { status, species: true, gift, mutation, exact, cost };
}

function matchesAt(cells: Cell[], combo: Combo, indexes: number[]): boolean {
  if (indexes.length !== combo.slots.length) return false;
  for (let i = 0; i < combo.slots.length; i++) {
    if (!slotFit(combo.slots[i], cells[indexes[i]], combo.mutation ?? null).exact) return false;
  }
  return true;
}

interface IndexedPlacement {
  b: BuiltCombo;
  pl: ComboPlacement;
  /** Largest cell index of this placement (O(1) size check). */
  maxCell: number;
}

/**
 * Inverted index: (first-slot species, first-slot cell index) -> placements.
 * Any active placement must have cells[pl.cells[0]].bee === combo.slots[0].bee,
 * so querying only occupied hive cells yields a superset of exact candidates
 * without ever missing one.
 */
const PLACEMENT_INDEX = new Map<string, Map<number, IndexedPlacement[]>>();
/** Every placement containing a given cell index (for incremental active rescans). */
const PLACEMENTS_BY_CELL = new Map<number, IndexedPlacement[]>();
let TOTAL_INDEXED_PLACEMENTS = 0;
for (const b of BUILT_COMBOS) {
  const bee = b.combo.slots[0].bee;
  let byCell = PLACEMENT_INDEX.get(bee);
  if (!byCell) {
    byCell = new Map<number, IndexedPlacement[]>();
    PLACEMENT_INDEX.set(bee, byCell);
  }
  for (const pl of b.placements) {
    let maxCell = 0;
    for (const c of pl.cells) if (c > maxCell) maxCell = c;
    const entry: IndexedPlacement = { b, pl, maxCell };
    const bucket = byCell.get(pl.cells[0]);
    if (bucket) bucket.push(entry);
    else byCell.set(pl.cells[0], [entry]);
    for (const c of pl.cells) {
      let byIndex = PLACEMENTS_BY_CELL.get(c);
      if (!byIndex) {
        byIndex = [];
        PLACEMENTS_BY_CELL.set(c, byIndex);
      }
      byIndex.push(entry);
    }
    TOTAL_INDEXED_PLACEMENTS++;
  }
}

type ExactCandidate = { b: BuiltCombo; pl: ComboPlacement };

/** Greedy priority: bigger combos first, then original combo order, then row/col. */
function compareCandidates(x: ExactCandidate, y: ExactCandidate): number {
  return (
    y.b.slotCount - x.b.slotCount ||
    x.b.index - y.b.index ||
    x.pl.row - y.pl.row ||
    x.pl.col - y.pl.col
  );
}

function collectExactCandidates(cells: Cell[], size: number): ExactCandidate[] {
  const candidates: ExactCandidate[] = [];
  for (let i = 0; i < size; i++) {
    const cell = cells[i];
    if (!cell) continue;
    const bucket = PLACEMENT_INDEX.get(cell.bee)?.get(i);
    if (!bucket) continue;
    for (const { b, pl, maxCell } of bucket) {
      if (maxCell < size && matchesAt(cells, b.combo, pl.cells)) candidates.push({ b, pl });
    }
  }
  candidates.sort(compareCandidates);
  return candidates;
}

/** Greedy selection shared by full scans and incremental rescans (BSS Tools' `yt`). */
function greedyActive(sortedCandidates: ExactCandidate[]): ActiveCombo[] {
  const usedCells = new Set<number>();
  const usedCombos = new Set<string>();
  const active: ActiveCombo[] = [];
  for (const { b, pl } of sortedCandidates) {
    if (usedCombos.has(b.combo.code)) continue;
    if (pl.cells.some((c) => usedCells.has(c))) continue;
    usedCombos.add(b.combo.code);
    pl.cells.forEach((c) => usedCells.add(c));
    active.push({ combo: b.combo, code: b.combo.code, color: b.color, cells: pl.cells });
  }
  return active;
}

/**
 * Exact active combos after a stamp, reusing the base hive's sorted exact
 * candidates and only re-checking placements that touch a changed cell. A
 * placement that becomes newly exact must contain at least one changed cell,
 * so the result is identical to findActiveCombos(planCells, size).
 */
function activeCombosAfterDelta(
  baseCandidates: ExactCandidate[],
  cells: Cell[],
  planCells: Cell[],
  size: number,
): ActiveCombo[] {
  const touched: number[] = [];
  for (let i = 0; i < size; i++) {
    const a = cells[i];
    const b = planCells[i];
    if (a === b) continue;
    if (a && b && a.bee === b.bee && a.gifted === b.gifted && a.mutation === b.mutation) continue;
    touched.push(i);
  }
  if (!touched.length) return greedyActive(baseCandidates);
  const affected = new Map<ComboPlacement, BuiltCombo>();
  for (const i of touched) {
    for (const entry of PLACEMENTS_BY_CELL.get(i) ?? []) affected.set(entry.pl, entry.b);
  }
  const added: ExactCandidate[] = [];
  for (const [pl, b] of affected) {
    if (pl.cells.every((c) => c < size) && matchesAt(planCells, b.combo, pl.cells)) {
      added.push({ b, pl });
    }
  }
  added.sort(compareCandidates);
  // Merge the sorted base list (minus affected placements) with the new ones.
  const candidates: ExactCandidate[] = [];
  let j = 0;
  for (const c of baseCandidates) {
    if (affected.has(c.pl)) continue;
    while (j < added.length && compareCandidates(added[j], c) < 0) candidates.push(added[j++]);
    candidates.push(c);
  }
  while (j < added.length) candidates.push(added[j++]);
  return greedyActive(candidates);
}

export interface ActiveScanResult {
  active: ActiveCombo[];
  /** Indexed placements inspected before greedy selection. */
  candidatesChecked: number;
  /** Total placements in the index (6211 for the shipped dataset). */
  totalPlacements: number;
}

/**
 * Exact port of BSS Tools' `yt`: find all valid placements, prefer bigger
 * combos, then original combo order, then row/col, greedily skipping cells that
 * are already part of an active combo (and only one placement per combo).
 * The inverted index only prunes candidates; the greedy comparator is unchanged.
 */
export function findActiveCombosDetailed(cells: Cell[], size: number): ActiveScanResult {
  const candidates = collectExactCandidates(cells, size);
  return {
    active: greedyActive(candidates),
    candidatesChecked: candidates.length,
    totalPlacements: TOTAL_INDEXED_PLACEMENTS,
  };
}

export function findActiveCombos(cells: Cell[], size: number): ActiveCombo[] {
  return findActiveCombosDetailed(cells, size).active;
}

export interface ComboNeed {
  bee: string;
  count: number;
  gifted: number;
  mutation: string | null;
}

/** Aggregated requirements of a combo, e.g. 2x Vector + 1x Precise (gifted). */
export function comboNeeds(combo: Combo): ComboNeed[] {
  const map = new Map<string, ComboNeed>();
  for (const s of combo.slots) {
    const key = `${s.bee}|${s.gifted ? 1 : 0}`;
    const cur = map.get(key);
    if (cur) cur.count += 1;
    else
      map.set(key, {
        bee: s.bee,
        count: 1,
        gifted: s.gifted ? 1 : 0,
        mutation: combo.mutation ?? null,
      });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.bee.localeCompare(b.bee));
}

export type ComboAvailabilityStatus = 'ready' | 'upgradeable' | 'needs-bees';

export interface ComboAvailability {
  /** True when every slot is already exactly satisfied (status === 'ready'). */
  buildable: boolean;
  /** ready = exact, upgradeable = gift/mutation on existing bees, needs-bees = species absent. */
  status: ComboAvailabilityStatus;
  /** Only species-absent requirements (empty for ready and upgradeable). */
  missing: ComboNeed[];
  /** How many slots already have an exact bee (gifted + mutation) in the assignment. */
  haveSlots: number;
  /** Number of gift/mutation actions needed on assigned bees (a slot may need both). */
  upgradeSteps: number;
  totalSlots: number;
  /** Injective slot -> 0-based hive cell index assignment (null when species is absent). */
  assignment: (number | null)[];
}

/** Cost of preparing a hive cell for a slot; null when the species differs. */
export function slotUpgradeCost(slot: ComboSlot, cell: Cell | undefined, needMut: string | null): number | null {
  return slotFit(slot, cell, needMut).cost;
}

const UNMATCHABLE = 1_000_000;

/** Rectangular Hungarian algorithm: min-cost injective assignment of n rows to m >= n columns. */
function minCostAssignment(cost: number[][]): number[] {
  const n = cost.length;
  if (n === 0) return [];
  const m = cost[0].length;
  if (m < n) throw new RangeError(`minCostAssignment: expected m >= n, got ${m} < ${n}`);
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(m + 1).fill(0);
  const p = new Array<number>(m + 1).fill(0);
  const way = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(m + 1).fill(Infinity);
    const used = new Array<boolean>(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  const result = new Array<number>(n).fill(-1);
  for (let j = 1; j <= m; j++) {
    if (p[j] > 0) result[p[j] - 1] = j - 1;
  }
  return result;
}

/**
 * Checks which required bee species exist in the hive and finds the cheapest
 * injective slot -> hive-cell assignment. Cost 0 = exact, 4 = gift needed,
 * 8 = mutation applied, 10 = mutation rerolled (destroys an existing group),
 * 12 = gift + mutation, 14 = gift + mutation reroll; a gifted bee may fill a
 * non-gifted slot. Bees do not need to be in place — only their species,
 * giftedness and mutation matter. Availability is per-combo and independent of
 * greedy activation, so counts can exceed the number of simultaneously active combos.
 */
export function comboAvailability(combo: Combo, cells: Cell[], size: number): ComboAvailability {
  const available: Cell[] = [];
  const cellIndex: number[] = [];
  for (let i = 0; i < size; i++) {
    const c = cells[i];
    if (c) {
      available.push(c);
      cellIndex.push(i);
    }
  }
  const needMut = combo.mutation ?? null;
  const n = combo.slots.length;
  const m = Math.max(n, available.length);
  const cost = Array.from({ length: n }, (_, s) =>
    Array.from({ length: m }, (_, c) =>
      c < available.length
        ? slotUpgradeCost(combo.slots[s], available[c], needMut) ?? UNMATCHABLE
        : UNMATCHABLE,
    ),
  );
  const raw = minCostAssignment(cost);
  const compact = raw.map((c, s) =>
    c >= 0 && c < available.length && cost[s][c] < UNMATCHABLE ? c : null,
  );
  // Translate compact available-array indices back to 0-based hive cell indices.
  const assignment = compact.map((c) => (c === null ? null : cellIndex[c]));

  const missingMap = new Map<string, ComboNeed>();
  let have = 0;
  let upgradeSteps = 0;
  for (let s = 0; s < n; s++) {
    const c = compact[s];
    if (c === null) {
      const slot = combo.slots[s];
      const key = `${slot.bee}|${slot.gifted ? 1 : 0}|${needMut ?? ''}`;
      const cur = missingMap.get(key);
      if (cur) cur.count += 1;
      else missingMap.set(key, { bee: slot.bee, count: 1, gifted: slot.gifted ? 1 : 0, mutation: needMut });
    } else if (cost[s][c] === 0) {
      have += 1;
    } else {
      const fit = slotFit(combo.slots[s], cells[assignment[s]!], needMut);
      upgradeSteps += (fit.gift ? 1 : 0) + (fit.mutation ? 1 : 0);
    }
  }
  const missing = [...missingMap.values()];
  const status: ComboAvailabilityStatus =
    missing.length > 0 ? 'needs-bees' : upgradeSteps > 0 ? 'upgradeable' : 'ready';
  return {
    buildable: status === 'ready',
    status,
    missing,
    haveSlots: have,
    upgradeSteps,
    totalSlots: n,
    assignment,
  };
}

/** Whether a combo can be placed at all in a hive of this size. */
export function comboFitsSize(combo: Combo, size: number): boolean {
  const b = BUILT_BY_CODE.get(combo.code);
  return !!b && b.minMaxCell < size;
}

export interface AvailabilitySummary {
  /** Per-combo availability keyed by combo.code (all COMBOS). */
  byCode: Map<string, ComboAvailability>;
  /** Whether each combo fits the hive size, keyed by combo.code. */
  fitsByCode: Map<string, boolean>;
  /** Combos with status 'ready' that also fit the hive size. */
  readyCount: number;
  /** Combos with status !== 'needs-bees' that also fit the hive size. */
  reachableCount: number;
  /** reachableCount - readyCount. */
  upgradeableCount: number;
}

/**
 * Single-pass availability summary for all combos: one Hungarian solve and one
 * O(1) size-fit check per combo, replacing the catalog's triple 204-combo
 * recomputation.
 */
export function summarizeAvailability(cells: Cell[], size: number): AvailabilitySummary {
  const byCode = new Map<string, ComboAvailability>();
  const fitsByCode = new Map<string, boolean>();
  let readyCount = 0;
  let reachableCount = 0;
  for (const b of BUILT_COMBOS) {
    const fits = b.minMaxCell < size;
    fitsByCode.set(b.combo.code, fits);
    const av = comboAvailability(b.combo, cells, size);
    byCode.set(b.combo.code, av);
    if (fits) {
      if (av.status === 'ready') readyCount++;
      if (av.status !== 'needs-bees') reachableCount++;
    }
  }
  return { byCode, fitsByCode, readyCount, reachableCount, upgradeableCount: reachableCount - readyCount };
}

/**
 * Counts combos that are already exactly assembled from the hive's existing
 * bees (status 'ready'): giftedness, mutation groups and hive size all match.
 * For combos reachable after gifting/mutating existing bees, use
 * countReachableCombos instead.
 */
export function countBuildableCombos(cells: Cell[], size: number): number {
  return summarizeAvailability(cells, size).readyCount;
}

/**
 * Counts combos whose required bee species are all present in the hive, so
 * they can be completed by gifting or mutating existing bees (status 'ready'
 * or 'upgradeable') without adding or removing a single bee.
 */
export function countReachableCombos(cells: Cell[], size: number): number {
  return summarizeAvailability(cells, size).reachableCount;
}

export interface ApplyComboResult {
  cells: Cell[];
  placement: ComboPlacement;
  /** Slots that already held the right bee (with required gifted/mutation). */
  matched: number;
  /** Legacy total of giftedAdded + mutationChanged. */
  upgraded: number;
  /** Existing bees gifted with a Star Treat. */
  giftedAdded: number;
  /** Existing bees whose mutation group was applied or rerolled. */
  mutationChanged: number;
  /** Existing mutation groups destroyed by a different mutation or a species overwrite. */
  destroyedMutations: number;
  /** Existing mutation groups left intact in the hive. */
  preservedMutations: number;
  /** Slots filled by moving an existing bee from elsewhere in the hive (set is preserved). */
  swapped: number;
  /** Slots where a different bee was replaced by a new one (that bee is lost from the hive). */
  overwritten: number;
  /** Empty slots filled with a new bee (no bee was lost). */
  emptyFilled: number;
  /** Whether the stamped combo is actually active afterwards (not blocked by a bigger combo). */
  active: boolean;
  /** Previously active combo codes broken by this stamp (empty when all are preserved or subsumed). */
  lostCombos: string[];
}

interface ComboStampPlan {
  placement: ComboPlacement;
  cells: Cell[];
  matched: number;
  upgraded: number;
  giftedAdded: number;
  mutationChanged: number;
  destroyedMutations: number;
  preservedMutations: number;
  swapped: number;
  overwritten: number;
  emptyFilled: number;
  /** Score without the active-combo bonus; active is evaluated lazily. */
  baseScore: number;
  active?: boolean;
}

const ACTIVE_BONUS = 500;

function satisfiesSlot(cell: Cell, combo: Combo, slot: ComboSlot): boolean {
  return slotFit(slot, cell, combo.mutation ?? null).exact;
}

/** Builds the exact cell value required for a slot, keeping extra stats of a same-bee cell. */
function slotCellValue(
  existing: Cell,
  combo: Combo,
  slot: ComboSlot,
): { cell: NonNullable<Cell>; giftedAdded: number; mutationChanged: number; destroyedMutation: number } {
  const sameBee = existing?.bee === slot.bee;
  const fit = slotFit(slot, existing, combo.mutation ?? null);
  const gifted = slot.gifted ? true : sameBee ? !!existing?.gifted : false;
  const mutation = combo.mutation ? combo.mutation : sameBee ? existing?.mutation ?? null : null;
  const prevMut = existing?.mutation ?? null;
  return {
    cell: { bee: slot.bee, gifted, mutation },
    giftedAdded: sameBee && fit.gift ? 1 : 0,
    mutationChanged: sameBee && fit.mutation ? 1 : 0,
    destroyedMutation: prevMut !== null && prevMut !== mutation ? 1 : 0,
  };
}

/** True when taking donorIdx still leaves a same-species source for every other unsatisfied slot. */
function canSpareDonor(
  i: number,
  donorIdx: number,
  work: Cell[],
  pl: ComboPlacement,
  settled: boolean[],
  inPlacement: Set<number>,
  size: number,
  combo: Combo,
): boolean {
  const bee = combo.slots[i].bee;
  let otherNeed = 0;
  for (let k = 0; k < combo.slots.length; k++) {
    if (!settled[k] && k !== i && combo.slots[k].bee === bee) otherNeed++;
  }
  if (otherNeed === 0) return true;
  let avail = 0;
  for (let k = 0; k < combo.slots.length; k++) {
    if (settled[k]) continue;
    const cidx = pl.cells[k];
    const cell = cidx === donorIdx ? work[pl.cells[i]] : work[cidx];
    if (cell?.bee === bee) avail++;
  }
  for (let j = 0; j < size; j++) {
    if (inPlacement.has(j) || j === donorIdx) continue;
    if (work[j]?.bee === bee) avail++;
  }
  return avail >= otherNeed;
}

/**
 * Simulates stamping a combo at one placement.
 * Strategy: keep already-correct slots; source exact donors from unsettled
 * placement cells and the rest of the hive; prefer a cheaper-to-upgrade donor
 * over mutating a bee that already has a valuable different mutation; only
 * then upgrade in place, overwrite a different species, or fill an empty slot.
 * Preserving existing mutations and gifted status is scored explicitly.
 */
function planComboStamp(cells: Cell[], combo: Combo, size: number, pl: ComboPlacement): ComboStampPlan {
  const work = cells.map((c) => (c ? { ...c } : null));
  const n = combo.slots.length;
  const inPlacement = new Set(pl.cells);
  const settled = new Array<boolean>(n).fill(false);
  let matched = 0;
  let giftedAdded = 0;
  let mutationChanged = 0;
  let destroyedMutations = 0;
  let swapped = 0;
  let overwritten = 0;
  let emptyFilled = 0;

  const donorCandidates = (i: number, idx: number): number[] => {
    const slot = combo.slots[i];
    const out: number[] = [];
    // (a) not-yet-settled cells of the same shape
    for (let j = 0; j < n; j++) {
      if (settled[j]) continue;
      const jdx = pl.cells[j];
      if (jdx !== idx && work[jdx]?.bee === slot.bee) out.push(jdx);
    }
    // (b) any other cell of the hive. Cells that already gave a bee may give
    // again: the displaced bee simply moves there, so chains/cycles still work.
    for (let j = 0; j < size; j++) {
      if (inPlacement.has(j)) continue;
      if (work[j]?.bee === slot.bee) out.push(j);
    }
    return out;
  };

  const swapDonor = (i: number, idx: number, donor: number) => {
    const tmp = work[idx];
    work[idx] = work[donor];
    work[donor] = tmp;
    settled[i] = true;
    swapped += 1;
  };

  // Pass 1: already satisfied slots stay untouched.
  for (let i = 0; i < n; i++) {
    const idx = pl.cells[i];
    if (satisfiesSlot(work[idx], combo, combo.slots[i])) {
      settled[i] = true;
      matched += 1;
    }
  }

  // Pass 2: exact donors (no gift or mutation needed).
  for (let i = 0; i < n; i++) {
    if (settled[i]) continue;
    const idx = pl.cells[i];
    const slot = combo.slots[i];
    const donor = donorCandidates(i, idx).find(
      (j) =>
        satisfiesSlot(work[j], combo, slot) &&
        canSpareDonor(i, j, work, pl, settled, inPlacement, size, combo),
    );
    if (donor !== undefined) swapDonor(i, idx, donor);
  }

  // Pass 2b: a partial donor cheaper to upgrade than the bee currently in the
  // slot — e.g. an unmutated Fuzzy instead of Fuzzy(Convert Rate) when the
  // combo needs Fuzzy(Attack). Swapping preserves the displaced mutation.
  for (let i = 0; i < n; i++) {
    if (settled[i]) continue;
    const idx = pl.cells[i];
    const slot = combo.slots[i];
    const needMut = combo.mutation ?? null;
    const inPlaceCost = slotUpgradeCost(slot, work[idx], needMut) ?? Infinity;
    let best = -1;
    let bestCost = inPlaceCost;
    for (const j of donorCandidates(i, idx)) {
      const c = slotUpgradeCost(slot, work[j], needMut) ?? Infinity;
      if (c < bestCost && canSpareDonor(i, j, work, pl, settled, inPlacement, size, combo)) {
        best = j;
        bestCost = c;
      }
    }
    if (best >= 0) {
      swapDonor(i, idx, best);
      const change = slotCellValue(work[idx], combo, slot);
      work[idx] = change.cell;
      giftedAdded += change.giftedAdded;
      mutationChanged += change.mutationChanged;
      destroyedMutations += change.destroyedMutation;
    }
  }

  // Pass 3: no better donor — upgrade in place (same species), overwrite a
  // different species, or fill an empty slot.
  for (let i = 0; i < n; i++) {
    if (settled[i]) continue;
    const idx = pl.cells[i];
    const slot = combo.slots[i];
    const sameSpecies = work[idx]?.bee === slot.bee;
    if (!work[idx]) emptyFilled += 1;
    else if (!sameSpecies) {
      overwritten += 1;
      if (work[idx]?.mutation) destroyedMutations += 1;
    }
    const change = slotCellValue(work[idx], combo, slot);
    work[idx] = change.cell;
    if (sameSpecies) {
      giftedAdded += change.giftedAdded;
      mutationChanged += change.mutationChanged;
      destroyedMutations += change.destroyedMutation;
    }
    settled[i] = true;
  }

  // Swaps move bees (and their mutations) intact; only upgrades/overwrites above
  // destroy a mutation group.
  let totalMutations = 0;
  for (let j = 0; j < size; j++) if (cells[j]?.mutation) totalMutations += 1;
  const preservedMutations = totalMutations - destroyedMutations;

  const upgraded = giftedAdded + mutationChanged;
  // Active detection (findActiveCombos) is the expensive part, so it is done
  // lazily by applyComboToCells only for placements that can still win.
  const baseScore =
    matched * 100 +
    swapped * 45 +
    emptyFilled * 12 -
    overwritten * 25 +
    giftedAdded * 15 +
    mutationChanged * 10 +
    preservedMutations * 5 -
    destroyedMutations * 40;
  return {
    placement: pl,
    cells: work,
    matched,
    upgraded,
    giftedAdded,
    mutationChanged,
    destroyedMutations,
    preservedMutations,
    swapped,
    overwritten,
    emptyFilled,
    baseScore,
  };
}

function isBetterPlan(a: ComboStampPlan, b: ComboStampPlan): boolean {
  const sa = a.baseScore + (a.active ? ACTIVE_BONUS : 0);
  const sb = b.baseScore + (b.active ? ACTIVE_BONUS : 0);
  return (
    sa > sb ||
    (sa === sb &&
      (a.overwritten < b.overwritten ||
        (a.overwritten === b.overwritten &&
          (a.emptyFilled < b.emptyFilled ||
            (a.emptyFilled === b.emptyFilled &&
              (a.placement.row < b.placement.row ||
                (a.placement.row === b.placement.row && a.placement.col < b.placement.col)))))))
  );
}

/**
 * Stamps a combo into a hive (the target by default). Picks the placement that
 * reuses/relocates the most already present bees and loses the fewest; when the
 * hive already has all required bees, the stamp only rearranges them, so the
 * swap plan between current and target hives stays feasible.
 */
export interface ComboStampStats {
  /** Number of placement plans built. */
  plansChecked: number;
  /** Number of full findActiveCombos calls performed (lazy active detection). */
  activeChecks: number;
}

function samePlacement(a: ComboPlacement, b: ComboPlacement): boolean {
  return (
    a.col === b.col &&
    a.row === b.row &&
    a.cells.length === b.cells.length &&
    a.cells.every((c, i) => c === b.cells[i])
  );
}

interface EvaluatedStampPlan {
  plan: ComboStampPlan;
  newActive: boolean;
  /** True when the stamp removes a bee species from the hive (breaks swap-plan feasibility). */
  losesSpecies: boolean;
  preserved: number;
  lostCombos: string[];
}

function losesBeeSpecies(before: Cell[], after: Cell[], size: number): boolean {
  const counts = new Map<string, number>();
  for (let i = 0; i < size; i++) {
    const c = before[i];
    if (c) counts.set(c.bee, (counts.get(c.bee) ?? 0) + 1);
  }
  for (let i = 0; i < size; i++) {
    const c = after[i];
    if (!c) continue;
    const n = counts.get(c.bee) ?? 0;
    if (n === 0) return true;
    counts.set(c.bee, n - 1);
  }
  return false;
}

export function applyComboToCells(
  cells: Cell[],
  combo: Combo,
  size: number,
  preferred?: ComboPlacement,
  stats?: ComboStampStats,
): ApplyComboResult | null {
  const built = BUILT_BY_CODE.get(combo.code);
  if (!built) return null;
  const options = built.placements.filter((pl) => pl.cells.every((c) => c < size));
  if (!options.length) return null;
  // Compare by value so a caller-built placement object selects the same shape.
  const match = preferred ? options.find((pl) => samePlacement(pl, preferred)) : undefined;
  const pool = match ? [match] : options;
  const plans = pool.map((pl) => planComboStamp(cells, combo, size, pl));
  if (stats) stats.plansChecked += plans.length;
  // Active combos already in the target must survive the stamp (or be subsumed
  // by the new shape), so adding combos one by one never silently breaks earlier ones.
  // collectExactCandidates + greedyActive is exactly findActiveCombos(cells, size),
  // and the candidate list is reused for incremental rescans of every plan.
  if (stats) stats.activeChecks++;
  const baseCandidates = collectExactCandidates(cells, size);
  const prevActive = greedyActive(baseCandidates);
  const prevByCode = new Map(prevActive.map((a) => [a.code, a.cells]));

  // Process in descending baseScore order (then the original tie-breakers).
  plans.sort(
    (x, y) =>
      y.baseScore - x.baseScore ||
      x.overwritten - y.overwritten ||
      x.emptyFilled - y.emptyFilled ||
      x.placement.row - y.placement.row ||
      x.placement.col - y.placement.col,
  );

  let bestFeasible: ComboStampPlan | null = null;
  let bestOverall: EvaluatedStampPlan | null = null;
  for (const plan of plans) {
    // All feasible plans carry the same +ACTIVE_BONUS, and the sort order is
    // identical to isBetterPlan's tie-breakers, so no later plan can beat the
    // first feasible one.
    if (bestFeasible) break;
    // Greedy active detection prefers bigger combos, so a larger overlapping
    // combo could otherwise "steal" the cells of the shape we just built or of
    // a combo that was already active in the target.
    const afterActive = activeCombosAfterDelta(baseCandidates, cells, plan.cells, size);
    const afterCodes = new Set(afterActive.map((a) => a.code));
    const newActive = afterCodes.has(combo.code);
    plan.active = newActive;
    const placed = new Set(plan.placement.cells);
    const lostCombos: string[] = [];
    let preserved = 0;
    for (const [code, prevCells] of prevByCode) {
      if (afterCodes.has(code) || prevCells.every((c) => placed.has(c))) preserved++;
      else lostCombos.push(code);
    }
    if (newActive && lostCombos.length === 0) {
      bestFeasible = plan;
      break;
    }
    const evaluated: EvaluatedStampPlan = {
      plan,
      newActive,
      losesSpecies: losesBeeSpecies(cells, plan.cells, size),
      preserved,
      lostCombos,
    };
    if (
      !bestOverall ||
      (newActive !== bestOverall.newActive
        ? newActive
        : evaluated.losesSpecies !== bestOverall.losesSpecies
          ? !evaluated.losesSpecies
          : preserved !== bestOverall.preserved
            ? preserved > bestOverall.preserved
            : isBetterPlan(plan, bestOverall.plan))
    ) {
      bestOverall = evaluated;
    }
  }
  const chosen = bestFeasible ?? bestOverall?.plan;
  if (!chosen) return null;
  // Final confirmation against the canonical active scan (also keeps stats.activeChecks
  // counting full findActiveCombos calls).
  if (stats) stats.activeChecks++;
  const finalActive = findActiveCombos(chosen.cells, size);
  const finalCodes = new Set(finalActive.map((a) => a.code));
  const active = finalCodes.has(combo.code);
  const placed = new Set(chosen.placement.cells);
  const lostCombos = bestFeasible
    ? []
    : [...prevByCode.keys()].filter(
        (code) => !finalCodes.has(code) && !prevByCode.get(code)!.every((c) => placed.has(c)),
      );
  return {
    cells: chosen.cells,
    placement: chosen.placement,
    matched: chosen.matched,
    upgraded: chosen.upgraded,
    giftedAdded: chosen.giftedAdded,
    mutationChanged: chosen.mutationChanged,
    destroyedMutations: chosen.destroyedMutations,
    preservedMutations: chosen.preservedMutations,
    swapped: chosen.swapped,
    overwritten: chosen.overwritten,
    emptyFilled: chosen.emptyFilled,
    active,
    lostCombos,
  };
}

export type ComboStepAction = 'obtain' | 'gift' | 'apply-mutation' | 'reroll-mutation' | 'swap';

export interface ComboPlanStep {
  /** 1-based contiguous step number. */
  order: number;
  action: ComboStepAction;
  /** 0-based index into combo.slots. */
  slotIdx: number;
  bee: string;
  /** Current mutation group of the source bee (null if none / obtain). */
  from: string | null;
  /** Target mutation group (combo.mutation ?? null). */
  to: string | null;
  /** 0-based hive cell index of the bee to work on (null for obtain). */
  sourceCellIdx: number | null;
  /** 0-based destination cell index for 'swap' steps (null otherwise). */
  targetCellIdx?: number | null;
  /** 0-based temp buffer cell for cycle-rotation swaps (null otherwise). */
  tempCellIdx?: number | null;
  /** Treat needed for this step, or null. */
  treat: string | null;
  note?: string;
}

export interface ComboPlan {
  steps: ComboPlanStep[];
  /** Injective slot -> 0-based hive cell index assignment (null for obtain). */
  assignment: (number | null)[];
}

export const GIFT_TREAT = 'Star Treat';
export const MUTATION_TREAT = 'Bitterberries (Until Mutation)';

const ACTION_ORDER: Record<ComboStepAction, number> = {
  obtain: 0,
  gift: 1,
  'apply-mutation': 2,
  'reroll-mutation': 2,
  swap: 3,
};

interface CellMove {
  src: number;
  dst: number;
  slotIdx: number;
  bee: string;
  from: string | null;
}

/**
 * Decomposes the partial bijection src -> dst into executable atomic 2-cell
 * swaps. Paths are resolved from the tail so a displaced bee is pushed to the
 * vacated source cell; cycles are rotated through a temporary buffer cell so
 * no bee needed by another slot is ever overwritten.
 * Every 'swap' step exchanges the contents of sourceCellIdx and targetCellIdx.
 */
function permutationSwaps(
  moves: CellMove[],
  cells: Cell[],
  size: number,
  needMut: string | null,
): Omit<ComboPlanStep, 'order'>[] {
  const bySrc = new Map<number, CellMove>();
  const byDst = new Map<number, CellMove>();
  for (const m of moves) {
    bySrc.set(m.src, m);
    byDst.set(m.dst, m);
  }
  const visited = new Set<number>();
  const steps: Omit<ComboPlanStep, 'order'>[] = [];

  for (const start of bySrc.keys()) {
    if (visited.has(start)) continue;
    const path: number[] = [];
    const inPath = new Set<number>();
    let cur = start;
    while (bySrc.has(cur) && !visited.has(cur) && !inPath.has(cur)) {
      path.push(cur);
      inPath.add(cur);
      cur = bySrc.get(cur)!.dst;
    }
    if (inPath.has(cur)) {
      // Cycle c0 -> c1 -> ... -> c_{k-1} -> c0 (bee at c_j goes to c_{j+1}).
      // Repeatedly swap the temp buffer with c0, c1, ..., c_{k-1}, c0:
      // the buffer carries the staged bee around and restores its own content.
      const cycle = path.slice(path.indexOf(cur));
      for (const c of cycle) visited.add(c);
      let temp = -1;
      for (let j = 0; j < size; j++) {
        if (!inPath.has(j) && !cells[j]) {
          temp = j;
          break;
        }
      }
      if (temp < 0) {
        for (let j = 0; j < size; j++) {
          if (!inPath.has(j)) {
            temp = j;
            break;
          }
        }
      }
      if (temp < 0) throw new RangeError('buildComboPlan: no temp cell available for cycle rotation');
      const staged = cells[cycle[0]];
      const order = [...cycle, cycle[0]];
      for (let k = 0; k < order.length; k++) {
        const dstCell = order[k];
        const note =
          k === 0
            ? `Stage bee from slot ${dstCell + 1} in temp slot ${temp + 1}`
            : k === order.length - 1
              ? `Restore temp slot ${temp + 1} bee to slot ${dstCell + 1}`
              : `Rotate bee from temp slot ${temp + 1} into slot ${dstCell + 1}`;
        steps.push({
          action: 'swap',
          slotIdx: byDst.get(dstCell)?.slotIdx ?? bySrc.get(dstCell)?.slotIdx ?? 0,
          bee: staged?.bee ?? '',
          from: staged?.mutation ?? null,
          to: needMut,
          sourceCellIdx: temp,
          targetCellIdx: dstCell,
          tempCellIdx: temp,
          treat: null,
          note,
        });
      }
    } else {
      // Path s0 -> s1 -> ... -> sk (sk is a pure destination): resolve from the
      // tail so the displaced bee from sk ends up in the vacated s0.
      if (!visited.has(cur)) path.push(cur);
      for (const c of path) visited.add(c);
      for (let k = path.length - 1; k >= 1; k--) {
        const s = path[k - 1];
        const d = path[k];
        const m = bySrc.get(s)!;
        steps.push({
          action: 'swap',
          slotIdx: m.slotIdx,
          bee: m.bee,
          from: m.from,
          to: needMut,
          sourceCellIdx: s,
          targetCellIdx: d,
          treat: null,
          note: `Move from slot ${s + 1} to slot ${d + 1}`,
        });
      }
    }
  }
  return steps;
}

/**
 * Sequential step-by-step plan to complete a combo from the bees in the hive.
 * Steps are ordered obtain < gift < apply/reroll mutation < swap, numbered
 * 1..N contiguously, and skip already satisfied slots. Duplicate slots always
 * receive distinct source cells. When placement is supplied, swap steps are
 * executable atomic 2-cell swaps: paths are resolved tail-first and cycles are
 * rotated through a temp buffer so every slot lands its assigned bee.
 */
export function buildComboPlan(
  combo: Combo,
  cells: Cell[],
  size: number,
  placement?: ComboPlacement,
): ComboPlan {
  if (placement) {
    if (placement.cells.length !== combo.slots.length) {
      throw new RangeError(`buildComboPlan: placement has ${placement.cells.length} cells, expected ${combo.slots.length}`);
    }
    for (const c of placement.cells) {
      if (!Number.isInteger(c) || c < 0 || c >= size) {
        throw new RangeError(`buildComboPlan: placement cell ${c} out of range [0, ${size})`);
      }
    }
  }
  const av = comboAvailability(combo, cells, size);
  const needMut = combo.mutation ?? null;
  const steps: Omit<ComboPlanStep, 'order'>[] = [];
  const moves: CellMove[] = [];
  for (let i = 0; i < combo.slots.length; i++) {
    const slot = combo.slots[i];
    const src = av.assignment[i];
    const cell = src !== null ? cells[src] : null;
    if (src === null || !cell) {
      const req = [slot.gifted ? 'gifted' : '', needMut ? `mutation: ${needMut}` : '']
        .filter(Boolean)
        .join(', ');
      steps.push({
        action: 'obtain',
        slotIdx: i,
        bee: slot.bee,
        from: null,
        to: needMut,
        sourceCellIdx: null,
        treat: null,
        note: req ? `Obtain ${slot.bee} (${req})` : `Obtain ${slot.bee}`,
      });
      continue;
    }
    const fit = slotFit(slot, cell, needMut);
    if (fit.gift) {
      steps.push({
        action: 'gift',
        slotIdx: i,
        bee: slot.bee,
        from: cell.mutation ?? null,
        to: needMut,
        sourceCellIdx: src,
        treat: GIFT_TREAT,
      });
    }
    if (fit.mutation) {
      const reroll = fit.mutation === 'reroll';
      steps.push({
        action: reroll ? 'reroll-mutation' : 'apply-mutation',
        slotIdx: i,
        bee: slot.bee,
        from: cell.mutation ?? null,
        to: needMut,
        sourceCellIdx: src,
        treat: MUTATION_TREAT,
        ...(reroll
          ? {
              note: 'Different mutation group: Bitterberries reroll it; Neonberry has a 1% chance to change it first',
            }
          : {}),
      });
    }
    if (placement) {
      const dst = placement.cells[i];
      if (dst !== src) moves.push({ src, dst, slotIdx: i, bee: slot.bee, from: cell.mutation ?? null });
    }
  }
  steps.sort(
    (a, b) => ACTION_ORDER[a.action] - ACTION_ORDER[b.action] || a.slotIdx - b.slotIdx,
  );
  // Swap steps must stay in executable order (not re-sorted by slotIdx).
  steps.push(...permutationSwaps(moves, cells, size, needMut));
  return {
    steps: steps.map((s, idx) => ({ ...s, order: idx + 1 })),
    assignment: av.assignment,
  };
}
