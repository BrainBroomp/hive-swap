#!/usr/bin/env bun
/**
 * Baseline metrics for hive-swap.
 * Run: bun scripts/metrics.ts [--compare <baselinePath>] [--out <path>]
 * --compare prints before/after deltas to stdout without overwriting the baseline
 * unless --out is also given. Generic across framework stacks (React/Svelte) and CSS systems.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import type { Cell } from '../src/lib/hive';

const ROOT = resolve(import.meta.dir, '..');
const BUILD_DIR = process.env.METRICS_BUILD_DIR ?? join(tmpdir(), 'hiveswap-metrics-build');
const CODE_EXTS = new Set(['.ts', '.tsx', '.svelte', '.svelte.ts', '.css']);

function codeExt(name: string): string {
  return name.endsWith('.svelte.ts') ? '.svelte.ts' : extname(name);
}

const ARGS = process.argv.slice(2);
function argValue(flag: string): string | null {
  for (let i = 0; i < ARGS.length; i++) {
    if (ARGS[i] === flag && ARGS[i + 1]) return ARGS[i + 1];
    if (ARGS[i].startsWith(flag + '=')) return ARGS[i].slice(flag.length + 1);
  }
  return null;
}

const compareArg = argValue('--compare');
const outArg = argValue('--out');
function outPath(): string {
  return outArg ? resolve(ROOT, outArg) : join(ROOT, 'metrics', 'baseline.json');
}

function errString(e: unknown): string {
  if (e instanceof Error) return e.message || String(e);
  return String(e);
}

async function section<T>(fn: () => T | Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (e) {
    return { error: errString(e) };
  }
}

function round(n: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function pct(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return round(sorted[idx]);
}

function stats(ms: number[]): { mean: number; p50: number; p95: number; max: number; min: number } {
  const s = [...ms].sort((a, b) => a - b);
  const mean = s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
  return { mean: round(mean), p50: pct(s, 0.5), p95: pct(s, 0.95), max: round(s.at(-1) ?? 0), min: round(s[0] ?? 0) };
}

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function countMatches(text: string, re: RegExp): number {
  return (text.match(re) ?? []).length;
}

function byteLen(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}

// ---------------------------------------------------------------- header ---
const header = await section(async () => {
  let gitSha = 'unknown';
  try {
    const out = (await Bun.$`git rev-parse HEAD`.cwd(ROOT).quiet().text()).trim();
    if (out) gitSha = out;
  } catch {
    gitSha = 'unknown';
  }
  return { capturedAt: new Date().toISOString(), bunVersion: Bun.version, gitSha };
});

// ---------------------------------------------------------------- bundle ---
const bundle = await section(async () => {
  const t0 = performance.now();
  // Clean build dir first so stale assets cannot inflate bundle size (M13).
  rmSync(BUILD_DIR, { recursive: true, force: true });
  await Bun.$`bunx vite build --outDir ${BUILD_DIR}`.cwd(ROOT).quiet();
  const buildMs = round(performance.now() - t0, 1);

  const htmlPath = join(BUILD_DIR, 'index.html');
  if (!existsSync(htmlPath)) return { error: 'built index.html not found: ' + htmlPath, buildMs };
  const raw = readFileSync(htmlPath);
  const html = raw.toString('utf8');
  const gzipBytes = gzipSync(raw, { level: 9 }).length;

  let styleBytes = 0;
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) styleBytes += byteLen(m[1]);
  let scriptBytes = 0;
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) scriptBytes += byteLen(m[1]);

  let fontDataUrlBytes = 0;
  for (const m of html.matchAll(/data:font[^"'\s)>]*/gi)) fontDataUrlBytes += byteLen(m[0]);
  let imageDataUrlBytes = 0;
  for (const m of html.matchAll(/data:image[^"'\s)>]*/gi)) imageDataUrlBytes += byteLen(m[0]);
  const pngDataUrlCount = countMatches(html, /data:image\/png/gi);

  return {
    buildMs,
    outDir: BUILD_DIR,
    rawBytes: raw.length,
    gzipBytes,
    styleBytes,
    scriptBytes,
    fontDataUrlBytes,
    imageDataUrlBytes,
    pngDataUrlCount,
  };
});

// ------------------------------------------------------------------ code ---
const code = await section(() => {
  const files: { path: string; loc: number; bytes: number }[] = [];
  const dataJson: { files: number; loc: number; bytes: number } = { files: 0, loc: 0, bytes: 0 };
  const walk = (dir: string) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile()) {
        const buf = readFileSync(p);
        const text = buf.toString('utf8');
        const loc = text === '' ? 0 : text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').length;
        if (CODE_EXTS.has(codeExt(ent.name))) {
          files.push({ path: p.slice(ROOT.length + 1), loc, bytes: buf.length });
        } else if (extname(ent.name) === '.json') {
          // Generated data blobs are reported separately, not counted as code LOC (M10).
          dataJson.files++;
          dataJson.loc += loc;
          dataJson.bytes += buf.length;
        }
      }
    }
  };
  walk(join(ROOT, 'src'));
  files.sort((a, b) => a.path.localeCompare(b.path));

  const totalsByExtension: Record<string, { files: number; loc: number; bytes: number }> = {};
  for (const f of files) {
    const ext = codeExt(f.path);
    const acc = (totalsByExtension[ext] ??= { files: 0, loc: 0, bytes: 0 });
    acc.files++;
    acc.loc += f.loc;
    acc.bytes += f.bytes;
  }
  const allText = files.map((f) => readFileSync(join(ROOT, f.path), 'utf8')).join('\n');
  const cssText = files
    .filter((f) => f.path.endsWith('.css'))
    .map((f) => readFileSync(join(ROOT, f.path), 'utf8'))
    .join('\n');

  return {
    totalFiles: files.length,
    totalLoc: files.reduce((s, f) => s + f.loc, 0),
    dataJson,
    cssBytes: files.filter((f) => f.path.endsWith('.css')).reduce((s, f) => s + f.bytes, 0),
    totalsByExtension,
    filesOver500Lines: files.filter((f) => f.loc > 500).map((f) => ({ path: f.path, loc: f.loc })),
    perFile: files,
    counts: {
      useState: countMatches(allText, /\buseState\b/g),
      dollarState: countMatches(allText, /\$state\s*\(/g),
      useEffect: countMatches(allText, /\buseEffect\b/g),
      dollarEffect: countMatches(allText, /\$effect\s*\(/g),
      tabIndex: countMatches(allText, /\btabindex\b/gi),
      ariaLive: countMatches(allText, /aria-live/gi),
      windowConfirm: countMatches(allText, /\bwindow\.confirm\s*\(/g),
      confirmCall: countMatches(allText, /\bconfirm\s*\(/g),
      dangerouslySetInnerHTML: countMatches(allText, /dangerouslySetInnerHTML/g),
      pxInCss: countMatches(cssText, /px\b/gi),
      tCall: countMatches(allText, /\bt\s*\(/g),
    },
  };
});

// ----------------------------------------------------------------- tests ---
const tests = await section(() => {
  const t0 = performance.now();
  const proc = Bun.spawnSync(['bun', 'test', '--coverage'], {
    cwd: ROOT,
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 120_000,
  });
  const durationMs = round(performance.now() - t0, 1);
  const out = [proc.stdout.toString(), proc.stderr.toString()].filter(Boolean).join('\n');
  const lines = out.split(/\r?\n/);
  const passM = out.match(/(\d+)\s+pass\b/);
  const failM = out.match(/(\d+)\s+fail\b/);
  const allLine = lines.find((l) => /^\s*All files\s*\|/.test(l));
  let coverageAll: { funcsPct: number | null; linesPct: number | null } | null = null;
  if (allLine) {
    const cells = allLine.split('|').map((c) => c.trim());
    coverageAll = {
      funcsPct: cells[1] ? Number.parseFloat(cells[1]) : null,
      linesPct: cells[2] ? Number.parseFloat(cells[2]) : null,
    };
  }
  return {
    exitCode: proc.exitCode,
    timedOut: proc.exitCode === null,
    durationMs,
    pass: passM ? Number(passM[1]) : null,
    fail: failM ? Number(failM[1]) : null,
    coverageAll,
    tail: lines.slice(-40),
  };
});

// ---------------------------------------------------------------- solver ---
const solver = await section(async () => {
  const { planSwaps } = await import('../src/lib/solver');
  const { cellKey } = await import('../src/lib/hive');
  const SIZE = 50;
  const TRIALS = 200;
  const CALL_CAP_MS = 5000;
  const distinctKeyCounts = [6, 10, 12, 16, 20, 25, 50];
  const byDistinctKeyCount: Record<string, unknown> = {};

  for (const distinctKeyCount of distinctKeyCounts) {
    const rng = mulberry32(0x5eed + distinctKeyCount * 7919);
    const keyCells: Cell[] = Array.from({ length: distinctKeyCount }, (_, i) => ({
      bee: 'K' + i,
      gifted: i % 3 === 0,
      mutation: i % 4 === 0 ? 'Attack' : null,
    }));
    const current: Cell[] = Array.from({ length: SIZE }, (_, j) => keyCells[j % distinctKeyCount]);
    const distinctKeys = new Set(current.map(cellKey)).size;
    const times: number[] = [];
    let exactFalse = 0;
    let timeouts = 0;
    let swapsTotal = 0;
    let mismatchedTotal = 0;
    let minSwaps = Infinity;

    for (let t = 0; t < TRIALS; t++) {
      const target = current.slice();
      for (let i = target.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = target[i];
        target[i] = target[j];
        target[j] = tmp;
      }
      const t0 = performance.now();
      const res = planSwaps(current, target, SIZE);
      const ms = performance.now() - t0;
      if (ms > CALL_CAP_MS) {
        timeouts++;
        continue;
      }
      times.push(ms);
      if (!res.exact) exactFalse++;
      swapsTotal += res.swaps.length;
      mismatchedTotal += res.mismatched;
      if (res.swaps.length < minSwaps) minSwaps = res.swaps.length;
    }
    byDistinctKeyCount[String(distinctKeyCount)] = {
      distinctKeyCount,
      distinctKeys,
      size: SIZE,
      trials: TRIALS,
      recorded: times.length,
      timeouts,
      ...stats(times),
      exactFalse,
      exactFalseRate: times.length ? round(exactFalse / times.length, 4) : null,
      meanSwaps: times.length ? round(swapsTotal / times.length, 2) : null,
      minSwaps: Number.isFinite(minSwaps) ? minSwaps : null,
      meanMismatched: times.length ? round(mismatchedTotal / times.length, 2) : null,
    };
  }
  return { trialsPerCount: 200, callCapMs: CALL_CAP_MS, byDistinctKeyCount };
});

// ----------------------------------------------------------------- combos ---
const combos = await section(async () => {
  const { findActiveCombos, comboAvailability, COMBOS } = await import('../src/lib/combos');
  const { buildDemo } = await import('../src/lib/demo');
  const demo = buildDemo();
  const CALLS = 200;
  const ops: Record<string, unknown> = {};

  const timeOp = (name: string, fn: () => unknown) => {
    const times: number[] = [];
    let last: unknown = undefined;
    for (let i = 0; i < CALLS; i++) {
      const t0 = performance.now();
      last = fn();
      times.push(performance.now() - t0);
    }
    ops[name] = { calls: CALLS, ...stats(times), resultSize: Array.isArray(last) ? last.length : null };
  };

  timeOp('findActiveCombos(demo.current, 50)', () => findActiveCombos(demo.current, 50));
  if (typeof comboAvailability === 'function' && Array.isArray(COMBOS) && COMBOS.length) {
    timeOp('comboAvailability(COMBOS[0], demo.current, 50)', () => comboAvailability(COMBOS[0], demo.current, 50));
  }
  return { calls: CALLS, ops };
});

// ------------------------------------------------------------------ natro ---
const natro = await section(async () => {
  const { parseNatroBeeList } = await import('../src/lib/natro');
  let beeIds: string[] = [];
  try {
    const { BEES } = await import('../src/data/bees');
    beeIds = BEES.map((b: { id: string }) => b.id);
  } catch {
    const txt = readFileSync(join(ROOT, 'src', 'data', 'bees.ts'), 'utf8');
    beeIds = [...txt.matchAll(/"id"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
  }
  if (!beeIds.length) throw new Error('no bee ids available for natro fixtures');

  const typical = '{"type":"natro","vector":{"amount":16,"gifted":true}}';
  const bigArray = JSON.stringify(
    Array.from({ length: 20_000 }, (_, i) => ({
      bee: beeIds[i % beeIds.length],
      amount: 1,
      gifted: i % 5 === 0,
    })),
  );
  const textLines = Array.from(
    { length: 50 },
    (_, i) => `${(i % 3) + 1} ${beeIds[i % beeIds.length]}${i % 7 === 0 ? ' gifted' : ''}`,
  ).join('\n');

  const measure = (label: string, input: string, expectedTotal: number | null) => {
    const t0 = performance.now();
    const parsed = parseNatroBeeList(input);
    const ms = round(performance.now() - t0, 3);
    return {
      label,
      inputBytes: byteLen(input),
      ms,
      ok: parsed.ok,
      format: parsed.format ?? null,
      error: parsed.error ?? null,
      total: parsed.total,
      expectedTotal,
      totalMatchesExpected: expectedTotal === null ? null : parsed.total === expectedTotal,
    };
  };

  return {
    cases: {
      typicalNatroJson: measure('typical natro json', typical, 16),
      jsonArray20k: measure('20k-entry JSON array', bigArray, 20_000),
      textList50: measure('50-line text list', textLines, Array.from({ length: 50 }, (_, i) => (i % 3) + 1).reduce((a, b) => a + b, 0)),
    },
  };
});

// ----------------------------------------------------------- recognize static ---
const recognize = await section(async () => {
  const templatesPath = join(ROOT, 'src', 'data', 'templates.json');
  const fallbackPath = join(ROOT, 'src', 'data', 'fallback.json');
  const templatesRaw = readFileSync(templatesPath);
  const fallbackDeleted = !existsSync(fallbackPath);
  const fallbackRaw = fallbackDeleted ? Buffer.alloc(0) : readFileSync(fallbackPath);
  const templates = JSON.parse(templatesRaw.toString('utf8')) as { bee?: string }[];
  const fallback = fallbackDeleted ? [] : (JSON.parse(fallbackRaw.toString('utf8')) as { bee?: string }[]);

  let beeIds: string[] = [];
  try {
    const { BEES } = await import('../src/data/bees');
    beeIds = BEES.map((b: { id: string }) => b.id);
  } catch {
    const beesText = readFileSync(join(ROOT, 'src', 'data', 'bees.ts'), 'utf8');
    const beesBlock = beesText.slice(beesText.indexOf('BEES'), beesText.indexOf('MUTATION_GROUPS'));
    beeIds = [...beesBlock.matchAll(/["']?id["']?\s*:\s*["']([^"']+)["']/g)].map((m) => m[1]);
  }
  const gameBees = new Set(templates.map((t) => t.bee).filter(Boolean));
  const fallbackBees = new Set(fallback.map((t) => t.bee).filter(Boolean));
  const distinctBeesCovered = new Set([...gameBees, ...fallbackBees]);
  const beesWithoutGameTemplate = beeIds.filter((id) => !gameBees.has(id)).sort();

  const recognizePath = join(ROOT, 'src', 'lib', 'recognize.ts');
  let shiftFractions: number | null = null;
  let edgeShifts: number | null = null;
  let gameTemplates: number | null = null;
  let shapeTemplates: number | null = null;
  let shiftGridSize: number | null = null;
  let patches: number | null = null;
  let templatesPerCellOps: number | null = null;
  if (existsSync(recognizePath)) {
    const src = readFileSync(recognizePath, 'utf8');
    const arrLen = (name: string): number | null => {
      const m = src.match(new RegExp('\\b' + name + '\\s*=\\s*\\[([^\\]]*)\\]'));
      if (!m) return null;
      const items = m[1].split(',').map((s) => s.trim()).filter(Boolean);
      return items.length || null;
    };
    shiftFractions = arrLen('SHIFT_FRACTIONS');
    edgeShifts = arrLen('EDGE_SHIFTS');
    gameTemplates = templates.length;
    shapeTemplates = fallback.length;
    shiftGridSize = shiftFractions === null ? null : shiftFractions * shiftFractions;
    patches = shiftGridSize === null ? null : shiftGridSize + (edgeShifts === null ? 0 : edgeShifts * edgeShifts);
    templatesPerCellOps = patches === null ? null : patches * gameTemplates * (3072 + 1024);
  }

  return {
    templatesCount: templates.length,
    distinctBeesCovered: distinctBeesCovered.size,
    gameTemplateBeesCount: gameBees.size,
    fallbackCount: fallback.length,
    fallbackBeesCount: fallbackBees.size,
    fallbackDeleted,
    templatesBytes: templatesRaw.length,
    fallbackBytes: fallbackRaw.length,
    beeCount: beeIds.length,
    beesWithoutGameTemplate,
    analyticOps: {
      SHIFT_FRACTIONS: shiftFractions,
      EDGE_SHIFTS: edgeShifts,
      gameTemplates,
      shapeTemplates,
      shiftGridSize,
      patches,
      templatesPerCellOps,
    },
  };
});

const data = { header, bundle, code, tests, solver, combos, natro, recognize };

function fmtDelta(cur: unknown, base: unknown, unit = ''): string {
  if (typeof cur !== 'number' || typeof base !== 'number' || !Number.isFinite(cur) || !Number.isFinite(base)) return 'n/a';
  const d = round(cur - base, 3);
  const p = base !== 0 ? round((d / Math.abs(base)) * 100, 1) : null;
  const sign = d > 0 ? '+' : '';
  return sign + d + unit + (p === null ? '' : ' (' + sign + p + '%)');
}

function fmtPair(cur: unknown, base: unknown, unit = ''): string {
  const fmt = (v: unknown) => (typeof v === 'number' ? String(v) + unit : String(v ?? 'ERR'));
  return fmt(base) + ' -> ' + fmt(cur) + ' [' + fmtDelta(cur, base, unit) + ']';
}

function fmtPp(cur: unknown, base: unknown): string {
  if (typeof cur !== 'number' || typeof base !== 'number') return 'n/a';
  const d = round(cur - base, 2);
  return (d > 0 ? '+' : '') + d + 'pp';
}

function printCompare(base: Record<string, any>, cur: Record<string, any>): void {
  const B = base.bundle ?? {}, b = cur.bundle ?? {};
  const T = base.tests ?? {}, t = cur.tests ?? {};
  const C = base.code ?? {}, c = cur.code ?? {};
  const S = base.solver ?? {}, s = cur.solver ?? {};
  const R = base.recognize ?? {}, r = cur.recognize ?? {};

  console.log('compare: ' + compareArg + ' -> current');
  console.log('bun: ' + String(base.header?.bunVersion ?? '?') + ' -> ' + String(cur.header?.bunVersion ?? '?') +
    ' | gitSha: ' + String(base.header?.gitSha ?? '?') + ' -> ' + String(cur.header?.gitSha ?? '?'));
  console.log(
    'bundle: gzip ' + fmtPair(b.gzipBytes, B.gzipBytes, 'B') +
    ' | raw ' + fmtPair(b.rawBytes, B.rawBytes, 'B') +
    ' | buildMs ' + fmtPair(b.buildMs, B.buildMs, 'ms'),
  );
  console.log(
    'coverage: lines ' + fmtPair(t.coverageAll?.linesPct, T.coverageAll?.linesPct, '%') +
    ' ' + fmtPp(t.coverageAll?.linesPct, T.coverageAll?.linesPct) +
    ' | funcs ' + fmtPair(t.coverageAll?.funcsPct, T.coverageAll?.funcsPct, '%') +
    ' ' + fmtPp(t.coverageAll?.funcsPct, T.coverageAll?.funcsPct) +
    ' | tests ' + (t.pass ?? '?') + ' pass / ' + (t.fail ?? '?') + ' fail',
  );
  console.log('solver (ms, baseline -> current):');
  const keys = [...new Set([
    ...Object.keys(S.byDistinctKeyCount ?? {}),
    ...Object.keys(s.byDistinctKeyCount ?? {}),
  ])].sort((a, b) => Number(a) - Number(b));
  for (const k of keys) {
    const bk = S.byDistinctKeyCount?.[k] ?? {};
    const ck = s.byDistinctKeyCount?.[k] ?? {};
    console.log('  k=' + k + ': p95 ' + fmtPair(ck.p95, bk.p95, 'ms') + ' | max ' + fmtPair(ck.max, bk.max, 'ms'));
  }
  console.log('filesOver500Lines: ' + fmtPair(c.filesOver500Lines?.length, C.filesOver500Lines?.length));
  console.log(
    'recognize: templates ' + fmtPair(r.templatesCount, R.templatesCount) +
    ' | distinctBeesCovered ' + fmtPair(r.distinctBeesCovered, R.distinctBeesCovered) +
    ' | gameTemplateBeesCount ' + fmtPair(r.gameTemplateBeesCount, R.gameTemplateBeesCount) +
    ' | beesWithoutGameTemplate ' + fmtPair(r.beesWithoutGameTemplate?.length, R.beesWithoutGameTemplate?.length) +
    ' | fallbackCount ' + fmtPair(r.fallbackCount, R.fallbackCount) +
    ' | fallbackDeleted ' + String(R.fallbackDeleted ?? false) + ' -> ' + String(r.fallbackDeleted ?? false) +
    ' | beeCount ' + fmtPair(r.beeCount, R.beeCount),
  );
}

const sectionErrors = Object.entries(data)
  .filter(([, v]) => v && typeof v === 'object' && 'error' in v)
  .map(([k, v]) => `${k}: ${(v as { error: string }).error}`);
if (sectionErrors.length) {
  console.error('metrics collection failed:\n  ' + sectionErrors.join('\n  '));
  process.exit(1);
}

if (compareArg) {
  const baseline = JSON.parse(readFileSync(resolve(ROOT, compareArg), 'utf8'));
  printCompare(baseline, data);
  if (outArg) {
    const dest = outPath();
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, JSON.stringify(data, null, 2) + '\n');
    console.log('current -> ' + dest);
  }
} else {
  const dest = outPath();
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, JSON.stringify(data, null, 2) + '\n');

  const b = bundle as { rawBytes?: number; gzipBytes?: number; error?: string };
  const s = solver as { byDistinctKeyCount?: Record<string, { p95?: number; exactFalseRate?: number | null; distinctKeyCount?: number }> };
  const t = tests as { coverageAll?: { linesPct?: number | null } | null; pass?: number | null; fail?: number | null };
  const c = code as { filesOver500Lines?: { path: string; loc: number }[] };
  const worst = Object.values(s.byDistinctKeyCount ?? {}).reduce<{ k: number; p95: number } | null>(
    (acc, v) => (v.p95 !== undefined && (!acc || v.p95 > acc.p95) ? { k: v.distinctKeyCount ?? 0, p95: v.p95 } : acc),
    null,
  );
  console.log(
    'baseline -> ' + dest +
    ' | bundle ' + (b.rawBytes ?? 'ERR') + 'B raw / ' + (b.gzipBytes ?? 'ERR') + 'B gzip' +
    ' | solver worst p95 ' + (worst ? worst.p95 + 'ms @' + worst.k + ' keys' : 'ERR') +
    ' | coverage lines ' + (t.coverageAll?.linesPct ?? 'ERR') + '%' +
    ' | >500LOC ' + (c.filesOver500Lines?.length ?? 'ERR'),
  );
}