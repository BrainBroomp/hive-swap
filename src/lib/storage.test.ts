import { describe, expect, it } from 'bun:test';
import { MAX_SIZE, emptyCells } from './hive';
import { STORAGE_KEY, loadPersisted, parsePersisted, savePersisted } from './storage';
import type { PersistedState } from './storage';

describe('parsePersisted', () => {
  it('round-trips a v1 state (padded to MAX_SIZE)', () => {
    const current = emptyCells();
    current[0] = { bee: 'Vector', gifted: true, mutation: 'Attack' };
    current[1] = { bee: 'Basic', gifted: false, mutation: null };
    const target = emptyCells();
    target[0] = { bee: 'Honey', gifted: false, mutation: 'Convert Rate' };
    const raw = JSON.stringify({ v: 1, size: 30, current, target });
    const parsed = parsePersisted(raw);
    expect(parsed).toEqual({ size: 30, current, target });
    expect(parsed?.current.length).toBe(MAX_SIZE);
    expect(parsed?.target.length).toBe(MAX_SIZE);
  });

  it('treats legacy unversioned saves as v1', () => {
    const parsed = parsePersisted('{"size":25,"current":[{"bee":"Vector"}],"target":[]}');
    expect(parsed?.size).toBe(25);
    expect(parsed?.current[0]).toEqual({ bee: 'Vector', gifted: false, mutation: null });
  });

  it('returns null for unknown future versions', () => {
    expect(parsePersisted('{"v":2,"size":50,"current":[],"target":[]}')).toBe(null);
    expect(parsePersisted('{"v":0,"size":50,"current":[],"target":[]}')).toBe(null);
    expect(parsePersisted('{"v":"1","size":50,"current":[],"target":[]}')).toBe(null);
  });

  it('returns null for malformed JSON variants', () => {
    for (const raw of [null, '', '   ', '{', '{"v":1', '[]', '"str"', '123', 'null', 'true']) {
      expect(parsePersisted(raw)).toBe(null);
    }
  });

  it('drops invalid bee and mutation ids, including prototype keys', () => {
    const raw = JSON.stringify({
      v: 1,
      size: 50,
      current: [
        { bee: 'Vector', gifted: true, mutation: 'Attack' },
        { bee: 'NotABee', gifted: true, mutation: null },
        { bee: '__proto__', gifted: true, mutation: null },
        { bee: 'constructor', gifted: true, mutation: null },
        { bee: 'Basic', gifted: false, mutation: 'FakeMutation' },
        { bee: 'Basic', gifted: false, mutation: '__proto__' },
      ],
      target: [],
    });
    const parsed = parsePersisted(raw);
    expect(parsed?.current[0]).toEqual({ bee: 'Vector', gifted: true, mutation: 'Attack' });
    expect(parsed?.current[1]).toBe(null);
    expect(parsed?.current[2]).toBe(null);
    expect(parsed?.current[3]).toBe(null);
    expect(parsed?.current[4]).toEqual({ bee: 'Basic', gifted: false, mutation: null });
    expect(parsed?.current[5]).toEqual({ bee: 'Basic', gifted: false, mutation: null });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('truncates oversized arrays to MAX_SIZE', () => {
    const big = Array.from({ length: MAX_SIZE + 10 }, () => ({ bee: 'Vector', gifted: false, mutation: null }));
    const parsed = parsePersisted(JSON.stringify({ v: 1, size: 50, current: big, target: big }));
    expect(parsed?.current.length).toBe(MAX_SIZE);
    expect(parsed?.target.length).toBe(MAX_SIZE);
    expect(parsed?.current[MAX_SIZE - 1]?.bee).toBe('Vector');
  });

  it('returns empty cells for non-array current/target', () => {
    for (const bad of [null, 42, 'abc', {}, true]) {
      const parsed = parsePersisted(JSON.stringify({ v: 1, size: 50, current: bad, target: bad }));
      expect(parsed?.current).toEqual(emptyCells());
      expect(parsed?.target).toEqual(emptyCells());
    }
  });

  it('pins gifted truthiness coercion (!!)', () => {
    const values = [true, 1, 'yes', {}, [], false, 0, '', null, undefined];
    const cells = values.map((gifted) => ({ bee: 'Basic', gifted, mutation: null }));
    const parsed = parsePersisted(JSON.stringify({ v: 1, size: 50, current: cells, target: [] }));
    expect(parsed?.current.slice(0, values.length).map((c) => c?.gifted)).toEqual([
      true, true, true, true, true, false, false, false, false, false,
    ]);
  });

  it('falls back to size 50 for unsupported sizes', () => {
    for (const size of [0, 13, 26, 55, '50', null]) {
      expect(parsePersisted(JSON.stringify({ v: 1, size, current: [], target: [] }))?.size).toBe(50);
    }
  });
});

describe('savePersisted / loadPersisted', () => {
  it('returns boolean success and round-trips through localStorage', () => {
    const store = new Map<string, string>();
    const orig = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    try {
      const state: PersistedState = { size: 25, current: emptyCells(), target: emptyCells() };
      state.current[0] = { bee: 'Vector', gifted: true, mutation: 'Attack' };
      expect(savePersisted(state)).toBe(true);
      expect(JSON.parse(store.get(STORAGE_KEY)!).v).toBe(1);
      expect(loadPersisted()).toEqual(state);
      store.set(STORAGE_KEY, '{"v":2,"size":50,"current":[],"target":[]}');
      expect(loadPersisted()).toBe(null);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: orig });
    }
  });

  it('returns false when localStorage throws', () => {
    const orig = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => { throw new Error('blocked'); },
        setItem: () => { throw new Error('quota'); },
      },
    });
    try {
      expect(savePersisted({ size: 50, current: emptyCells(), target: emptyCells() })).toBe(false);
      expect(loadPersisted()).toBe(null);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: orig });
    }
  });
});
