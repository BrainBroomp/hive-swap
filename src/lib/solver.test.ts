import { describe, expect, it, mock, spyOn } from "bun:test";
import { applySwaps, planSwaps, simulateStates } from "./solver";
import type { PlanOptions, PlanResult } from "./solver";
import type { Cell } from "./hive";
import * as hiveModule from "./hive";
import { EMPTY_KEY, cellKey } from "./hive";

function mk(bee: string, gifted = false, mutation: string | null = null): Cell {
  return { bee, gifted, mutation };
}

/** Deterministic PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/** Asserts plan validity: simulation, length identity, and cycle accounting. */
function check(
  n: number,
  cur: Cell[],
  tgt: Cell[],
  label: string,
  options?: PlanOptions,
): PlanResult {
  const plan = planSwaps(cur, tgt, n, options);
  expect(plan.feasible, `${label}: unexpectedly infeasible`).toBe(true);
  expect(plan.matched + plan.mismatched, `${label}: matched+mismatched`).toBe(
    n,
  );
  expect(plan.cycleSizes.length, `${label}: cycleSizes.length`).toBe(
    plan.cycleCount,
  );
  expect(
    plan.cycleSizes.reduce((a, b) => a + b, 0),
    `${label}: cycleSizes sum`,
  ).toBe(plan.mismatched);

  const out = applySwaps(cur, plan.swaps, n);
  for (let i = 0; i < n; i++) {
    expect(
      cellKey(out[i] ?? null),
      `${label}: simulation mismatch at ${i}: ${cellKey(out[i] ?? null)} vs ${cellKey(tgt[i] ?? null)}`,
    ).toBe(cellKey(tgt[i] ?? null));
  }
  expect(plan.swaps.length, `${label}: length identity broken`).toBe(
    plan.mismatched - plan.cycleCount,
  );
  for (const { a, b } of plan.swaps) {
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(n);
    expect(b).toBeLessThan(n);
  }
  return plan;
}

function bfsMin(cur: Cell[], tgt: Cell[]): number {
  const keysCur = cur.map((c) => cellKey(c ?? null));
  const keysTgt = tgt.map((c) => cellKey(c ?? null));
  const start = keysCur.join("|");
  const goal = keysTgt.join("|");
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
          const key = cp.join("|");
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

function percentile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  return sorted[
    Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))
  ];
}

describe("basic swap plans", () => {
  it("resolves a 3-cycle in 2 swaps", () => {
    const cur = [mk("A"), mk("B"), mk("C"), mk("D"), mk("E")];
    const tgt = [mk("B"), mk("C"), mk("A"), mk("D"), mk("E")];
    const p = check(5, cur, tgt, "3-cycle");
    expect(p.swaps.length).toBe(2);
    expect(p.exact).toBe(true);
  });

  it("resolves a 2-cycle in 1 swap", () => {
    const cur = [mk("A"), mk("B"), mk("C")];
    const tgt = [mk("C"), mk("B"), mk("A")];
    const p = check(3, cur, tgt, "2-cycle");
    expect(p.swaps.length).toBe(1);
    expect(p.exact).toBe(true);
  });

  it("exploits duplicate bees", () => {
    const cur = [mk("A"), mk("A"), mk("B"), mk("C")];
    const tgt = [mk("A"), mk("B"), mk("A"), mk("C")];
    const p = check(4, cur, tgt, "dup");
    expect(p.swaps.length).toBe(1);
    expect(p.exact).toBe(true);
  });

  it("treats gifted flag as part of the key", () => {
    const cur = [mk("A", true), mk("A", false)];
    const tgt = [mk("A", false), mk("A", true)];
    const p = check(2, cur, tgt, "gifted");
    expect(p.swaps.length).toBe(1);
    expect(p.exact).toBe(true);
  });

  it("treats mutation as part of the key", () => {
    const cur = [mk("A", false, "Attack"), mk("A", false, null)];
    const tgt = [mk("A", false, null), mk("A", false, "Attack")];
    const p = check(2, cur, tgt, "mutation");
    expect(p.swaps.length).toBe(1);
    expect(p.exact).toBe(true);
  });

  it("reports multiset diff when infeasible", () => {
    const cur = [mk("A"), mk("B")];
    const tgt = [mk("A"), mk("C")];
    const p = planSwaps(cur, tgt, 2);
    expect(p.feasible).toBe(false);
    expect(p.diff.missing.length).toBe(1);
    expect(p.diff.extra.length).toBe(1);
    expect(p.diff.missing[0].key).toBe(cellKey(mk("C")));
    expect(p.diff.extra[0].key).toBe(cellKey(mk("B")));
    expect(p.swaps).toEqual([]);
    expect(p.exact).toBe(true);
  });

  it("handles all-equal and n=0 inputs", () => {
    const same = [mk("A"), mk("B"), mk("A")];
    const p = check(3, same, same, "all-equal");
    expect(p.swaps.length).toBe(0);
    expect(p.mismatched).toBe(0);
    expect(p.cycleCount).toBe(0);
    expect(p.exact).toBe(true);

    const empty = planSwaps([], [], 0);
    expect(empty.feasible).toBe(true);
    expect(empty.swaps).toEqual([]);
    expect(empty.mismatched).toBe(0);
    expect(empty.exact).toBe(true);
  });

  it("treats empty slots as a normal key", () => {
    const cur: Cell[] = [null, mk("A"), null, mk("B")];
    const tgt: Cell[] = [mk("A"), null, mk("B"), null];
    const p = check(4, cur, tgt, "empty-slots");
    expect(p.swaps.length).toBe(2);
    expect(p.exact).toBe(true);

    const cur2: Cell[] = [null, mk("A"), mk("B")];
    const tgt2: Cell[] = [mk("A"), mk("B"), null];
    const p2 = check(3, cur2, tgt2, "empty-slots-3cycle");
    expect(p2.swaps.length).toBe(2);
    expect(p2.exact).toBe(true);
    expect(cellKey(null)).toBe(EMPTY_KEY);
  });

  it("produces intermediate states consistent with simulateStates", () => {
    const cur = [mk("A"), mk("B"), mk("C"), mk("D")];
    const tgt = [mk("B"), mk("C"), mk("D"), mk("A")];
    const p = check(4, cur, tgt, "simulateStates");
    const states = simulateStates(cur, p.swaps);
    expect(states.length).toBe(p.swaps.length + 1);
    expect(states[0].map(cellKey)).toEqual(cur.map(cellKey));
    expect(states.at(-1)!.map(cellKey)).toEqual(tgt.map(cellKey));
  });
});

describe("exact minimality vs BFS", () => {
  it("matches BFS minimum on 500 seeded cases (n <= 7) with exact=true", () => {
    const rng = mulberry32(123456789);
    const alphabet = ["A", "B", "C", "D"];
    for (let t = 0; t < 500; t++) {
      const n = 2 + Math.floor(rng() * 6); // 2..7
      const base: Cell[] = [];
      for (let i = 0; i < n; i++)
        base.push(mk(alphabet[Math.floor(rng() * alphabet.length)]));
      const tgt = shuffle(base, rng);
      const plan = check(n, base, tgt, `rand#${t}`);
      expect(plan.exact, `rand#${t}: expected exact plan`).toBe(true);
      const opt = bfsMin(base, tgt);
      expect(
        plan.swaps.length,
        `rand#${t}: solver=${plan.swaps.length} vs bfs=${opt}; cur=${base.map((c) => cellKey(c)).join(",")} tgt=${tgt.map((c) => cellKey(c)).join(",")}`,
      ).toBe(opt);
    }
  });

  it("matches BFS minimum on 150 seeded gifted/mutation/empty cases (n <= 6)", () => {
    const rng = mulberry32(0x9e3779b9);
    const pool: Cell[] = [
      null,
      mk("A", false, null),
      mk("A", true, null),
      mk("A", false, "Attack"),
      mk("A", true, "Attack"),
      mk("B", false, null),
      mk("B", true, "Attack"),
    ];
    for (let t = 0; t < 150; t++) {
      const n = 2 + Math.floor(rng() * 5); // 2..6
      const base: Cell[] = [];
      for (let i = 0; i < n; i++)
        base.push(pool[Math.floor(rng() * pool.length)]);
      const tgt = shuffle(base, rng);
      const plan = check(n, base, tgt, `prop#${t}`);
      expect(plan.exact, `prop#${t}: expected exact plan`).toBe(true);
      expect(plan.swaps.length).toBe(bfsMin(base, tgt));
    }
  });

  it("sorts tied diff counts by key", () => {
    const cur = [mk("A"), mk("B")];
    const tgt = [mk("C"), mk("D")];
    const p = planSwaps(cur, tgt, 2);
    expect(p.feasible).toBe(false);
    expect(p.diff.missing.map((d) => d.key)).toEqual([
      cellKey(mk("C")),
      cellKey(mk("D")),
    ]);
    expect(p.diff.extra.map((d) => d.key)).toEqual([
      cellKey(mk("A")),
      cellKey(mk("B")),
    ]);
  });

  it("reports gifted/mutation differences in the infeasible diff", () => {
    const cur = [mk("A", true, "Attack"), mk("B", false, null)];
    const tgt = [mk("A", false, "Attack"), mk("B", false, null)];
    const p = planSwaps(cur, tgt, 2);
    expect(p.feasible).toBe(false);
    expect(p.diff.missing).toEqual([
      { key: cellKey(mk("A", false, "Attack")), count: 1 },
    ]);
    expect(p.diff.extra).toEqual([
      { key: cellKey(mk("A", true, "Attack")), count: 1 },
    ]);
  });
});

describe("balanced 50-cell performance", () => {
  const SIZE = 50;
  const TRIALS = 80;
  const generousCI = 3;

  it.each([8, 12, 16, 20, 25])(
    "stays fast and valid at %i distinct keys",
    (distinctKeyCount) => {
      const rng = mulberry32(0x5eed + distinctKeyCount * 7919);
      const keyCells: Cell[] = Array.from(
        { length: distinctKeyCount },
        (_, i) => ({
          bee: "K" + i,
          gifted: i % 3 === 0,
          mutation: i % 4 === 0 ? "Attack" : null,
        }),
      );
      const current: Cell[] = Array.from(
        { length: SIZE },
        (_, j) => keyCells[j % distinctKeyCount],
      );
      const times: number[] = [];

      for (let t = 0; t < TRIALS; t++) {
        const target = shuffle(current, rng);
        const t0 = performance.now();
        check(SIZE, current, target, `balanced-${distinctKeyCount}#${t}`);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const p95 = percentile(times, 0.95);
      const max = times.at(-1) ?? 0;
      expect(
        p95,
        `${distinctKeyCount} keys p95=${p95.toFixed(1)}ms`,
      ).toBeLessThan(50 * generousCI);
      expect(
        max,
        `${distinctKeyCount} keys max=${max.toFixed(1)}ms`,
      ).toBeLessThan(200);
    },
  );
});

describe("domain guards", () => {
  it("rejects size outside [0, MAX_SIZE] or non-integer", () => {
    const cur = new Array<Cell>(50).fill(null);
    const tgt = new Array<Cell>(50).fill(null);
    for (const bad of [51, 100, -1, 2.5, NaN, Infinity, -Infinity]) {
      expect(() => planSwaps(cur, tgt, bad), `size=${bad}`).toThrow(RangeError);
    }
  });

  it("rejects arrays shorter than size", () => {
    const short = [mk("A"), mk("B")];
    const long = new Array<Cell>(50).fill(null);
    expect(() => planSwaps(short, long, 3)).toThrow(RangeError);
    expect(() => planSwaps(long, short, 3)).toThrow(RangeError);
    expect(() => planSwaps(short, short, 3)).toThrow(RangeError);
  });

  it("accepts 50-length arrays with size=25 and ignores trailing cells", () => {
    const current = new Array<Cell>(50).fill(null);
    const target = new Array<Cell>(50).fill(null);
    const cells = [mk("A"), mk("B"), mk("C"), mk("D"), mk("E")];
    for (let i = 0; i < 25; i++) current[i] = cells[i % cells.length];
    for (let i = 0; i < 25; i++) target[i] = current[(i + 1) % 25];
    // Trailing cells deliberately differ between current and target.
    for (let i = 25; i < 50; i++) {
      current[i] = mk("X" + i);
      target[i] = mk("Y" + i);
    }
    const plan = check(25, current, target, "size-25-of-50");
    expect(plan.exact).toBe(true);
    expect(plan.swaps.length).toBeGreaterThan(0);
    for (const { a, b } of plan.swaps) {
      expect(a).toBeLessThan(25);
      expect(b).toBeLessThan(25);
    }
  });

  it("accepts size=0 with empty arrays", () => {
    const empty = planSwaps([], [], 0);
    expect(empty.feasible).toBe(true);
    expect(empty.swaps).toEqual([]);
  });
});

describe("heuristic fallback contract", () => {
  it("returns exact=false with a valid plan when the budget is tiny", () => {
    const rng = mulberry32(0x5eed + 16 * 7919);
    const keyCells: Cell[] = Array.from({ length: 16 }, (_, i) => ({
      bee: "K" + i,
      gifted: i % 3 === 0,
      mutation: i % 4 === 0 ? "Attack" : null,
    }));
    const current: Cell[] = Array.from(
      { length: 50 },
      (_, j) => keyCells[j % 16],
    );
    const target = shuffle(current, rng);

    const optimal = check(50, current, target, "fallback-reference");
    expect(optimal.exact).toBe(true);

    const forced = check(50, current, target, "fallback-tiny-time", {
      timeBudgetMs: 0,
    });
    expect(forced.exact).toBe(false);
    expect(forced.swaps.length).toBeGreaterThanOrEqual(optimal.swaps.length);

    const forcedStates = check(50, current, target, "fallback-tiny-states", {
      exactBudget: 1,
    });
    expect(forcedStates.exact).toBe(false);
    expect(forcedStates.swaps.length).toBeGreaterThanOrEqual(
      optimal.swaps.length,
    );
  });

  it("post-verifies forced fallback plans on 50 distinct keys", () => {
    const rng = mulberry32(0x1234abcd);
    const current: Cell[] = Array.from({ length: 50 }, (_, i) => mk("K" + i));
    const target = shuffle(current, rng);
    const forced = check(50, current, target, "fallback-50-distinct", {
      timeBudgetMs: 0,
      exactBudget: 1,
    });
    expect(forced.exact).toBe(false);
    expect(forced.swaps.length).toBeGreaterThan(0);
  });

  it("runs bounded 2-opt local improvement inside the heuristic fallback", () => {
    const [current, target] = makeKeyedCase(50, 8, 2607);
    const optimal = check(50, current, target, "2opt-reference");
    const forced = check(50, current, target, "2opt-heuristic", {
      exactBudget: 1,
      timeBudgetMs: 100,
    });
    expect(forced.exact).toBe(false);
    expect(forced.swaps.length).toBeGreaterThanOrEqual(optimal.swaps.length);
  });

  it("aborts cycle enumeration cleanly across scaled time budgets", () => {
    // Scale budgets to the machine's own exact-search duration so the deadline
    // lands inside cycle enumeration on both fast and slow CI runners.
    for (const seed of [92011, 92014]) {
      const [current, target] = makeKeyedCase(50, 20, seed);
      planSwaps(current, target, 50, { timeBudgetMs: 1000, exactBudget: 1e9 });
      const t0 = performance.now();
      planSwaps(current, target, 50, { timeBudgetMs: 1000, exactBudget: 1e9 });
      const baseline = performance.now() - t0;
      let sawFallback = false;
      for (let i = 1; i <= 8; i++) {
        const plan = check(50, current, target, `enum-deadline-${seed}-${i}`, {
          timeBudgetMs: baseline * (i / 8),
          exactBudget: 1e9,
        });
        if (!plan.exact) sawFallback = true;
      }
      expect(sawFallback, `seed ${seed}: expected at least one budget abort`).toBe(
        true,
      );
    }
  });
});

describe("defensive fallback paths", () => {
  it("keeps a valid heuristic plan when 2-opt local search aborts on the state cap", () => {
    // Freeze the clock so both exact search and 2-opt abort purely on their
    // deterministic state caps, with no wall-clock dependence.
    const now = spyOn(performance, "now").mockReturnValue(1000);
    try {
      const [current, target] = makeKeyedCase(50, 8, 2607);
      const forced = check(50, current, target, "2opt-state-cap", {
        exactBudget: 1,
        timeBudgetMs: 1000,
      });
      expect(forced.exact).toBe(false);
    } finally {
      now.mockRestore();
    }
  });

  it("falls back to the placement plan when integer duals overflow", async () => {
    // Disjoint cycles of these lengths sum to 180; their lcm exceeds 2^40,
    // tripping the DualOverflow sentinel in buildContext. The exact search
    // aborts, then heuristicPack's 2-opt buildContext aborts too, so planSwaps
    // must return the last-resort placement plan. MAX_SIZE is lifted only for
    // this fault-injection case; production size limits stay 50.
    const hive = { ...hiveModule };
    const lens = [41, 31, 23, 19, 17, 13, 11, 9, 7, 5, 4];
    const current: Cell[] = [];
    const target: Cell[] = [];
    for (let c = 0; c < lens.length; c++) {
      const group: Cell[] = Array.from({ length: lens[c] }, (_, j) =>
        mk(`K${c}_${j}`),
      );
      for (let j = 0; j < lens[c]; j++) {
        current.push(group[j]);
        target.push(group[(j + 1) % lens[c]]);
      }
    }
    const n = current.length;
    await mock.module("./hive", () => ({ ...hive, MAX_SIZE: 200 }));
    try {
      const plan = check(n, current, target, "dual-overflow-placement", {
        timeBudgetMs: 1000,
        exactBudget: 1e9,
      });
      expect(plan.exact).toBe(false);
      expect(plan.matched).toBe(0);
      expect(plan.cycleSizes).toEqual([...lens].sort((a, b) => a - b));
    } finally {
      await mock.module("./hive", () => hive);
    }
  });
});

/** Seeded 50-cell hive with `distinct` distinct key types. */
function makeKeyedCase(
  n: number,
  distinct: number,
  seed: number,
): [Cell[], Cell[]] {
  const keyCells: Cell[] = Array.from({ length: distinct }, (_, i) => ({
    bee: "K" + i,
    gifted: i % 3 === 0,
    mutation: i % 4 === 0 ? "Attack" : null,
  }));
  const current: Cell[] = Array.from(
    { length: n },
    (_, j) => keyCells[j % distinct],
  );
  return [current, shuffle(current, mulberry32(seed))];
}
