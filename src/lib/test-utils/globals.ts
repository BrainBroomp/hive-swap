/**
 * Descriptor-safe global patching. Always restores the original property
 * descriptor (or deletes the property if it did not exist) in `finally`,
 * so no test can leak a stubbed global into another test or file.
 */
export function installGlobals(patch: Record<string, unknown>): () => void {
  const saved = Object.entries(patch).map(
    ([key]) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  for (const [key, value] of Object.entries(patch)) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  };
}

export function withGlobals<T>(
  patch: Record<string, unknown>,
  fn: () => T,
): T {
  const restore = installGlobals(patch);
  try {
    return fn();
  } finally {
    restore();
  }
}

/** Captures current descriptors of `keys`; returned restore is repeatable. */
export function snapshotGlobals(keys: readonly string[]): () => void {
  const saved = keys.map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  return () => {
    for (const [key, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  };
}
