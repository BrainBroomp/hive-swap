import {
  SOLVER_LIMITS,
  SearchAborted,
  type SearchContext,
  activeOutDegrees,
  applyCycle,
  cycleWeight,
  degreeScore,
  packCounts,
  undoCycle,
  checkBudget,
} from "./solverGraph";

/**
 * Enumerates simple directed cycles (as edge type index lists) that start with
 * edge type `e0`. Throws `SearchAborted` on the enumeration or deadline cap.
 */
export function enumerateCycles(
  ctx: SearchContext,
  e0: number,
  counts: Uint8Array,
  limit: number,
): number[][] {
  const { V, eu, ev, outAdj, deadline } = ctx;
  const start = eu[e0];
  const visited = new Uint8Array(V);
  visited[start] = 1;
  const second = ev[e0];
  visited[second] = 1;
  const path: number[] = [e0];
  const candidates: number[][] = [];
  let checks = 0;

  const pollDeadline = (): void => {
    if (
      (++checks & SOLVER_LIMITS.DEADLINE_POLL_MASK) === 0 &&
      performance.now() > deadline
    ) {
      throw new SearchAborted("time-budget");
    }
  };
  const dfs = (cur: number): void => {
    pollDeadline();
    for (const t of outAdj[cur]) {
      if (counts[t] <= 0) continue;
      const nx = ev[t];
      if (nx === start) {
        candidates.push(path.concat(t));
        if (candidates.length >= limit) throw new SearchAborted("enumeration");
        pollDeadline();
      } else if (!visited[nx]) {
        visited[nx] = 1;
        path.push(t);
        dfs(nx);
        path.pop();
        visited[nx] = 0;
      }
    }
  };
  dfs(second);
  if (candidates.length === 0) throw new SearchAborted("enumeration");
  return candidates;
}

/** Picks the most constrained active edge type to branch on. */
export function selectEdge(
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

interface Candidate {
  cyc: number[];
  weight: number;
  bound: number;
  degree: number;
}

export function orderedCandidates(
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

export function solveExact(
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
    ctx.memo.set(key, { value: 0, cycle: null, times: 0, childKey: null });
    return 0;
  }

  const deg = activeOutDegrees(ctx, counts);
  const e0 = selectEdge(ctx, counts, deg);
  const cands = enumerateCycles(
    ctx,
    e0,
    counts,
    SOLVER_LIMITS.MAX_CANDIDATES_PER_STATE,
  );

  // Unit propagation: if only one cycle passes through e0, all copies of e0
  // must be covered by that cycle.
  if (cands.length === 1) {
    const cyc = cands[0];
    let times = counts[e0];
    for (const t of cyc) if (counts[t] < times) times = counts[t];
    const w = times * cycleWeight(ctx, cyc);
    applyCycle(counts, cyc, times);
    const childKey = packCounts(counts, ctx.keyBuf);
    const sub = solveExact(
      ctx,
      counts,
      total - times * cyc.length,
      totalSum - w,
    );
    undoCycle(counts, cyc, times);
    const value = sub + times;
    ctx.memo.set(key, { value, cycle: cyc, times, childKey });
    return value;
  }

  const ordered = orderedCandidates(ctx, deg, totalSum, cands);
  let best = -1;
  let bestCycle: number[] | null = null;
  let bestChildKey: string | null = null;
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
    undoCycle(counts, c.cyc, 1);
    const val = 1 + sub;
    if (val > best) {
      best = val;
      bestCycle = c.cyc;
      bestChildKey = subKey;
    }
    if (best >= ub) break;
  }
  ctx.memo.set(key, {
    value: best,
    cycle: bestCycle,
    times: 1,
    childKey: bestChildKey,
  });
  return best;
}

/** Follows the slim memo chain (value, cycle, childKey) to rebuild cycles. */
export function reconstruct(
  ctx: SearchContext,
  counts: Uint8Array,
  total: number,
): number[][] {
  const out: number[][] = [];
  let rem = total;
  let key = packCounts(counts, ctx.keyBuf);
  while (rem > 0) {
    const entry = ctx.memo.get(key);
    if (!entry?.cycle || entry.times <= 0 || entry.childKey === null)
      throw new SearchAborted("heuristic");
    applyCycle(counts, entry.cycle, entry.times);
    rem -= entry.times * entry.cycle.length;
    for (let k = 0; k < entry.times; k++) out.push(entry.cycle);
    key = entry.childKey;
  }
  return out;
}
