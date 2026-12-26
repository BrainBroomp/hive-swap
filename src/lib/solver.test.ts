import { applySwaps, planSwaps } from './solver';
import type { Cell } from './hive';
import { cellKey } from './hive';

function mk(bee: string, gifted = false, mutation: string | null = null): Cell {
  return { bee, gifted, mutation };
}

function check(n: number, cur: Cell[], tgt: Cell[], label: string) {
  const plan = planSwaps(cur, tgt, n);
  if (!plan.feasible) throw new Error(`${label}: unexpectedly infeasible`);
  // 1. simulated result equals target
  const out = applySwaps(cur, plan.swaps, n);
  for (let i = 0; i < n; i++) {
    if (cellKey(out[i] ?? null) !== cellKey(tgt[i] ?? null)) {
      throw new Error(`${label}: simulation mismatch at ${i}: ${cellKey(out[i] ?? null)} vs ${cellKey(tgt[i] ?? null)}`);
    }
  }
  // 2. length identity
  if (plan.swaps.length !== plan.mismatched - plan.cycleCount) {
    throw new Error(`${label}: length identity broken`);
  }
  return plan;
}

function bfsMin(cur: Cell[], tgt: Cell[]): number {
  const keysCur = cur.map((c) => cellKey(c ?? null));
  const keysTgt = tgt.map((c) => cellKey(c ?? null));
  const start = keysCur.join('|');
  const goal = keysTgt.join('|');
  if (start === goal) return 0;
  const seen = new Set<string>([start]);
  let frontier: string[][] = [keysCur];
  let depth = 0;
  while (frontier.length) {
    depth++;
    const next: string[][] = [];
    for (const st of frontier) {
      for (let i = 0; i < st.length; i++) {
        for (let j = i + 1; j < st.length; j++) {
          if (st[i] === st[j]) continue;
          const cp = st.slice();
          const tmp = cp[i];
          cp[i] = cp[j];
          cp[j] = tmp;
          const key = cp.join('|');
          if (key === goal) return depth;
          if (!seen.has(key)) {
            seen.add(key);
            next.push(cp);
          }
        }
      }
    }
    frontier = next;
  }
  return -1;
}

// Deterministic RNG
let seed = 123456789;
function rnd() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

// --- basic tests ---
{
  const cur = [mk('A'), mk('B'), mk('C'), mk('D'), mk('E')];
  const tgt = [mk('B'), mk('C'), mk('A'), mk('D'), mk('E')];
  const p = check(5, cur, tgt, '3-cycle');
  if (p.swaps.length !== 2) throw new Error('3-cycle should need 2 swaps, got ' + p.swaps.length);
}
{
  const cur = [mk('A'), mk('B'), mk('C')];
  const tgt = [mk('C'), mk('B'), mk('A')];
  const p = check(3, cur, tgt, '2-cycle');
  if (p.swaps.length !== 1) throw new Error('2-cycle should need 1 swap');
}
{
  // duplicates allow 2 swaps instead of 3
  const cur = [mk('A'), mk('A'), mk('B'), mk('C')];
  const tgt = [mk('A'), mk('B'), mk('A'), mk('C')];
  const p = check(4, cur, tgt, 'dup');
  if (p.swaps.length !== 1) throw new Error('dup should need 1 swap');
}
{
  const cur = [mk('A', true), mk('A', false)];
  const tgt = [mk('A', false), mk('A', true)];
  const p = check(2, cur, tgt, 'gifted');
  if (p.swaps.length !== 1) throw new Error('gifted flag must matter');
}
{
  const cur = [mk('A'), mk('B')];
  const tgt = [mk('A'), mk('B'), mk('C')].slice(0, 2);
  tgt[1] = mk('C');
  const p = planSwaps(cur, tgt, 2);
  if (p.feasible || p.diff.missing.length !== 1 || p.diff.extra.length !== 1) throw new Error('diff failed');
}

// --- random tests against BFS for n <= 7 ---
const alphabet = ['A', 'B', 'C', 'D'];
let total = 0;
for (let t = 0; t < 500; t++) {
  const n = 2 + Math.floor(rnd() * 6); // 2..7
  // Generate random permutation-with-duplicates by shuffling a random multiset.
  const base: Cell[] = [];
  for (let i = 0; i < n; i++) base.push(mk(alphabet[Math.floor(rnd() * alphabet.length)]));
  const tgt = base.slice();
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = tgt[i];
    tgt[i] = tgt[j];
    tgt[j] = tmp;
  }
  const plan = check(n, base, tgt, `rand#${t}`);
  const opt = bfsMin(base, tgt);
  if (plan.swaps.length !== opt) {
    throw new Error(
      `rand#${t}: solver=${plan.swaps.length} vs bfs=${opt}; cur=${base.map((c) => cellKey(c)).join(',')} tgt=${tgt.map((c) => cellKey(c)).join(',')}`,
    );
  }
  total++;
}

// --- performance / stress: 50 cells, 6 types, several random shuffles ---
const alpha2 = ['A', 'B', 'C', 'D', 'E', 'F'];
let worstMs = 0;
for (let t = 0; t < 60; t++) {
  const base: Cell[] = [];
  for (let i = 0; i < 50; i++) base.push(mk(alpha2[Math.floor(rnd() * alpha2.length)]));
  const tgt = base.slice();
  for (let i = 49; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = tgt[i];
    tgt[i] = tgt[j];
    tgt[j] = tmp;
  }
  const t0 = performance.now();
  const plan = check(50, base, tgt, `stress#${t}`);
  const ms = performance.now() - t0;
  worstMs = Math.max(worstMs, ms);
  if (!plan.exact) console.log(`stress#${t}: greedy fallback (${ms.toFixed(1)}ms)`);
}
console.log(`OK: basic + ${total} random BFS comparisons passed; 50-cell stress worst ${worstMs.toFixed(1)} ms`);
