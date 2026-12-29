import { describe, expect, it } from 'bun:test';
import {
  DEFAULT_EXPECTED_BITTERBERRIES_PER_MUTATION,
  DEFAULT_HONEY_PER_ROYAL_JELLY,
  expectedRoyalJelliesFor,
  planComboUnlock,
  rarityOfBee,
  type UnlockPlan,
  type UnlockStep,
} from './comboUnlock';
import { BUILT_COMBOS, findActiveCombosDetailed } from './combos';
import { buildDemo } from './demo';
import type { Cell, CellData } from './hive';
import { cellKey } from './hive';
import { cell } from './test-utils/cells';

/** Applies every emitted step from `start` and checks discovery/round-trip invariants. */
function simulatePlan(
  start: CellData[],
  plan: UnlockPlan,
  already: ReadonlySet<string> = new Set(),
): Cell[] {
  const cur: Cell[] = start.map((c) => (c ? { ...c } : null));
  const discovered = new Set<string>(already);
  const discoveryIds: string[] = [];
  for (const step of plan.steps) {
    switch (step.kind) {
      case 'acquire':
        cur[step.fodderCellIdx!] = {
          bee: step.bee,
          gifted: step.gifted,
          mutation: step.mutation,
        };
        break;
      case 'gift':
        cur[step.cellIdx] = { ...cur[step.cellIdx]!, gifted: true };
        break;
      case 'mutate':
        cur[step.cellIdx] = { ...cur[step.cellIdx]!, mutation: step.mutation };
        break;
      case 'swap': {
        const tmp = cur[step.a];
        cur[step.a] = cur[step.b];
        cur[step.b] = tmp;
        break;
      }
      case 'restore':
        cur[step.fodderCellIdx!] = {
          bee: step.bee,
          gifted: step.gifted,
          mutation: step.mutation,
        };
        break;
      case 'discover': {
        discovered.add(step.comboId);
        discoveryIds.push(step.comboId);
        expect(step.cumulativeCount).toBe(discovered.size);
        const active = findActiveCombosDetailed(cur, start.length).active;
        expect(active.map((a) => a.code)).toContain(step.comboId);
        break;
      }
    }
  }
  expect(discoveryIds).toEqual(plan.discoveries);
  expect(cur.map(cellKey)).toEqual(start.map((c) => cellKey(c ?? null)));
  expect(plan.finalHiveEqualsStart).toBe(true);
  return cur;
}

/** Checks accounting invariants shared by every plan. */
function expectAccounting(plan: UnlockPlan): void {
  let honey = 0;
  let journey = 0;
  let restore = 0;
  let swaps = 0;
  for (const step of plan.steps) {
    switch (step.kind) {
      case 'acquire':
        honey += step.expectedHoney;
        journey += step.expectedRoyalJellies;
        break;
      case 'gift':
      case 'mutate':
        honey += step.expectedHoney;
        break;
      case 'restore':
        honey += step.expectedHoney;
        restore += step.expectedRoyalJellies;
        break;
      case 'swap':
        honey += step.honeyPerTicketCost;
        swaps++;
        break;
      case 'discover':
        break;
    }
  }
  expect(plan.totalExpectedHoney).toBeCloseTo(honey, 6);
  expect(plan.journeyRoyalJellies).toBeCloseTo(journey, 6);
  expect(plan.restoreRoyalJellies).toBeCloseTo(restore, 6);
  expect(plan.totalExpectedRoyalJellies).toBeCloseTo(journey + restore, 6);
  expect(plan.totalSwaps).toBe(swaps);
}

const allComboCodes = (): Set<string> => new Set(BUILT_COMBOS.map((b) => b.combo.code));

describe('expectedRoyalJelliesFor', () => {
  it('derives expected rolls from rarity odds and species counts', () => {
    expect(expectedRoyalJelliesFor('Bomber', rarityOfBee)).toBeCloseTo(9 / 0.7, 9);
    expect(expectedRoyalJelliesFor('Bubble', rarityOfBee)).toBeCloseTo(11 / 0.27, 9);
    expect(expectedRoyalJelliesFor('Baby', rarityOfBee)).toBeCloseTo(8 / 0.03, 9);
    expect(expectedRoyalJelliesFor('Vector', rarityOfBee)).toBe(6 / 0.00004);
    expect(expectedRoyalJelliesFor('Vector')).toBe(150000);
  });

  it('returns Infinity for Common, Event and unknown bees', () => {
    expect(expectedRoyalJelliesFor('Basic', rarityOfBee)).toBe(Infinity);
    expect(expectedRoyalJelliesFor('Tabby', rarityOfBee)).toBe(Infinity);
    expect(expectedRoyalJelliesFor('UnknownBee', rarityOfBee)).toBe(Infinity);
    expect(expectedRoyalJelliesFor('Bomber', () => 'Event')).toBe(Infinity);
    expect(expectedRoyalJelliesFor('Bomber', () => 'Rare')).toBeCloseTo(9 / 0.7, 9);
  });
});

describe('planComboUnlock', () => {
  it('handles non-positive targets and unknown already-discovered ids', () => {
    const start = Array.from({ length: 25 }, () => cell('Bomber'));
    const plan = planComboUnlock(start, new Set(['HC999', 'not-a-combo']), -3);
    expect(plan.feasible).toBe(true);
    expect(plan.steps).toEqual([]);
    expect(plan.discoveries).toEqual([]);
    expect(plan.evaluations).toBe(0);
    expect(plan.totalExpectedHoney).toBe(0);
    expect(plan.finalHiveEqualsStart).toBe(true);
    expect(plan.blockers).toEqual([]);
    simulatePlan(start, plan);
    expectAccounting(plan);
  });

  it('unlocks 5 combos on the demo hive by swaps alone and round-trips', () => {
    const demo = buildDemo();
    const demoStart = demo.current as CellData[];
    const start = demoStart;
    const already = new Set(findActiveCombosDetailed(start, start.length).active.map((a) => a.code));
    const plan = planComboUnlock(start, already, 5);
    expect(plan.feasible).toBe(true);
    expect(plan.discoveries.length).toBe(5);
    expect(plan.discoveries.every((id) => !already.has(id))).toBe(true);
    expect(plan.totalExpectedHoney).toBe(0);
    expect(plan.totalExpectedRoyalJellies).toBe(0);
    expect(plan.totalSwaps).toBeGreaterThan(0);
    expect(plan.blockers).toEqual([]);
    simulatePlan(start, plan);
    expectAccounting(plan);
  });

  it('prices journey acquisitions and restoration of destroyed originals', () => {
    // 25 plain Bomber originals; HC332 needs 2 Cool + 1 Bomber (all Rare).
    const start = Array.from({ length: 25 }, () => cell('Bomber'));
    const plan = planComboUnlock(start, new Set(), 1);
    expect(plan.feasible).toBe(true);
    expect(plan.discoveries).toEqual(['HC332']);
    const acquires = plan.steps.filter((s): s is Extract<UnlockStep, { kind: 'acquire' }> => s.kind === 'acquire');
    const restores = plan.steps.filter((s): s is Extract<UnlockStep, { kind: 'restore' }> => s.kind === 'restore');
    expect(acquires.length).toBe(2);
    expect(restores.length).toBe(2);
    expect(acquires.every((s) => s.bee === 'Cool' && s.fodderWasOriginal)).toBe(true);
    expect(restores.every((s) => s.bee === 'Bomber')).toBe(true);
    expect(plan.journeyRoyalJellies).toBeCloseTo(2 * (9 / 0.7), 9);
    expect(plan.restoreRoyalJellies).toBeCloseTo(2 * (9 / 0.7), 9);
    expect(plan.totalExpectedRoyalJellies).toBeCloseTo(4 * (9 / 0.7), 9);
    expect(plan.totalExpectedHoney).toBeCloseTo(4 * (9 / 0.7) * DEFAULT_HONEY_PER_ROYAL_JELLY, 6);
    simulatePlan(start, plan);
    expectAccounting(plan);
  });

  it('never uses gifted/mutated/Event originals as fodder by default, but allows it on request', () => {
    // Slot 0 is a protected gifted Rare; the rest are unprotected Legendary originals.
    const start = Array.from({ length: 25 }, (_, i) => (i === 0 ? cell('Bomber', true) : cell('Baby')));
    const safe = planComboUnlock(start, new Set(), 1);
    const safeAcquires = safe.steps.filter((s): s is Extract<UnlockStep, { kind: 'acquire' }> => s.kind === 'acquire');
    expect(safe.feasible).toBe(true);
    expect(safeAcquires.every((s) => s.fodderCellIdx !== 0)).toBe(true);
    simulatePlan(start, safe);
    expectAccounting(safe);

    const allowed = planComboUnlock(start, new Set(), 1, { allowSacrificeProtected: true });
    const allowedAcquires = allowed.steps.filter((s): s is Extract<UnlockStep, { kind: 'acquire' }> => s.kind === 'acquire');
    expect(allowed.feasible).toBe(true);
    expect(allowedAcquires.some((s) => s.fodderCellIdx === 0 && s.fodderWasOriginal)).toBe(true);
    expect(allowed.totalExpectedHoney).toBeLessThan(safe.totalExpectedHoney);
    simulatePlan(start, allowed);
    expectAccounting(allowed);
  });

  it('reports protected-fodder when every slot is a protected original', () => {
    const start = Array.from({ length: 25 }, () => cell('Bomber', true));
    const plan = planComboUnlock(start, new Set(), 1);
    expect(plan.feasible).toBe(false);
    expect(plan.blockers.some((b) => b.code === 'protected-fodder')).toBe(true);
    expect(plan.discoveries).toEqual([]);
    simulatePlan(start, plan);
    expectAccounting(plan);
  });

  it('prefers duplicate cheap fodder over a Legendary original', () => {
    const start = Array.from({ length: 25 }, (_, i) => (i === 0 ? cell('Baby') : cell('Bomber')));
    const plan = planComboUnlock(start, new Set(), 1);
    const acquires = plan.steps.filter((s): s is Extract<UnlockStep, { kind: 'acquire' }> => s.kind === 'acquire');
    expect(plan.feasible).toBe(true);
    expect(acquires.length).toBeGreaterThan(0);
    expect(acquires.every((s) => s.fodderCellIdx !== 0)).toBe(true);
    expect(plan.restoreRoyalJellies).toBeCloseTo(acquires.length * (9 / 0.7), 9);
    simulatePlan(start, plan);
    expectAccounting(plan);
  });

  it('reports unobtainable Event bees when a required combo species is missing', () => {
    const start = Array.from({ length: 25 }, () => cell('Bomber'));
    // Leave only combos requiring Tabby as undiscovered.
    const already = new Set(
      BUILT_COMBOS.filter((b) => !b.combo.slots.some((s) => s.bee === 'Tabby')).map((b) => b.combo.code),
    );
    const plan = planComboUnlock(start, already, 1);
    expect(plan.feasible).toBe(false);
    expect(plan.blockers).toContainEqual({
      code: 'unobtainable-bee',
      bee: 'Tabby',
      rarity: 'Event',
      comboId: 'HC312',
    });
    simulatePlan(start, plan);
    expectAccounting(plan);
  });

  it('emits gift and mutate steps with priced treats and supports royalJelly gifted channel', () => {
    const start = Array.from({ length: 25 }, () => cell('Bomber'));
    const already = allComboCodes();
    already.delete('HC311'); // Music*, Commander*, Looker* with Energy mutation

    const star = planComboUnlock(start, already, 1, {
      honeyPerStarTreat: 1000,
      honeyPerBitterberry: 2,
      expectedBitterberriesPerMutation: 1000,
    });
    expect(star.feasible).toBe(true);
    expect(star.discoveries).toEqual(['HC311']);
    expect(star.steps.filter((s) => s.kind === 'gift').length).toBe(3);
    expect(star.steps.filter((s) => s.kind === 'mutate').length).toBe(3);
    expect(star.totalExpectedHoney).toBeCloseTo(
      (8 / 0.03 + 11 / 0.27 + 9 / 0.7) * DEFAULT_HONEY_PER_ROYAL_JELLY +
        3 * (9 / 0.7) * DEFAULT_HONEY_PER_ROYAL_JELLY +
        3 * 1000 +
        3 * 1000 * 2,
      6,
    );
    simulatePlan(start, star, already);
    expectAccounting(star);

    const rj = planComboUnlock(start, already, 1, { giftedChannel: 'royalJelly' });
    expect(rj.feasible).toBe(true);
    expect(rj.steps.filter((s) => s.kind === 'gift').length).toBe(0);
    expect(rj.journeyRoyalJellies).toBeCloseTo(
      (8 / 0.03 + 11 / 0.27 + 9 / 0.7) * 250,
      6,
    );
    simulatePlan(start, rj, already);
    expectAccounting(rj);
  });

  it('prices Slot-Swapper tickets on every swap step', () => {
    const demo = buildDemo();
    const demoStart = demo.current as CellData[];
    const plan = planComboUnlock(demoStart, new Set(), 5, { honeyPerTicket: 500 });
    expect(plan.feasible).toBe(true);
    expect(plan.totalExpectedHoney).toBe(plan.totalSwaps * 500);
    expect(plan.steps.filter((s) => s.kind === 'swap').every((s) => s.kind === 'swap' && s.honeyPerTicketCost === 500)).toBe(true);
    simulatePlan(demoStart, plan);
    expectAccounting(plan);
  });

  it('stops at maxEvaluations, returns a round-trip partial plan and a budget blocker', () => {
    const demo = buildDemo();
    const demoStart = demo.current as CellData[];
    const plan = planComboUnlock(demoStart, new Set(), 5, { maxEvaluations: 5 });
    expect(plan.feasible).toBe(false);
    expect(plan.evaluations).toBe(5);
    expect(plan.blockers.some((b) => b.code === 'budget-exhausted')).toBe(true);
    simulatePlan(demoStart, plan);
    expectAccounting(plan);
  });

  it('is deterministic for identical inputs', () => {
    const demo = buildDemo();
    const demoStart = demo.current as CellData[];
    const opts = { honeyPerTicket: 10, maxEvaluations: 4000 };
    const a = planComboUnlock(demoStart, new Set(), 6, opts);
    const b = planComboUnlock(demoStart, new Set(), 6, opts);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('uses documented default mutation treat expectation', () => {
    expect(DEFAULT_EXPECTED_BITTERBERRIES_PER_MUTATION).toBe(1000);
  });
});