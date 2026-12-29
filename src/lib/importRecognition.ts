/**
 * Recognition run lifecycle for ImportModal (F08 honest progress + AbortController,
 * F01 load-race guard). Pure w.r.t. Svelte state; caller owns busy/progress/step.
 */

import {
  ensureRecognizerLoaded,
  recognizeGrid,
  type GridParams,
  type ImageSource,
  type RecognitionOutcome,
} from './recognize';

export interface RecognitionRunDeps {
  img: ImageSource;
  grid: GridParams;
  size: number;
  signal: AbortSignal;
  isCurrent: () => boolean;
  onTemplatesReady: () => void;
  onProgress: (done: number, total: number) => void;
  ensureLoaded?: () => Promise<void>;
  recognize?: typeof recognizeGrid;
}

export type RecognitionRunResult =
  | { ok: true; outcome: RecognitionOutcome }
  | { ok: false; reason: 'stale' | 'aborted' | 'error'; err?: unknown };

export async function executeRecognitionRun(
  deps: RecognitionRunDeps,
): Promise<RecognitionRunResult> {
  try {
    await (deps.ensureLoaded ?? ensureRecognizerLoaded)();
    deps.onTemplatesReady();
    if (!deps.isCurrent()) return { ok: false, reason: 'stale' };
    const outcome = await (deps.recognize ?? recognizeGrid)(
      deps.img,
      deps.grid,
      deps.size,
      (done, total) => {
        if (deps.isCurrent()) deps.onProgress(done, total);
      },
      { signal: deps.signal },
    );
    if (!deps.isCurrent()) return { ok: false, reason: 'stale' };
    return { ok: true, outcome };
  } catch (err) {
    if (!deps.isCurrent()) return { ok: false, reason: 'stale' };
    if (deps.signal.aborted) return { ok: false, reason: 'aborted' };
    return { ok: false, reason: 'error', err };
  }
}
