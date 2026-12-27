import { describe, expect, test } from 'bun:test';
import { cloneCells, type Cell } from './hive';
import { applySuggestedHive, hivesReducer, initHives, type HivesState } from './hivesReducer';
import { seedPublicHives } from './publicHives';

type SuggestedHive = { size: number; cells: Cell[] };
type Mode = 'current' | 'target';
const MODES: readonly Mode[] = ['current', 'target'];
const otherMode = (mode: Mode): Mode => (mode === 'current' ? 'target' : 'current');

/** Server-shaped payload: cells.length === size, with null holes. */
function serverHive(size: number, filledIndices: number[]): SuggestedHive {
  const cells: Cell[] = Array.from({ length: size }, (_, i) =>
    filledIndices.includes(i) ? { bee: 'Basic Bee', gifted: i % 2 === 0, mutation: null } : null,
  );
  return { size, cells };
}

function legacyLoad(state: HivesState, hive: SuggestedHive, mode: Mode): HivesState {
  let next = state;
  if (hive.size !== next.size) next = hivesReducer(next, { type: 'setSize', size: hive.size });
  return hivesReducer(next, { type: 'setCells', hive: mode, cells: hive.cells });
}

describe('applySuggestedHive — seedPublicHives', () => {
  const seeds = seedPublicHives();

  for (const h of seeds) {
    for (const mode of MODES) {
      test(`${h.id} into ${mode} (helper + reducer action)`, () => {
        const initial = initHives(null);
        const other = initial[otherMode(mode)];

        const viaHelper = applySuggestedHive(initial, h, mode);
        expect(viaHelper.size).toBe(h.size);
        expect(viaHelper[mode]).toEqual(cloneCells(h.cells));
        expect(viaHelper[otherMode(mode)]).toEqual(other);

        const viaAction = hivesReducer(initial, { type: 'applySuggestedHive', hive: h, mode });
        expect(viaAction).toEqual(viaHelper);
      });
    }
  }
});

describe('applySuggestedHive — server-shaped payloads', () => {
  for (const size of [25, 50]) {
    for (const mode of MODES) {
      test(`size ${size} with null holes into ${mode}`, () => {
        const hive = serverHive(size, [0, 3, size - 1]);
        expect(hive.cells.length).toBe(hive.size);
        const initial = initHives(null);
        const other = initial[otherMode(mode)];

        const next = applySuggestedHive(initial, hive, mode);
        expect(next.size).toBe(size);
        expect(next[mode]).toEqual(cloneCells(hive.cells));
        expect(next[mode][0]).toEqual({ bee: 'Basic Bee', gifted: true, mutation: null });
        expect(next[mode][size - 1]).toEqual({ bee: 'Basic Bee', gifted: size % 2 !== 0, mutation: null });
        expect(next[otherMode(mode)]).toEqual(other);
      });
    }
  }
});

describe('applySuggestedHive — invalid sizes', () => {
  for (const size of [20, 60]) {
    test(`size ${size} throws RangeError and leaves state untouched`, () => {
      const initial = initHives(null);
      const hive = serverHive(size, [0]);
      const before = structuredClone(initial);

      expect(() => applySuggestedHive(initial, hive, 'current')).toThrow(RangeError);
      expect(() => applySuggestedHive(initial, hive, 'target')).toThrow(RangeError);
      expect(() => hivesReducer(initial, { type: 'applySuggestedHive', hive, mode: 'current' })).toThrow(
        RangeError,
      );
      expect(initial).toEqual(before);
    });
  }
});

describe('applySuggestedHive — undo history semantics', () => {
  test('matches the exact setSize-if-needed + setCells dispatch pair', () => {
    const hive = serverHive(25, [0, 7]);
    const initial = initHives(null);
    for (const mode of MODES) {
      expect(applySuggestedHive(initial, hive, mode)).toEqual(legacyLoad(initial, hive, mode));
    }
    const sameSize = serverHive(50, [0, 7]);
    for (const mode of MODES) {
      expect(applySuggestedHive(initial, sameSize, mode)).toEqual(legacyLoad(initial, sameSize, mode));
    }
  });

  test('size change pushes 2 past entries; single undo restores size and old cells', () => {
    const hive = serverHive(25, [0, 7]);
    const initial = initHives(null);
    const loaded = applySuggestedHive(initial, hive, 'current');

    expect(loaded.past.length).toBe(2);
    expect(loaded.future).toEqual([]);
    expect(loaded.size).toBe(25);
    expect(loaded.current).toEqual(cloneCells(hive.cells));

    const once = hivesReducer(loaded, { type: 'undo' });
    expect(once.size).toBe(25);
    expect(once.current).toEqual(initial.current);
    expect(once.past.length).toBe(1);
    expect(once.future.length).toBe(1);

    const twice = hivesReducer(once, { type: 'undo' });
    expect(twice.size).toBe(50);
    expect(twice.current).toEqual(initial.current);
    expect(twice.past.length).toBe(0);
    expect(twice.future.length).toBe(2);
  });

  test('same size pushes 1 past entry; undo restores the previous cells', () => {
    const hive = serverHive(50, [0, 7]);
    const initial = initHives(null);
    const loaded = applySuggestedHive(initial, hive, 'target');

    expect(loaded.past.length).toBe(1);
    expect(loaded.future).toEqual([]);
    expect(loaded.size).toBe(50);
    expect(loaded.target).toEqual(cloneCells(hive.cells));

    const undone = hivesReducer(loaded, { type: 'undo' });
    expect(undone.size).toBe(50);
    expect(undone.target).toEqual(initial.target);
    expect(undone.past.length).toBe(0);
    expect(undone.future.length).toBe(1);
  });

  test('loading clears the redo stack', () => {
    const hive = serverHive(35, [0]);
    const initial = initHives(null);
    const undone = hivesReducer(applySuggestedHive(initial, hive, 'current'), { type: 'undo' });
    expect(undone.future.length).toBeGreaterThan(0);

    const reloaded = applySuggestedHive(undone, hive, 'target');
    expect(reloaded.future).toEqual([]);
    expect(reloaded.size).toBe(35);
    expect(reloaded.target).toEqual(cloneCells(hive.cells));
  });
});
