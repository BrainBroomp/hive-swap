import { describe, expect, test } from 'bun:test';
import { executeRecognitionRun, type RecognitionRunDeps } from './importRecognition';
import type { RecognitionOutcome } from './recognize';

const GRID = { cx: 100, cy: 100, cw: 60, ch: 60 };
const OUTCOME: RecognitionOutcome = {
  recs: Array.from({ length: 50 }, () => null),
  edited: Array.from({ length: 50 }, () => null),
};

function deps(overrides: Partial<RecognitionRunDeps> = {}): RecognitionRunDeps {
  return {
    img: {} as RecognitionRunDeps['img'],
    grid: GRID,
    size: 50,
    signal: new AbortController().signal,
    isCurrent: () => true,
    onTemplatesReady: () => {},
    onProgress: () => {},
    ensureLoaded: () => Promise.resolve(),
    recognize: (_img, _grid, _size, onProgress) => {
      onProgress?.(25, 50);
      return Promise.resolve(OUTCOME);
    },
    ...overrides,
  };
}

describe('executeRecognitionRun', () => {
  test('gates templates, reports progress and returns the outcome', async () => {
    const events: string[] = [];
    const result = await executeRecognitionRun(
      deps({
        onTemplatesReady: () => events.push('templates'),
        onProgress: (d, t) => events.push(`progress:${d}/${t}`),
      }),
    );
    expect(result).toEqual({ ok: true, outcome: OUTCOME });
    expect(events).toEqual(['templates', 'progress:25/50']);
  });

  test('stale load after templates or recognition suppresses progress and outcome', async () => {
    let current = true;
    const progress: number[] = [];
    const r1 = await executeRecognitionRun(
      deps({
        isCurrent: () => current,
        onProgress: (d) => progress.push(d),
      }),
    );
    expect(r1.ok).toBe(true);

    current = false;
    const r2 = await executeRecognitionRun(
      deps({
        isCurrent: () => current,
        onProgress: (d) => progress.push(d),
      }),
    );
    expect(r2).toEqual({ ok: false, reason: 'stale' });
    expect(progress).toEqual([25]);
  });

  test('stale load during template decode reports stale', async () => {
    const r = await executeRecognitionRun(
      deps({
        isCurrent: () => false,
        ensureLoaded: async () => {},
      }),
    );
    expect(r).toEqual({ ok: false, reason: 'stale' });
  });

  test('aborted signal reports aborted, other errors report error', async () => {
    const controller = new AbortController();
    const aborted = await executeRecognitionRun(
      deps({
        signal: controller.signal,
        ensureLoaded: () => {
          controller.abort();
          throw new Error('aborted');
        },
      }),
    );
    expect(aborted).toEqual({ ok: false, reason: 'aborted' });

    const boom = new Error('boom');
    const failed = await executeRecognitionRun(
      deps({ ensureLoaded: () => Promise.reject(boom) }),
    );
    expect(failed).toEqual({ ok: false, reason: 'error', err: boom });
  });
});
