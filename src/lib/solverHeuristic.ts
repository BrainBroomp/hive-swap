import {
  SOLVER_LIMITS,
  SearchAborted,
  type AbortReason,
  type Graph,
  type PlanResult,
  type SwapStep,
  activeOutDegrees,
  applyCycle,
  buildContext,
  degreeScore,
  shortestCycleThrough,
  totalWeight,
} from "./solverGraph";
import { reconstruct, solveExact } from "./solverExact";

/**
 * Valid fallback when the exact search hits its budget: greedy shortest-cycle
 * peeling followed by a bounded 2-opt style local improvement that replaces
 * pairs of cycles by a locally optimal re-packing whenever that yields more
 * cycles. Each 2-opt candidate builds a context over only the local subgraph
 * of the two cycles, not the global graph.
 */
export function heuristicPack(
  V: number,
  T: number,
  eu: Int32Array,
  ev: Int32Array,
  outAdj: number[][],
  counts: Uint8Array,
  total: number,
  deadline: number,
): number[][] {
  const graph: Graph = { V, T, eu, ev, outAdj };
  const cycles: number[][] = [];
  let rem = total;
  let peelStates = 0;
  while (rem > 0) {
    if (++peelStates > total || performance.now() > deadline)
      throw new SearchAborted(
        peelStates > total ? "state-budget" : "time-budget",
      );
    // Greedy shortest-cycle peeling: pick the shortest cycle over all active
    // edge types (ties broken by highest degree of involved types).
    const deg = activeOutDegrees(graph, counts);
    let bestCyc: number[] | null = null;
    let bestLen = Infinity;
    let bestDeg = -1;
    for (let t = 0; t < T; t++) {
      if (counts[t] <= 0) continue;
      const cyc = shortestCycleThrough(graph, t, counts);
      if (!cyc) continue;
      const d = degreeScore(graph, deg, cyc);
      if (cyc.length < bestLen || (cyc.length === bestLen && d > bestDeg)) {
        bestCyc = cyc;
        bestLen = cyc.length;
        bestDeg = d;
      }
    }
    if (!bestCyc) break;
    applyCycle(counts, bestCyc, 1);
    rem -= bestCyc.length;
    cycles.push(bestCyc);
  }
  // Completeness assertion: the balanced mismatch graph must be fully covered.
  if (rem !== 0) throw new SearchAborted("invalid-graph");

  // Bounded 2-opt: try re-packing the edge union of every pair of cycles on
  // its own small subgraph.
  const localDeadline = deadline;
  const localOfType = new Int32Array(T);
  const localOfVertex = new Int32Array(V);
  let pairs = 0;
  for (
    let pass = 0;
    pass < SOLVER_LIMITS.TWO_OPT_MAX_PASSES &&
    pairs < SOLVER_LIMITS.TWO_OPT_MAX_PAIRS &&
    performance.now() < localDeadline;
    pass++
  ) {
    let improved = false;
    for (
      let i = 0;
      i < cycles.length &&
      pairs < SOLVER_LIMITS.TWO_OPT_MAX_PAIRS &&
      performance.now() < localDeadline;
      i++
    ) {
      for (
        let j = i + 1;
        j < cycles.length &&
        pairs < SOLVER_LIMITS.TWO_OPT_MAX_PAIRS &&
        performance.now() < localDeadline;
        j++
      ) {
        pairs++;
        localOfType.fill(-1);
        localOfVertex.fill(-1);
        const localEu: number[] = [];
        const localEv: number[] = [];
        const globalType: number[] = [];
        const localCountList: number[] = [];
        let localV = 0;
        const addType = (t: number): void => {
          if (localOfType[t] !== -1) return;
          const u = eu[t];
          const v = ev[t];
          if (localOfVertex[u] === -1) localOfVertex[u] = localV++;
          if (localOfVertex[v] === -1) localOfVertex[v] = localV++;
          localOfType[t] = localEu.length;
          localEu.push(localOfVertex[u]);
          localEv.push(localOfVertex[v]);
          globalType.push(t);
          localCountList.push(0);
        };
        for (const t of cycles[i]) addType(t);
        for (const t of cycles[j]) addType(t);
        const localCounts = Uint8Array.from(localCountList);
        for (const t of cycles[i]) localCounts[localOfType[t]]++;
        for (const t of cycles[j]) localCounts[localOfType[t]]++;
        const localT = localEu.length;
        const localTotal = cycles[i].length + cycles[j].length;
        const localOutAdj: number[][] = Array.from(
          { length: localV },
          () => [],
        );
        for (let lt = 0; lt < localT; lt++) localOutAdj[localEu[lt]].push(lt);
        try {
          const localCtx = buildContext(
            localV,
            localT,
            Int32Array.from(localEu),
            Int32Array.from(localEv),
            localOutAdj,
            localDeadline,
            SOLVER_LIMITS.TWO_OPT_LOCAL_STATES,
          );
          solveExact(
            localCtx,
            localCounts,
            localTotal,
            totalWeight(localCtx, localCounts),
          );
          const better = reconstruct(localCtx, localCounts, localTotal);
          if (better.length > 2) {
            const toGlobal = (cyc: number[]): number[] =>
              cyc.map((lt) => globalType[lt]);
            cycles[i] = toGlobal(better[0]);
            cycles[j] = toGlobal(better[1]);
            for (let k = 2; k < better.length; k++)
              cycles.push(toGlobal(better[k]));
            improved = true;
            break;
          }
        } catch (e) {
          if (!(e instanceof SearchAborted)) throw e;
          // Local improvement is optional; keep the current pair on abort.
        }
      }
      if (improved) break;
    }
    if (!improved) break;
  }
  return cycles;
}

/**
 * Trivially-valid last-resort placement plan: for i = 0..n-1, if
 * cur[i] != tgt[i], find j > i holding tgt[i] (and still misplaced, so no
 * already-fixed position is broken) and swap(i, j). Equal multisets guarantee
 * such a j exists; each swap fixes i permanently, so the plan is always valid
 * but possibly non-minimal.
 *
 * `cycleCount` is set to `mismatched - swaps.length` (the number of cycles
 * implied by this placement decomposition) so the accounting identity
 * `swaps.length === mismatched - cycleCount` holds; `cycleSizes` are the
 * sizes of the implied cycle components.
 */
export function placementPlan(
  curKeys: string[],
  tgtKeys: string[],
  n: number,
  matched: number,
  mismatched: number,
  abortReason: AbortReason,
): PlanResult {
  const cur = curKeys.slice(0, n);
  const swaps: SwapStep[] = [];
  for (let i = 0; i < n; i++) {
    if (cur[i] === tgtKeys[i]) continue;
    let j = i + 1;
    while (j < n && !(cur[j] === tgtKeys[i] && cur[j] !== tgtKeys[j])) j++;
    if (j >= n) throw new Error("Swap solver: placement invariant violated");
    const tmp = cur[i];
    cur[i] = cur[j];
    cur[j] = tmp;
    swaps.push({ a: i, b: j });
  }

  // Union-find over swap endpoints: swaps never mix mismatch cycles, so each
  // component of L positions is one implied cycle with L-1 swaps.
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  for (const { a, b } of swaps) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  }
  const compMembers = new Map<number, Set<number>>();
  for (const { a, b } of swaps) {
    for (const p of [a, b]) {
      const r = find(p);
      let members = compMembers.get(r);
      if (!members) {
        members = new Set();
        compMembers.set(r, members);
      }
      members.add(p);
    }
  }
  const cycleSizes = [...compMembers.values()]
    .map((members) => members.size)
    .sort((a, b) => a - b);
  return {
    feasible: true,
    diff: { missing: [], extra: [] },
    swaps,
    mismatched,
    matched,
    cycleCount: mismatched - swaps.length,
    cycleSizes,
    exact: false,
    abortReason,
  };
}
