import { describe, expect, test } from "bun:test";
import { cellKey } from "./hive";
import type { Cell } from "./hive";
import type { PlanResult } from "./solver";
import type { ActiveCombo } from "./combos";
import {
  buildStepViews,
  describeSwapStep,
  formatDiffCount,
  formatPlanText,
  formatStepValueText,
  formatToken,
  planResetToken,
  tokenBadges,
} from "./planView";

const BASIC: Cell = { bee: "Basic", gifted: false, mutation: null };
const GIFTED_MUT: Cell = { bee: "Basic", gifted: true, mutation: "Attack" };
const VECTOR: Cell = { bee: "Vector", gifted: false, mutation: null };

function plan(overrides: Partial<PlanResult> = {}): PlanResult {
  return {
    feasible: true,
    diff: { missing: [], extra: [] },
    swaps: [{ a: 0, b: 1 }],
    mismatched: 2,
    matched: 0,
    cycleCount: 1,
    cycleSizes: [2],
    exact: true,
    abortReason: "exact",
    ...overrides,
  };
}

const NO_COMBOS: ActiveCombo[] = [];

describe("planResetToken (QR-65 F1)", () => {
  test("same plan content yields the same token", () => {
    const a = plan();
    const b = plan();
    expect(a).not.toBe(b);
    expect(planResetToken(a)).toBe(planResetToken(b));
  });

  test("swap order, abortReason, feasibility and diff change the token", () => {
    const base = planResetToken(plan());
    expect(planResetToken(plan({ swaps: [{ a: 0, b: 2 }] }))).not.toBe(base);
    expect(
      planResetToken(plan({ exact: false, abortReason: "state-budget" })),
    ).not.toBe(base);
    expect(
      planResetToken(
        plan({ feasible: false, diff: { missing: [], extra: [] } }),
      ),
    ).not.toBe(base);
    expect(
      planResetToken(
        plan({
          diff: {
            missing: [{ key: cellKey(GIFTED_MUT), count: 1 }],
            extra: [{ key: cellKey(VECTOR), count: 1 }],
          },
        }),
      ),
    ).not.toBe(base);
    expect(planResetToken(plan({ cycleSizes: [3], cycleCount: 1 }))).not.toBe(
      base,
    );
  });
});

describe("formatToken / tokenBadges (QR-66 F3)", () => {
  test("empty token and plain / gifted / mutated labels in both languages", () => {
    expect(formatToken(null, "en")).toBe("empty");
    expect(formatToken(null, "ru")).toBe("пусто");
    expect(
      formatToken({ bee: "Basic", gifted: false, mutation: null }, "en"),
    ).toBe("Basic");
    expect(
      formatToken({ bee: "Basic", gifted: true, mutation: "Attack" }, "en"),
    ).toBe("Basic ★ [Attack]");
    expect(
      formatToken({ bee: "Basic", gifted: true, mutation: "Attack" }, "ru"),
    ).toBe("Базовая ★ [Атака]");
    expect(tokenBadges(null, "en")).toEqual({
      gifted: "",
      mutation: "",
      mutationColor: "",
      mutationTitle: "",
    });
    const badges = tokenBadges(
      { bee: "Basic", gifted: true, mutation: "Attack" },
      "ru",
    );
    expect(badges.gifted).toBe("★");
    expect(badges.mutation).toBe("ATK");
    expect(badges.mutationColor).toBe("#ef4444");
    expect(badges.mutationTitle).toBe("Мутация: Атака");
    expect(
      tokenBadges({ bee: "Basic", gifted: false, mutation: null }, "en")
        .mutation,
    ).toBe("");
  });
});

describe("describeSwapStep / buildStepViews / a11y text", () => {
  const current: Cell[] = [GIFTED_MUT, VECTOR, BASIC];
  const swaps = [{ a: 0, b: 1 }];
  const states = [current, [VECTOR, GIFTED_MUT, BASIC]];

  test("step view carries gifted/mutation identity, action label and resulting-contents title", () => {
    const [view] = buildStepViews(states, swaps, "en");
    expect(view.number).toBe(1);
    expect(view.nameA).toBe("Basic");
    expect(view.nameB).toBe("Vector");
    expect(view.tokenA).toBe("Basic ★ [Attack]");
    expect(view.badgeA.gifted).toBe("★");
    expect(view.badgeA.mutation).toBe("ATK");
    expect(view.ariaLabel).toContain("Basic ★ [Attack], column 1, row 1");
    expect(view.title).toBe(
      "After step 1: slot 1 holds Vector, slot 2 holds Basic ★ [Attack]",
    );
    expect(view.copyLine).toBe(
      "1. Slot 1 (Basic ★ [Attack]) ⇄ slot 2 (Vector)",
    );
    expect(describeSwapStep(states, swaps[0], 0, "ru").title).toBe(
      "После шага 1: в слоте 1 — Вектор, в слоте 2 — Базовая ★ [Атака]",
    );
  });

  test("memoizes by states/swaps identity and language", () => {
    const first = buildStepViews(states, swaps, "en");
    expect(buildStepViews(states, swaps, "en")).toBe(first);
    expect(buildStepViews(states, swaps, "ru")).not.toBe(first);
    expect(buildStepViews([current], [], "en")).toEqual([]);
  });

  test("formatStepValueText and formatDiffCount", () => {
    const views = buildStepViews(states, swaps, "en");
    expect(formatStepValueText(0, views, "en")).toBe("Before step 1 of 1");
    expect(formatStepValueText(1, views, "en")).toBe(
      "After step 1 of 1: slot 1 holds Vector, slot 2 holds Basic ★ [Attack]",
    );
    expect(formatStepValueText(0, views, "ru")).toBe("До шага 1 из 1");
    expect(formatStepValueText(1, views, "ru")).toContain("После шага 1 из 1");
    expect(formatStepValueText(9, views, "en")).toBe("9 / 1");
    expect(formatDiffCount(2, "missing", "ru")).toBe("нужно +2 пчёлы");
    expect(formatDiffCount(1, "missing", "en")).toBe("need +1 bee");
    expect(formatDiffCount(3, "extra", "en")).toBe("−3");
  });
});

describe("formatPlanText (QR-65 F2 / QR-66 F3,F4)", () => {
  const current: Cell[] = [GIFTED_MUT, VECTOR, BASIC];
  const exact = plan();
  const heuristic = plan({ exact: false, abortReason: "state-budget" });

  test("exact plan claims minimum in EN and RU and includes gifted/mutation step lines", () => {
    const en = formatPlanText({
      current,
      plan: exact,
      size: 3,
      activeCurrent: NO_COMBOS,
      activeTarget: NO_COMBOS,
      lang: "en",
    });
    expect(en).toContain("Minimum Slot-Swapper uses: 1");
    expect(en).toContain("1. Slot 1 (Basic ★ [Attack]) ⇄ slot 2 (Vector)");
    expect(en).toContain("Combos now: none");
    const ru = formatPlanText({
      current,
      plan: exact,
      size: 3,
      activeCurrent: NO_COMBOS,
      activeTarget: NO_COMBOS,
      lang: "ru",
    });
    expect(ru).toContain("Минимальное число использований Слот-Сваппера: 1");
    expect(ru).toContain("1. Слот 1 (Базовая ★ [Атака]) ⇄ слот 2 (Вектор)");
  });

  test("heuristic plan never claims minimum and reports abortReason in EN and RU", () => {
    const en = formatPlanText({
      current,
      plan: heuristic,
      size: 3,
      activeCurrent: NO_COMBOS,
      activeTarget: NO_COMBOS,
      lang: "en",
    });
    expect(en).toContain(
      "Solver plan (1 swaps, not guaranteed minimal; stopped: state-budget)",
    );
    expect(en.toLowerCase()).not.toContain("minimum");
    const ru = formatPlanText({
      current,
      plan: heuristic,
      size: 3,
      activeCurrent: NO_COMBOS,
      activeTarget: NO_COMBOS,
      lang: "ru",
    });
    expect(ru).toContain(
      "План решателя (1 свапов, не гарантированно минимальный; остановка: state-budget)",
    );
    expect(ru.toLowerCase()).not.toContain("минимум");
  });

  test("simulates swaps in order via solver.simulateStates", () => {
    const twoSwaps = plan({
      swaps: [
        { a: 0, b: 1 },
        { a: 1, b: 2 },
      ],
      mismatched: 3,
      cycleCount: 1,
      cycleSizes: [3],
    });
    const text = formatPlanText({
      current,
      plan: twoSwaps,
      size: 3,
      activeCurrent: NO_COMBOS,
      activeTarget: NO_COMBOS,
      lang: "en",
    });
    // After swap 1 slot 2 holds Basic ★ [Attack]; swap 2 exchanges it with slot 3's Basic.
    expect(text).toContain("2. Slot 2 (Basic ★ [Attack]) ⇄ slot 3 (Basic)");
  });

  test("zero-swap and infeasible plans export honest text with gifted/mutation diff", () => {
    const zero = formatPlanText({
      current,
      plan: plan({ swaps: [], mismatched: 0, cycleCount: 0, cycleSizes: [] }),
      size: 3,
      activeCurrent: NO_COMBOS,
      activeTarget: NO_COMBOS,
      lang: "en",
    });
    expect(zero).toContain(
      "The hive already matches the target — no swaps needed.",
    );
    const infeasible = plan({
      feasible: false,
      swaps: [],
      diff: {
        missing: [{ key: cellKey(GIFTED_MUT), count: 2 }],
        extra: [{ key: cellKey(VECTOR), count: 1 }],
      },
    });
    const en = formatPlanText({
      current,
      plan: infeasible,
      size: 3,
      activeCurrent: NO_COMBOS,
      activeTarget: NO_COMBOS,
      lang: "en",
    });
    expect(en).toContain(
      "Target is unreachable with swaps only: the bee sets differ.",
    );
    expect(en).toContain("Missing: 2× Basic ★ [Attack]");
    expect(en).toContain("Extra: 1× Vector");
    const ru = formatPlanText({
      current,
      plan: infeasible,
      size: 3,
      activeCurrent: NO_COMBOS,
      activeTarget: NO_COMBOS,
      lang: "ru",
    });
    expect(ru).toContain("Не хватает: 2× Базовая ★ [Атака]");
    expect(ru).toContain("Лишняя: 1× Вектор");
  });

  test("lists active combo names or localized none", () => {
    const combo = {
      code: "T1",
      color: "#fff",
      cells: [0],
      combo: {
        id: 1,
        name: "Test Combo",
        effect: ["+1%"],
        slots: [],
        color: "Red" as const,
        rarity: "Common" as const,
      },
    } as unknown as ActiveCombo;
    const text = formatPlanText({
      current,
      plan: exact,
      size: 3,
      activeCurrent: [combo],
      activeTarget: NO_COMBOS,
      lang: "en",
    });
    expect(text).toContain("Combos now: Test Combo [T1]");
    expect(text).toContain("Combos in target: none");
  });
});
