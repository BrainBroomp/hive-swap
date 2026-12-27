import type { Cell } from "./hive";
import { EMPTY_KEY, MAX_SIZE, cellKey } from "./hive";
import {
  SOLVER_LIMITS,
  SearchAborted,
  buildContext,
  totalWeight,
  validateBudget,
  type AbortReason,
  type KeyCount,
  type PlanOptions,
  type PlanResult,
  type SwapStep,
} from "./solverGraph";
import { reconstruct, solveExact } from "./solverExact";
import { heuristicPack, placementPlan } from "./solverHeuristic";

export { SOLVER_LIMITS, PACK_INVARIANT_HOLDS, simulateStates } from "./solverGraph";
export type {
  SwapStep,
  KeyCount,
  MultisetDiff,
  AbortReason,
  PlanOptions,
  PlanResult,
} from "./solverGraph";

/**
 * Computes the minimum number of Slot-Swapper uses (pairwise swaps of two
 * slots) needed to turn `current` into `target`, or explains why it is
 * impossible because the bee multisets differ.
 *
 * Model: each misplaced cell i is a directed edge type(c[i]) -> type(t[i]).
 * Because both multisets are equal, every token type has equal in/out degree,
 * so the edges decompose into directed cycles. A cycle with L edges is fixed in
 * L-1 swaps, hence swaps = E - (#cycles) and minimising swaps means maximising
 * the number of edge-disjoint cycles. Duplicate bees are fully supported.
 *
 * Cell keys are interned to small integer IDs at entry; all internal search
 * state is integer-based. 2-cycles are peeled greedily (always optimal), then
 * an exact branch-and-bound maximum cycle packing runs under a deterministic
 * state budget (`exactBudget`, primary) with a wall-clock safety valve
 * (`timeBudgetMs`). `exact` is true only if that search completed; otherwise
 * a valid greedy + bounded local 2-opt heuristic plan is returned with
 * `exact: false` and `abortReason` recording why. Infeasible cases (multiset
 * mismatch) always return `exact: true, abortReason: "exact"`.
 *
 * `size` must be an integer in [0, MAX_SIZE] (50) and both arrays must have
 * at least `size` entries. Arrays longer than `size` are accepted: only the
 * first `size` cells are considered (callers legitimately pass 50-length
 * arrays with size 25..50). Every returned plan is post-verified by simulating
 * its swaps on interned keys and checking its accounting invariants; if
 * verification ever fails, a trivially-valid placement plan is returned with
 * `exact: false, abortReason: "verification"`.
 */
export function planSwaps(
  current: Cell[],
  target: Cell[],
  size: number,
  options: PlanOptions = {},
): PlanResult {
  if (!Number.isInteger(size) || size < 0 || size > MAX_SIZE) {
    throw new RangeError(
      `planSwaps: size must be an integer in [0, ${MAX_SIZE}], got ${size}`,
    );
  }
  if (current.length < size || target.length < size) {
    throw new RangeError(
      `planSwaps: current/target arrays must have at least ${size} cells (got ${current.length}/${target.length})`,
    );
  }
  const timeBudgetMs = validateBudget(
    "timeBudgetMs",
    options.timeBudgetMs,
    SOLVER_LIMITS.DEFAULT_TIME_BUDGET_MS,
  );
  const exactBudget = validateBudget(
    "exactBudget",
    options.exactBudget,
    SOLVER_LIMITS.DEFAULT_EXACT_BUDGET,
  );

  const n = size;
  const curKeys: string[] = new Array(n);
  const tgtKeys: string[] = new Array(n);
  const curCount = new Map<string, number>();
  const tgtCount = new Map<string, number>();
  let matched = 0;

  for (let i = 0; i < n; i++) {
    const ck = cellKey(current[i] ?? null);
    const tk = cellKey(target[i] ?? null);
    curKeys[i] = ck;
    tgtKeys[i] = tk;
    curCount.set(ck, (curCount.get(ck) ?? 0) + 1);
    tgtCount.set(tk, (tgtCount.get(tk) ?? 0) + 1);
    if (ck === tk) matched++;
  }

  const missing: KeyCount[] = [];
  const extra: KeyCount[] = [];
  const keys = new Set<string>([...curCount.keys(), ...tgtCount.keys()]);
  for (const key of keys) {
    if (key === EMPTY_KEY) continue;
    const c = curCount.get(key) ?? 0;
    const t = tgtCount.get(key) ?? 0;
    if (t > c) missing.push({ key, count: t - c });
    else if (c > t) extra.push({ key, count: c - t });
  }
  const byKey = (a: KeyCount, b: KeyCount) =>
    b.count - a.count || a.key.localeCompare(b.key);
  missing.sort(byKey);
  extra.sort(byKey);

  if (missing.length || extra.length) {
    return {
      feasible: false,
      diff: { missing, extra },
      swaps: [],
      mismatched: n - matched,
      matched,
      cycleCount: 0,
      cycleSizes: [],
      exact: true,
      abortReason: "exact",
    };
  }

  // --- Intern cell keys and build the mismatch multigraph -----------------
  const typeId = new Map<string, number>();
  const intern = (key: string): number => {
    let id = typeId.get(key);
    if (id === undefined) {
      id = typeId.size;
      typeId.set(key, id);
    }
    return id;
  };
  const stride = 2 * n + 1;
  const buckets = new Map<number, number[]>();
  let mismatched = 0;
  for (let i = 0; i < n; i++) {
    if (curKeys[i] === tgtKeys[i]) continue;
    mismatched++;
    const u = intern(curKeys[i]);
    const v = intern(tgtKeys[i]);
    const ek = u * stride + v;
    const list = buckets.get(ek);
    if (list) list.push(i);
    else buckets.set(ek, [i]);
  }

  interface RawCycle {
    positions: number[];
  }
  const cyclesOut: RawCycle[] = [];

  // --- Step 1: greedily peel all 2-cycles (always optimal) ----------------
  const pairKeys = [...buckets.keys()];
  const visitedPairs = new Set<number>();
  for (const ek of pairKeys) {
    const u = Math.floor(ek / stride);
    const v = ek - u * stride;
    const pairId = u < v ? u * stride + v : v * stride + u;
    if (visitedPairs.has(pairId)) continue;
    visitedPairs.add(pairId);
    const fwd = buckets.get(u * stride + v);
    const bwd = buckets.get(v * stride + u);
    if (!fwd || !bwd) continue;
    const m = Math.min(fwd.length, bwd.length);
    for (let i = 0; i < m; i++) {
      cyclesOut.push({ positions: [fwd.pop()!, bwd.pop()!] });
    }
  }

  // --- Step 2: remaining edges (no 2-cycles) -> cycle packing -------------
  const euList: number[] = [];
  const evList: number[] = [];
  const initCounts: number[] = [];
  const bucketOfType: number[][] = [];
  for (const [ek, list] of buckets) {
    if (!list.length) continue;
    const u = Math.floor(ek / stride);
    const v = ek - u * stride;
    euList.push(u);
    evList.push(v);
    initCounts.push(list.length);
    bucketOfType.push(list);
  }
  const T = euList.length;
  const V = typeId.size;
  const totalEdges = initCounts.reduce((a, b) => a + b, 0);

  const sortCycles = (): void => {
    const keyed = cyclesOut.map((c) => ({
      cycle: c,
      minPos: Math.min(...c.positions),
    }));
    keyed.sort(
      (a, b) =>
        a.cycle.positions.length - b.cycle.positions.length ||
        a.minPos - b.minPos,
    );
    cyclesOut.length = 0;
    for (const k of keyed) cyclesOut.push(k.cycle);
  };

  let result: PlanResult;
  if (T > 0) {
    const eu = Int32Array.from(euList);
    const ev = Int32Array.from(evList);
    const outAdj: number[][] = Array.from({ length: V }, () => []);
    for (let t = 0; t < T; t++) outAdj[eu[t]].push(t);

    const deadline = performance.now() + timeBudgetMs;
    const maxStates = Math.min(
      Math.floor(exactBudget),
      SOLVER_LIMITS.MAX_EXACT_STATES,
    );

    let typeCycles: number[][] | null;
    let abortReason: AbortReason = "exact";
    try {
      const ctx = buildContext(V, T, eu, ev, outAdj, deadline, maxStates);
      const counts = Uint8Array.from(initCounts);
      const initSum = totalWeight(ctx, counts);
      solveExact(ctx, counts, totalEdges, initSum);
      typeCycles = reconstruct(ctx, counts, totalEdges);
    } catch (e) {
      if (!(e instanceof SearchAborted)) throw e;
      abortReason = e.reason;
      try {
        typeCycles = heuristicPack(
          V,
          T,
          eu,
          ev,
          outAdj,
          Uint8Array.from(initCounts),
          totalEdges,
          performance.now() + SOLVER_LIMITS.HEURISTIC_SAFETY_VALVE_MS,
        );
      } catch (e2) {
        if (!(e2 instanceof SearchAborted)) throw e2;
        typeCycles = null;
        abortReason = "heuristic";
      }
    }

    if (typeCycles !== null) {
      try {
        for (const cyc of typeCycles) {
          const positions: number[] = [];
          for (const t of cyc) {
            const p = bucketOfType[t].pop();
            if (p === undefined) throw new SearchAborted("invalid-graph");
            positions.push(p);
          }
          cyclesOut.push({ positions });
        }
      } catch (e) {
        if (!(e instanceof SearchAborted)) throw e;
        cyclesOut.length = 0;
        typeCycles = null;
        abortReason = "heuristic";
      }
    }

    if (typeCycles !== null) {
      sortCycles();
      result = finish(matched, mismatched, cyclesOut, abortReason);
    } else {
      result = placementPlan(
        curKeys,
        tgtKeys,
        n,
        matched,
        mismatched,
        abortReason,
      );
    }
  } else {
    sortCycles();
    result = finish(matched, mismatched, cyclesOut, "exact");
  }

  // Cheap O(n) post-condition: verify swap indices, cycle accounting, and
  // simulate the plan on interned keys. Never return an invalid plan.
  if (!verifyPlan(curKeys, tgtKeys, n, result)) {
    result = placementPlan(
      curKeys,
      tgtKeys,
      n,
      matched,
      mismatched,
      "verification",
    );
    if (!verifyPlan(curKeys, tgtKeys, n, result)) {
      throw new Error("Swap solver: placement fallback failed verification");
    }
  }
  return result;
}

function finish(
  matched: number,
  mismatched: number,
  cycles: { positions: number[] }[],
  abortReason: AbortReason,
): PlanResult {
  const swaps: SwapStep[] = [];
  const cycleSizes: number[] = [];
  for (const cyc of cycles) {
    const p = cyc.positions;
    cycleSizes.push(p.length);
    // A cycle v0->v1->...->v(k-1)->v0 stored as positions p0..p(k-1):
    // swap(p0,p1), swap(p1,p2), ... resolves the whole cycle in k-1 swaps.
    for (let j = 0; j + 1 < p.length; j++) {
      swaps.push({ a: p[j], b: p[j + 1] });
    }
  }
  return {
    feasible: true,
    diff: { missing: [], extra: [] },
    swaps,
    mismatched,
    matched,
    cycleCount: cycles.length,
    cycleSizes,
    exact: abortReason === "exact",
    abortReason,
  };
}

/**
 * Interns keys to integer IDs and checks swap indices, cycle accounting, and
 * that applying `swaps` turns `curKeys[0..n)` into `tgtKeys[0..n)`.
 * O(n + swaps.length).
 */
/** Exported for invariant testing; callers normally use planSwaps. */
export function verifyPlan(
  curKeys: string[],
  tgtKeys: string[],
  n: number,
  result: PlanResult,
): boolean {
  const { swaps, cycleCount, cycleSizes, matched, mismatched, diff } = result;
  if (
    !Number.isInteger(matched) ||
    !Number.isInteger(mismatched) ||
    !Number.isInteger(cycleCount) ||
    matched < 0 ||
    mismatched < 0 ||
    cycleCount < 0 ||
    matched + mismatched !== n ||
    diff.missing.length !== 0 ||
    diff.extra.length !== 0 ||
    cycleSizes.length !== cycleCount ||
    swaps.length !== mismatched - cycleCount ||
    result.exact !== (result.abortReason === "exact")
  ) {
    return false;
  }
  let totalCycleSize = 0;
  for (const size of cycleSizes) {
    if (!Number.isInteger(size) || size < 2) return false;
    totalCycleSize += size;
  }
  if (totalCycleSize !== mismatched) return false;

  const ids = new Map<string, number>();
  let next = 0;
  const id = (key: string): number => {
    let v = ids.get(key);
    if (v === undefined) {
      v = next++;
      ids.set(key, v);
    }
    return v;
  };
  const cur = new Int32Array(n);
  const tgt = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    cur[i] = id(curKeys[i]);
    tgt[i] = id(tgtKeys[i]);
  }
  for (const { a, b } of swaps) {
    if (
      !Number.isInteger(a) ||
      !Number.isInteger(b) ||
      a < 0 ||
      a >= n ||
      b < 0 ||
      b >= n
    ) {
      return false;
    }
    const tmp = cur[a];
    cur[a] = cur[b];
    cur[b] = tmp;
  }
  for (let i = 0; i < n; i++) if (cur[i] !== tgt[i]) return false;
  return true;
}

/** Applies swaps in order and returns the resulting cells (does not mutate input). */
export function applySwaps(
  cells: Cell[],
  swaps: SwapStep[],
  upTo = swaps.length,
): Cell[] {
  const out = cells.slice();
  const n = Math.min(upTo, swaps.length);
  for (let i = 0; i < n; i++) {
    const { a, b } = swaps[i];
    const tmp = out[a];
    out[a] = out[b];
    out[b] = tmp;
  }
  return out;
}
