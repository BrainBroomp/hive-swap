import type { Cell } from "./hive";
import { EMPTY_KEY, MAX_SIZE, cellKey, cloneCell } from "./hive";

export interface SwapStep {
  /** 0-based cell indices. */
  a: number;
  b: number;
}

export interface KeyCount {
  key: string;
  count: number;
}

export interface MultisetDiff {
  missing: KeyCount[];
  extra: KeyCount[];
}

export interface PlanOptions {
  /**
   * Hard wall-clock budget (ms) for the exact branch-and-bound search.
   * Default 40ms (tuned for p99 < 50ms on 50-cell hives). On expiry the solver returns a valid heuristic plan with
   * `exact: false`.
   */
  timeBudgetMs?: number;
  /**
   * Maximum number of exact search states to explore before falling back to
   * the heuristic. Default 200_000.
   */
  exactBudget?: number;
}

export interface PlanResult {
  feasible: boolean;
  diff: MultisetDiff;
  /** Ordered list of swaps; applying them in order turns current into target. */
  swaps: SwapStep[];
  /** Number of misplaced cells (edges in the mismatch graph). */
  mismatched: number;
  matched: number;
  /** Number of independent cycles in the decomposition. */
  cycleCount: number;
  cycleSizes: number[];
  /**
   * True only when the exact maximum-cycle-packing search completed within
   * the configured budget, so `swaps.length` is provably minimal.
   * False means a time/state cap was hit and a valid (but possibly
   * non-minimal) heuristic plan was returned instead.
   */
  exact: boolean;
}

const DEFAULT_TIME_BUDGET_MS = 40;
const DEFAULT_EXACT_BUDGET = 200_000;
/** Cap on simple cycles enumerated through one branching edge type (exact search). */
const MAX_CANDIDATES_PER_STATE = 100_000;

class SearchAborted extends Error {}
/** Internal sentinel: exact-path integer dual LCM exceeded the safe threshold. */
class DualOverflow extends SearchAborted {}

interface SearchContext {
  /** Number of distinct cell-key types appearing in mismatched edges. */
  V: number;
  /** Number of distinct directed edge types (u -> v). */
  T: number;
  eu: Int32Array;
  ev: Int32Array;
  /** outAdj[u] = edge type indices whose tail is u. */
  outAdj: number[][];
  /** Integer dual weights: every cycle has weight >= M, so #cycles <= sum/M. */
  weight: Float64Array;
  M: number;
  deadline: number;
  maxStates: number;
  states: number;
  memo: Map<string, { value: number; choice: number[][] }>;
  keyBuf: Uint16Array;
}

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
 * an exact branch-and-bound maximum cycle packing runs under a hard time/state
 * budget. `exact` is true only if that search completed; otherwise a valid
 * greedy + bounded 2-opt heuristic plan is returned with `exact: false`.
 * Infeasible cases (multiset mismatch) always return `exact: true`.
 *
 * `size` must be an integer in [0, MAX_SIZE] (50) and both arrays must have
 * at least `size` entries. Arrays longer than `size` are accepted: only the
 * first `size` cells are considered (callers legitimately pass 50-length
 * arrays with size 25..50). Every returned plan is post-verified by simulating
 * its swaps on interned keys; if verification ever fails, a trivially-valid
 * placement plan is returned with `exact: false`.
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
    cyclesOut.sort(
      (a, b) =>
        a.positions.length - b.positions.length ||
        Math.min(...a.positions) - Math.min(...b.positions),
    );
  };

  let result: PlanResult;
  if (T > 0) {
    const eu = Int32Array.from(euList);
    const ev = Int32Array.from(evList);
    const outAdj: number[][] = Array.from({ length: V }, () => []);
    for (let t = 0; t < T; t++) outAdj[eu[t]].push(t);

    const timeBudgetMs = options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS;
    const exactBudget = options.exactBudget ?? DEFAULT_EXACT_BUDGET;
    const deadline = performance.now() + Math.max(0, timeBudgetMs);
    const maxStates = Math.max(1, Math.floor(exactBudget));

    let typeCycles: number[][] | null = null;
    let exact = true;
    try {
      const ctx = buildContext(V, T, eu, ev, outAdj, deadline, maxStates);
      const counts = Uint8Array.from(initCounts);
      const initSum = totalWeight(ctx, counts);
      solveExact(ctx, counts, totalEdges, initSum);
      typeCycles = reconstruct(ctx, counts, totalEdges);
    } catch (e) {
      if (!(e instanceof SearchAborted)) throw e;
      exact = false;
      try {
        typeCycles = heuristicPack(
          V,
          T,
          eu,
          ev,
          outAdj,
          Uint8Array.from(initCounts),
          totalEdges,
          deadline,
        );
      } catch (e2) {
        if (!(e2 instanceof SearchAborted)) throw e2;
        typeCycles = null;
      }
    }

    if (typeCycles !== null) {
      try {
        for (const cyc of typeCycles) {
          const positions: number[] = [];
          for (const t of cyc) {
            const p = bucketOfType[t].pop();
            if (p === undefined)
              throw new SearchAborted("Swap solver bucket underflow");
            positions.push(p);
          }
          cyclesOut.push({ positions });
        }
      } catch (e) {
        if (!(e instanceof SearchAborted)) throw e;
        cyclesOut.length = 0;
        typeCycles = null;
      }
    }

    if (typeCycles !== null) {
      sortCycles();
      result = finish(true, matched, mismatched, cyclesOut, exact);
    } else {
      result = placementPlan(curKeys, tgtKeys, n, matched, mismatched);
    }
  } else {
    sortCycles();
    result = finish(true, matched, mismatched, cyclesOut, true);
  }

  // Cheap O(n) post-condition: simulate the plan on interned keys and compare
  // to the target. Never return an invalid plan, even if an upstream packing
  // step produced a subtly wrong decomposition.
  if (!verifyPlan(curKeys, tgtKeys, n, result.swaps)) {
    result = placementPlan(curKeys, tgtKeys, n, matched, mismatched);
  }
  return result;
}

/**
 * Builds the integer dual upper-bound weights.
 *
 * For each edge type e = (u -> v), let L_e = 1 + dist(v -> u) in the type
 * graph (the length of the shortest cycle through e). Every simple cycle C
 * containing e has length >= L_e, hence 1/L_e >= 1/|C| and
 * sum_{e in C} 1/L_e >= 1. Since cycles are edge-disjoint,
 * #cycles <= sum_e count(e)/L_e. Using integer weights with M = lcm(L_e)
 * keeps the bound exact with no floating-point rounding risk.
 */
function buildContext(
  V: number,
  T: number,
  eu: Int32Array,
  ev: Int32Array,
  outAdj: number[][],
  deadline: number,
  maxStates: number,
): SearchContext {
  // All-pairs shortest path distances (BFS from each vertex).
  const dist = new Int32Array(V * V).fill(0x3fffffff);
  const queue = new Int32Array(V);
  for (let s = 0; s < V; s++) {
    dist[s * V + s] = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    while (head < tail) {
      const u = queue[head++];
      const du = dist[s * V + u];
      for (const t of outAdj[u]) {
        const w = ev[t];
        if (du + 1 < dist[s * V + w]) {
          dist[s * V + w] = du + 1;
          queue[tail++] = w;
        }
      }
    }
  }

  const lens = new Int32Array(T);
  let M = 1;
  for (let t = 0; t < T; t++) {
    const d = dist[ev[t] * V + eu[t]];
    const L = d >= 0x3fffffff ? 3 : 1 + d; // unreachable cannot occur for balanced graphs
    lens[t] = L;
    const next = lcm(M, L);
    // Keep integer duals exact in Float64; above 2^40 abort the exact path
    // (internal sentinel caught by planSwaps -> heuristic with exact:false).
    if (next >= 2 ** 40) throw new DualOverflow();
    M = next;
  }
  const weight = new Float64Array(T);
  for (let t = 0; t < T; t++) weight[t] = M / lens[t];

  return {
    V,
    T,
    eu,
    ev,
    outAdj,
    weight,
    M,
    deadline,
    maxStates,
    states: 0,
    memo: new Map(),
    keyBuf: new Uint16Array(T),
  };
}

function gcd(a: number, b: number): number {
  while (b) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

function lcm(a: number, b: number): number {
  return (a / gcd(a, b)) * b;
}

function packCounts(counts: Uint8Array, buf: Uint16Array): string {
  // One UTF-16 code unit per active edge type: (typeIndex << 6) | count.
  // The n <= MAX_SIZE (50) entry guard in planSwaps keeps counts <= 50 < 64
  // and typeIndex < T <= 2 * n <= 100, so (100 << 6) | 50 = 6450 < 65536.
  let len = 0;
  for (let t = 0; t < counts.length; t++) {
    const c = counts[t];
    if (c) buf[len++] = (t << 6) | c;
  }
  return String.fromCharCode.apply(
    null,
    buf.subarray(0, len) as unknown as number[],
  );
}

function activeOutDegrees(ctx: SearchContext, counts: Uint8Array): Uint8Array {
  const deg = new Uint8Array(ctx.V);
  for (let t = 0; t < ctx.T; t++) if (counts[t] > 0) deg[ctx.eu[t]]++;
  return deg;
}

function totalWeight(ctx: SearchContext, counts: Uint8Array): number {
  let sum = 0;
  for (let t = 0; t < ctx.T; t++) {
    const c = counts[t];
    if (c) sum += c * ctx.weight[t];
  }
  return sum;
}

function cycleWeight(ctx: SearchContext, cyc: number[]): number {
  let w = 0;
  for (const t of cyc) w += ctx.weight[t];
  return w;
}

/**
 * Enumerates simple directed cycles (as edge type index lists) that start with
 * edge type `e0`. Returns null if the enumeration cap is hit.
 */
function enumerateCycles(
  ctx: SearchContext,
  e0: number,
  counts: Uint8Array,
  limit: number,
): number[][] | null {
  const { V, eu, ev, outAdj, deadline } = ctx;
  const start = eu[e0];
  const visited = new Uint8Array(V);
  visited[start] = 1;
  const second = ev[e0];
  visited[second] = 1;
  const path: number[] = [e0];
  const candidates: number[][] = [];
  let truncated = false;
  let checks = 0;

  const dfs = (cur: number): void => {
    if (truncated) return;
    if ((++checks & 1023) === 0 && performance.now() > deadline) {
      truncated = true;
      return;
    }
    for (const t of outAdj[cur]) {
      if (counts[t] <= 0) continue;
      const nx = ev[t];
      if (nx === start) {
        candidates.push(path.concat(t));
        if (
          candidates.length >= limit ||
          ((++checks & 1023) === 0 && performance.now() > deadline)
        ) {
          truncated = true;
          return;
        }
      } else if (!visited[nx]) {
        visited[nx] = 1;
        path.push(t);
        dfs(nx);
        path.pop();
        visited[nx] = 0;
        if (truncated) return;
      }
    }
  };
  dfs(second);
  return truncated ? null : candidates;
}

/** Shortest simple cycle through edge type e0 in the active subgraph (BFS). */
function shortestCycleThrough(
  ctx: SearchContext,
  e0: number,
  counts: Uint8Array,
): number[] | null {
  const { V, eu, ev, outAdj } = ctx;
  const start = eu[e0];
  const second = ev[e0];
  const prevEdge = new Int32Array(V).fill(-1);
  const seen = new Uint8Array(V);
  const queue = new Int32Array(V);
  let head = 0;
  let tail = 0;
  seen[second] = 1;
  queue[tail++] = second;
  let found = false;
  while (head < tail && !found) {
    const u = queue[head++];
    for (const t of outAdj[u]) {
      if (counts[t] <= 0) continue;
      const w = ev[t];
      if (w === start) {
        prevEdge[start] = t;
        found = true;
        break;
      }
      if (!seen[w]) {
        seen[w] = 1;
        prevEdge[w] = t;
        queue[tail++] = w;
      }
    }
  }
  if (!found) return null;
  const back: number[] = [];
  let cur = start;
  while (cur !== second) {
    const t = prevEdge[cur];
    back.push(t);
    cur = eu[t];
  }
  back.reverse();
  return [e0, ...back];
}

/** Picks the most constrained active edge type to branch on. */
function selectEdge(
  ctx: SearchContext,
  counts: Uint8Array,
  deg: Uint8Array,
): number {
  const { T, eu, ev, weight } = ctx;
  let best = -1;
  let bestScore = -Infinity;
  let bestDeg = Infinity;
  let bestTailDeg = Infinity;
  for (let t = 0; t < T; t++) {
    if (counts[t] <= 0) continue;
    // Larger minimal cycle length (smaller dual weight) => fewer cycles through e.
    const score = -weight[t];
    const d = deg[ev[t]];
    const td = deg[eu[t]];
    if (
      score > bestScore ||
      (score === bestScore &&
        (d < bestDeg || (d === bestDeg && td < bestTailDeg)))
    ) {
      best = t;
      bestScore = score;
      bestDeg = d;
      bestTailDeg = td;
    }
  }
  return best;
}

function degreeScore(
  ctx: SearchContext,
  deg: Uint8Array,
  cyc: number[],
): number {
  let score = 0;
  for (const t of cyc) score += deg[ctx.eu[t]] + deg[ctx.ev[t]];
  return score;
}

interface Candidate {
  cyc: number[];
  weight: number;
  bound: number;
  degree: number;
}

function orderedCandidates(
  ctx: SearchContext,
  deg: Uint8Array,
  totalSum: number,
  cands: number[][],
): Candidate[] {
  const out: Candidate[] = [];
  for (const cyc of cands) {
    const w = cycleWeight(ctx, cyc);
    out.push({
      cyc,
      weight: w,
      bound: 1 + Math.floor((totalSum - w) / ctx.M),
      degree: degreeScore(ctx, deg, cyc),
    });
  }
  // Best-first: highest achievable bound, then shortest cycle, then highest degree.
  out.sort(
    (a, b) =>
      b.bound - a.bound || a.cyc.length - b.cyc.length || b.degree - a.degree,
  );
  return out;
}

function applyCycle(counts: Uint8Array, cyc: number[], times: number): void {
  for (let k = 0; k < times; k++) for (const t of cyc) counts[t]--;
}

function undoCycle(counts: Uint8Array, cyc: number[], times: number): void {
  for (let k = 0; k < times; k++) for (const t of cyc) counts[t]++;
}

function checkBudget(ctx: SearchContext): void {
  ctx.states++;
  if (ctx.states > ctx.maxStates || performance.now() > ctx.deadline) {
    throw new SearchAborted();
  }
}

function solveExact(
  ctx: SearchContext,
  counts: Uint8Array,
  total: number,
  totalSum: number,
): number {
  if (total === 0) return 0;
  checkBudget(ctx);
  const key = packCounts(counts, ctx.keyBuf);
  const cached = ctx.memo.get(key);
  if (cached) return cached.value;

  const ub = Math.floor(totalSum / ctx.M);
  if (ub <= 0) {
    ctx.memo.set(key, { value: 0, choice: [] });
    return 0;
  }

  const deg = activeOutDegrees(ctx, counts);
  const e0 = selectEdge(ctx, counts, deg);
  const cands = enumerateCycles(ctx, e0, counts, MAX_CANDIDATES_PER_STATE);
  if (cands === null || cands.length === 0) throw new SearchAborted();

  // Unit propagation: if only one cycle passes through e0, all copies of e0
  // must be covered by that cycle.
  if (cands.length === 1) {
    const cyc = cands[0];
    let times = counts[e0];
    for (const t of cyc) if (counts[t] < times) times = counts[t];
    const w = times * cycleWeight(ctx, cyc);
    applyCycle(counts, cyc, times);
    const sub = solveExact(
      ctx,
      counts,
      total - times * cyc.length,
      totalSum - w,
    );
    undoCycle(counts, cyc, times);
    const choice: number[][] = [];
    for (let k = 0; k < times; k++) choice.push(cyc);
    ctx.memo.set(key, { value: sub + times, choice });
    return sub + times;
  }

  const ordered = orderedCandidates(ctx, deg, totalSum, cands);
  let best = -1;
  let bestChoice: number[][] = [];
  for (const c of ordered) {
    if (c.bound <= best) break;
    applyCycle(counts, c.cyc, 1);
    const subKey = packCounts(counts, ctx.keyBuf);
    const sub = solveExact(
      ctx,
      counts,
      total - c.cyc.length,
      totalSum - c.weight,
    );
    const subChoice = ctx.memo.get(subKey)?.choice ?? [];
    undoCycle(counts, c.cyc, 1);
    const val = 1 + sub;
    if (val > best) {
      best = val;
      bestChoice = [c.cyc, ...subChoice];
    }
    if (best >= ub) break;
  }
  ctx.memo.set(key, { value: best, choice: bestChoice });
  return best;
}

function reconstruct(
  ctx: SearchContext,
  counts: Uint8Array,
  total: number,
): number[][] {
  const out: number[][] = [];
  let rem = total;
  while (rem > 0) {
    const entry = ctx.memo.get(packCounts(counts, ctx.keyBuf));
    if (!entry || !entry.choice.length)
      throw new SearchAborted("Swap solver reconstruction failed");
    for (const cyc of entry.choice) {
      applyCycle(counts, cyc, 1);
      rem -= cyc.length;
      out.push(cyc);
    }
  }
  return out;
}

/**
 * Valid fallback when the exact search hits its budget: greedy shortest-cycle
 * peeling followed by a bounded 2-opt style local improvement that replaces
 * pairs of cycles by a locally optimal re-packing whenever that yields more
 * cycles.
 */
function heuristicPack(
  V: number,
  T: number,
  eu: Int32Array,
  ev: Int32Array,
  outAdj: number[][],
  counts: Uint8Array,
  total: number,
  deadline: number,
): number[][] {
  const dummy: SearchContext = {
    V,
    T,
    eu,
    ev,
    outAdj,
    weight: new Float64Array(T),
    M: 1,
    deadline,
    maxStates: 0,
    states: 0,
    memo: new Map(),
    keyBuf: new Uint16Array(T),
  };
  const cycles: number[][] = [];
  let rem = total;
  while (rem > 0) {
    // Greedy shortest-cycle peeling: pick the shortest cycle over all active
    // edge types (ties broken by highest degree of involved types).
    const deg = activeOutDegrees(dummy, counts);
    let bestCyc: number[] | null = null;
    let bestLen = Infinity;
    let bestDeg = -1;
    for (let t = 0; t < T; t++) {
      if (counts[t] <= 0) continue;
      const cyc = shortestCycleThrough(dummy, t, counts);
      if (!cyc) continue;
      const d = degreeScore(dummy, deg, cyc);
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
  if (rem !== 0) throw new SearchAborted("heuristic greedy pack incomplete");

  // Bounded 2-opt: try re-packing the edge union of every pair of cycles.
  const localDeadline = Math.min(deadline, performance.now() + 15);
  const MAX_PAIRS = 1500;
  let pairs = 0;
  for (
    let pass = 0;
    pass < 3 && pairs < MAX_PAIRS && performance.now() < localDeadline;
    pass++
  ) {
    let improved = false;
    for (
      let i = 0;
      i < cycles.length &&
      pairs < MAX_PAIRS &&
      performance.now() < localDeadline;
      i++
    ) {
      for (
        let j = i + 1;
        j < cycles.length &&
        pairs < MAX_PAIRS &&
        performance.now() < localDeadline;
        j++
      ) {
        pairs++;
        const localCounts = new Uint8Array(T);
        for (const t of cycles[i]) localCounts[t]++;
        for (const t of cycles[j]) localCounts[t]++;
        const localTotal = cycles[i].length + cycles[j].length;
        const localCtx = buildContext(V, T, eu, ev, outAdj, localDeadline, 600);
        try {
          solveExact(
            localCtx,
            localCounts,
            localTotal,
            totalWeight(localCtx, localCounts),
          );
          const better = reconstruct(localCtx, localCounts, localTotal);
          if (better.length > 2) {
            cycles[i] = better[0];
            cycles[j] = better[1];
            for (let k = 2; k < better.length; k++) cycles.push(better[k]);
            improved = true;
            break;
          }
        } catch {
          // Local improvement is optional; keep the current pair on abort.
        }
      }
      if (improved) break;
    }
    if (!improved) break;
  }
  return cycles;
}

function finish(
  feasible: boolean,
  matched: number,
  mismatched: number,
  cycles: { positions: number[] }[],
  exact: boolean,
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
    feasible,
    diff: { missing: [], extra: [] },
    swaps,
    mismatched,
    matched,
    cycleCount: cycles.length,
    cycleSizes,
    exact,
  };
}

/**
 * Interns keys to integer IDs and checks that applying `swaps` turns
 * `curKeys[0..n)` into `tgtKeys[0..n)`. O(n + swaps.length).
 */
function verifyPlan(
  curKeys: string[],
  tgtKeys: string[],
  n: number,
  swaps: SwapStep[],
): boolean {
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
    if (a < 0 || a >= n || b < 0 || b >= n) return false;
    const tmp = cur[a];
    cur[a] = cur[b];
    cur[b] = tmp;
  }
  for (let i = 0; i < n; i++) if (cur[i] !== tgt[i]) return false;
  return true;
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
function placementPlan(
  curKeys: string[],
  tgtKeys: string[],
  n: number,
  matched: number,
  mismatched: number,
): PlanResult {
  const cur = curKeys.slice(0, n);
  const swaps: SwapStep[] = [];
  for (let i = 0; i < n; i++) {
    if (cur[i] === tgtKeys[i]) continue;
    let j = i + 1;
    while (j < n && !(cur[j] === tgtKeys[i] && cur[j] !== tgtKeys[j])) j++;
    if (j >= n) break; // unreachable for equal multisets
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
  };
}

/** Applies swaps in order and returns the resulting cells (does not mutate input). */
export function applySwaps(
  cells: Cell[],
  swaps: SwapStep[],
  upTo = swaps.length,
): Cell[] {
  const out = cells.map(cloneCell);
  const n = Math.min(upTo, swaps.length);
  for (let i = 0; i < n; i++) {
    const { a, b } = swaps[i];
    const tmp = out[a];
    out[a] = out[b];
    out[b] = tmp;
  }
  return out;
}

/** State of the hive after each swap: states[k] = current after k swaps. */
export function simulateStates(cells: Cell[], swaps: SwapStep[]): Cell[][] {
  const states: Cell[][] = [cells.map(cloneCell)];
  let cur = cells.map(cloneCell);
  for (const { a, b } of swaps) {
    const next = cur.slice();
    const tmp = next[a];
    next[a] = next[b];
    next[b] = tmp;
    cur = next;
    states.push(next);
  }
  return states;
}
