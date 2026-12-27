import { MAX_SIZE, type Cell } from "./hive";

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

/** Why the exact search stopped, or `"exact"` when it completed. */
export type AbortReason =
  | "exact"
  | "state-budget"
  | "time-budget"
  | "enumeration"
  | "dual-overflow"
  | "invalid-graph"
  | "heuristic"
  | "verification";

export interface PlanOptions {
  /**
   * Deterministic primary cap: maximum number of exact search states to
   * explore before falling back to the heuristic. Default
   * `SOLVER_LIMITS.DEFAULT_EXACT_BUDGET`. Must be a finite non-negative number;
   * `NaN`/infinite/negative values throw `RangeError`.
   */
  exactBudget?: number;
  /**
   * Wall-clock safety valve (ms) for the exact search and heuristic fallback.
   * Default `SOLVER_LIMITS.DEFAULT_TIME_BUDGET_MS`. Must be a finite
   * non-negative number. Under normal load the deterministic `exactBudget`
   * binds first, so plans are machine-independent.
   */
  timeBudgetMs?: number;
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
   * the configured budget (or the case was trivial/infeasible), so
   * `swaps.length` is provably minimal. Always equal to
   * `abortReason === "exact"`.
   */
  exact: boolean;
  /** Reason the exact search stopped; `"exact"` iff `exact === true`. */
  abortReason: AbortReason;
}

/** Centralized solver budgets, limits, and packing constants. */
export const SOLVER_LIMITS = {
  /** Wall-clock safety valve (ms); the deterministic state budget binds first. */
  DEFAULT_TIME_BUDGET_MS: 40,
  /** Deterministic primary cap on exact branch-and-bound states. */
  DEFAULT_EXACT_BUDGET: 8_000,
  /** Hard ceiling on exact states even if a caller passes a larger budget. */
  MAX_EXACT_STATES: 100_000,
  /** Cap on simple cycles enumerated through one branching edge type. */
  MAX_CANDIDATES_PER_STATE: 100_000,
  /** Safety valve for the deterministic heuristic fallback (ms). */
  HEURISTIC_SAFETY_VALVE_MS: 100,
  /** 2-opt local improvement limits. */
  TWO_OPT_MAX_PAIRS: 1500,
  TWO_OPT_MAX_PASSES: 3,
  TWO_OPT_LOCAL_STATES: 600,
  /** Deadline polling cadence in enumerateCycles (power of two minus one). */
  DEADLINE_POLL_MASK: 1023,
  /** BFS "unreachable" sentinel. */
  BFS_UNREACHABLE: 0x3fffffff,
  /** Integer dual LCM ceiling. */
  DUAL_LCM_LIMIT: 2 ** 40,
  /** Bits per edge count in packCounts: (typeIndex << 6) | count. */
  COUNT_PACK_BITS: 6,
} as const;

/** Compile-time check of the packCounts bit-width invariant against MAX_SIZE. */
export const PACK_INVARIANT_HOLDS =
  MAX_SIZE <= (1 << SOLVER_LIMITS.COUNT_PACK_BITS) - 1 &&
  2 * MAX_SIZE < 1 << (16 - SOLVER_LIMITS.COUNT_PACK_BITS);

export class SearchAborted extends Error {
  constructor(readonly reason: AbortReason) {
    super(`Swap solver aborted: ${reason}`);
  }
}
/** Internal sentinel: exact-path integer dual LCM exceeded the safe threshold. */
export class DualOverflow extends SearchAborted {
  constructor() {
    super("dual-overflow");
  }
}

export interface Graph {
  /** Number of distinct cell-key types appearing in mismatched edges. */
  V: number;
  /** Number of distinct directed edge types (u -> v). */
  T: number;
  eu: Int32Array;
  ev: Int32Array;
  /** outAdj[u] = edge type indices whose tail is u. */
  outAdj: number[][];
}

/** One slim memo record: a single chosen cycle plus the child state key. */
export interface MemoEntry {
  value: number;
  cycle: number[] | null;
  times: number;
  childKey: string | null;
}

export interface SearchContext extends Graph {
  /** Integer dual weights: every cycle has weight >= M, so #cycles <= sum/M. */
  weight: Float64Array;
  M: number;
  deadline: number;
  maxStates: number;
  states: number;
  /** Bounded by maxStates (one entry per visited state). */
  memo: Map<string, MemoEntry>;
  keyBuf: Uint16Array;
}

export function validateBudget(
  name: string,
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(
      `planSwaps: ${name} must be a finite non-negative number, got ${value}`,
    );
  }
  return value;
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
export function buildContext(
  V: number,
  T: number,
  eu: Int32Array,
  ev: Int32Array,
  outAdj: number[][],
  deadline: number,
  maxStates: number,
): SearchContext {
  // All-pairs shortest path distances (BFS from each vertex).
  const dist = new Int32Array(V * V).fill(SOLVER_LIMITS.BFS_UNREACHABLE);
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
    // In a balanced directed multigraph every edge lies on a cycle; an
    // unreachable distance means a corrupted graph, never guess L = 3.
    if (d >= SOLVER_LIMITS.BFS_UNREACHABLE)
      throw new SearchAborted("invalid-graph");
    const L = 1 + d;
    lens[t] = L;
    const next = lcm(M, L);
    // Keep integer duals exact in Float64; above the LCM ceiling abort the
    // exact path (internal sentinel caught by planSwaps -> heuristic).
    if (next >= SOLVER_LIMITS.DUAL_LCM_LIMIT) throw new DualOverflow();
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

export function packCounts(counts: Uint8Array, buf: Uint16Array): string {
  // One UTF-16 code unit per active edge type: (typeIndex << 6) | count.
  // PACK_INVARIANT_HOLDS guarantees counts <= 50 < 64 and
  // typeIndex < T <= 2 * MAX_SIZE <= 100 < 1024.
  const shift = SOLVER_LIMITS.COUNT_PACK_BITS;
  let len = 0;
  for (let t = 0; t < counts.length; t++) {
    const c = counts[t];
    if (c) buf[len++] = (t << shift) | c;
  }
  return String.fromCharCode(...buf.subarray(0, len));
}

export function activeOutDegrees(g: Graph, counts: Uint8Array): Uint8Array {
  const deg = new Uint8Array(g.V);
  for (let t = 0; t < g.T; t++) if (counts[t] > 0) deg[g.eu[t]]++;
  return deg;
}

export function totalWeight(ctx: SearchContext, counts: Uint8Array): number {
  let sum = 0;
  for (let t = 0; t < ctx.T; t++) {
    const c = counts[t];
    if (c) sum += c * ctx.weight[t];
  }
  return sum;
}

export function cycleWeight(ctx: SearchContext, cyc: number[]): number {
  let w = 0;
  for (const t of cyc) w += ctx.weight[t];
  return w;
}

/** Shortest simple cycle through edge type e0 in the active subgraph (BFS). */
export function shortestCycleThrough(
  g: Graph,
  e0: number,
  counts: Uint8Array,
): number[] | null {
  const { V, eu, ev, outAdj } = g;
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

export function degreeScore(g: Graph, deg: Uint8Array, cyc: number[]): number {
  let score = 0;
  for (const t of cyc) score += deg[g.eu[t]] + deg[g.ev[t]];
  return score;
}

export function applyCycle(counts: Uint8Array, cyc: number[], times: number): void {
  for (let k = 0; k < times; k++) for (const t of cyc) counts[t]--;
}

export function undoCycle(counts: Uint8Array, cyc: number[], times: number): void {
  for (let k = 0; k < times; k++) for (const t of cyc) counts[t]++;
}

/** Deterministic state cap is primary; wall clock is only a safety valve. */
export function checkBudget(ctx: SearchContext): void {
  ctx.states++;
  if (ctx.states > ctx.maxStates) throw new SearchAborted("state-budget");
  if (performance.now() > ctx.deadline) throw new SearchAborted("time-budget");
}

/** State of the hive after each swap: states[k] = current after k swaps. */
export function simulateStates(cells: Cell[], swaps: SwapStep[]): Cell[][] {
  const states: Cell[][] = [cells.slice()];
  let cur = cells.slice();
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
