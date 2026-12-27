import { expect, it, mock } from "bun:test";
import { planSwaps } from "./solver";
import type { Cell } from "./hive";
import * as hiveModule from "./hive";
import { cell as mk } from "./test-utils";

// Isolated in its own test file because Bun's mock.module mutates the
// process-wide module registry and cannot be fully undone by mock.restore().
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
    const plan = planSwaps(current, target, n, {
      timeBudgetMs: 1000,
      exactBudget: 1e9,
    });
    expect(plan.feasible).toBe(true);
    expect(plan.exact).toBe(false);
    expect(plan.abortReason).toBe("dual-overflow");
    expect(plan.matched).toBe(0);
    expect(plan.cycleSizes).toEqual([...lens].sort((a, b) => a - b));
  } finally {
    await mock.module("./hive", () => hive);
    mock.restore();
  }
});
