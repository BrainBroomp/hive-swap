#!/usr/bin/env bun
/** Shared Python/Pillow runner for benchmark fixture generators (QR-86 D2/F1). */
/** Pinned Pillow version for reproducible PNG/WebP decoding and resampling. */
export const PILLOW_VERSION = '13.0.0';
export const PYTHON_BIN = process.env.PYTHON_BIN ?? 'python3';

export function runPython(code: string, args: string[] = []): string {
  const r = Bun.spawnSync([PYTHON_BIN, '-c', code, ...args], {
    env: process.env,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (r.exitCode !== 0) {
    const msg = new TextDecoder().decode(r.stderr || r.stdout).trim();
    throw new Error(`Python failed (exit ${r.exitCode}): ${msg || 'no output'}`);
  }
  return new TextDecoder().decode(r.stdout);
}

/** Run a Python script file with the given arguments. */
export function runPythonScript(script: string, args: string[] = []): string {
  const r = Bun.spawnSync([PYTHON_BIN, script, ...args], {
    env: process.env,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (r.exitCode !== 0) {
    const msg = new TextDecoder().decode(r.stderr || r.stdout).trim();
    throw new Error(`Python script failed (exit ${r.exitCode}): ${msg || 'no output'}`);
  }
  return new TextDecoder().decode(r.stdout);
}

/** Verify Pillow is importable and matches the pinned version before generating fixtures. */
export function assertPillow(): void {
  const code = `import PIL, sys
if PIL.__version__ != '${PILLOW_VERSION}':
    sys.stderr.write(f'Pillow {PIL.__version__} != pinned ${PILLOW_VERSION}; set PYTHONPATH or install Pillow==${PILLOW_VERSION}\\n')
    sys.exit(2)
`;
  try {
    runPython(code);
  } catch (e) {
    throw new Error(
      `Pillow ${PILLOW_VERSION} required for fixture generation (set PYTHONPATH or pip install Pillow==${PILLOW_VERSION}): ${String(e)}`,
    );
  }
}
