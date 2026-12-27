import { AsyncLocalStorage } from 'node:async_hooks';
import { describe, expect, it as bunIt } from 'bun:test';
import { hc312PlainHive, hc369PlainHive, hc471PartialHive, lcg, sameMultiset, multiset } from './test-utils';
import { BEES, MUTATION_GROUPS } from '../data/bees';
import {
  BUILT_COMBOS,
  COMBOS,
  builtCombo,
  GIFT_TREAT,
  MUTATION_TREAT,
  applyComboToCells,
  buildComboPlan,
  comboAvailability,
  comboFitsSize,
  comboNeeds,
  countBuildableCombos,
  countReachableCombos,
  findActiveCombos,
  findActiveCombosDetailed,
  slotFit,
  slotUpgradeCost,
  summarizeAvailability,
  validateCombos,
} from './combos';
import type { Combo, ComboNeed, ComboPlan, ComboPlacement, ComboSlot, ComboStampStats } from './combos';
import { buildDemo } from './demo';
import { COLS, MAX_ROWS, cellKey, cloneCells, countBees, emptyCells, parseKey } from './hive';
import type { Cell } from './hive';

// Per-test failure counter carried via ALS so --concurrent cannot mix
// check() results between tests.
const failureScope = new AsyncLocalStorage<{ count: number }>();
const it: typeof bunIt = ((name: string, fn: () => void | Promise<void>) =>
  bunIt(name, () => failureScope.run({ count: 0 }, () => fn()))) as typeof bunIt;
function check(cond: boolean, msg: string) {
  if (!cond) {
    const scope = failureScope.getStore();
    if (scope) scope.count++;
    console.error('FAIL:', msg);
  }
}
function expectNoFailures() {
  expect(failureScope.getStore()?.count ?? 0).toBe(0);
}

const demo = buildDemo();

describe('combos', () => {
  // 1) Every combo stamped into an empty 50-slot hive must become active at its placement.
  it('activates every combo right after stamping into an empty hive', () => {
    for (const b of BUILT_COMBOS) {
      const res = applyComboToCells(emptyCells(), b.combo, 50);
      check(!!res, `${b.combo.code} stamp returned null`);
      if (!res) continue;
      const placed = new Set(res.placement.cells);
      const active = findActiveCombos(res.cells, 50);
      const mine = active.find((a) => a.code === b.combo.code);
      check(!!mine, `${b.combo.code} (${b.combo.name}) not active right after stamping`);
      if (mine) {
        for (const c of mine.cells) check(placed.has(c), `${b.combo.code} active at unexpected cells`);
      }
      check(res.matched + res.upgraded + res.swapped === 0, `${b.combo.code} empty hive counts wrong`);
      check(res.emptyFilled === b.combo.slots.length, `${b.combo.code} emptyFilled expected ${b.combo.slots.length}, got ${res.emptyFilled}`);
    }
    expectNoFailures();
  });

  // 2) Demo target: stamping every combo buildable from the demo bees must
  //    preserve the multiset, so the swap plan stays feasible.
  it('preserves the demo multiset when stamping buildable combos', () => {
    const before = multiset(demo.target);
    let buildableChecked = 0;
    for (const b of BUILT_COMBOS) {
      // Only combos that can be built from the demo bees (gifted/mutation free and same multiset).
      if (b.combo.mutation || b.combo.slots.some((s) => s.gifted)) continue;
      const need = new Map<string, number>();
      for (const s of b.combo.slots) need.set(s.bee, (need.get(s.bee) ?? 0) + 1);
      let can = true;
      const have = multiset(demo.target);
      for (const [bee, n] of need) {
        const cnt = [...have.entries()]
          .filter(([k]) => {
            const p = parseKey(k);
            return p?.bee === bee && p.gifted === false;
          })
          .reduce((a, [, v]) => a + v, 0);
        if (cnt < n) can = false;
      }
      if (!can) continue;
      buildableChecked++;
      const res = applyComboToCells(demo.target, b.combo, 50);
      check(!!res, `${b.combo.code} demo stamp null`);
      if (!res) continue;
      check(sameMultiset(before, multiset(res.cells)), `${b.combo.code} changed the demo multiset (overwritten=${res.overwritten}, emptyFilled=${res.emptyFilled})`);
      check(res.overwritten === 0 && res.emptyFilled === 0, `${b.combo.code} lost/filled bees in full demo hive`);
      check(res.active, `${b.combo.code} ended up inactive after stamping into demo target`);
      const active = findActiveCombos(res.cells, 50);
      check(active.some((a) => a.code === b.combo.code), `${b.combo.code} not active after stamping into demo target`);
    }
    check(buildableChecked >= 20, `expected many buildable combos in demo, checked ${buildableChecked}`);
    expectNoFailures();
  });

  // 3) Re-apply twice is idempotent-ish (combo already there → all matched).
  it('matches all slots when re-applying an existing combo', () => {
    const b = BUILT_COMBOS.find((x) => x.combo.code === 'HC301')!;
    const first = applyComboToCells(demo.target, b.combo, 50)!;
    const second = applyComboToCells(first.cells, b.combo, 50)!;
    check(second.matched === b.combo.slots.length, `re-apply should match all slots, got ${second.matched}`);
    check(second.swapped + second.overwritten + second.emptyFilled + second.upgraded === 0, 're-apply should not change anything');
    expectNoFailures();
  });

  // 4) Size filtering: all 204 shapes are small enough for the 25-slot hive.
  it('fits all combos in 25 slots', () => {
    const size = 25;
    let fitsCount = 0;
    for (const c of COMBOS) if (comboFitsSize(c, size)) fitsCount++;
    check(fitsCount === COMBOS.length, `expected all combos to fit 25 slots, got ${fitsCount}`);
    expectNoFailures();
  });

  // 5) Count sanity on demo.
  it('has expected bee and combo counts on demo', () => {
    check(countBees(demo.current, 50) === 50, 'demo current should have 50 bees');
    check(countBees(demo.target, 50) === 50, 'demo target should have 50 bees');
    check(findActiveCombos(demo.current, 50).length === 0, 'demo current should have no combos');
    check(findActiveCombos(demo.target, 50).length === 8, `demo target should have 8 combos, got ${findActiveCombos(demo.target, 50).length}`);
    expectNoFailures();
  });

  // 6) Cloning safety: stamping must not mutate the input array.
  it('does not mutate its input array when stamping', () => {
    const snapshot = cloneCells(demo.target);
    const b = BUILT_COMBOS[10];
    applyComboToCells(demo.target, b.combo, 50);
    check(snapshot.every((c, i) => cellKey(c) === cellKey(demo.target[i])), 'applyComboToCells mutated its input');
    expectNoFailures();
  });

  // 7) "Combos from my bees" — buildable from the existing bees only (no bees added or removed).
  it('counts only combos buildable from existing bees', () => {
    check(countBuildableCombos(emptyCells(), 50) === 0, 'empty hive should have no buildable combos');

    // A hive made of one plain combo's bees: that combo is buildable, and every
    // buildable combo can be stamped without changing the bee multiset.
    const plain = COMBOS.find((c) => !c.mutation && c.slots.every((s) => !s.gifted))!;
    const cells = applyComboToCells(emptyCells(), plain, 50)!.cells;
    const count = countBuildableCombos(cells, 50);
    const viaCheck = COMBOS.filter((c) => comboFitsSize(c, 50) && comboAvailability(c, cells, 50).buildable).length;
    check(count === viaCheck, `buildable count ${count} !== availability ${viaCheck}`);
    check(count >= 1, 'stamped combo should be buildable from its own hive');
    check(comboAvailability(plain, cells, 50).buildable, `${plain.code} should be buildable`);
    for (const c of COMBOS) {
      if (!comboFitsSize(c, 50) || !comboAvailability(c, cells, 50).buildable) continue;
      const res = applyComboToCells(cells, c, 50)!;
      check(
        res.overwritten === 0 && res.emptyFilled === 0,
        `${c.code} counted as buildable, but stamping needed overwritten=${res.overwritten} emptyFilled=${res.emptyFilled}`,
      );
    }

    // Gifted requirement: the same species without the gifted flag is not enough.
    const giftedCombo = COMBOS.find((c) => !c.mutation && c.slots.some((s) => s.gifted))!;
    const withGifted = applyComboToCells(emptyCells(), giftedCombo, 50)!.cells;
    const withoutGifted = withGifted.map((c) => (c ? { ...c, gifted: false } : null));
    check(comboAvailability(giftedCombo, withGifted, 50).buildable, 'gifted combo buildable from its gifted bees');
    check(!comboAvailability(giftedCombo, withoutGifted, 50).buildable, 'gifted combo must not be buildable without gifted bees');
    check(
      countBuildableCombos(withGifted, 50) > countBuildableCombos(withoutGifted, 50),
      'gifted hive should unlock more combos than the same non-gifted hive',
    );

    // A full demo hive can build at least a few combos from its own bees only.
    check(countBuildableCombos(demo.current, 50) > 0, 'demo current hive should have buildable combos');
    expectNoFailures();
  });

  // 8) Property test: comboAvailability's legacy exact fields must equal
  //    brute-force exact bipartite matching (all injective slot -> hive-cell
  //    assignments) on seeded random inputs, including synthetic combos with
  //    gifted + non-gifted slots of the same bee (where a greedy two-pass
  //    matcher could waste a gifted bee). The new assignment is also checked
  //    for injectivity and min-cost optimality.
  it('matches brute-force exact availability and min-cost assignment on 2000 seeded random pairs', () => {
    const bruteAvailability = (combo: Combo, cells: Cell[], size: number) => {
      const available: { bee: string; gifted: boolean; mutation: string | null }[] = [];
      for (let i = 0; i < size; i++) {
        const c = cells[i];
        if (c) available.push({ bee: c.bee, gifted: c.gifted, mutation: c.mutation ?? null });
      }
      const needMut = combo.mutation ?? null;
      const order = [...combo.slots].sort((a, b) => Number(!!b.gifted) - Number(!!a.gifted));
      const n = order.length;
      const used = new Array<boolean>(available.length).fill(false);
      const matchedSlot = new Array<boolean>(n).fill(false);
      let bestCount = 0;
      let bestMatched = matchedSlot.slice();
      // Exhaustive DFS over partial permutations (slot -> distinct hive cell).
      const dfs = (s: number, count: number) => {
        if (count + (n - s) <= bestCount) return;
        if (s === n) {
          if (count > bestCount) {
            bestCount = count;
            bestMatched = matchedSlot.slice();
          }
          return;
        }
        const slot = order[s];
        for (let i = 0; i < available.length; i++) {
          if (used[i]) continue;
          const a = available[i];
          if (a.bee !== slot.bee) continue;
          if (slot.gifted && !a.gifted) continue;
          if (needMut && a.mutation !== needMut) continue;
          used[i] = true;
          matchedSlot[s] = true;
          dfs(s + 1, count + 1);
          matchedSlot[s] = false;
          used[i] = false;
        }
        dfs(s + 1, count); // leave this slot unmatched
      };
      dfs(0, 0);
      const missingMap = new Map<string, ComboNeed>();
      for (let s = 0; s < n; s++) {
        if (bestMatched[s]) continue;
        const slot = order[s];
        const key = `${slot.bee}|${slot.gifted ? 1 : 0}|${needMut ?? ''}`;
        const cur = missingMap.get(key);
        if (cur) cur.count += 1;
        else missingMap.set(key, { bee: slot.bee, count: 1, gifted: slot.gifted ? 1 : 0, mutation: needMut });
      }
      const missing = [...missingMap.values()];
      return { buildable: missing.length === 0, missing, haveSlots: bestCount, totalSlots: n };
    };

    const rand = lcg(0x5eed1234);
    const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
    const beeIds = BEES.map((b) => b.id);
    const mutIds = MUTATION_GROUPS.map((m) => m.id);
    let mixedCases = 0;
    for (let t = 0; t < 2000; t++) {
      const size = 8 + Math.floor(rand() * 8);
      const cells: Cell[] = Array.from({ length: size }, () =>
        rand() < 0.25
          ? null
          : { bee: pick(beeIds), gifted: rand() < 0.45, mutation: rand() < 0.35 ? pick(mutIds) : null },
      );
      const n = 1 + Math.floor(rand() * 6);
      let slots: ComboSlot[];
      if (t % 5 === 0) {
        // Synthetic mixed-gifted same-bee combo: gifted bee can fill either slot,
        // non-gifted bee only the non-gifted slot.
        mixedCases++;
        const bee = pick(beeIds);
        slots = Array.from({ length: n }, (_, i) => ({
          col: 1,
          row: i + 1,
          bee: i % 2 === 0 ? bee : pick(beeIds),
          gifted: i % 3 === 0 ? true : undefined,
        }));
        slots[0] = { col: 1, row: 1, bee, gifted: true };
        if (n > 1) slots[1] = { col: 1, row: 2, bee };
      } else {
        slots = Array.from({ length: n }, (_, i) => ({
          col: 1,
          row: i + 1,
          bee: pick(beeIds),
          gifted: rand() < 0.35 ? true : undefined,
        }));
      }
      const combo: Combo = {
        ...pick(COMBOS),
        mutation: rand() < 0.35 ? pick(mutIds) : null,
        slots,
      };
      const got = comboAvailability(combo, cells, size);
      const expected = bruteAvailability(combo, cells, size);
      const legacy = {
        buildable: got.buildable,
        haveSlots: got.haveSlots,
        totalSlots: got.totalSlots,
      };
      const expectedLegacy = {
        buildable: expected.buildable,
        haveSlots: expected.haveSlots,
        totalSlots: expected.totalSlots,
      };
      check(
        JSON.stringify(legacy) === JSON.stringify(expectedLegacy),
        `availability mismatch on case ${t}: got ${JSON.stringify(legacy)}, expected ${JSON.stringify(expectedLegacy)}`,
      );
      // Missing is now only species-absent needs (no cell of that species left
      // in a maximum-cardinality species-only assignment).
      const available: { bee: string; gifted: boolean; mutation: string | null }[] = [];
      for (let i = 0; i < size; i++) {
        const c = cells[i];
        if (c) available.push({ bee: c.bee, gifted: c.gifted, mutation: c.mutation ?? null });
      }
      const needMut = combo.mutation ?? null;
      const usedSp = new Array<boolean>(available.length).fill(false);
      let bestSp = 0;
      let bestSpMatched = new Array<boolean>(combo.slots.length).fill(false);
      const curSpMatched = new Array<boolean>(combo.slots.length).fill(false);
      const dfsSpecies = (s: number, count: number) => {
        if (count + (combo.slots.length - s) <= bestSp) return;
        if (s === combo.slots.length) {
          if (count > bestSp) {
            bestSp = count;
            bestSpMatched = curSpMatched.slice();
          }
          return;
        }
        for (let i = 0; i < available.length; i++) {
          if (usedSp[i] || available[i].bee !== combo.slots[s].bee) continue;
          usedSp[i] = true;
          curSpMatched[s] = true;
          dfsSpecies(s + 1, count + 1);
          curSpMatched[s] = false;
          usedSp[i] = false;
        }
        dfsSpecies(s + 1, count);
      };
      dfsSpecies(0, 0);
      const absentMap = new Map<string, ComboNeed>();
      for (let s = 0; s < combo.slots.length; s++) {
        if (bestSpMatched[s]) continue;
        const slot = combo.slots[s];
        const key = `${slot.bee}|${slot.gifted ? 1 : 0}|${needMut ?? ''}`;
        const cur = absentMap.get(key);
        if (cur) cur.count += 1;
        else absentMap.set(key, { bee: slot.bee, count: 1, gifted: slot.gifted ? 1 : 0, mutation: needMut });
      }
      const byBee = (needs: ComboNeed[]) =>
        [...needs.reduce((m, n) => m.set(n.bee, (m.get(n.bee) ?? 0) + n.count), new Map<string, number>()).entries()]
          .sort(([a], [b]) => a.localeCompare(b));
      check(
        JSON.stringify(byBee(got.missing)) === JSON.stringify(byBee([...absentMap.values()])),
        `missing mismatch on case ${t}: got ${JSON.stringify(got.missing)}, expected ${JSON.stringify([...absentMap.values()])}`,
      );
      check(got.assignment.length === combo.slots.length, `assignment length on case ${t}`);
      const usedCells = new Set<number>();
      for (const c of got.assignment) {
        if (c !== null) {
          check(c >= 0 && c < size && cells[c] !== null && !usedCells.has(c), `non-injective assignment on case ${t}`);
          usedCells.add(c);
        }
      }
      check(
        got.status === (got.missing.length ? 'needs-bees' : got.upgradeSteps ? 'upgradeable' : 'ready'),
        `status mismatch on case ${t}`,
      );
    }
    check(mixedCases === 400, `expected 400 mixed-gifted cases, got ${mixedCases}`);
    expectNoFailures();
  });

  // 8a) Tiered availability: plain bees of the right species make a mutated /
  //     gifted combo upgradeable (not buildable, not needs-bees), and the
  //     assignment is injective with distinct sources for duplicate slots.
  it('classifies plain species matches as upgradeable and missing only absent species', () => {
    const byCode = (code: string) => COMBOS.find((c) => c.code === code)!;
    const cells = hc369PlainHive();
    const hc369 = byCode('HC369');
    const av = comboAvailability(hc369, cells, 50);
    check(av.status === 'upgradeable', `HC369 plain should be upgradeable, got ${av.status}`);
    check(!av.buildable && av.haveSlots === 0 && av.upgradeSteps === 3, `HC369 plain counts wrong: ${JSON.stringify(av)}`);
    check(av.missing.length === 0, 'upgradeable combo must not report missing bees');
    check(new Set(av.assignment).size === 3 && av.assignment.every((c) => c !== null), 'HC369 assignment must be injective');

    // Gifted combo with plain bees: upgradeable via Star Treat.
    const hc312 = byCode('HC312');
    const giftedCells = hc312PlainHive();
    const gav = comboAvailability(hc312, giftedCells, 50);
    check(gav.status === 'upgradeable' && gav.upgradeSteps === 3 && gav.missing.length === 0, 'HC312 plain should be upgradeable with 3 gift steps');

    // Duplicate slots get distinct sources; absent species reported once aggregated.
    const hc471 = byCode('HC471');
    const dupCells = hc471PartialHive();
    const dav = comboAvailability(hc471, dupCells, 50);
    check(dav.status === 'needs-bees', 'HC471 with 1 of 3 Tadpoles should need bees');
    check(dav.missing.length === 1 && dav.missing[0].bee === 'Tadpole' && dav.missing[0].count === 2, `HC471 missing wrong: ${JSON.stringify(dav.missing)}`);
    check(new Set(dav.assignment.filter((c) => c !== null)).size === 2, 'HC471 assignment must use distinct sources');

    check(countReachableCombos(emptyCells(), 50) === 0, 'empty hive reaches no combos');
    check(countReachableCombos(cells, 50) > countBuildableCombos(cells, 50), 'reachable count must include upgradeable combos');
    expectNoFailures();
  });

  // 8b) Weighted assignment optimality against brute-force min-cost injective
  //     assignment (including gifted superset and mutation reroll penalties).
  it('finds the min-cost injective assignment on 600 seeded random pairs', () => {
    const bruteCost = (combo: Combo, cells: Cell[], size: number): number => {
      const available: { bee: string; gifted: boolean; mutation: string | null }[] = [];
      for (let i = 0; i < size; i++) {
        const c = cells[i];
        if (c) available.push({ bee: c.bee, gifted: c.gifted, mutation: c.mutation ?? null });
      }
      const needMut = combo.mutation ?? null;
      const used = new Array<boolean>(available.length).fill(false);
      let best = Infinity;
      const dfs = (s: number, total: number) => {
        if (total >= best) return;
        if (s === combo.slots.length) {
          best = total;
          return;
        }
        const slot = combo.slots[s];
        for (let i = 0; i < available.length; i++) {
          if (used[i]) continue;
          const c = slotUpgradeCost(slot, available[i], needMut);
          if (c === null) continue;
          used[i] = true;
          dfs(s + 1, total + c);
          used[i] = false;
        }
        dfs(s + 1, total + UNMATCHABLE_COST);
      };
      dfs(0, 0);
      return best;
    };
    const UNMATCHABLE_COST = 1_000_000;
    const rand = lcg(0x1234abcd);
    const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
    const beeIds = ['Fuzzy', 'Rage', 'Lion', 'Vector', 'Tadpole'];
    const mutIds = MUTATION_GROUPS.map((m) => m.id);
    for (let t = 0; t < 600; t++) {
      const size = 4 + Math.floor(rand() * 5);
      const cells: Cell[] = Array.from({ length: size }, () =>
        rand() < 0.2
          ? null
          : { bee: pick(beeIds), gifted: rand() < 0.5, mutation: rand() < 0.5 ? pick(mutIds) : null },
      );
      const n = 2 + Math.floor(rand() * 4);
      const combo: Combo = {
        ...pick(COMBOS),
        mutation: rand() < 0.6 ? pick(mutIds) : null,
        slots: Array.from({ length: n }, (_, i) => ({
          col: 1,
          row: i + 1,
          bee: pick(beeIds),
          gifted: rand() < 0.4 ? true : undefined,
        })),
      };
      const av = comboAvailability(combo, cells, size);
      const available: { bee: string; gifted: boolean; mutation: string | null }[] = [];
      for (let i = 0; i < size; i++) {
        const c = cells[i];
        if (c) available.push({ bee: c.bee, gifted: c.gifted, mutation: c.mutation ?? null });
      }
      let total = 0;
      for (let s = 0; s < n; s++) {
        const c = av.assignment[s];
        if (c === null) total += UNMATCHABLE_COST;
        else total += slotUpgradeCost(combo.slots[s], cells[c], combo.mutation ?? null)!;
      }
      const expected = bruteCost(combo, cells, size);
      check(total === expected, `min-cost mismatch on case ${t}: got ${total}, expected ${expected}`);
    }
    expectNoFailures();
  });

  // 9) Deterministic pruning ratio: lazy active detection must inspect only a
  //    small fraction of candidate placement plans (no wall-clock thresholds).
  it('prunes active detection when stamping all 204 combos into demo target', () => {
    const stats: ComboStampStats = { plansChecked: 0, activeChecks: 0 };
    let stamped = 0;
    for (const b of BUILT_COMBOS) {
      if (applyComboToCells(demo.target, b.combo, 50, undefined, stats)) stamped++;
    }
    expect(stamped).toBe(COMBOS.length);
    expect(stats.plansChecked).toBeGreaterThan(0);
    expect(stats.activeChecks).toBeGreaterThan(0);
    expect(stats.activeChecks / stats.plansChecked).toBeLessThan(0.1);
    // Index pruning on the indexed active scan is likewise deterministic.
    const scan = findActiveCombosDetailed(demo.target, 50);
    expect(scan.totalPlacements).toBeGreaterThan(6000);
    expect(scan.candidatesChecked / scan.totalPlacements).toBeLessThan(0.05);
    expect(scan.active.length).toBe(8);
  });

  // 10) Data integrity of the 204 combo definitions + activation in both hive sizes.
  it('has valid bee ids, mutations, coordinates and connected shapes', () => {
    const beeIds = new Set(BEES.map((b) => b.id));
    const mutIds = new Set(MUTATION_GROUPS.map((m) => m.id));
    // Doubled row coordinate matching combos.ts W(): even 1-based cols shift by +1.
    const W = (col: number, row: number) => (col % 2 === 0 ? row * 2 + 1 : row * 2);
    const adjacent = (a: ComboSlot, b: ComboSlot) =>
      a.col === b.col
        ? Math.abs(a.row - b.row) === 1
        : Math.abs(a.col - b.col) === 1 && Math.abs(W(a.col, a.row) - W(b.col, b.row)) === 1;

    check(COMBOS.length === 204, `expected 204 combos, got ${COMBOS.length}`);
    for (const combo of COMBOS) {
      check(combo.slots.length > 0, `${combo.code} has no slots`);
      check(
        combo.mutation === undefined || combo.mutation === null || mutIds.has(combo.mutation),
        `${combo.code} has invalid mutation ${combo.mutation}`,
      );
      for (const s of combo.slots) {
        check(beeIds.has(s.bee), `${combo.code} has unknown bee ${s.bee}`);
        check(
          Number.isInteger(s.col) && s.col >= 1 && s.col <= COLS,
          `${combo.code} slot col out of range: ${s.col}`,
        );
        check(
          Number.isInteger(s.row) && s.row >= 1 && s.row <= MAX_ROWS,
          `${combo.code} slot row out of range: ${s.row}`,
        );
      }
      // BFS over hex-adjacent slots (col/row parity via W).
      const seen = new Set<number>([0]);
      const queue = [0];
      while (queue.length) {
        const i = queue.shift()!;
        for (let j = 0; j < combo.slots.length; j++) {
          if (!seen.has(j) && adjacent(combo.slots[i], combo.slots[j])) {
            seen.add(j);
            queue.push(j);
          }
        }
      }
      check(seen.size === combo.slots.length, `${combo.code} shape is not connected`);

      for (const size of [25, 50]) {
        const res = applyComboToCells(emptyCells(), combo, size);
        check(!!res, `${combo.code} stamp returned null for size ${size}`);
        if (!res) continue;
        check(res.active, `${combo.code} not active after stamping into empty ${size}`);
        const active = findActiveCombos(res.cells, size);
        const mine = active.find((a) => a.code === combo.code);
        check(!!mine, `${combo.code} missing from active combos in empty ${size}`);
        if (mine) {
          const placed = new Set(res.placement.cells);
          check(mine.cells.every((c) => placed.has(c)), `${combo.code} active at unexpected cells in empty ${size}`);
        }
      }
    }
    expectNoFailures();
  });

  // 11) Sequential step plans for mutation / gift / obtain / reroll / swap.
  it('plans 3 Bitterberry steps for plain HC369 bees', () => {
    const combo = COMBOS.find((c) => c.code === 'HC369')!;
    const cells = hc369PlainHive();
    const plan = buildComboPlan(combo, cells, 50);
    expect(plan.steps.length).toBe(3);
    expect(plan.steps.map((s) => s.order)).toEqual([1, 2, 3]);
    for (const s of plan.steps) {
      expect(s.action).toBe('apply-mutation');
      expect(s.from).toBeNull();
      expect(s.to).toBe('Attack');
      expect(s.treat).toBe(MUTATION_TREAT);
      expect(s.sourceCellIdx).not.toBeNull();
    }
    expect(new Set(plan.assignment).size).toBe(3);
  });

  it('plans 3 Star Treat steps for plain HC312 bees', () => {
    const combo = COMBOS.find((c) => c.code === 'HC312')!;
    const cells = hc312PlainHive();
    const plan = buildComboPlan(combo, cells, 50);
    expect(plan.steps.length).toBe(3);
    for (const s of plan.steps) {
      expect(s.action).toBe('gift');
      expect(s.treat).toBe(GIFT_TREAT);
      expect(s.to).toBeNull();
    }
  });

  it('skips satisfied slots and keeps 1-based contiguous step order', () => {
    const combo = COMBOS.find((c) => c.code === 'HC369')!;
    const cells = emptyCells();
    cells[0] = { bee: 'Fuzzy', gifted: false, mutation: 'Attack' };
    cells[1] = { bee: 'Rage', gifted: false, mutation: null };
    cells[2] = { bee: 'Lion', gifted: false, mutation: 'Attack' };
    const plan = buildComboPlan(combo, cells, 50);
    expect(plan.steps.length).toBe(1);
    expect(plan.steps[0]).toMatchObject({
      order: 1,
      action: 'apply-mutation',
      bee: 'Rage',
      slotIdx: 1,
      sourceCellIdx: 1,
      treat: MUTATION_TREAT,
    });
  });

  it('uses distinct sources for duplicate slots and emits obtain steps for absent species', () => {
    const combo = COMBOS.find((c) => c.code === 'HC471')!;
    const cells = hc471PartialHive();
    const plan = buildComboPlan(combo, cells, 50);
    const assigned = plan.assignment.filter((c) => c !== null);
    expect(new Set(assigned).size).toBe(assigned.length);
    expect(assigned).toEqual([0, 1]);
    const obtains = plan.steps.filter((s) => s.action === 'obtain');
    expect(obtains.length).toBe(2);
    expect(obtains.every((s) => s.bee === 'Tadpole' && s.sourceCellIdx === null && s.to === 'Gather Amount')).toBe(true);
    expect(plan.steps.map((s) => s.order)).toEqual([1, 2]);
  });

  it('distinguishes reroll-mutation from apply-mutation and notes Neonberry', () => {
    const combo = COMBOS.find((c) => c.code === 'HC369')!;
    const cells = emptyCells();
    cells[0] = { bee: 'Fuzzy', gifted: false, mutation: 'Convert Rate' };
    cells[1] = { bee: 'Rage', gifted: false, mutation: null };
    cells[2] = { bee: 'Lion', gifted: false, mutation: 'Attack' };
    const plan = buildComboPlan(combo, cells, 50);
    expect(plan.steps.length).toBe(2);
    const reroll = plan.steps.find((s) => s.bee === 'Fuzzy')!;
    expect(reroll.action).toBe('reroll-mutation');
    expect(reroll.from).toBe('Convert Rate');
    expect(reroll.to).toBe('Attack');
    expect(reroll.treat).toBe(MUTATION_TREAT);
    expect(reroll.note).toContain('Neonberry');
    const apply = plan.steps.find((s) => s.bee === 'Rage')!;
    expect(apply.action).toBe('apply-mutation');
    expect(apply.from).toBeNull();
    expect(apply.note).toBeUndefined();
  });

  it('lets a gifted bee satisfy a non-gifted slot without gifting it', () => {
    const combo: Combo = {
      ...COMBOS.find((c) => c.code === 'HC369')!,
      slots: [
        { col: 1, row: 1, bee: 'Fuzzy', gifted: true },
        { col: 2, row: 1, bee: 'Rage' },
        { col: 2, row: 2, bee: 'Lion' },
      ],
    };
    const cells = emptyCells();
    cells[0] = { bee: 'Fuzzy', gifted: true, mutation: 'Attack' };
    cells[1] = { bee: 'Rage', gifted: false, mutation: 'Attack' };
    cells[2] = { bee: 'Lion', gifted: false, mutation: 'Attack' };
    expect(buildComboPlan(combo, cells, 50).steps.length).toBe(0);

    // Gifted superset on a non-gifted slot: no gift step needed.
    const plain: Combo = { ...combo, slots: combo.slots.map((s) => ({ ...s, gifted: undefined })) };
    expect(buildComboPlan(plain, cells, 50).steps.length).toBe(0);
  });

  it('orders obtain < gift < mutation < swap regardless of slot order', () => {
    const combo: Combo = {
      ...COMBOS.find((c) => c.code === 'HC369')!,
      slots: [
        { col: 1, row: 1, bee: 'Fuzzy', gifted: true },
        { col: 2, row: 1, bee: 'Rage' },
        { col: 2, row: 2, bee: 'Lion' },
      ],
    };
    const cells = emptyCells();
    cells[0] = { bee: 'Fuzzy', gifted: false, mutation: null };
    cells[1] = { bee: 'Rage', gifted: false, mutation: null };
    // Lion absent → obtain; Fuzzy needs gift + mutation; Rage needs mutation.
    const placement = { col: 1, row: 1, cells: [10, 11, 12] };
    const plan = buildComboPlan(combo, cells, 50, placement);
    expect(plan.steps.map((s) => s.action)).toEqual([
      'obtain',
      'gift',
      'apply-mutation',
      'apply-mutation',
      'swap',
      'swap',
    ]);
    expect(plan.steps.map((s) => s.order)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(plan.steps.filter((s) => s.action === 'swap').every((s) => s.treat === null)).toBe(true);
  });

  // 12) Regression: stamping HC369 must not destroy a Fuzzy(Convert Rate) that
  //     is needed by HC368 — swap in an exact Fuzzy(Attack) donor instead.
  it('preserves existing mutations when stamping HC369 alongside HC368', () => {
    const hc368 = COMBOS.find((c) => c.code === 'HC368')!;
    const hc369 = COMBOS.find((c) => c.code === 'HC369')!;
    const pl368 = builtCombo('HC368')!.placements.find((p) => p.cells.every((c) => c < 50))!;
    const cells = applyComboToCells(emptyCells(), hc368, 50, pl368)!.cells;
    const free = [...Array(50).keys()].filter((i) => !pl368.cells.includes(i));
    const donors = free.slice(0, 3);
    cells[donors[0]] = { bee: 'Fuzzy', gifted: false, mutation: 'Attack' };
    cells[donors[1]] = { bee: 'Rage', gifted: false, mutation: 'Attack' };
    cells[donors[2]] = { bee: 'Lion', gifted: false, mutation: 'Attack' };
    const before = multiset(cells);
    const pl369 = builtCombo('HC369')!.placements.find(
      (p) =>
        p.cells.every((c) => c < 50) &&
        !p.cells.some((c) => pl368.cells.includes(c) || donors.includes(c)),
    )!;
    const res = applyComboToCells(cells, hc369, 50, pl369)!;
    expect(res.destroyedMutations).toBe(0);
    expect(res.preservedMutations).toBeGreaterThanOrEqual(3);
    expect(res.mutationChanged).toBe(0);
    expect(res.swapped).toBeGreaterThanOrEqual(1);
    expect(sameMultiset(before, multiset(res.cells))).toBe(true);
    const active = findActiveCombos(res.cells, 50).map((a) => a.code);
    expect(active).toContain('HC368');
    expect(active).toContain('HC369');
  });

  it('prefers a cheaper partial donor over destroying an existing mutation', () => {
    const hc369 = COMBOS.find((c) => c.code === 'HC369')!;
    const pl = builtCombo('HC369')!.placements[0];
    const cells = emptyCells();
    cells[pl.cells[0]] = { bee: 'Fuzzy', gifted: false, mutation: 'Convert Rate' };
    cells[pl.cells[1]] = { bee: 'Rage', gifted: false, mutation: 'Attack' };
    cells[pl.cells[2]] = { bee: 'Lion', gifted: false, mutation: 'Attack' };
    const donor = [...Array(50).keys()].find((i) => !pl.cells.includes(i))!;
    cells[donor] = { bee: 'Fuzzy', gifted: false, mutation: null };
    const res = applyComboToCells(cells, hc369, 50, pl)!;
    expect(res.destroyedMutations).toBe(0);
    expect(res.mutationChanged).toBe(1);
    expect(res.swapped).toBe(1);
    expect(res.cells[donor]?.mutation).toBe('Convert Rate');
    expect(res.cells[pl.cells[0]]?.mutation).toBe('Attack');
  });

  it('counts giftedAdded and destroyedMutations separately when no donor exists', () => {
    const hc369 = COMBOS.find((c) => c.code === 'HC369')!;
    const pl = builtCombo('HC369')!.placements[0];
    const cells = emptyCells();
    cells[pl.cells[0]] = { bee: 'Fuzzy', gifted: false, mutation: 'Convert Rate' };
    cells[pl.cells[1]] = { bee: 'Rage', gifted: false, mutation: 'Attack' };
    cells[pl.cells[2]] = { bee: 'Lion', gifted: false, mutation: 'Attack' };
    const res = applyComboToCells(cells, hc369, 50, pl)!;
    expect(res.giftedAdded).toBe(0);
    expect(res.mutationChanged).toBe(1);
    expect(res.upgraded).toBe(1);
    expect(res.destroyedMutations).toBe(1);
    expect(res.preservedMutations).toBe(2);

    const hc312 = COMBOS.find((c) => c.code === 'HC312')!;
    const pl312 = builtCombo('HC312')!.placements[0];
    const giftedCells = emptyCells();
    ['Stubborn', 'Exhausted', 'Tabby'].forEach((bee, i) => {
      giftedCells[pl312.cells[i]] = { bee, gifted: false, mutation: null };
    });
    const gres = applyComboToCells(giftedCells, hc312, 50, pl312)!;
    expect(gres.giftedAdded).toBe(3);
    expect(gres.mutationChanged).toBe(0);
    expect(gres.upgraded).toBe(3);
    expect(gres.destroyedMutations).toBe(0);
  });

  // 13) Honest-labeling invariant: ready/upgradeable combos never need new
  //     bees, needs-bees combos' obtain steps match av.missing exactly, and
  //     reachable/buildable counts agree with the tiered statuses.
  it('keeps availability tiers, step plans and reachable counts consistent', () => {
    const mixed = emptyCells();
    const samples: Cell[] = [
      { bee: 'Fuzzy', gifted: false, mutation: 'Attack' },
      { bee: 'Rage', gifted: false, mutation: 'Attack' },
      { bee: 'Lion', gifted: false, mutation: 'Attack' },
      { bee: 'Stubborn', gifted: true, mutation: null },
      { bee: 'Exhausted', gifted: false, mutation: null },
      { bee: 'Tabby', gifted: false, mutation: null },
      { bee: 'Tadpole', gifted: false, mutation: 'Gather Amount' },
      { bee: 'Bomber', gifted: false, mutation: 'Gather Amount' },
      { bee: 'Bubble', gifted: false, mutation: 'Convert Rate' },
    ];
    samples.forEach((c, i) => (mixed[i] = c));
    const stamped = applyComboToCells(emptyCells(), COMBOS.find((c) => c.code === 'HC369')!, 50)!.cells;

    const hives: { name: string; cells: Cell[]; size: number }[] = [
      { name: 'demo', cells: demo.current, size: 50 },
      { name: 'empty', cells: emptyCells(), size: 50 },
      { name: 'mixed', cells: mixed, size: 25 },
      { name: 'stamped', cells: stamped, size: 50 },
    ];
    const speciesCounts = (cs: Cell[]) => {
      const m = new Map<string, number>();
      for (const c of cs) if (c) m.set(c.bee, (m.get(c.bee) ?? 0) + 1);
      return m;
    };
    const agg = (items: { bee: string; count?: number }[]) =>
      [...items.reduce((m, x) => m.set(x.bee, (m.get(x.bee) ?? 0) + (x.count ?? 1)), new Map<string, number>()).entries()]
        .sort(([a], [b]) => a.localeCompare(b));

    for (const hive of hives) {
      const { cells, size, name } = hive;
      let ready = 0;
      let reachable = 0;
      for (const combo of COMBOS) {
        const fits = comboFitsSize(combo, size);
        const av = comboAvailability(combo, cells, size);
        const plan = buildComboPlan(combo, cells, size);
        const obtains = plan.steps.filter((s) => s.action === 'obtain');
        if (fits && av.status !== 'needs-bees') reachable++;
        if (fits && av.status === 'ready') ready++;
        if (av.status !== 'needs-bees') {
          check(obtains.length === 0, `${name}/${combo.code}: ${av.status} has obtain steps`);
          check(av.missing.length === 0, `${name}/${combo.code}: ${av.status} has missing bees`);
          check(plan.steps.length === av.upgradeSteps, `${name}/${combo.code}: step count ${plan.steps.length} != upgradeSteps ${av.upgradeSteps}`);
        } else {
          check(obtains.length > 0, `${name}/${combo.code}: needs-bees has no obtain steps`);
          check(
            JSON.stringify(agg(obtains)) === JSON.stringify(agg(av.missing)),
            `${name}/${combo.code}: obtain steps ${JSON.stringify(agg(obtains))} != missing ${JSON.stringify(agg(av.missing))}`,
          );
          // Need-chip highlighting uses key bee|gifted; it must match obtain steps.
          const chipKey = (bee: string, gifted: boolean) => `${bee}|${gifted ? 1 : 0}`;
          const chipMissing = new Map<string, number>();
          for (const m of av.missing) {
            const k = chipKey(m.bee, !!m.gifted);
            chipMissing.set(k, (chipMissing.get(k) ?? 0) + m.count);
          }
          const chipObtain = new Map<string, number>();
          for (const s of obtains) {
            const k = chipKey(s.bee, !!combo.slots[s.slotIdx].gifted);
            chipObtain.set(k, (chipObtain.get(k) ?? 0) + 1);
          }
          check(
            JSON.stringify([...chipMissing].sort()) === JSON.stringify([...chipObtain].sort()),
            `${name}/${combo.code}: chip missing ${JSON.stringify([...chipMissing])} != obtain ${JSON.stringify([...chipObtain])}`,
          );
        }
      }
      check(countBuildableCombos(cells, size) === ready, `${name}: countBuildableCombos mismatch`);
      check(countReachableCombos(cells, size) === reachable, `${name}: countReachableCombos mismatch`);
    }

    // "+ To target" semantics: stamping a ready/upgradeable combo into the demo
    // target never requires a species absent from the demo current hive;
    // stamping a needs-bees combo does.
    const curSpecies = speciesCounts(demo.current);
    for (const combo of COMBOS) {
      const res = applyComboToCells(demo.target, combo, 50);
      if (!res) continue;
      const tgtSpecies = speciesCounts(res.cells);
      const lost = [...curSpecies].some(([bee, n]) => (tgtSpecies.get(bee) ?? 0) < n);
      const status = comboAvailability(combo, demo.current, 50).status;
      check(
        (status !== 'needs-bees') === !lost,
        `demo stamp ${combo.code}: status=${status}, speciesLost=${lost}`,
      );
    }
    expectNoFailures();
  });


  // 14) Runtime validation of the combos JSON cast: fail loud on malformed data.
  it('validates combos JSON at load and rejects malformed entries', () => {
    expect(validateCombos(COMBOS).length).toBe(204);
    const valid = { code: 'X1', slug: 'x1', name: 'X1', effect: ['+1'], slots: [{ col: 1, row: 1, bee: 'Fuzzy' }] };
    expect(validateCombos([valid])).toEqual([valid]);
    const bad: unknown[] = [
      null,
      'not-an-array',
      [null],
      [{ ...valid, code: 42 }],
      [{ ...valid, code: '' }],
      [valid, valid],
      [{ ...valid, slug: 7 }],
      [valid, { ...valid, code: 'X2' }],
      [{ ...valid, name: null }],
      [{ ...valid, effect: 'nope' }],
      [{ ...valid, effect: [1] }],
      [{ ...valid, mutation: 'Not A Mutation' }],
      [{ ...valid, mutation: 5 }],
      [{ ...valid, slots: [] }],
      [{ ...valid, slots: 'nope' }],
      [{ ...valid, slots: [null] }],
      [{ ...valid, slots: [{ col: 1, row: 1, bee: 'UnknownBee' }] }],
      [{ ...valid, slots: [{ col: 0, row: 1, bee: 'Fuzzy' }] }],
      [{ ...valid, slots: [{ col: 6, row: 1, bee: 'Fuzzy' }] }],
      [{ ...valid, slots: [{ col: 1, row: 11, bee: 'Fuzzy' }] }],
      [{ ...valid, slots: [{ col: 1, row: 1, bee: 'Fuzzy', gifted: 'yes' }] }],
    ];
    for (const input of bad) {
      expect(() => validateCombos(input)).toThrow(/combos\.json/);
    }
  });

  // 15) Single slotFit predicate drives every slot-satisfaction decision.
  it('derives all slot-fit decisions from one predicate', () => {
    const slot: ComboSlot = { col: 1, row: 1, bee: 'Fuzzy', gifted: true };
    const base = { bee: 'Fuzzy', gifted: true, mutation: 'Attack' };
    expect(slotFit(slot, null, 'Attack')).toMatchObject({ status: 'none', species: false, exact: false, cost: null });
    expect(slotFit(slot, { ...base, bee: 'Rage' }, 'Attack')).toMatchObject({ status: 'none', cost: null });
    expect(slotFit(slot, base, 'Attack')).toMatchObject({ status: 'exact', species: true, exact: true, gift: false, mutation: null, cost: 0 });
    expect(slotFit(slot, { ...base, gifted: false }, 'Attack')).toMatchObject({ status: 'gift', gift: true, mutation: null, cost: 4 });
    expect(slotFit(slot, { ...base, mutation: null }, 'Attack')).toMatchObject({ status: 'mutate', gift: false, mutation: 'apply', cost: 8 });
    expect(slotFit(slot, { ...base, mutation: 'Convert Rate' }, 'Attack')).toMatchObject({ status: 'reroll', mutation: 'reroll', cost: 10 });
    expect(slotFit(slot, { ...base, gifted: false, mutation: null }, 'Attack')).toMatchObject({ status: 'gift+mutate', gift: true, mutation: 'apply', cost: 12 });
    expect(slotFit(slot, { ...base, gifted: false, mutation: 'Convert Rate' }, 'Attack')).toMatchObject({ status: 'gift+reroll', gift: true, mutation: 'reroll', cost: 14 });
    expect(slotFit(slot, { ...base, gifted: false, mutation: null }, null)).toMatchObject({ status: 'gift', cost: 4 });
    expect(slotUpgradeCost(slot, undefined, 'Attack')).toBeNull();
    expect(slotUpgradeCost(slot, { ...base, gifted: false, mutation: 'Convert Rate' }, 'Attack')).toBe(14);
  });

  it('aggregates comboNeeds by bee and gifted flag, sorted by count then bee', () => {
    const combo: Combo = {
      ...COMBOS[0],
      slots: [
        { col: 1, row: 1, bee: 'Lion', gifted: true },
        { col: 1, row: 2, bee: 'Fuzzy' },
        { col: 1, row: 3, bee: 'Fuzzy' },
        { col: 1, row: 4, bee: 'Lion' },
        { col: 1, row: 5, bee: 'Fuzzy', gifted: true },
      ],
    };
    expect(comboNeeds(combo)).toEqual([
      { bee: 'Fuzzy', count: 2, gifted: 0, mutation: null },
      { bee: 'Fuzzy', count: 1, gifted: 1, mutation: null },
      { bee: 'Lion', count: 1, gifted: 1, mutation: null },
      { bee: 'Lion', count: 1, gifted: 0, mutation: null },
    ]);
  });

  // 16) Single-pass availability summary matches per-combo availability and counts.
  it('summarizes availability in one pass consistently with the count helpers', () => {
    for (const [cells, size] of [[demo.target, 50], [demo.current, 25], [emptyCells(), 50]] as [Cell[], number][]) {
      const s = summarizeAvailability(cells, size);
      expect(s.byCode.size).toBe(COMBOS.length);
      expect(s.fitsByCode.size).toBe(COMBOS.length);
      let ready = 0;
      let reachable = 0;
      for (const c of COMBOS) {
        const av = comboAvailability(c, cells, size);
        expect(s.byCode.get(c.code)).toEqual(av);
        expect(s.fitsByCode.get(c.code)).toBe(comboFitsSize(c, size));
        if (s.fitsByCode.get(c.code)) {
          if (av.status === 'ready') ready++;
          if (av.status !== 'needs-bees') reachable++;
        }
      }
      expect(s.readyCount).toBe(ready);
      expect(s.reachableCount).toBe(reachable);
      expect(s.upgradeableCount).toBe(reachable - ready);
      expect(s.readyCount).toBe(countBuildableCombos(cells, size));
      expect(s.reachableCount).toBe(countReachableCombos(cells, size));
    }
    // Empty slot list is handled safely by the assignment helper.
    const emptyCombo: Combo = { ...COMBOS[0], slots: [] };
    expect(comboAvailability(emptyCombo, emptyCells(), 50).assignment).toEqual([]);
  });

  // 17) Indexed active-combo scan preserves exact greedy BSS Tools ordering.
  it('indexed findActiveCombos matches a full-scan reference on 300 seeded hives', () => {
    const fullScan = (cells: Cell[], size: number) => {
      const candidates: { b: (typeof BUILT_COMBOS)[number]; pl: ComboPlacement }[] = [];
      for (const b of BUILT_COMBOS) {
        for (const pl of b.placements) {
          if (pl.cells.every((c) => c < size) && matchesReference(cells, b.combo, pl.cells)) {
            candidates.push({ b, pl });
          }
        }
      }
      candidates.sort(
        (x, y) =>
          y.b.slotCount - x.b.slotCount ||
          x.b.index - y.b.index ||
          x.pl.row - y.pl.row ||
          x.pl.col - y.pl.col,
      );
      const usedCells = new Set<number>();
      const usedCombos = new Set<string>();
      const active = [];
      for (const { b, pl } of candidates) {
        if (usedCombos.has(b.combo.code) || pl.cells.some((c) => usedCells.has(c))) continue;
        usedCombos.add(b.combo.code);
        pl.cells.forEach((c) => usedCells.add(c));
        active.push({ combo: b.combo, code: b.combo.code, color: b.color, cells: pl.cells });
      }
      return active;
    };
    const matchesReference = (cells: Cell[], combo: Combo, indexes: number[]) =>
      indexes.length === combo.slots.length &&
      indexes.every((idx, i) => {
        const cell = cells[idx];
        const slot = combo.slots[i];
        return (
          !!cell &&
          cell.bee === slot.bee &&
          (!slot.gifted || cell.gifted) &&
          (!combo.mutation || cell.mutation === combo.mutation)
        );
      });

    const rand = lcg(0xc0ffee);
    const bees = [...new Set(COMBOS.flatMap((c) => c.slots.map((s) => s.bee)))];
    const muts = ['Attack', 'Convert Rate', 'Gather Amount', null];
    for (let t = 0; t < 300; t++) {
      const size = rand() < 0.5 ? 25 : 50;
      const cells: Cell[] = Array.from({ length: size }, () =>
        rand() < 0.3
          ? null
          : { bee: bees[Math.floor(rand() * bees.length)], gifted: rand() < 0.3, mutation: muts[Math.floor(rand() * muts.length)] },
      );
      const expected = fullScan(cells, size);
      const got = findActiveCombosDetailed(cells, size);
      expect(got.active).toEqual(expected);
      expect(got.totalPlacements).toBe(BUILT_COMBOS.reduce((n, b) => n + b.placements.length, 0));
      expect(got.candidatesChecked).toBeLessThanOrEqual(got.totalPlacements);
    }
  });

  // 18) QR-24 regression: cyclic assignments must be emitted as executable
  //    temp-buffer swaps; step-by-step simulation lands every slot correctly.
  function simulatePlan(cells: Cell[], plan: ComboPlan, combo: Combo, placement: ComboPlacement): Cell[] {
    const work = cells.map((c) => (c ? { ...c } : null));
    for (const step of plan.steps) {
      const si = step.sourceCellIdx!;
      if (step.action === 'obtain') {
        work[placement.cells[step.slotIdx]] = {
          bee: step.bee,
          gifted: !!combo.slots[step.slotIdx].gifted,
          mutation: combo.mutation ?? null,
        };
      } else if (step.action === 'gift') {
        work[si] = { ...work[si]!, gifted: true };
      } else if (step.action === 'apply-mutation' || step.action === 'reroll-mutation') {
        work[si] = { ...work[si]!, mutation: step.to };
      } else if (step.action === 'swap') {
        const ti = step.targetCellIdx!;
        const tmp = work[si];
        work[si] = work[ti];
        work[ti] = tmp;
      }
    }
    return work;
  }

  it('executes 3-cycle + 2-cycle + self assignments without overwriting any bee', () => {
    const species = ['Fuzzy', 'Rage', 'Lion', 'Vector', 'Tadpole', 'Bomber'];
    const combo: Combo = {
      code: 'TEST-CYCLES',
      slug: 'test-cycles',
      name: 'Test Cycles',
      effect: [],
      slots: species.map((bee, i) => ({ col: 1, row: i + 1, bee })),
      mutation: null,
    };
    const placement: ComboPlacement = { col: 1, row: 1, cells: [0, 1, 2, 3, 4, 5] };
    const cells = emptyCells();
    ['Lion', 'Fuzzy', 'Rage', 'Tadpole', 'Vector', 'Bomber'].forEach((bee, i) => {
      cells[i] = { bee, gifted: false, mutation: null };
    });
    cells[6] = { bee: 'Bubble', gifted: false, mutation: null };
    const before = multiset(cells);

    const plan = buildComboPlan(combo, cells, 50, placement);
    expect(plan.assignment).toEqual([1, 2, 0, 4, 3, 5]);
    const swaps = plan.steps.filter((s) => s.action === 'swap');
    expect(swaps.length).toBe(7); // (3+1) + (2+1) + 0 self
    expect(swaps.every((s) => s.treat === null && s.sourceCellIdx !== null && s.targetCellIdx !== null)).toBe(true);
    expect(plan.steps.map((s) => s.order)).toEqual(Array.from({ length: plan.steps.length }, (_, i) => i + 1));

    // Simulate step by step: no intermediate step may lose or duplicate a bee.
    const work = cells.map((c) => (c ? { ...c } : null));
    for (const step of plan.steps) {
      if (step.action === 'swap') {
        const si = step.sourceCellIdx!;
        const ti = step.targetCellIdx!;
        const tmp = work[si];
        work[si] = work[ti];
        work[ti] = tmp;
      }
      expect(sameMultiset(multiset(work), before)).toBe(true);
    }
    expect(work.slice(0, 6).map((c) => c?.bee)).toEqual(species);
    expect(work[6]?.bee).toBe('Bubble'); // temp buffer restored
    expect(simulatePlan(cells, plan, combo, placement).slice(0, 6).map((c) => c?.bee)).toEqual(species);
  });
  it('executes the HC369 3-cycle repro from QA lane 04', () => {
    const combo: Combo = { ...COMBOS.find((c) => c.code === 'HC369')!, mutation: null };
    const placement: ComboPlacement = { col: 1, row: 1, cells: [0, 1, 2] };
    const cells = emptyCells();
    ['Lion', 'Fuzzy', 'Rage'].forEach((bee, i) => {
      cells[i] = { bee, gifted: false, mutation: null };
    });
    const plan = buildComboPlan(combo, cells, 50, placement);
    expect(plan.assignment).toEqual([1, 2, 0]);
    expect(plan.steps.filter((s) => s.action === 'swap').length).toBe(4);
    const final = simulatePlan(cells, plan, combo, placement);
    expect(final.slice(0, 3).map((c) => c?.bee)).toEqual(['Fuzzy', 'Rage', 'Lion']);
    expect(sameMultiset(multiset(final), multiset(cells))).toBe(true);
  });

  it('rejects malformed placements in buildComboPlan', () => {
    const combo = COMBOS.find((c) => c.code === 'HC369')!;
    const cells = emptyCells();
    expect(() => buildComboPlan(combo, cells, 50, { col: 1, row: 1, cells: [0, 1] })).toThrow(RangeError);
    expect(() => buildComboPlan(combo, cells, 50, { col: 1, row: 1, cells: [0, 1, 50] })).toThrow(RangeError);
  });

  // 19) QR-26: preferred placement is matched by value, not reference identity.
  it('honors a value-equal preferred placement in applyComboToCells', () => {
    const combo = COMBOS.find((c) => c.code === 'HC369')!;
    const pl = builtCombo('HC369')!.placements[0];
    const copy: ComboPlacement = { col: pl.col, row: pl.row, cells: [...pl.cells] };
    expect(copy).not.toBe(pl);
    const byRef = applyComboToCells(demo.target, combo, 50, pl)!;
    const byValue = applyComboToCells(demo.target, combo, 50, copy)!;
    expect(byValue).toEqual(byRef);
    expect(byValue.placement).toBe(pl);
  });

  it('rotates cycles safely in a full hive using an occupied temp cell', () => {
    const species = ['Fuzzy', 'Rage', 'Lion'];
    const combo: Combo = { ...COMBOS.find((c) => c.code === 'HC369')!, mutation: null };
    const placement: ComboPlacement = { col: 1, row: 1, cells: [0, 1, 2] };
    const cells = emptyCells();
    ['Lion', 'Fuzzy', 'Rage'].forEach((bee, i) => {
      cells[i] = { bee, gifted: false, mutation: null };
    });
    // Fill every other cell so no empty temp buffer exists.
    for (let i = 3; i < 50; i++) cells[i] = { bee: 'Bubble', gifted: false, mutation: null };
    const before = multiset(cells);
    const plan = buildComboPlan(combo, cells, 50, placement);
    expect(plan.assignment).toEqual([1, 2, 0]);
    const final = simulatePlan(cells, plan, combo, placement);
    expect(final.slice(0, 3).map((c) => c?.bee)).toEqual(species);
    expect(sameMultiset(multiset(final), before)).toBe(true);
    expect(plan.steps.filter((s) => s.action === 'swap').every((s) => s.tempCellIdx !== undefined)).toBe(true);
  });

  // 20) Sequential "+ To target" stamps must not silently break earlier active
  // combos. The old baseScore-only search let HC330 steal cells from
  // HC302/HC304/HC306 on this exact empty-50 sequence.
  it('preserves every previously active combo across sequential stamps into an empty 50 target', () => {
    const sequence = ['HC301', 'HC302', 'HC304', 'HC306', 'HC317', 'HC319', 'HC321', 'HC330'];
    let cells = emptyCells();
    const stamped: string[] = [];
    for (const code of sequence) {
      const res = applyComboToCells(cells, COMBOS.find((c) => c.code === code)!, 50);
      check(!!res, `${code} stamp returned null`);
      if (!res) continue;
      check(res.active, `${code} not active after stamp`);
      check(res.lostCombos.length === 0, `${code} broke active combos: ${res.lostCombos.join(', ')}`);
      cells = res.cells;
      stamped.push(code);
      const active = new Set(findActiveCombos(cells, 50).map((a) => a.code));
      for (const prev of stamped) check(active.has(prev), `${prev} lost after stamping ${code}`);
    }
    expect(stamped).toEqual(sequence);
    expectNoFailures();
  });

  // 21) When no placement can keep the active combos, lostCombos names them.
  it('reports conflicting active combos when a stamp is impossible on a crowded 25 target', () => {
    const size = 25;
    let cells = emptyCells();
    for (const code of ['HC301', 'HC302', 'HC304', 'HC306', 'HC308', 'HC310']) {
      const res = applyComboToCells(cells, COMBOS.find((c) => c.code === code)!, size)!;
      expect(res.active).toBe(true);
      expect(res.lostCombos).toEqual([]);
      cells = res.cells;
    }
    const res = applyComboToCells(cells, COMBOS.find((c) => c.code === 'HC303')!, size)!;
    expect(res).not.toBeNull();
    expect(res.active).toBe(true);
    expect(res.lostCombos).toEqual(expect.arrayContaining(['HC301', 'HC302', 'HC308']));
    for (const code of res.lostCombos) {
      expect(findActiveCombos(res.cells, size).some((a) => a.code === code)).toBe(false);
    }
  });

  // 22) A bigger stamp that completely covers a smaller active combo is a
  // subsumption, not a loss (the smaller shape is absorbed by the bigger one).
  it('does not count a subsumed smaller combo as lost', () => {
    const small = COMBOS.find((c) => c.code === 'HC301')!;
    const big = COMBOS.find((c) => c.code === 'HC389')!;
    const first = applyComboToCells(emptyCells(), small, 50)!;
    const prev = findActiveCombos(first.cells, 50)[0];
    expect(prev.code).toBe('HC301');
    const second = applyComboToCells(first.cells, big, 50)!;
    expect(second.active).toBe(true);
    expect(second.lostCombos).toEqual([]);
    expect(prev.cells.every((c) => second.placement.cells.includes(c))).toBe(true);
    expect(findActiveCombos(second.cells, 50).map((a) => a.code)).toEqual(['HC389']);
  });
});
