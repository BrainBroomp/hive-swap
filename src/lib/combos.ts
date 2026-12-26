import rawCombos from '../data/combos.json';
import type { Cell } from './hive';
import { COLS, MAX_ROWS } from './hive';
import { comboNeedsLabel as formatComboNeedsLabel } from './i18n/format';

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

export const COMBOS: Combo[] = rawCombos as Combo[];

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
  return {
    combo,
    index,
    color: COMBO_COLORS[index % COMBO_COLORS.length],
    steps,
    placements,
    slotCount: combo.slots.length,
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

function matchesAt(cells: Cell[], combo: Combo, indexes: number[]): boolean {
  if (indexes.length !== combo.slots.length) return false;
  for (let i = 0; i < combo.slots.length; i++) {
    const cell = cells[indexes[i]];
    const slot = combo.slots[i];
    if (!cell || cell.bee !== slot.bee) return false;
    if (slot.gifted && !cell.gifted) return false;
    if (combo.mutation && cell.mutation !== combo.mutation) return false;
  }
  return true;
}

/**
 * Exact port of BSS Tools' `yt`: find all valid placements, prefer bigger
 * combos, then original combo order, then row/col, greedily skipping cells that
 * are already part of an active combo (and only one placement per combo).
 */
export function findActiveCombos(cells: Cell[], size: number): ActiveCombo[] {
  const candidates: { b: BuiltCombo; pl: ComboPlacement }[] = [];
  for (const b of BUILT_COMBOS) {
    for (const pl of b.placements) {
      let fits = true;
      for (const c of pl.cells) {
        if (c >= size) {
          fits = false;
          break;
        }
      }
      if (fits && matchesAt(cells, b.combo, pl.cells)) candidates.push({ b, pl });
    }
  }
  candidates.sort(
    (x, y) =>
      y.b.slotCount - x.b.slotCount ||
      x.b.index - y.b.index ||
      x.pl.row - y.pl.row ||
      x.pl.col - y.pl.col,
  );
  const usedCells = new Set<number>();
  const usedCombos = new Set<string>();
  const active: ActiveCombo[] = [];
  for (const { b, pl } of candidates) {
    if (usedCombos.has(b.combo.code)) continue;
    if (pl.cells.some((c) => usedCells.has(c))) continue;
    usedCombos.add(b.combo.code);
    pl.cells.forEach((c) => usedCells.add(c));
    active.push({ combo: b.combo, code: b.combo.code, color: b.color, cells: pl.cells });
  }
  return active;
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
export function slotUpgradeCost(
  slot: ComboSlot,
  cell: { bee: string; gifted: boolean; mutation: string | null },
  needMut: string | null,
): number | null {
  if (cell.bee !== slot.bee) return null;
  let cost = 0;
  if (slot.gifted && !cell.gifted) cost += 4; // Star Treat on the existing bee
  if (needMut && cell.mutation !== needMut) {
    cost += 8; // Bitterberries (Until Mutation)
    if (cell.mutation) cost += 2; // rerolling destroys an existing mutation group
  }
  return cost;
}

const UNMATCHABLE = 1_000_000;

/** Rectangular Hungarian algorithm: min-cost injective assignment of n rows to m >= n columns. */
function minCostAssignment(cost: number[][]): number[] {
  const n = cost.length;
  const m = cost[0].length;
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
 * 12 = gift + mutation; a gifted bee may fill a non-gifted slot. Bees do not
 * need to be in place — only their species, giftedness and mutation matter.
 */
export function comboAvailability(combo: Combo, cells: Cell[], size: number): ComboAvailability {
  const available: { bee: string; gifted: boolean; mutation: string | null }[] = [];
  const cellIndex: number[] = [];
  for (let i = 0; i < size; i++) {
    const c = cells[i];
    if (c) {
      available.push({ bee: c.bee, gifted: c.gifted, mutation: c.mutation ?? null });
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
      const slot = combo.slots[s];
      const cell = cells[assignment[s]!]!;
      upgradeSteps +=
        (slot.gifted && !cell.gifted ? 1 : 0) +
        (needMut && cell.mutation !== needMut ? 1 : 0);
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
  if (!b) return false;
  return b.placements.some((pl) => pl.cells.every((c) => c < size));
}

/**
 * Counts combos that are already exactly assembled from the hive's existing
 * bees (status 'ready'): giftedness, mutation groups and hive size all match.
 * For combos reachable after gifting/mutating existing bees, use
 * countReachableCombos instead.
 */
export function countBuildableCombos(cells: Cell[], size: number): number {
  let n = 0;
  for (const c of COMBOS) {
    if (comboFitsSize(c, size) && comboAvailability(c, cells, size).buildable) n++;
  }
  return n;
}

/**
 * Counts combos whose required bee species are all present in the hive, so
 * they can be completed by gifting or mutating existing bees (status 'ready'
 * or 'upgradeable') without adding or removing a single bee.
 */
export function countReachableCombos(cells: Cell[], size: number): number {
  let n = 0;
  for (const c of COMBOS) {
    if (comboFitsSize(c, size) && comboAvailability(c, cells, size).status !== 'needs-bees') n++;
  }
  return n;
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
  if (!cell || cell.bee !== slot.bee) return false;
  if (slot.gifted && !cell.gifted) return false;
  if (combo.mutation && cell.mutation !== combo.mutation) return false;
  return true;
}

/** Builds the exact cell value required for a slot, keeping extra stats of a same-bee cell. */
function slotCellValue(
  existing: Cell,
  combo: Combo,
  slot: ComboSlot,
): { cell: NonNullable<Cell>; giftedAdded: number; mutationChanged: number; destroyedMutation: number } {
  const sameBee = existing?.bee === slot.bee;
  const gifted = slot.gifted ? true : sameBee ? !!existing?.gifted : false;
  const mutation = combo.mutation ? combo.mutation : sameBee ? existing?.mutation ?? null : null;
  const prevMut = existing?.mutation ?? null;
  return {
    cell: { bee: slot.bee, gifted, mutation },
    giftedAdded: gifted && !existing?.gifted ? 1 : 0,
    mutationChanged: mutation !== prevMut ? 1 : 0,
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
    const inPlaceCost =
      slotUpgradeCost(slot, work[idx] ?? { bee: '', gifted: false, mutation: null }, needMut) ??
      Infinity;
    let best = -1;
    let bestCost = inPlaceCost;
    for (const j of donorCandidates(i, idx)) {
      const c = slotUpgradeCost(slot, work[j]!, needMut) ?? Infinity;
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
      if (work[idx]!.mutation) destroyedMutations += 1;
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
export function applyComboToCells(cells: Cell[], combo: Combo, size: number, preferred?: ComboPlacement): ApplyComboResult | null {
  const built = BUILT_BY_CODE.get(combo.code);
  if (!built) return null;
  const options = built.placements.filter((pl) => pl.cells.every((c) => c < size));
  if (!options.length) return null;
  const pool = preferred && options.includes(preferred) ? [preferred] : options;
  const plans = pool.map((pl) => planComboStamp(cells, combo, size, pl));
  // Process in descending baseScore order (then the original tie-breakers).
  // Because the active bonus is a fixed +500 and baseScore is non-increasing
  // here, we can stop as soon as we have an active best (no later plan can beat
  // it or win a tie) or when even +500 cannot lift a later plan over the best.
  plans.sort(
    (x, y) =>
      y.baseScore - x.baseScore ||
      x.overwritten - y.overwritten ||
      x.emptyFilled - y.emptyFilled ||
      x.placement.row - y.placement.row ||
      x.placement.col - y.placement.col,
  );
  let best: ComboStampPlan | null = null;
  for (const plan of plans) {
    if (best) {
      if (best.active) break;
      if (plan.baseScore + ACTIVE_BONUS < best.baseScore) break;
    }
    // The stamped combo is only useful if it is actually active afterwards.
    // Greedy active detection prefers bigger combos, so a larger overlapping
    // combo could otherwise "steal" the cells of the shape we just built.
    plan.active = findActiveCombos(plan.cells, size).some((a) => a.code === combo.code);
    if (!best || isBetterPlan(plan, best)) best = plan;
  }
  if (!best) return null;
  return {
    cells: best.cells,
    placement: best.placement,
    matched: best.matched,
    upgraded: best.upgraded,
    giftedAdded: best.giftedAdded,
    mutationChanged: best.mutationChanged,
    destroyedMutations: best.destroyedMutations,
    preservedMutations: best.preservedMutations,
    swapped: best.swapped,
    overwritten: best.overwritten,
    emptyFilled: best.emptyFilled,
    active: !!best.active,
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

/**
 * Sequential step-by-step plan to complete a combo from the bees in the hive.
 * Steps are ordered obtain < gift < apply/reroll mutation < swap, numbered
 * 1..N contiguously, and skip already satisfied slots. Duplicate slots always
 * receive distinct source cells. When placement is supplied, swap steps move
 * the assigned bees from their source cells into the shape.
 */
export function buildComboPlan(
  combo: Combo,
  cells: Cell[],
  size: number,
  placement?: ComboPlacement,
): ComboPlan {
  const av = comboAvailability(combo, cells, size);
  const needMut = combo.mutation ?? null;
  const steps: Omit<ComboPlanStep, 'order'>[] = [];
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
    if (slot.gifted && !cell.gifted) {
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
    if (needMut && cell.mutation !== needMut) {
      const reroll = !!cell.mutation;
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
    if (placement && placement.cells[i] !== src) {
      steps.push({
        action: 'swap',
        slotIdx: i,
        bee: slot.bee,
        from: cell.mutation ?? null,
        to: needMut,
        sourceCellIdx: src,
        treat: null,
        note: `Move from slot ${src + 1} to slot ${placement.cells[i] + 1}`,
      });
    }
  }
  steps.sort(
    (a, b) => ACTION_ORDER[a.action] - ACTION_ORDER[b.action] || a.slotIdx - b.slotIdx,
  );
  return {
    steps: steps.map((s, idx) => ({ ...s, order: idx + 1 })),
    assignment: av.assignment,
  };
}

/** RU label kept for API compatibility; delegates to the localized formatter. */
export function comboNeedsLabel(need: ComboNeed): string {
  return formatComboNeedsLabel(need, 'ru');
}
