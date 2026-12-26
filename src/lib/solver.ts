import type { Cell } from './hive';
import { EMPTY_KEY, cellKey, cloneCells } from './hive';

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

export interface PlanResult {
  feasible: boolean;
  diff: MultisetDiff;
  /** Ordered list of swaps; applying them in order turns current into target. */
  swaps: SwapStep[];
  /** Number of misplaced cells (edges in the mismatch graph). */
  mismatched: number;
  matched: number;
  /** Number of independent cycles in the optimal decomposition. */
  cycleCount: number;
  cycleSizes: number[];
  /** False if the exact search hit its safety limit and fell back to a valid greedy split. */
  exact: boolean;
}

const MAX_CYCLES_PER_STATE = 1500;
const MAX_STATES = 120_000;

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
 */
export function planSwaps(current: Cell[], target: Cell[], size: number): PlanResult {
  const curKeys: string[] = new Array(size);
  const tgtKeys: string[] = new Array(size);
  const curCount = new Map<string, number>();
  const tgtCount = new Map<string, number>();
  let matched = 0;

  for (let i = 0; i < size; i++) {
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
  const byKey = (a: KeyCount, b: KeyCount) => b.count - a.count || a.key.localeCompare(b.key);
  missing.sort(byKey);
  extra.sort(byKey);

  if (missing.length || extra.length) {
    return {
      feasible: false,
      diff: { missing, extra },
      swaps: [],
      mismatched: size - matched,
      matched,
      cycleCount: 0,
      cycleSizes: [],
      exact: true,
    };
  }

  // --- Build the mismatch multigraph -------------------------------------
  const typeId = new Map<string, number>();
  const intern = (key: string) => {
    let id = typeId.get(key);
    if (id === undefined) {
      id = typeId.size;
      typeId.set(key, id);
    }
    return id;
  };
  const edgeKey = (u: number, v: number) => `${u}>${v}`;
  const buckets = new Map<string, number[]>();
  let mismatched = 0;
  for (let i = 0; i < size; i++) {
    if (curKeys[i] === tgtKeys[i]) continue;
    mismatched++;
    const u = intern(curKeys[i]);
    const v = intern(tgtKeys[i]);
    const k = edgeKey(u, v);
    const list = buckets.get(k);
    if (list) list.push(i);
    else buckets.set(k, [i]);
  }

  interface RawCycle {
    positions: number[];
  }
  const cyclesOut: RawCycle[] = [];

  // --- Step 1: greedily peel all 2-cycles (always optimal) ----------------
  const pairKeys = [...buckets.keys()];
  const visitedPairs = new Set<string>();
  for (const k of pairKeys) {
    const [us, vs] = k.split('>');
    const u = Number(us);
    const v = Number(vs);
    const pairId = u < v ? `${u}|${v}` : `${v}|${u}`;
    if (visitedPairs.has(pairId)) continue;
    visitedPairs.add(pairId);
    const fwd = buckets.get(edgeKey(u, v));
    const bwd = buckets.get(edgeKey(v, u));
    if (!fwd || !bwd) continue;
    const m = Math.min(fwd.length, bwd.length);
    for (let i = 0; i < m; i++) {
      const p = fwd.pop()!;
      const q = bwd.pop()!;
      cyclesOut.push({ positions: [p, q] });
    }
  }

  // --- Step 2: remaining edges (no 2-cycles left) -> exact cycle packing --
  const edgeTypes: { u: number; v: number; key: string }[] = [];
  for (const [k, list] of buckets) {
    if (!list.length) continue;
    const [us, vs] = k.split('>');
    edgeTypes.push({ u: Number(us), v: Number(vs), key: k });
  }
  edgeTypes.sort((a, b) => a.u - b.u || a.v - b.v);
  const E = edgeTypes.length;

  if (E > 0) {
    const from = edgeTypes.map((e) => e.u);
    const to = edgeTypes.map((e) => e.v);
    const adj: number[][] = [];
    for (let i = 0; i < E; i++) {
      (adj[from[i]] ??= []).push(i);
    }
    const initCounts = edgeTypes.map((e) => buckets.get(e.key)!.length);
    const totalEdges = initCounts.reduce((a, b) => a + b, 0);

    let exact = true;
    const memo = new Map<string, { n: number; choice: number[] | null }>();
    let states = 0;

    const solve = (counts: number[], total: number): number => {
      if (total === 0) return 0;
      const memoKey = counts.join(',');
      const cached = memo.get(memoKey);
      if (cached) return cached.n;
      states++;
      if (states > MAX_STATES) exact = false;

      // Pick the present edge whose tail has the fewest outgoing edge types
      // (keeps the cycle enumeration small).
      let e0 = -1;
      let bestDeg = Infinity;
      for (let i = 0; i < E; i++) {
        if (counts[i] <= 0) continue;
        const deg = adj[from[i]].length;
        if (deg < bestDeg) {
          bestDeg = deg;
          e0 = i;
          if (deg === 1) break;
        }
      }
      const start = from[e0];
      const second = to[e0];

      // Enumerate simple cycles that start with edge e0.
      const candidates: number[][] = [];
      const visited = new Set<number>([start, second]);
      const path: number[] = [e0];
      let truncated = false;
      const dfs = (cur: number) => {
        if (truncated) return;
        const outs = adj[cur];
        if (!outs) return;
        for (const e of outs) {
          if (counts[e] <= 0) continue;
          const nx = to[e];
          if (nx === start) {
            candidates.push([...path, e]);
            if (candidates.length >= MAX_CYCLES_PER_STATE) {
              truncated = true;
              return;
            }
          } else if (!visited.has(nx)) {
            visited.add(nx);
            path.push(e);
            dfs(nx);
            path.pop();
            visited.delete(nx);
            if (truncated) return;
          }
        }
      };
      dfs(second);
      if (truncated) exact = false;

      // No cycle containing the chosen edge would mean the graph is not
      // Eulerian, which cannot happen for equal multisets.
      if (!candidates.length) {
        memo.set(memoKey, { n: 0, choice: null });
        return 0;
      }

      candidates.sort((a, b) => a.length - b.length);
      let bestN = -1;
      let bestCycle: number[] | null = null;
      const limitExceeded = states > MAX_STATES;

      if (limitExceeded) {
        // Safety fallback: shortest cycle only (still a valid decomposition).
        const cyc = candidates[0];
        for (const e of cyc) counts[e] -= 1;
        bestN = 1 + solve(counts, total - cyc.length);
        for (const e of cyc) counts[e] += 1;
        bestCycle = cyc;
      } else {
        for (let ci = 0; ci < candidates.length; ci++) {
          const cyc = candidates[ci];
          // Optimistic bound: remaining edges can form at most floor(rem/3)
          // cycles because 2-cycles were all peeled and cannot reappear.
          const optimistic = 1 + Math.floor((total - cyc.length) / 3);
          if (optimistic <= bestN) continue;
          for (const e of cyc) counts[e] -= 1;
          const n = 1 + solve(counts, total - cyc.length);
          for (const e of cyc) counts[e] += 1;
          if (n > bestN) {
            bestN = n;
            bestCycle = cyc;
            if (bestN === Math.floor(total / 3) && total % 3 === 0) break;
          }
        }
      }
      memo.set(memoKey, { n: bestN, choice: bestCycle });
      return bestN;
    };

    const counts = [...initCounts];
    solve(counts, totalEdges);

    // Reconstruct chosen edge-type cycles from the memo.
    let remaining = totalEdges;
    while (remaining > 0) {
      const entry = memo.get(counts.join(','));
      if (!entry || !entry.choice) throw new Error('Swap solver reconstruction failed');
      const cyc = entry.choice;
      const positions: number[] = [];
      for (const e of cyc) {
        const list = buckets.get(edgeTypes[e].key)!;
        const p = list.pop();
        if (p === undefined) throw new Error('Swap solver bucket underflow');
        positions.push(p);
        counts[e] -= 1;
        remaining -= 1;
      }
      cyclesOut.push({ positions });
    }
    if (!exact) exact = false;
    // Note: `exact` is captured below through the returned object.
    cyclesOut.sort((a, b) => a.positions.length - b.positions.length || Math.min(...a.positions) - Math.min(...b.positions));
    return finish(true, matched, mismatched, cyclesOut, exact);
  }

  cyclesOut.sort((a, b) => a.positions.length - b.positions.length || Math.min(...a.positions) - Math.min(...b.positions));
  return finish(true, matched, mismatched, cyclesOut, true);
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

/** Applies swaps in order and returns the resulting cells (does not mutate input). */
export function applySwaps(cells: Cell[], swaps: SwapStep[], upTo = swaps.length): Cell[] {
  const out = cloneCells(cells);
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
  const states: Cell[][] = [cloneCells(cells)];
  let cur = cloneCells(cells);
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
