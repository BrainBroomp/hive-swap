import { describe, expect, test } from 'bun:test';
import type { Cell } from './hive';
import { MAX_SIZE } from './hive';
import {
  HISTORY_LIMIT,
  cellSlot,
  hivesReducer,
  initHives,
  slotHive,
  slotIndex,
  type HivesAction,
  type HivesState,
} from './hivesReducer';

const bee = (id: string, gifted = false, mutation: string | null = null): Cell => ({ bee: id, gifted, mutation });

function run(state: HivesState, ...actions: HivesAction[]): HivesState {
  return actions.reduce(hivesReducer, state);
}

describe('initHives', () => {
  test('fresh state is 50 empty slots with no history', () => {
    const s = initHives();
    expect(s.size).toBe(50);
    expect(s.current.length).toBe(MAX_SIZE);
    expect(s.current.every((c) => c === null)).toBe(true);
    expect(s.target.every((c) => c === null)).toBe(true);
    expect(s.past).toEqual([]);
    expect(s.future).toEqual([]);
  });

  test('builds from parsePersisted shape and normalizes cell arrays', () => {
    const cells = [bee('Vector', true, 'Attack')];
    const s = initHives({ size: 30, current: cells, target: [bee('Basic')] });
    expect(s.size).toBe(30);
    expect(s.current[0]).toEqual(bee('Vector', true, 'Attack'));
    expect(s.current.length).toBe(MAX_SIZE);
    expect(s.target[0]).toEqual(bee('Basic'));
    expect(s.past).toEqual([]);
  });

  test('falls back to size 50 for unsupported persisted size', () => {
    expect(initHives({ size: 17, current: [], target: [] }).size).toBe(50);
  });
});

describe('edit / undo / redo chains', () => {
  test('edit → undo → redo restores exact cells', () => {
    let s = initHives();
    s = hivesReducer(s, { type: 'edit', hive: 'current', idx: 0, cell: bee('Basic') });
    expect(s.current[0]).toEqual(bee('Basic'));
    expect(s.past.length).toBe(1);
    expect(s.future.length).toBe(0);

    s = hivesReducer(s, { type: 'edit', hive: 'current', idx: 1, cell: bee('Vector', true) });
    expect(s.current[1]).toEqual(bee('Vector', true));
    expect(s.past.length).toBe(2);

    s = hivesReducer(s, { type: 'undo' });
    expect(s.current[0]).toEqual(bee('Basic'));
    expect(s.current[1]).toBeNull();
    expect(s.past.length).toBe(1);
    expect(s.future.length).toBe(1);

    s = hivesReducer(s, { type: 'undo' });
    expect(s.current[0]).toBeNull();
    expect(s.past.length).toBe(0);
    expect(s.future.length).toBe(2);

    s = hivesReducer(s, { type: 'redo' });
    expect(s.current[0]).toEqual(bee('Basic'));
    s = hivesReducer(s, { type: 'redo' });
    expect(s.current[1]).toEqual(bee('Vector', true));
    expect(s.future.length).toBe(0);
  });

  test('no-op edits do not record history; undo/redo on empty stacks are no-ops', () => {
    let s = initHives();
    s = hivesReducer(s, { type: 'edit', hive: 'current', idx: 0, cell: bee('Basic') });
    const same = hivesReducer(s, { type: 'edit', hive: 'current', idx: 0, cell: bee('Basic') });
    expect(same).toBe(s);
    expect(same.past.length).toBe(1);
    expect(hivesReducer(initHives(), { type: 'undo' }).past.length).toBe(0);
    expect(hivesReducer(initHives(), { type: 'redo' }).future.length).toBe(0);
  });

  test('new edit clears the redo stack', () => {
    let s = run(initHives(),
      { type: 'edit', hive: 'target', idx: 0, cell: bee('Basic') },
      { type: 'edit', hive: 'target', idx: 1, cell: bee('Cool') },
      { type: 'undo' },
    );
    expect(s.future.length).toBe(1);
    s = hivesReducer(s, { type: 'edit', hive: 'target', idx: 2, cell: bee('Hasty') });
    expect(s.future).toEqual([]);
    expect(s.target[1]).toBeNull();
    expect(s.target[2]).toEqual(bee('Hasty'));
    expect(hivesReducer(s, { type: 'redo' })).toBe(s);
  });

  test('history cap drops oldest snapshots', () => {
    let s = initHives();
    for (let i = 0; i < HISTORY_LIMIT + 12; i++) {
      s = hivesReducer(s, { type: 'edit', hive: 'current', idx: i % MAX_SIZE, cell: bee('Basic', false, String(i)) });
    }
    expect(s.past.length).toBe(HISTORY_LIMIT);
    for (let i = 0; i < HISTORY_LIMIT; i++) s = hivesReducer(s, { type: 'undo' });
    expect(s.past.length).toBe(0);
    expect(s.current.every((c) => c === null)).toBe(false); // oldest 12 edits are beyond undo reach
    expect(s.current[0]?.mutation).toBe(String(0)); // first retained snapshot is state after edits 0..11
  });
});

describe('size changes', () => {
  test('setSize preserves cells above the new size and undo restores size + cells', () => {
    let s = run(initHives(),
      { type: 'edit', hive: 'current', idx: 0, cell: bee('Basic') },
      { type: 'edit', hive: 'current', idx: 48, cell: bee('Vector') },
      { type: 'setSize', size: 25 },
    );
    expect(s.size).toBe(25);
    expect(s.current[48]).toEqual(bee('Vector')); // hidden, not deleted
    s = hivesReducer(s, { type: 'undo' });
    expect(s.size).toBe(50);
    expect(s.current[0]).toEqual(bee('Basic'));
    expect(s.current[48]).toEqual(bee('Vector'));
    s = hivesReducer(s, { type: 'redo' });
    expect(s.size).toBe(25);
    expect(s.current[48]).toEqual(bee('Vector'));
  });

  test('infeasible sizes throw via rowsForSize guard', () => {
    const s = initHives();
    expect(() => hivesReducer(s, { type: 'setSize', size: 24 })).toThrow(RangeError);
    expect(() => hivesReducer(s, { type: 'setSize', size: 51 })).toThrow(RangeError);
    expect(() => hivesReducer(s, { type: 'importCells', hive: 'current', cells: [], size: 26 })).toThrow(RangeError);
    expect(() => hivesReducer(s, { type: 'loadDemo', cells: { current: [], target: [] }, size: 0 })).toThrow(RangeError);
  });

  test('importCells updates size and is undoable', () => {
    let s = hivesReducer(initHives(), { type: 'importCells', hive: 'target', cells: [bee('Rad')], size: 35 });
    expect(s.size).toBe(35);
    expect(s.target[0]).toEqual(bee('Rad'));
    s = hivesReducer(s, { type: 'undo' });
    expect(s.size).toBe(50);
    expect(s.target[0]).toBeNull();
  });
});

describe('bulk actions', () => {
  test('loadDemo is undoable (both action shapes)', () => {
    const current = [bee('Basic')];
    const target = [bee('Vector', true)];
    let s = hivesReducer(initHives(), { type: 'loadDemo', cells: { current, target }, size: 50 });
    expect(s.current[0]).toEqual(bee('Basic'));
    expect(s.target[0]).toEqual(bee('Vector', true));
    expect(s.past.length).toBe(1);
    s = hivesReducer(s, { type: 'undo' });
    expect(s.current[0]).toBeNull();
    expect(s.target[0]).toBeNull();

    s = hivesReducer(s, { type: 'loadDemo', current, target });
    expect(s.size).toBe(50);
    expect(s.current[0]).toEqual(bee('Basic'));
  });

  test('resetAll is undoable and does NOT clear past', () => {
    let s = run(initHives(),
      { type: 'edit', hive: 'current', idx: 0, cell: bee('Basic') },
      { type: 'setSize', size: 25 },
      { type: 'resetAll' },
    );
    expect(s.size).toBe(50);
    expect(s.current[0]).toBeNull();
    expect(s.past.length).toBe(3);
    s = hivesReducer(s, { type: 'undo' });
    expect(s.size).toBe(25);
    expect(s.current[0]).toEqual(bee('Basic'));
    s = hivesReducer(s, { type: 'undo' });
    expect(s.size).toBe(50);
    expect(s.current[0]).toEqual(bee('Basic'));
  });

  test('giftAll toggles gifted marks, pushes history even when already gifted, no-op on empty', () => {
    const empty = initHives();
    expect(hivesReducer(empty, { type: 'giftAll', hive: 'current' })).toBe(empty);

    let s = run(empty,
      { type: 'edit', hive: 'current', idx: 0, cell: bee('Basic') },
      { type: 'edit', hive: 'current', idx: 1, cell: bee('Vector', true) },
      { type: 'giftAll', hive: 'current' },
    );
    expect(s.current[0]?.gifted).toBe(true);
    expect(s.current[1]?.gifted).toBe(true);
    const pastAfterFirst = s.past.length;

    s = hivesReducer(s, { type: 'giftAll', hive: 'current' });
    expect(s.current[0]?.gifted).toBe(false);
    expect(s.current[1]?.gifted).toBe(false);
    expect(s.past.length).toBe(pastAfterFirst + 1);
    s = hivesReducer(s, { type: 'undo' });
    expect(s.current[0]?.gifted).toBe(true);
    expect(s.current[1]?.gifted).toBe(true);
  });

  test('copyCurrentToTarget is undoable', () => {
    let s = run(initHives(),
      { type: 'edit', hive: 'current', idx: 3, cell: bee('Cool', true, 'Energy') },
      { type: 'copyCurrentToTarget' },
    );
    expect(s.target[3]).toEqual(bee('Cool', true, 'Energy'));
    s = hivesReducer(s, { type: 'undo' });
    expect(s.target[3]).toBeNull();
    expect(s.current[3]).toEqual(bee('Cool', true, 'Energy'));
  });

  test('clearHive and clearCell are undoable', () => {
    let s = run(initHives(),
      { type: 'edit', hive: 'target', idx: 2, cell: bee('Hasty') },
      { type: 'edit', hive: 'target', idx: 4, cell: bee('Looker') },
      { type: 'clearCell', hive: 'target', idx: 2 },
    );
    expect(s.target[2]).toBeNull();
    expect(s.target[4]).toEqual(bee('Looker'));
    s = hivesReducer(s, { type: 'undo' });
    expect(s.target[2]).toEqual(bee('Hasty'));

    s = hivesReducer(s, { type: 'clearHive', hive: 'target' });
    expect(s.target[2]).toBeNull();
    expect(s.target[4]).toBeNull();
    s = hivesReducer(s, { type: 'undo' });
    expect(s.target[2]).toEqual(bee('Hasty'));
    expect(s.target[4]).toEqual(bee('Looker'));
  });
});

describe('swap (same-hive swap, cross-hive copy)', () => {
  test('global slot helpers map hives correctly', () => {
    expect(cellSlot('current', 7)).toBe(7);
    expect(cellSlot('target', 7)).toBe(MAX_SIZE + 7);
    expect(slotHive(7)).toBe('current');
    expect(slotHive(MAX_SIZE + 7)).toBe('target');
    expect(slotIndex(MAX_SIZE + 7)).toBe(7);
  });

  test('same-hive swap exchanges cells and is undoable', () => {
    let s = run(initHives(),
      { type: 'edit', hive: 'current', idx: 1, cell: bee('Basic') },
      { type: 'edit', hive: 'current', idx: 6, cell: bee('Vector', true) },
      { type: 'swap', a: 1, b: 6 },
    );
    expect(s.current[1]).toEqual(bee('Vector', true));
    expect(s.current[6]).toEqual(bee('Basic'));
    s = hivesReducer(s, { type: 'undo' });
    expect(s.current[1]).toEqual(bee('Basic'));
    expect(s.current[6]).toEqual(bee('Vector', true));
    expect(hivesReducer(s, { type: 'swap', a: 3, b: 3 })).toBe(s);
  });

  test('cross-hive swap copies source into destination without modifying source', () => {
    let s = run(initHives(),
      { type: 'edit', hive: 'current', idx: 2, cell: bee('Precise', true, 'Attack') },
      { type: 'swap', a: cellSlot('current', 2), b: cellSlot('target', 9) },
    );
    expect(s.target[9]).toEqual(bee('Precise', true, 'Attack'));
    expect(s.current[2]).toEqual(bee('Precise', true, 'Attack')); // source unchanged
    s = hivesReducer(s, { type: 'undo' });
    expect(s.target[9]).toBeNull();
    expect(s.current[2]).toEqual(bee('Precise', true, 'Attack'));
  });

  test('cross-hive copy from an empty source is a no-op', () => {
    const s = initHives();
    expect(hivesReducer(s, { type: 'swap', a: cellSlot('current', 0), b: cellSlot('target', 0) })).toBe(s);
  });
});

describe('no-op dispatches do not pollute undo history (QR-28)', () => {
  test('setCells with identical cells is a no-op', () => {
    const cells = [bee('Vector', true, 'Attack')];
    const s = hivesReducer(initHives(), { type: 'setCells', hive: 'current', cells });
    expect(s.past.length).toBe(1);
    expect(hivesReducer(s, { type: 'setCells', hive: 'current', cells })).toBe(s);
    expect(s.past.length).toBe(1);
  });

  test('clearHive on an already-empty hive is a no-op', () => {
    const s = initHives();
    expect(hivesReducer(s, { type: 'clearHive', hive: 'target' })).toBe(s);
    expect(s.past.length).toBe(0);
  });

  test('copyCurrentToTarget when target already equals current is a no-op', () => {
    const s = run(initHives(),
      { type: 'edit', hive: 'current', idx: 0, cell: bee('Basic') },
      { type: 'copyCurrentToTarget' },
    );
    expect(s.past.length).toBe(2);
    expect(hivesReducer(s, { type: 'copyCurrentToTarget' })).toBe(s);
    expect(s.past.length).toBe(2);
  });

  test('resetAll on an already-empty size-50 state is a no-op', () => {
    const s = initHives();
    expect(hivesReducer(s, { type: 'resetAll' })).toBe(s);
    expect(s.past.length).toBe(0);
  });

  test('loadDemo with an identical payload is a no-op (both action shapes)', () => {
    const current = [bee('Basic')];
    const target = [bee('Vector', true)];
    const s = hivesReducer(initHives(), { type: 'loadDemo', cells: { current, target }, size: 50 });
    expect(s.past.length).toBe(1);
    expect(hivesReducer(s, { type: 'loadDemo', cells: { current, target }, size: 50 })).toBe(s);
    expect(hivesReducer(s, { type: 'loadDemo', current, target })).toBe(s);
    expect(s.past.length).toBe(1);
  });

  test('importCells with identical cells and size is a no-op', () => {
    const cells = [bee('Rad')];
    const s = hivesReducer(initHives(), { type: 'importCells', hive: 'target', cells, size: 35 });
    expect(s.past.length).toBe(1);
    expect(hivesReducer(s, { type: 'importCells', hive: 'target', cells, size: 35 })).toBe(s);
    expect(s.past.length).toBe(1);
  });

  test('same-hive swap of identical cells (empty or same bee) is a no-op', () => {
    const empty = initHives();
    expect(hivesReducer(empty, { type: 'swap', a: 3, b: 17 })).toBe(empty);

    const s = run(empty,
      { type: 'edit', hive: 'current', idx: 3, cell: bee('Basic', true) },
      { type: 'edit', hive: 'current', idx: 17, cell: bee('Basic', true) },
    );
    const before = s.past.length;
    expect(hivesReducer(s, { type: 'swap', a: 3, b: 17 })).toBe(s);
    expect(s.past.length).toBe(before);
  });

  test('cross-hive copy onto an identical destination cell is a no-op', () => {
    const s = run(initHives(),
      { type: 'edit', hive: 'current', idx: 2, cell: bee('Precise', true, 'Attack') },
      { type: 'edit', hive: 'target', idx: 9, cell: bee('Precise', true, 'Attack') },
    );
    const before = s.past.length;
    expect(hivesReducer(s, { type: 'swap', a: cellSlot('current', 2), b: cellSlot('target', 9) })).toBe(s);
    expect(s.past.length).toBe(before);
  });

  test('no-op dispatches preserve the redo stack', () => {
    const s = run(initHives(),
      { type: 'edit', hive: 'current', idx: 0, cell: bee('Basic') },
      { type: 'undo' },
    );
    expect(s.future.length).toBe(1);
    expect(hivesReducer(s, { type: 'clearHive', hive: 'target' })).toBe(s);
    expect(s.future.length).toBe(1);
  });
});
