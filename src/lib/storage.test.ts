import { afterAll, beforeAll, beforeEach, describe, expect, jest } from 'bun:test';
import { memoryLocalStorage, serialTest, snapshotGlobals } from './test-utils';

// Global $state/localStorage/window/document and fake timers are process-wide;
// serialize tests in this file so --concurrent cannot interleave their stubs.
const it = serialTest;
import { MAX_SIZE, emptyCells } from './hive';
import {
  CORRUPT_BACKUP_PREFIX,
  SCHEMA_VERSION,
  STORAGE_KEY,
  backupCorruptPayload,
  loadPersisted,
  loadPersistedDetailed,
  migrate,
  parsePersisted,
  parsePersistedDetailed,
  savePersisted,
  sanitizeCells,
  sanitizePersistedState,
} from './storage';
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
      writable: true,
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
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: orig });
    }
  });

  it('returns false when localStorage throws', () => {
    const orig = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: {
        getItem: () => { throw new Error('blocked'); },
        setItem: () => { throw new Error('quota'); },
      },
    });
    try {
      expect(savePersisted({ size: 50, current: emptyCells(), target: emptyCells() })).toBe(false);
      expect(loadPersisted()).toBe(null);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: orig });
    }
  });
});

function mockStorage(
  backing = new Map<string, string>(),
  opts: { getItemThrows?: boolean; setItemThrows?: boolean } = {},
): () => void {
  const store = memoryLocalStorage(backing);
  const orig = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: {
      ...store,
      getItem: (k: string) => {
        if (opts.getItemThrows) throw new Error('blocked');
        return store.getItem(k);
      },
      setItem: (k: string, v: string) => {
        if (opts.setItemThrows) throw new Error('quota');
        store.setItem(k, v);
      },
    },
  });
  return () => {
    if (orig) Object.defineProperty(globalThis, 'localStorage', orig);
    else delete (globalThis as Record<string, unknown>).localStorage;
  };
}

describe('schema version, sanitization and migration (QR-29 / QR-30)', () => {
  it('derives STORAGE_KEY from SCHEMA_VERSION and writes v = SCHEMA_VERSION', () => {
    expect(STORAGE_KEY).toBe(`hiveswap:v${SCHEMA_VERSION}`);
    const restore = mockStorage();
    try {
      expect(savePersisted({ size: 50, current: emptyCells(), target: emptyCells() })).toBe(true);
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).v).toBe(SCHEMA_VERSION);
    } finally {
      restore();
    }
  });

  it('sanitizeCells drops invalid ids, coerces gifted, pads/truncates to MAX_SIZE', () => {
    const raw = [
      { bee: 'Vector', gifted: 1, mutation: 'Attack', extra: 'ignored' },
      { bee: 'NotABee', gifted: true, mutation: null },
      { bee: '__proto__', gifted: true, mutation: null },
      { bee: 'constructor', gifted: true, mutation: null },
      { bee: 'Basic', gifted: false, mutation: 'Fake' },
      { bee: 'Basic', gifted: false, mutation: '__proto__' },
      null,
      42,
    ];
    const out = sanitizeCells(raw);
    expect(out.length).toBe(MAX_SIZE);
    expect(out[0]).toEqual({ bee: 'Vector', gifted: true, mutation: 'Attack' });
    expect(out[1]).toBe(null);
    expect(out[2]).toBe(null);
    expect(out[3]).toBe(null);
    expect(out[4]).toEqual({ bee: 'Basic', gifted: false, mutation: null });
    expect(out[5]).toEqual({ bee: 'Basic', gifted: false, mutation: null });
    expect(out.slice(6).every((c) => c === null)).toBe(true);
    expect(sanitizeCells(null)).toEqual(emptyCells());
    expect(sanitizeCells(Array.from({ length: MAX_SIZE + 5 }, () => ({ bee: 'Basic', gifted: false, mutation: null }))).length).toBe(MAX_SIZE);
  });

  it('sanitizePersistedState clamps size and sanitizes both hives', () => {
    const state = sanitizePersistedState({
      size: 17,
      current: [{ bee: 'Basic', gifted: true, mutation: null }],
      target: [{ bee: 'Bogus', gifted: true, mutation: null }],
    });
    expect(state.size).toBe(50);
    expect(state.current[0]).toEqual({ bee: 'Basic', gifted: true, mutation: null });
    expect(state.target[0]).toBe(null);
    expect(state.current.length).toBe(MAX_SIZE);
  });

  it('savePersisted sanitizes invalid cells before writing (no persist-then-drop)', () => {
    const backing = new Map<string, string>();
    const restore = mockStorage(backing);
    try {
      const dirty: PersistedState = {
        size: 25,
        current: [{ bee: 'Basic', gifted: true, mutation: null }, { bee: 'Bogus', gifted: true, mutation: null }],
        target: [{ bee: 'Vector', gifted: false, mutation: 'NotAMutation' }],
      };
      expect(savePersisted(dirty)).toBe(true);
      const stored = JSON.parse(backing.get(STORAGE_KEY)!);
      expect(stored.v).toBe(SCHEMA_VERSION);
      expect(stored.current[0]).toEqual({ bee: 'Basic', gifted: true, mutation: null });
      expect(stored.current[1]).toBe(null);
      expect(stored.target[0]).toEqual({ bee: 'Vector', gifted: false, mutation: null });
      expect(loadPersisted()).toEqual(sanitizePersistedState(dirty));
    } finally {
      restore();
    }
  });

  it('migrates legacy unversioned v0 and v1 payloads to current schema', () => {
    const raw = { size: 30, current: [{ bee: 'Vector', gifted: true, mutation: 'Attack' }], target: [] };
    const fromV0 = migrate(raw, 0);
    expect(fromV0?.size).toBe(30);
    expect(fromV0?.current[0]).toEqual({ bee: 'Vector', gifted: true, mutation: 'Attack' });
    expect(parsePersisted(JSON.stringify(raw))).toEqual(fromV0);
    expect(parsePersistedDetailed(JSON.stringify(raw)).error).toBe(null);

    const v1 = { v: 1, ...raw };
    expect(migrate(v1, 1)).toEqual(fromV0);
    expect(parsePersisted(JSON.stringify(v1))).toEqual(fromV0);
    expect(migrate(v1, SCHEMA_VERSION)).toEqual(fromV0);
    expect(parsePersistedDetailed(JSON.stringify({ v: SCHEMA_VERSION + 1, ...raw })).error).toContain('unsupported');
    expect(migrate(v1, SCHEMA_VERSION + 1)).toBe(null);
    expect(migrate(null, 0)).toBe(null);
    expect(migrate(v1, -1)).toBe(null);
  });

  it('reports parse errors with reasons', () => {
    expect(parsePersistedDetailed(null)).toEqual({ state: null, error: null });
    expect(parsePersistedDetailed('{bad').error).toBe('malformed JSON');
    expect(parsePersistedDetailed('[]').error).toBe('non-object payload');
    expect(parsePersistedDetailed('{"v":0,"size":50}').error).toContain('unsupported');
  });

  it('backs up corrupt and future-version payloads with a notice instead of wiping', () => {
    const backing = new Map<string, string>();
    const restore = mockStorage(backing);
    try {
      for (const raw of ['{broken json', '{"v":99,"size":50,"current":[],"target":[]}', '"scalar"']) {
        backing.set(STORAGE_KEY, raw);
        const result = loadPersistedDetailed();
        expect(result.state).toBe(null);
        expect(result.notice).toBeTruthy();
        expect(result.backupKey).toBeTruthy();
        expect(result.backupKey!.startsWith(CORRUPT_BACKUP_PREFIX)).toBe(true);
        expect(backing.get(result.backupKey!)).toBe(raw);
      }
      expect([...backing.keys()].filter((k) => k.startsWith(CORRUPT_BACKUP_PREFIX)).length).toBe(3);
      // Backup is preserved even after a subsequent successful save.
      expect(savePersisted({ size: 50, current: emptyCells(), target: emptyCells() })).toBe(true);
      expect([...backing.keys()].filter((k) => k.startsWith(CORRUPT_BACKUP_PREFIX)).length).toBe(3);
    } finally {
      restore();
    }
  });

  it('handles blocked backup writes and blocked getItem', () => {
    const restoreBlocked = mockStorage(new Map(), { getItemThrows: true, setItemThrows: true });
    try {
      expect(loadPersistedDetailed()).toEqual({ state: null, notice: null, backupKey: null });
      expect(backupCorruptPayload('raw')).toBe(null);
    } finally {
      restoreBlocked();
    }
    const backing = new Map<string, string>([[STORAGE_KEY, '{broken']]);
    const restoreNoWrite = mockStorage(backing, { setItemThrows: true });
    try {
      const res = loadPersistedDetailed();
      expect(res.state).toBe(null);
      expect(res.backupKey).toBe(null);
      expect(res.notice).toContain('could not be backed up');
    } finally {
      restoreNoWrite();
    }
  });

  it('returns false on quota exhaustion with a full 100-cell payload', () => {
    const full = emptyCells().map(() => ({ bee: 'Vector', gifted: true, mutation: 'Attack' }));
    const restore = mockStorage(new Map(), { setItemThrows: true });
    try {
      expect(savePersisted({ size: 50, current: full, target: full })).toBe(false);
    } finally {
      restore();
    }
  });
});

describe('HivesStore (QR-28 / QR-29 / QR-31 / QR-92)', () => {
  let HivesStore: typeof import('./hives.svelte.ts').HivesStore;
  let toastsMod: typeof import('./toasts.svelte.ts');
  let restoreStorage: () => void;
  let backing: Map<string, string>;

  beforeAll(async () => {
    // Bun does not compile Svelte runes; a minimal $state shim lets us exercise
    // the real store module in unit tests.
    (globalThis as Record<string, unknown>).$state = (v: unknown) => v;
    backing = new Map<string, string>();
    restoreStorage = mockStorage(backing);
    HivesStore = (await import('./hives.svelte.ts')).HivesStore;
    toastsMod = await import('./toasts.svelte.ts');
  });

  beforeEach(() => {
    backing.clear();
    toastsMod.toasts.length = 0;
  });

  const restoreGlobals = snapshotGlobals(['$state', 'localStorage', 'window', 'document']);
  afterAll(() => {
    restoreStorage();
    restoreGlobals();
  });

  it('short-circuits no-op dispatches without writing to storage', () => {
    const store = new HivesStore({ state: null, notice: null, backupKey: null });
    try {
      store.dispatch({ type: 'clearHive', hive: 'current' });
      expect(backing.size).toBe(0);
      expect(store.canUndo).toBe(false);
      expect(store.canRedo).toBe(false);

      store.dispatch({ type: 'edit', hive: 'current', idx: 0, cell: { bee: 'Basic', gifted: false, mutation: null } });
      expect(store.canUndo).toBe(true);
      store.flushSave();
      const writes = backing.size;
      store.dispatch({ type: 'clearHive', hive: 'target' });
      expect(store.flushSave()).toBe(true);
      expect(backing.size).toBe(writes);
      expect(store.state.past.length).toBe(1);
    } finally {
      store.dispose();
    }
  });

  it('surfaces save failures via lastSaveError and a rate-limited toast', () => {
    const restore = mockStorage(backing, { setItemThrows: true });
    const store = new HivesStore({ state: null, notice: null, backupKey: null });
    try {
      toastsMod.toasts.length = 0;
      store.dispatch({ type: 'edit', hive: 'current', idx: 0, cell: { bee: 'Basic', gifted: false, mutation: null } });
      expect(store.flushSave()).toBe(false);
      expect(store.lastSaveError).toBeTruthy();
      expect(toastsMod.toasts.some((t) => t.kind === 'error')).toBe(true);
      const errorToasts = toastsMod.toasts.filter((t) => t.kind === 'error').length;
      expect(store.flushSave()).toBe(false); // rate-limited: no duplicate toast
      expect(toastsMod.toasts.filter((t) => t.kind === 'error').length).toBe(errorToasts);
    } finally {
      store.dispose();
      restore();
    }
    const store2 = new HivesStore({ state: null, notice: null, backupKey: null });
    try {
      expect(store2.flushSave()).toBe(true);
      expect(store2.lastSaveError).toBe(null);
    } finally {
      store2.dispose();
    }
  });

  it('sanitizes invalid cells before persisting', () => {
    const store = new HivesStore({ state: null, notice: null, backupKey: null });
    try {
      store.dispatch({
        type: 'edit',
        hive: 'current',
        idx: 0,
        cell: { bee: 'NotABee', gifted: true, mutation: 'Fake' },
      });
      expect(store.flushSave()).toBe(true);
      const saved = JSON.parse(backing.get(STORAGE_KEY)!);
      expect(saved.current[0]).toBe(null);
    } finally {
      store.dispose();
    }
  });

  it('debounces saves and flushes on visibilitychange / beforeunload', async () => {
    const listeners = new Map<string, Array<() => void>>();
    const origWindow = (globalThis as Record<string, unknown>).window;
    const origDocument = (globalThis as Record<string, unknown>).document;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        addEventListener: (type: string, fn: () => void) => {
          const arr = listeners.get(type) ?? [];
          arr.push(fn);
          listeners.set(type, arr);
        },
        removeEventListener: (type: string, fn: () => void) => {
          listeners.set(type, (listeners.get(type) ?? []).filter((f) => f !== fn));
        },
      },
    });
    Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: { visibilityState: 'visible' } });
    const store = new HivesStore({ state: null, notice: null, backupKey: null });
    try {
      store.dispatch({ type: 'edit', hive: 'current', idx: 0, cell: { bee: 'Basic', gifted: false, mutation: null } });
      store.dispatch({ type: 'edit', hive: 'current', idx: 1, cell: { bee: 'Vector', gifted: false, mutation: null } });
      expect(backing.has(STORAGE_KEY)).toBe(false); // debounced
      listeners.get('visibilitychange')![0]!(); // visible → no flush
      expect(backing.has(STORAGE_KEY)).toBe(false);
      (globalThis.document as { visibilityState: string }).visibilityState = 'hidden';
      listeners.get('visibilitychange')![0]!();
      expect(backing.has(STORAGE_KEY)).toBe(true);
      expect(JSON.parse(backing.get(STORAGE_KEY)!).current[1].bee).toBe('Vector');
      backing.delete(STORAGE_KEY);
      store.dispatch({ type: 'edit', hive: 'current', idx: 2, cell: { bee: 'Cool', gifted: false, mutation: null } });
      listeners.get('beforeunload')![0]!();
      expect(backing.has(STORAGE_KEY)).toBe(true);
      expect(JSON.parse(backing.get(STORAGE_KEY)!).current[2].bee).toBe('Cool');
      store.dispose();
      expect(listeners.get('beforeunload')!.length).toBe(0);
    } finally {
      store.dispose();
      Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: origWindow });
      Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: origDocument });
    }
  });

  it('does not add an extra snapshot on the suggested-load store path (QR-31)', () => {
    const store = new HivesStore({ state: null, notice: null, backupKey: null });
    try {
      store.dispatch({
        type: 'applySuggestedHive',
        hive: { size: 25, cells: [{ bee: 'Basic', gifted: false, mutation: null }] },
        mode: 'current',
      });
      expect(store.state.size).toBe(25);
      expect(store.state.past.length).toBe(2); // pinned applySuggestedHive semantics
      store.dispatch({ type: 'undo' });
      expect(store.state.size).toBe(25);
      expect(store.state.past.length).toBe(1);
      expect(store.canRedo).toBe(true);
      store.dispatch({ type: 'redo' });
      expect(store.state.past.length).toBe(2);
    } finally {
      store.dispose();
    }
  });

  it('surfaces a corrupt-payload notice on construction', () => {
    toastsMod.toasts.length = 0;
    const store = new HivesStore({ state: null, notice: 'backup kept', backupKey: 'k' });
    try {
      expect(store.loadNotice).toBe('backup kept');
      expect(toastsMod.toasts.some((t) => t.msg === 'backup kept' && t.kind === 'warn')).toBe(true);
    } finally {
      store.dispose();
    }
  });

  it('toast helper covers info/ok/dismiss/auto-dismiss/cap paths', () => {
    jest.useFakeTimers();
    try {
      const id = toastsMod.pushToast('info', 'info');
      toastsMod.pushToast('ok', 'ok');
      toastsMod.pushToast('warn', 'warn');
      toastsMod.pushToast('error', 'error', true);
      expect(toastsMod.toasts.length).toBe(3);
      expect(toastsMod.toasts.some((t) => t.kind === 'error')).toBe(true);
      jest.advanceTimersByTime(5000);
      expect(toastsMod.toasts.some((t) => t.msg === 'info')).toBe(false);
      toastsMod.dismissToast(id);
      toastsMod.dismissToast(-1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('debounced save fires automatically after the debounce window', () => {
    jest.useFakeTimers();
    const store = new HivesStore({ state: null, notice: null, backupKey: null });
    try {
      store.dispatch({ type: 'edit', hive: 'current', idx: 0, cell: { bee: 'Basic', gifted: false, mutation: null } });
      expect(backing.has(STORAGE_KEY)).toBe(false);
      jest.advanceTimersByTime(300);
      expect(backing.has(STORAGE_KEY)).toBe(true);
    } finally {
      store.dispose();
      jest.useRealTimers();
    }
  });
});
