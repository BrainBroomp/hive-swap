import baseline from './timings.json';

const TESTS = baseline.tests as Record<string, number>;
export const TIMING_MARGIN = 20;
export const TIMING_FLOOR_MS = 100;

/** Generous, deterministic wall-clock ceiling derived from the committed baseline. */
export function timingLimit(
  key: string,
  margin = TIMING_MARGIN,
  floorMs = TIMING_FLOOR_MS,
): number {
  const base = TESTS[key];
  if (base === undefined) throw new Error(`No timing baseline for ${key}`);
  return Math.ceil(base * margin + floorMs);
}

export function assertWithinTiming(
  key: string,
  elapsedMs: number,
  margin = TIMING_MARGIN,
  floorMs = TIMING_FLOOR_MS,
): void {
  const limit = timingLimit(key, margin, floorMs);
  if (elapsedMs > limit) {
    throw new Error(
      `${key}: ${elapsedMs.toFixed(1)}ms exceeded generous baseline limit ${limit}ms`,
    );
  }
}
