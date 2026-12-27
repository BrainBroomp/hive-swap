import { installGlobals, withGlobals } from './globals';
import type { KVStorage } from '../publicHives';

/** In-memory KVStorage matching the publicHives client contract. */
export function memoryKV(
  backing = new Map<string, string>(),
): KVStorage & { backing: Map<string, string> } {
  return {
    backing,
    getItem: (k) => backing.get(k) ?? null,
    setItem: (k, v) => {
      backing.set(k, v);
    },
  };
}

/** Full localStorage-shaped fake backed by a Map. */
export function memoryLocalStorage(backing = new Map<string, string>()) {
  return {
    backing,
    get length() {
      return backing.size;
    },
    key: (i: number) => [...backing.keys()][i] ?? null,
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      backing.set(k, v);
    },
    removeItem: (k: string) => {
      backing.delete(k);
    },
    clear: () => {
      backing.clear();
    },
  };
}

/** Installs a localStorage fake and returns a descriptor-safe restore fn. */
export function installLocalStorage(backing = new Map<string, string>()) {
  const store = memoryLocalStorage(backing);
  return { store, restore: installGlobals({ localStorage: store }) };
}

export function withLocalStorage<T>(
  backing: Map<string, string>,
  fn: (store: ReturnType<typeof memoryLocalStorage>) => T,
): T {
  const store = memoryLocalStorage(backing);
  return withGlobals({ localStorage: store }, () => fn(store));
}
