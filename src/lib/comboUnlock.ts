import { BEES, lookupBee, type Rarity } from '../data/bees';
import {
  BUILT_COMBOS,
  findActiveCombosDetailed,
  slotFit,
  type BuiltCombo,
  type SlotFit,
} from './combos';
import type { Cell, CellData } from './hive';
import { cellKey } from './hive';
import { planSwaps, type SwapStep } from './solver';

/**
 * Round-trip combo-unlock planner (pure logic, no UI).
 *
 * Model / user-visible assumptions:
 * - Royal Jelly destroys the source bee irreversibly; every acquisition and
 *   restoration therefore consumes one existing bee as fodder (empty slots
 *   cannot be RJ'd) and is priced by the expected number of RJ rolls for the
 *   target species. Event and Common
 *   (Basic) bees cannot be rolled via RJ (Infinity), so they must already be
 *   owned. Rarity odds: Rare 70% / Epic 27% / Legendary 3% / Mythic 0.004%,
 *   uniform within rarity, with no exclusion of the current bee.
 * - Gifted via RJ is 1/250 (multiplies expected rolls by 250); the default
 *   gifted channel is a Star Treat on the acquired bee instead.
 * - Mutations are applied/rerolled with Bitterberries ("Until Mutation").
 *   Default expectedBitterberriesPerMutation = 1000, from
 *   docs/hive-optimizer-plan.md §3.3 (Bitterberry 0.1% → 1/0.001); targeted
 *   group odds are unconfirmed there, so this is a documented lower bound.
 *   honeyPerBitterberry defaults to 0 (berries are not priced in honey).
 * - Slot-Swapper swaps preserve every bee and cost honeyPerTicket each
 *   (default 0: swappers already owned).
 * - Original hive bees are never gifted/mutated in place: that would make the
 *   final hive differ from the start. Originals are only swapped or used as
 *   fodder (and then restored at the return leg). Gifted, mutated and Event
 *   originals are protected from fodder unless allowSacrificeProtected is set.
 * - Blockers are structured codes + parameters so the UI can localize them.
 */

export const DEFAULT_HONEY_PER_ROYAL_JELLY = 1_000_000;
/** docs/hive-optimizer-plan.md §3.3: Bitterberry 0.1% → 1000 per mutation. */
export const DEFAULT_EXPECTED_BITTERBERRIES_PER_MUTATION = 1000;
export const DEFAULT_MAX_EVALUATIONS = 8000;

const RARITY_ROLL_PROB: Partial<Record<Rarity, number>> = {
  Rare: 0.7,
  Epic: 0.27,
  Legendary: 0.03,
  Mythic: 0.00004,
};

const RARITY_COUNTS: Record<string, number> = (() => {
  const counts = Object.create(null) as Record<string, number>;
  for (const bee of BEES) counts[bee.rarity] = (counts[bee.rarity] ?? 0) + 1;
  return counts;
})();

export const GIFTED_RJ_CHANCE = 1 / 250;

/** Default rarity lookup backed by src/data/bees.ts. */
export function rarityOfBee(beeId: string): string {
  return lookupBee(beeId)?.rarity ?? 'Unknown';
}

/**
 * Expected Royal Jelly rolls to obtain a specific species, assuming rarity
 * probabilities Rare 70%, Epic 27%, Legendary 3%, Mythic 0.004% and a uniform
 * pick among the species of that rarity (counts derived from src/data/bees.ts).
 * Common and Event bees (and unknown ids) are not RJ-obtainable → Infinity.
 */
export function expectedRoyalJelliesFor(
  beeId: string,
  rarityOf: (id: string) => string = rarityOfBee,
): number {
  const rarity = rarityOf(beeId);
  const prob = RARITY_ROLL_PROB[rarity as Rarity];
  const count = RARITY_COUNTS[rarity] ?? 0;
  if (!prob || count === 0) return Infinity;
  return count / prob;
}

export interface UnlockPriceParams {
  honeyPerRoyalJelly: number;
  honeyPerStarTreat: number;
  honeyPerBitterberry: number;
  expectedBitterberriesPerMutation: number;
  honeyPerTicket: number;
  giftedChannel: 'starTreat' | 'royalJelly';
}

export interface UnlockOptions extends Partial<UnlockPriceParams> {
  /** Default false: never use gifted/mutated/Event originals as RJ fodder. */
  allowSacrificeProtected?: boolean;
  /** Deterministic work budget: candidate (combo) evaluations per run. */
  maxEvaluations?: number;
}

export type UnlockStep =
  | {
      kind: 'acquire';
      bee: string;
      /** Target giftedness of the acquired bee; RJ rolls include 1/250 only for giftedChannel='royalJelly'. */
      gifted: boolean;
      /** Target mutation group (applied by a following mutate step). */
      mutation: string | null;
      fodderCellIdx: number | null;
      fodderWasOriginal: boolean;
      expectedRoyalJellies: number;
      expectedHoney: number;
      note: string;
    }
  | { kind: 'gift'; cellIdx: number; expectedHoney: number }
  | { kind: 'mutate'; cellIdx: number; mutation: string; expectedHoney: number }
  | { kind: 'swap'; a: number; b: number; honeyPerTicketCost: number }
  | { kind: 'discover'; comboId: string; name: string; cumulativeCount: number }
  | {
      kind: 'restore';
      bee: string;
      gifted: boolean;
      mutation: string | null;
      fodderCellIdx: number | null;
      expectedRoyalJellies: number;
      expectedHoney: number;
    };

export type UnlockBlocker =
  | { code: 'unobtainable-bee'; bee: string; rarity: string; comboId: string }
  | { code: 'protected-fodder' }
  | { code: 'budget-exhausted'; evaluations: number }
  | { code: 'no-feasible-combo'; remaining: number };

export interface UnlockPlan {
  feasible: boolean;
  blockers: UnlockBlocker[];
  steps: UnlockStep[];
  /** Combo ids in discovery order (newly discovered only). */
  discoveries: string[];
  /** Sum of every priced step (RJ, treats, tickets). */
  totalExpectedHoney: number;
  /** Journey + restore RJ rolls. */
  totalExpectedRoyalJellies: number;
  /** RJ rolls spent on journey acquisitions. */
  journeyRoyalJellies: number;
  /** RJ rolls spent restoring destroyed originals. */
  restoreRoyalJellies: number;
  totalSwaps: number;
  finalHiveEqualsStart: boolean;
  evaluations: number;
}

interface Req {
  bee: string;
  gifted: boolean;
  mutation: string | null;
}

interface Token {
  id: number;
  cell: Cell;
  original: boolean;
  originIdx: number;
  originalCell: Cell;
  destroyed: boolean;
}

interface State {
  size: number;
  slots: (number | null)[];
  tokens: Token[];
  /** Token ids of originals destroyed during the journey, in destruction order. */
  destroyedOriginals: number[];
  discovered: Set<string>;
  steps: UnlockStep[];
  discoveries: string[];
  evaluations: number;
  params: UnlockPriceParams;
  allowSacrificeProtected: boolean;
  maxEvaluations: number;
  rarityOf: (id: string) => string;
}

interface Assignment {
  built: BuiltCombo;
  reqs: Req[];
  /** reqIdx -> existing token id, or null when the bee must be acquired. */
  assignedTokens: (number | null)[];
  /** reqIdx -> SlotFit for existing tokens (null for acquisitions). */
  fits: (SlotFit | null)[];
  /** Fodder slot for each acquisition, in req order. */
  fodderSlots: number[];
  /** Acquisition + upgrade + restore-fodder cost, excluding swaps. */
  baseCost: number;
}

interface Candidate {
  assignment: Assignment;
  placement: BuiltCombo['placements'][number];
  placementIndex: number;
  swapCount: number;
  marginalCost: number;
}

const BIG = 1e18;
/** Bound full active-combo rescans per iteration when scoring incidental discoveries. */
const INCIDENTAL_TOP_K = 16;

const BUILT_BY_CODE = new Map(BUILT_COMBOS.map((b) => [b.combo.code, b]));
const COMBO_INDEX_BY_CODE = new Map(BUILT_COMBOS.map((b) => [b.combo.code, b.index]));

function defaultParams(opts: UnlockOptions): UnlockPriceParams {
  return {
    honeyPerRoyalJelly: opts.honeyPerRoyalJelly ?? DEFAULT_HONEY_PER_ROYAL_JELLY,
    honeyPerStarTreat: opts.honeyPerStarTreat ?? 0,
    honeyPerBitterberry: opts.honeyPerBitterberry ?? 0,
    expectedBitterberriesPerMutation:
      opts.expectedBitterberriesPerMutation ?? DEFAULT_EXPECTED_BITTERBERRIES_PER_MUTATION,
    honeyPerTicket: opts.honeyPerTicket ?? 0,
    giftedChannel: opts.giftedChannel ?? 'starTreat',
  };
}

function cloneCell(c: Cell): Cell {
  return c ? { bee: c.bee, gifted: !!c.gifted, mutation: c.mutation ?? null } : null;
}

function cellsOf(state: State): Cell[] {
  return state.slots.map((id) => (id === null ? null : cloneCell(state.tokens[id].cell)));
}

function cloneState(state: State): State {
  return {
    ...state,
    slots: state.slots.slice(),
    tokens: state.tokens.map((t) => ({ ...t, cell: cloneCell(t.cell) })),
    destroyedOriginals: state.destroyedOriginals.slice(),
    discovered: new Set(state.discovered),
    steps: [],
    discoveries: [],
  };
}

function isProtected(state: State, token: Token): boolean {
  if (!token.original || !token.originalCell) return false;
  return (
    token.originalCell.gifted ||
    token.originalCell.mutation !== null ||
    state.rarityOf(token.originalCell.bee) === 'Event'
  );
}

/** Expected RJ rolls and honey to obtain a cell with the given requirements. */
function acquisitionCost(state: State, req: Req): { rolls: number; honey: number } {
  let rolls = expectedRoyalJelliesFor(req.bee, state.rarityOf);
  if (req.gifted && state.params.giftedChannel === 'royalJelly') {
    rolls /= GIFTED_RJ_CHANCE;
  }
  const giftHoney =
    req.gifted && state.params.giftedChannel === 'starTreat'
      ? state.params.honeyPerStarTreat
      : 0;
  const mutationHoney = req.mutation
    ? state.params.expectedBitterberriesPerMutation * state.params.honeyPerBitterberry
    : 0;
  return { rolls, honey: rolls * state.params.honeyPerRoyalJelly + giftHoney + mutationHoney };
}

/** Marginal cost of upgrading an existing token to satisfy req (Infinity when impossible). */
function fitCost(state: State, req: Req, token: Token): number {
  const fit = slotFit(
    { col: 1, row: 1, bee: req.bee, gifted: req.gifted },
    token.cell,
    req.mutation,
  );
  if (!fit.species) return Infinity;
  // Upgrading an original in place would break the round-trip invariant.
  if (token.original && !fit.exact) return Infinity;
  // RJ gifts only during a reroll (which destroys the bee), never in place.
  if (fit.gift && state.params.giftedChannel === 'royalJelly') return Infinity;
  return (
    (fit.gift ? state.params.honeyPerStarTreat : 0) +
    (fit.mutation
      ? state.params.expectedBitterberriesPerMutation * state.params.honeyPerBitterberry
      : 0)
  );
}

/** Expected cost to restore a destroyed original cell (0 for adventure tokens). */
function fodderCost(state: State, token: Token): number {
  if (!token.original) return 0; // adventure bee: no restoration obligation
  if (isProtected(state, token) && !state.allowSacrificeProtected) return Infinity;
  const c = token.originalCell;
  if (!c) return Infinity;
  return acquisitionCost(state, { bee: c.bee, gifted: c.gifted, mutation: c.mutation }).honey;
}

/** Rectangular Hungarian algorithm (min-cost injective assignment, n <= m). */
function minCostAssignment(cost: number[][]): number[] {
  const n = cost.length;
  if (n === 0) return [];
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
 * Cheapest injective assignment of combo slot requirements to current tokens
 * or fresh acquisitions, plus the cheapest distinct fodder slots for those
 * acquisitions (including their restore-cost delta for destroyed originals).
 */
function solveAssignment(state: State, built: BuiltCombo): Assignment | null {
  const reqs: Req[] = built.combo.slots.map((s) => ({
    bee: s.bee,
    gifted: !!s.gifted,
    mutation: built.combo.mutation ?? null,
  }));
  const n = reqs.length;
  const alive: { id: number; slot: number; token: Token }[] = [];
  for (let i = 0; i < state.size; i++) {
    const id = state.slots[i];
    if (id !== null) alive.push({ id, slot: i, token: state.tokens[id] });
  }
  const m = alive.length;
  const cost = Array.from({ length: n }, (_, s) =>
    Array.from({ length: m + n }, (_, c) => {
      if (c < m) {
        const fc = fitCost(state, reqs[s], alive[c].token);
        return Number.isFinite(fc) ? fc : BIG;
      }
      return c - m === s ? acquisitionCost(state, reqs[s]).honey : BIG;
    }),
  );
  const raw = minCostAssignment(cost);
  const assignedTokens: (number | null)[] = Array.from({ length: n }, () => null);
  const fits: (SlotFit | null)[] = Array.from({ length: n }, () => null);
  const acquireReqs: number[] = [];
  let baseCost = 0;
  const usedTokenIds = new Set<number>();
  for (let s = 0; s < n; s++) {
    const col = raw[s];
    if (col < 0 || col >= cost[s].length || cost[s][col] >= BIG / 2) return null;
    if (col < m) {
      const entry = alive[col];
      assignedTokens[s] = entry.id;
      usedTokenIds.add(entry.id);
      fits[s] = slotFit(
        { col: 1, row: 1, bee: reqs[s].bee, gifted: reqs[s].gifted },
        entry.token.cell,
        reqs[s].mutation,
      );
      baseCost += cost[s][col];
    } else {
      acquireReqs.push(s);
      baseCost += cost[s][col];
    }
  }

  // Fodder pool: existing tokens not used by this combo's assignment.
  // Empty slots cannot be RJ fodder: an acquisition always destroys a bee.
  const fodderPool: { slot: number; token: Token; cost: number }[] = [];
  for (let i = 0; i < state.size; i++) {
    const id = state.slots[i];
    if (id === null) continue;
    if (usedTokenIds.has(id)) continue;
    const token = state.tokens[id];
    const fc = fodderCost(state, token);
    if (Number.isFinite(fc)) fodderPool.push({ slot: i, token, cost: fc });
  }
  if (fodderPool.length < acquireReqs.length) return null;
  fodderPool.sort((a, b) => a.cost - b.cost || a.slot - b.slot);

  const fodderSlots: number[] = Array.from({ length: n }, () => -1);
  for (let k = 0; k < acquireReqs.length; k++) {
    fodderSlots[acquireReqs[k]] = fodderPool[k].slot;
    baseCost += fodderPool[k].cost;
  }
  return { built, reqs, assignedTokens, fits, fodderSlots, baseCost };
}

/** Minimal number of pairwise swaps to realize a partial slot permutation. */
function countSwaps(moves: { src: number; dst: number }[]): number {
  const bySrc = new Map<number, number>();
  for (const { src, dst } of moves) bySrc.set(src, dst);
  const visited = new Set<number>();
  let cycles = 0;
  for (const start of bySrc.keys()) {
    if (visited.has(start)) continue;
    const path: number[] = [];
    const inPath = new Set<number>();
    let cur = start;
    while (bySrc.has(cur) && !visited.has(cur) && !inPath.has(cur)) {
      path.push(cur);
      inPath.add(cur);
      cur = bySrc.get(cur)!;
    }
    if (inPath.has(cur)) cycles++;
    for (const p of path) visited.add(p);
  }
  return moves.length - cycles;
}

/** Executable atomic 2-cell swaps realizing the same partial permutation (moves.length - cycles swaps). */
function generateSwaps(moves: { src: number; dst: number }[]): SwapStep[] {
  const bySrc = new Map<number, number>();
  for (const { src, dst } of moves) bySrc.set(src, dst);
  const visited = new Set<number>();
  const out: SwapStep[] = [];
  for (const start of bySrc.keys()) {
    if (visited.has(start)) continue;
    const path: number[] = [];
    const inPath = new Set<number>();
    let cur = start;
    while (bySrc.has(cur) && !visited.has(cur) && !inPath.has(cur)) {
      path.push(cur);
      inPath.add(cur);
      cur = bySrc.get(cur)!;
    }
    if (inPath.has(cur)) {
      // Cycle c0 -> c1 -> ... -> c_{k-1} -> c0: swaps (c_{k-1},c_{k-2}) ... (c1,c0).
      const cycle = path.slice(path.indexOf(cur));
      for (const c of cycle) visited.add(c);
      for (let j = cycle.length - 1; j >= 1; j--) {
        out.push({ a: cycle[j], b: cycle[j - 1] });
      }
    } else {
      // Path s0 -> s1 -> ... -> sL (sL is a pure destination): resolve from tail.
      if (!visited.has(cur)) path.push(cur);
      for (const c of path) visited.add(c);
      for (let k = path.length - 2; k >= 0; k--) {
        out.push({ a: path[k], b: path[k + 1] });
      }
    }
  }
  return out;
}

function movesFor(state: State, assignment: Assignment, placement: number[]): { src: number; dst: number }[] {
  const pos = new Map<number, number>();
  for (let i = 0; i < state.size; i++) {
    const id = state.slots[i];
    if (id !== null) pos.set(id, i);
  }
  const moves: { src: number; dst: number }[] = [];
  for (let s = 0; s < assignment.reqs.length; s++) {
    const id = assignment.assignedTokens[s];
    const src = id !== null ? pos.get(id) : assignment.fodderSlots[s];
    if (src === undefined || src < 0) return [];
    const dst = placement[s];
    if (src !== dst) moves.push({ src, dst });
  }
  return moves;
}

function compareCandidates(x: Candidate, y: Candidate): number {
  return (
    x.marginalCost - y.marginalCost ||
    x.assignment.built.index - y.assignment.built.index ||
    x.placementIndex - y.placementIndex
  );
}

/**
 * Applies a candidate to state (or a clone), emitting steps when emit is
 * true. Returns the newly discovered combo codes (target first, then
 * incidentals in canonical combo order), or null if greedy active detection
 * does not report the target combo as active.
 */
function applyCandidate(state: State, candidate: Candidate, emit: boolean): string[] | null {
  const { assignment, placement } = candidate;
  const { params } = state;
  const mutationHoney =
    params.expectedBitterberriesPerMutation * params.honeyPerBitterberry;

  for (let s = 0; s < assignment.reqs.length; s++) {
    if (assignment.assignedTokens[s] !== null) continue;
    const req = assignment.reqs[s];
    const fodderIdx = assignment.fodderSlots[s];
    const fodderId = state.slots[fodderIdx];
    let fodderWasOriginal = false;
    if (fodderId !== null) {
      const fodderToken = state.tokens[fodderId];
      fodderToken.destroyed = true;
      if (fodderToken.original) {
        fodderWasOriginal = true;
        state.destroyedOriginals.push(fodderId);
      }
    }
    const { rolls } = acquisitionCost(state, req);
    const newId = state.tokens.length;
    const acquiredGifted = req.gifted && params.giftedChannel === 'royalJelly';
    state.tokens.push({
      id: newId,
      cell: { bee: req.bee, gifted: acquiredGifted, mutation: null },
      original: false,
      originIdx: -1,
      originalCell: null,
      destroyed: false,
    });
    state.slots[fodderIdx] = newId;
    if (emit) {
      const notes: string[] = [`Roll ${req.bee} via Royal Jelly`];
      if (req.gifted) {
        notes.push(
          params.giftedChannel === 'royalJelly'
            ? 'gifted (1/250 per roll)'
            : 'gift with Star Treat',
        );
      }
      if (req.mutation) notes.push(`mutate to ${req.mutation} with Bitterberries`);
      state.steps.push({
        kind: 'acquire',
        bee: req.bee,
        gifted: req.gifted,
        mutation: req.mutation,
        fodderCellIdx: fodderIdx,
        fodderWasOriginal,
        expectedRoyalJellies: rolls,
        expectedHoney: rolls * params.honeyPerRoyalJelly,
        note: notes.join('; '),
      });
    }
  }

  for (let s = 0; s < assignment.reqs.length; s++) {
    const id = assignment.assignedTokens[s];
    const req = assignment.reqs[s];
    const fit = assignment.fits[s];
    const needGift = id === null
      ? req.gifted && params.giftedChannel === 'starTreat'
      : !!fit?.gift;
    const needMutation = id === null ? req.mutation !== null : !!fit?.mutation;
    if (!needGift && !needMutation) continue;
    const token = state.tokens[id === null ? state.slots[assignment.fodderSlots[s]]! : id];
    if (!token.cell) continue;
    const slotIdx = id === null ? assignment.fodderSlots[s] : state.slots.indexOf(id);
    if (needGift) {
      token.cell = { ...token.cell, gifted: true };
      if (emit) {
        state.steps.push({
          kind: 'gift',
          cellIdx: slotIdx,
          expectedHoney: params.honeyPerStarTreat,
        });
      }
    }
    if (needMutation) {
      token.cell = { ...token.cell, mutation: req.mutation };
      if (emit) {
        state.steps.push({
          kind: 'mutate',
          cellIdx: slotIdx,
          mutation: req.mutation!,
          expectedHoney: mutationHoney,
        });
      }
    }
  }

  const moves = movesFor(state, assignment, placement.cells);
  const swaps = generateSwaps(moves);
  for (const { a, b } of swaps) {
    const ta = state.slots[a];
    state.slots[a] = state.slots[b];
    state.slots[b] = ta;
    if (emit) {
      state.steps.push({ kind: 'swap', a, b, honeyPerTicketCost: params.honeyPerTicket });
    }
  }

  const active = findActiveCombosDetailed(cellsOf(state), state.size).active;
  const activeCodes = new Set(active.map((a) => a.code));
  const targetCode = assignment.built.combo.code;
  if (!activeCodes.has(targetCode) || state.discovered.has(targetCode)) return null;
  const incidentals = active
    .map((a) => a.code)
    .filter((code) => code !== targetCode && !state.discovered.has(code))
    .sort((a, b) => (COMBO_INDEX_BY_CODE.get(a) ?? 0) - (COMBO_INDEX_BY_CODE.get(b) ?? 0));
  const credited = [targetCode, ...incidentals];
  for (const code of credited) {
    state.discovered.add(code);
    if (emit) {
      state.discoveries.push(code);
      state.steps.push({
        kind: 'discover',
        comboId: code,
        name: BUILT_BY_CODE.get(code)?.combo.name ?? code,
        cumulativeCount: state.discovered.size,
      });
    }
  }
  return credited;
}

/** Restores every destroyed original onto an adventure/empty slot, then swaps back to start. */
function finishJourney(state: State, start: CellData[]): void {
  const { params } = state;

  while (state.destroyedOriginals.length > 0) {
    // Restore fodder must be an adventure bee (never another unrestored original).
    const available: number[] = [];
    for (let i = 0; i < state.size; i++) {
      const id = state.slots[i];
      if (id !== null && !state.tokens[id].original) available.push(i);
    }
    if (!available.length) break; // Should not happen: each destroyed original left an adventure token.

    let best: { ledgerIdx: number; fodderIdx: number; credited: string[] } | null = null;
    for (let ledgerIdx = 0; ledgerIdx < state.destroyedOriginals.length; ledgerIdx++) {
      const tokenId = state.destroyedOriginals[ledgerIdx];
      const original = state.tokens[tokenId].originalCell!;
      // Try the exact start position first, then a bounded set of cheap fodder slots.
      const options = available.slice(0, 8);
      if (available.includes(state.tokens[tokenId].originIdx)) {
        const origin = state.tokens[tokenId].originIdx;
        const without = options.filter((i) => i !== origin);
        options.splice(0, options.length, origin, ...without);
      }
      for (const fodderIdx of options) {
        const probe = cloneState(state);
        const fodderId = probe.slots[fodderIdx];
        if (fodderId !== null) probe.tokens[fodderId].destroyed = true;
        probe.tokens[tokenId].cell = cloneCell(original);
        probe.tokens[tokenId].destroyed = false;
        probe.slots[fodderIdx] = tokenId;
        probe.destroyedOriginals.splice(ledgerIdx, 1);
        const active = findActiveCombosDetailed(cellsOf(probe), probe.size).active;
        const credited = active
          .map((a) => a.code)
          .filter((code) => !state.discovered.has(code))
          .sort((a, b) => (COMBO_INDEX_BY_CODE.get(a) ?? 0) - (COMBO_INDEX_BY_CODE.get(b) ?? 0));
        if (
          !best ||
          credited.length > best.credited.length ||
          (credited.length === best.credited.length &&
            (ledgerIdx < best.ledgerIdx ||
              (ledgerIdx === best.ledgerIdx && fodderIdx < best.fodderIdx)))
        ) {
          best = { ledgerIdx, fodderIdx, credited };
        }
      }
    }
    if (!best) break;
    const tokenId = state.destroyedOriginals[best.ledgerIdx];
    const token = state.tokens[tokenId];
    const original = token.originalCell!;
    const fodderIdx = best.fodderIdx;
    const fodderId = state.slots[fodderIdx];
    if (fodderId !== null) state.tokens[fodderId].destroyed = true;
    token.cell = cloneCell(original);
    token.destroyed = false;
    state.slots[fodderIdx] = tokenId;
    state.destroyedOriginals.splice(best.ledgerIdx, 1);

    const { rolls, honey } = acquisitionCost(state, {
      bee: original.bee,
      gifted: original.gifted,
      mutation: original.mutation,
    });
    state.steps.push({
      kind: 'restore',
      bee: original.bee,
      gifted: original.gifted,
      mutation: original.mutation,
      fodderCellIdx: fodderIdx,
      expectedRoyalJellies: rolls,
      expectedHoney: honey,
    });
    for (const code of best.credited) {
      state.discovered.add(code);
      state.discoveries.push(code);
      state.steps.push({
        kind: 'discover',
        comboId: code,
        name: BUILT_BY_CODE.get(code)?.combo.name ?? code,
        cumulativeCount: state.discovered.size,
      });
    }
  }

  // Every destroyed original left one adventure token, and every restore
  // consumes one, so no adventure tokens remain once the ledger is empty.
  const targetCells: Cell[] = start.map((c) => (c ? cloneCell(c) : null));
  const result = planSwaps(cellsOf(state), targetCells, state.size);
  if (result.feasible) {
    for (const swap of result.swaps) {
      state.steps.push({
        kind: 'swap',
        a: swap.a,
        b: swap.b,
        honeyPerTicketCost: params.honeyPerTicket,
      });
      const ta = state.slots[swap.a];
      state.slots[swap.a] = state.slots[swap.b];
      state.slots[swap.b] = ta;
    }
  }
}

function collectBlockers(state: State, goal: number, budgetHit: boolean): UnlockBlocker[] {
  const blockers: UnlockBlocker[] = [];
  const aliveSpecies = new Set<string>();
  let hasFreeFodder = false;
  for (let i = 0; i < state.size; i++) {
    const id = state.slots[i];
    if (id === null) continue;
    const token = state.tokens[id];
    if (token.cell) aliveSpecies.add(token.cell.bee);
    if (!token.original || !isProtected(state, token) || state.allowSacrificeProtected) {
      hasFreeFodder = true;
    }
  }
  const seen = new Set<string>();
  for (const b of BUILT_COMBOS) {
    if (b.minMaxCell >= state.size || state.discovered.has(b.combo.code)) continue;
    for (const slot of b.combo.slots) {
      if (aliveSpecies.has(slot.bee)) continue;
      if (Number.isFinite(expectedRoyalJelliesFor(slot.bee, state.rarityOf))) continue;
      if (seen.has(slot.bee)) continue;
      seen.add(slot.bee);
      blockers.push({
        code: 'unobtainable-bee',
        bee: slot.bee,
        rarity: state.rarityOf(slot.bee),
        comboId: b.combo.code,
      });
    }
  }
  if (!hasFreeFodder) blockers.push({ code: 'protected-fodder' });
  if (budgetHit) blockers.push({ code: 'budget-exhausted', evaluations: state.evaluations });
  if (!blockers.length) {
    blockers.push({ code: 'no-feasible-combo', remaining: goal - state.discovered.size });
  }
  return blockers;
}

/**
 * Plans a cheapest deterministic round-trip journey that discovers
 * targetAdditionalDiscovered new combos from start and returns the hive to
 * its exact starting multiset and positions (swaps only on the return leg).
 */
export function planComboUnlock(
  start: CellData[],
  alreadyDiscovered: ReadonlySet<string>,
  targetAdditionalDiscovered: number,
  opts: UnlockOptions = {},
): UnlockPlan {
  const size = start.length;
  const known = new Set(BUILT_BY_CODE.keys());
  const discovered = new Set<string>();
  for (const code of alreadyDiscovered) if (known.has(code)) discovered.add(code);

  const state: State = {
    size,
    slots: start.map((c, i) => (c ? i : null)),
    tokens: start.map((c, i) => ({
      id: i,
      cell: cloneCell(c),
      original: true,
      originIdx: i,
      originalCell: cloneCell(c),
      destroyed: false,
    })),
    destroyedOriginals: [],
    discovered,
    steps: [],
    discoveries: [],
    evaluations: 0,
    params: defaultParams(opts),
    allowSacrificeProtected: opts.allowSacrificeProtected ?? false,
    maxEvaluations: Math.max(1, Math.floor(opts.maxEvaluations ?? DEFAULT_MAX_EVALUATIONS)),
    rarityOf: rarityOfBee,
  };

  const goal = discovered.size + Math.max(0, Math.floor(targetAdditionalDiscovered));
  const builtForSize = BUILT_COMBOS.map((b) => ({
    built: b,
    placements: b.placements.filter((pl) => pl.cells.every((c) => c < size)),
  })).filter((e) => e.placements.length > 0);

  let budgetHit = false;
  while (state.discovered.size < goal) {
    const candidates: Candidate[] = [];
    for (const { built, placements } of builtForSize) {
      if (state.evaluations >= state.maxEvaluations) {
        budgetHit = true;
        break;
      }
      if (state.discovered.has(built.combo.code)) continue;
      state.evaluations++;
      const assignment = solveAssignment(state, built);
      if (!assignment) continue;
      let bestForCombo: Candidate | null = null;
      for (let pi = 0; pi < placements.length; pi++) {
        const placement = placements[pi];
        const moves = movesFor(state, assignment, placement.cells);
        const swapCount = countSwaps(moves);
        const marginalCost = assignment.baseCost + swapCount * state.params.honeyPerTicket;
        if (
          !bestForCombo ||
          marginalCost < bestForCombo.marginalCost ||
          (marginalCost === bestForCombo.marginalCost && pi < bestForCombo.placementIndex)
        ) {
          bestForCombo = {
            assignment,
            placement,
            placementIndex: pi,
            swapCount,
            marginalCost,
          };
        }
      }
      if (bestForCombo && Number.isFinite(bestForCombo.marginalCost)) {
        candidates.push(bestForCombo);
      }
    }
    if (budgetHit) break;
    candidates.sort(compareCandidates);
    if (!candidates.length) break;

    // Score the cheapest candidates by marginal cost per new discovery
    // (target + incidental combos), with deterministic tie-breakers.
    let best: { candidate: Candidate; score: number } | null = null;
    for (const candidate of candidates.slice(0, INCIDENTAL_TOP_K)) {
      const probe = cloneState(state);
      const credited = applyCandidate(probe, candidate, false);
      if (!credited) continue;
      const score = candidate.marginalCost / Math.max(1, credited.length);
      if (
        !best ||
        score < best.score - 1e-9 ||
        (Math.abs(score - best.score) <= 1e-9 && compareCandidates(candidate, best.candidate) < 0)
      ) {
        best = { candidate, score };
      }
      if (best.score === candidate.marginalCost && candidate === candidates[0]) break;
    }
    if (!best) break;
    applyCandidate(state, best.candidate, true);
  }

  finishJourney(state, start);

  // state already reflects every emitted swap; compare its cells to start.
  const finalCells = cellsOf(state);
  const finalHiveEqualsStart = finalCells.every(
    (c, i) => cellKey(c) === cellKey(start[i] ?? null),
  );

  let totalExpectedHoney = 0;
  let journeyRoyalJellies = 0;
  let restoreRoyalJellies = 0;
  let totalSwaps = 0;
  for (const step of state.steps) {
    switch (step.kind) {
      case 'acquire':
        totalExpectedHoney += step.expectedHoney;
        journeyRoyalJellies += step.expectedRoyalJellies;
        break;
      case 'gift':
      case 'mutate':
        totalExpectedHoney += step.expectedHoney;
        break;
      case 'restore':
        totalExpectedHoney += step.expectedHoney;
        restoreRoyalJellies += step.expectedRoyalJellies;
        break;
      case 'swap':
        totalExpectedHoney += step.honeyPerTicketCost;
        totalSwaps++;
        break;
      case 'discover':
        break;
    }
  }

  const feasible = state.discovered.size >= goal;
  return {
    feasible,
    blockers: feasible ? [] : collectBlockers(state, goal, budgetHit),
    steps: state.steps,
    discoveries: state.discoveries,
    totalExpectedHoney,
    totalExpectedRoyalJellies: journeyRoyalJellies + restoreRoyalJellies,
    journeyRoyalJellies,
    restoreRoyalJellies,
    totalSwaps,
    finalHiveEqualsStart,
    evaluations: state.evaluations,
  };
}