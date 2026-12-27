import { describe, expect, it, mock, spyOn } from "bun:test";
import {
  SOLVER_LIMITS,
  PACK_INVARIANT_HOLDS,
  applySwaps,
  planSwaps,
  simulateStates,
  verifyPlan,
} from "./solver";
import type { AbortReason, PlanOptions, PlanResult } from "./solver";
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

const VALID_REASONS: AbortReason[] = [
  "exact",
  "state-budget",
  "time-budget",
  "enumeration",
  "dual-overflow",
  "invalid-graph",
  "heuristic",
  "verification",
];

/** Asserts plan validity: simulation, length identity, cycle accounting, abortReason honesty. */
function check(
  n: number,
  cur: Cell[],
  tgt: Cell[],
  label: string,
  options?: PlanOptions,
): PlanResult {
  const plan = planSwaps(cur, tgt, n, options);
  expect(plan.feasible, `${label}: unexpectedly infeasible`).toBe(true);
  expect(VALID_REASONS, `${label}: abortReason`).toContain(plan.abortReason);
  expect(plan.exact, `${label}: exact/abortReason mismatch`).toBe(
    plan.abortReason === "exact",
  );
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

describe("basic swap plans", () => {
  it("resolves a 3-cycle in 2 swaps", () => {
    const cur = [mk("A"), mk("B"), mk("C"), mk("D"), mk("E")];
    const tgt = [mk("B"), mk("C"), mk("A"), mk("D"), mk("E")];
    const p = check(5, cur, tgt, "3-cycle");
    expect(p.swaps.length).toBe(2);
    expect(p.exact).toBe(true);
    expect(p.abortReason).toBe("exact");
  });

  it("resolves a 2-cycle in 1 swap", () => {
    const cur = [mk("A"), mk("B"), mk("C")];
    const tgt = [mk("C"), mk("B"), mk("A")];
    const p = check(3, cur, tgt, "2-cycle");
    expect(p.swaps.length).toBe(1);
    expect(p.exact).toBe(true);
    expect(p.abortReason).toBe("exact");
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
    expect(p.abortReason).toBe("exact");
  });

  it("handles all-equal and n=0 inputs", () => {
    const same = [mk("A"), mk("B"), mk("A")];
    const p = check(3, same, same, "all-equal");
    expect(p.swaps.length).toBe(0);
    expect(p.mismatched).toBe(0);
    expect(p.cycleCount).toBe(0);
    expect(p.exact).toBe(true);
    expect(p.abortReason).toBe("exact");

    const empty = planSwaps([], [], 0);
    expect(empty.feasible).toBe(true);
    expect(empty.swaps).toEqual([]);
    expect(empty.mismatched).toBe(0);
    expect(empty.exact).toBe(true);
    expect(empty.abortReason).toBe("exact");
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

  it.each([8, 12, 16, 20, 25])(
    "stays valid at %i distinct keys",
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

      for (let t = 0; t < TRIALS; t++) {
        const target = shuffle(current, rng);
        check(SIZE, current, target, `balanced-${distinctKeyCount}#${t}`);
      }
    },
  );

  it("meets 16-key latency guardrails without hitting the wall-clock valve", () => {
    const [current, target] = makeKeyedCase(SIZE, 16, 0x5eed + 16 * 7919);
    const times: number[] = [];
    const reasons = new Set<AbortReason>();
    for (let t = 0; t < TRIALS; t++) {
      const t0 = performance.now();
      const plan = planSwaps(current, target, SIZE);
      times.push(performance.now() - t0);
      reasons.add(plan.abortReason);
    }
    times.sort((a, b) => a - b);
    const p95 = percentile(times, 0.95);
    const max = times.at(-1) ?? 0;
    expect(p95, `16-key p95=${p95.toFixed(1)}ms`).toBeLessThan(25);
    expect(
      max,
      `16-key max=${max.toFixed(1)}ms vs time budget ${SOLVER_LIMITS.DEFAULT_TIME_BUDGET_MS}ms`,
    ).toBeLessThanOrEqual(SOLVER_LIMITS.DEFAULT_TIME_BUDGET_MS);
    // The deterministic state budget binds first; the wall-clock safety valve
    // must not be the reason any plan is non-exact.
    expect(reasons.has("time-budget")).toBe(false);
  });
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

  it("rejects NaN, infinite, and negative budgets", () => {
    const [cur, tgt] = makeKeyedCase(6, 4, 42);
    for (const bad of [NaN, Infinity, -Infinity, -1, -0.001]) {
      expect(
        () => planSwaps(cur, tgt, 6, { timeBudgetMs: bad }),
        `timeBudgetMs=${bad}`,
      ).toThrow(RangeError);
      expect(
        () => planSwaps(cur, tgt, 6, { exactBudget: bad }),
        `exactBudget=${bad}`,
      ).toThrow(RangeError);
    }
  });

  it("accepts zero and fractional budgets deterministically", () => {
    const cur = [mk("A"), mk("B"), mk("C"), mk("D"), mk("E"), mk("F")];
    const tgt = [mk("B"), mk("C"), mk("A"), mk("E"), mk("F"), mk("D")];
    const exact = planSwaps(cur, tgt, 6, {
      timeBudgetMs: 1000,
      exactBudget: 1e9,
    });
    expect(exact.exact).toBe(true);
    expect(exact.abortReason).toBe("exact");

    const zeroStates = check(6, cur, tgt, "zero-exact-budget", {
      exactBudget: 0,
    });
    expect(zeroStates.exact).toBe(false);
    expect(zeroStates.abortReason).toBe("state-budget");

    const frac = check(6, cur, tgt, "fractional-exact-budget", {
      exactBudget: 1.9,
    });
    expect(frac.exact).toBe(false);
    expect(frac.abortReason).toBe("state-budget");

    const zeroTime = check(6, cur, tgt, "zero-time-budget", {
      timeBudgetMs: 0,
    });
    expect(zeroTime.exact).toBe(false);
    expect(zeroTime.abortReason).toBe("time-budget");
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

  it.each([30, 35, 40, 45])("accepts 50-length arrays with size=%i", (size) => {
    const [cur, tgt] = makeKeyedCase(size, 8, 1000 + size);
    const plan = check(size, cur, tgt, `size-${size}-of-50`);
    expect(plan.exact).toBe(true);
    expect(plan.abortReason).toBe("exact");
  });

  it("accepts size=0 with empty arrays", () => {
    const empty = planSwaps([], [], 0);
    expect(empty.feasible).toBe(true);
    expect(empty.swaps).toEqual([]);
  });

  it("satisfies the packCounts bit-width invariant", () => {
    expect(PACK_INVARIANT_HOLDS).toBe(true);
    expect(SOLVER_LIMITS.MAX_EXACT_STATES).toBeGreaterThanOrEqual(
      SOLVER_LIMITS.DEFAULT_EXACT_BUDGET,
    );
  });
});

describe("determinism and abortReason semantics", () => {
  it("returns an identical plan across repeated runs, including budget-tight cases", () => {
    const cases: [Cell[], Cell[], PlanOptions | undefined, string][] = [
      [...makeKeyedCase(50, 16, 0x5eed + 16 * 7919), undefined, "default"],
      [
        ...makeKeyedCase(50, 16, 0x5eed + 16 * 7919),
        { exactBudget: 8_000 },
        "state-cap-8000",
      ],
      [
        ...makeKeyedCase(50, 16, 0x5eed + 16 * 7919),
        { exactBudget: 1 },
        "state-cap-1",
      ],
      [...makeKeyedCase(50, 8, 2607), { timeBudgetMs: 0 }, "time-cap-0"],
    ];
    for (const [cur, tgt, options, label] of cases) {
      const ref = planSwaps(cur, tgt, 50, options);
      for (let rep = 0; rep < 12; rep++) {
        const again = planSwaps(cur, tgt, 50, options);
        expect(again.swaps, `${label} rep ${rep}: swap plan diverged`).toEqual(
          ref.swaps,
        );
        expect(
          again.abortReason,
          `${label} rep ${rep}: abortReason diverged`,
        ).toBe(ref.abortReason);
        expect(again.exact).toBe(ref.exact);
      }
    }
  });

  it("uses the deterministic state budget as the primary limit", () => {
    const [cur, tgt] = makeKeyedCase(50, 8, 2607);
    // Frozen clock: even with timeBudgetMs: 0 the state cap is checked first.
    const now = spyOn(performance, "now").mockReturnValue(1000);
    try {
      const p = check(50, cur, tgt, "primary-state-cap", {
        exactBudget: 1,
        timeBudgetMs: 0,
      });
      expect(p.abortReason).toBe("state-budget");
      expect(p.exact).toBe(false);
    } finally {
      now.mockRestore();
    }
  });

  it("reports time-budget only when the wall-clock safety valve trips", () => {
    const [cur, tgt] = makeKeyedCase(50, 8, 2607);
    const p = check(50, cur, tgt, "time-valve", {
      timeBudgetMs: 0,
      exactBudget: 1e9,
    });
    expect(p.abortReason).toBe("time-budget");
    expect(p.exact).toBe(false);
  });

  it("keeps exact=true on infeasible diffs regardless of budget", () => {
    const p = planSwaps([mk("A"), mk("B")], [mk("A"), mk("C")], 2, {
      timeBudgetMs: 0,
      exactBudget: 0,
    });
    expect(p.feasible).toBe(false);
    expect(p.exact).toBe(true);
    expect(p.abortReason).toBe("exact");
  });
});

describe("heuristic fallback contract", () => {
  it("returns exact=false with a valid plan when the budget is tiny", () => {
    const [current, target] = makeKeyedCase(50, 16, 0x5eed + 16 * 7919);

    const optimal = check(50, current, target, "fallback-reference", {
      timeBudgetMs: 1000,
      exactBudget: 1e9,
    });
    expect(optimal.exact).toBe(true);
    expect(optimal.abortReason).toBe("exact");

    const forced = check(50, current, target, "fallback-tiny-time", {
      timeBudgetMs: 0,
    });
    expect(forced.exact).toBe(false);
    expect(forced.abortReason).toBe("time-budget");
    expect(forced.swaps.length).toBeGreaterThanOrEqual(optimal.swaps.length);
    expect(forced.swaps.length).toBeLessThanOrEqual(optimal.swaps.length + 2);

    const forcedStates = check(50, current, target, "fallback-tiny-states", {
      exactBudget: 1,
    });
    expect(forcedStates.exact).toBe(false);
    expect(forcedStates.abortReason).toBe("state-budget");
    expect(forcedStates.swaps.length).toBeGreaterThanOrEqual(
      optimal.swaps.length,
    );
    expect(forcedStates.swaps.length).toBeLessThanOrEqual(
      optimal.swaps.length + 2,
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
    expect(forced.abortReason).toBe("time-budget");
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
    expect(forced.abortReason).toBe("state-budget");
    expect(forced.swaps.length).toBeGreaterThanOrEqual(optimal.swaps.length);
    expect(forced.swaps.length).toBeLessThanOrEqual(optimal.swaps.length + 2);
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
      expect(forced.abortReason).toBe("state-budget");
    } finally {
      now.mockRestore();
    }
  });

  it("falls back to placementPlan when the heuristic peel safety valve expires", () => {
    // Deterministic fake clock: jump past the heuristic safety valve during
    // greedy peeling, so no heuristic cycles are produced.
    let calls = 0;
    const now = spyOn(performance, "now").mockImplementation(() =>
      ++calls < 5 ? 1000 : 1000 + calls * 1000,
    );
    try {
      const [current, target] = makeKeyedCase(50, 8, 2607);
      const forced = check(50, current, target, "peel-time-valve", {
        exactBudget: 1,
      });
      expect(forced.exact).toBe(false);
      expect(forced.abortReason).toBe("heuristic");
    } finally {
      now.mockRestore();
    }
  });

  it("aborts 2-opt local search cleanly when the heuristic safety valve expires", () => {
    // Deterministic fake clock: normal time through greedy peel, then jump
    // past the heuristic safety valve inside 2-opt.
    let calls = 0;
    const now = spyOn(performance, "now").mockImplementation(() =>
      ++calls < 20 ? 1000 : 1000 + calls * 1000,
    );
    try {
      const [current, target] = makeKeyedCase(50, 8, 2607);
      const forced = check(50, current, target, "2opt-time-valve", {
        exactBudget: 1,
      });
      expect(forced.exact).toBe(false);
      expect(forced.abortReason).toBe("state-budget");
    } finally {
      now.mockRestore();
    }
  });

  it("aborts cycle enumeration on the wall-clock safety valve", () => {
    // Trial 71 of the 16-key distribution needs >20k exact states, so the
    // enumeration DFS polls the deadline many times.
    const [current, base] = makeKeyedCase(50, 16, 0x5eed + 16 * 7919);
    const rng = mulberry32(0x5eed + 16 * 7919);
    let target = base;
    for (let i = 0; i <= 71; i++) target = shuffle(current, rng);
    let calls = 0;
    const now = spyOn(performance, "now").mockImplementation(() =>
      ++calls < 50 ? 1000 : 2001,
    );
    try {
      const forced = check(50, current, target, "enum-time-valve", {
        timeBudgetMs: 1000,
        exactBudget: 1e9,
      });
      expect(forced.exact).toBe(false);
      expect(forced.abortReason).toBe("time-budget");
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
      expect(plan.abortReason).toBe("dual-overflow");
      expect(plan.matched).toBe(0);
      expect(plan.cycleSizes).toEqual([...lens].sort((a, b) => a - b));
    } finally {
      await mock.module("./hive", () => hive);
    }
  });
});

describe("verifyPlan invariants and swap helpers", () => {
  const cur = [mk("A"), mk("B"), mk("C")];
  const tgt = [mk("B"), mk("C"), mk("A")];
  const curKeys = cur.map(cellKey);
  const tgtKeys = tgt.map(cellKey);

  it("accepts a valid plan and rejects broken accounting or indices", () => {
    const valid: PlanResult = {
      feasible: true,
      diff: { missing: [], extra: [] },
      swaps: [
        { a: 0, b: 1 },
        { a: 1, b: 2 },
      ],
      mismatched: 3,
      matched: 0,
      cycleCount: 1,
      cycleSizes: [3],
      exact: true,
      abortReason: "exact",
    };
    expect(verifyPlan(curKeys, tgtKeys, 3, valid)).toBe(true);
    expect(verifyPlan(curKeys, tgtKeys, 3, { ...valid, exact: false })).toBe(
      false,
    );
    expect(
      verifyPlan(curKeys, tgtKeys, 3, {
        ...valid,
        abortReason: "state-budget",
      }),
    ).toBe(false);
    expect(
      verifyPlan(curKeys, tgtKeys, 3, {
        ...valid,
        diff: { missing: [{ key: "x", count: 1 }], extra: [] },
      }),
    ).toBe(false);
    expect(verifyPlan(curKeys, tgtKeys, 3, { ...valid, matched: 1 })).toBe(
      false,
    );
    expect(verifyPlan(curKeys, tgtKeys, 3, { ...valid, cycleCount: 2 })).toBe(
      false,
    );
    expect(
      verifyPlan(curKeys, tgtKeys, 3, { ...valid, cycleSizes: [2, 1] }),
    ).toBe(false);
    expect(
      verifyPlan(curKeys, tgtKeys, 3, { ...valid, swaps: [{ a: 0, b: 1 }] }),
    ).toBe(false);
    expect(
      verifyPlan(curKeys, tgtKeys, 3, {
        ...valid,
        swaps: [
          { a: NaN, b: 1 },
          { a: 1, b: 2 },
        ],
      }),
    ).toBe(false);
    expect(
      verifyPlan(curKeys, tgtKeys, 3, {
        ...valid,
        swaps: [
          { a: -1, b: 1 },
          { a: 1, b: 2 },
        ],
      }),
    ).toBe(false);
    expect(
      verifyPlan(curKeys, tgtKeys, 3, {
        ...valid,
        swaps: [
          { a: 0, b: 3 },
          { a: 1, b: 2 },
        ],
      }),
    ).toBe(false);
  });

  it("applySwaps honors upTo without mutating input cells", () => {
    const swaps = [
      { a: 0, b: 1 },
      { a: 1, b: 2 },
    ];
    const before = cur.map(cellKey);
    expect(applySwaps(cur, swaps, 0).map(cellKey)).toEqual(before);
    expect(applySwaps(cur, swaps, -1).map(cellKey)).toEqual(before);
    expect(applySwaps(cur, swaps, 99).map(cellKey)).toEqual(tgt.map(cellKey));
    expect(applySwaps(cur, []).map(cellKey)).toEqual(before);
    expect(cur.map(cellKey)).toEqual(before);
    expect(simulateStates(cur, [])).toEqual([cur]);
  });
});
