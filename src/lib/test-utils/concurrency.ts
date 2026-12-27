import { test as bunTest } from "bun:test";

let queue: Promise<unknown> = Promise.resolve();

/**
 * Bun's `--concurrent` marks every test in a file as `test.concurrent()`.
 * Tests that mutate process-wide state (globals, `process.env`, module-level
 * counters, fake timers, `mock.module`) must not interleave; this wrapper
 * serializes them in registration order without changing their assertions.
 */
export function serialTest(
  name: string,
  fn: () => void | Promise<void>,
): void {
  bunTest(name, () => {
    const run = queue.then(() => fn());
    queue = Promise.allSettled([run]);
    return run;
  });
}
