import { autoDetectGrid, recognizeGrid } from '../src/lib/recognize';
import type { GridParams } from '../src/lib/recognize';
import { LABELS, UNKNOWN_CELLS } from './labels';

const params = new URLSearchParams(location.search);
const useTrue = params.get('grid') === 'true';
const src = params.get('img') ?? '/dev/shot.png';
const TRUE_GRID: GridParams = { cx: 774, cy: 224, cw: 93, ch: 86 };

async function main() {
  const out = document.getElementById('out')!;
  const img = new Image();
  img.src = src;
  await new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error('image load failed'));
  });
  const t0 = performance.now();
  const auto = autoDetectGrid(img, 10);
  const grid = useTrue ? TRUE_GRID : auto;
  const t1 = performance.now();
  const { recs } = await recognizeGrid(img, grid, 50);
  const t2 = performance.now();

  const lines: string[] = [];
  lines.push(`grid: ${JSON.stringify(grid)}${useTrue ? ' (true)' : ' (auto)'}`);
  lines.push(`auto: ${JSON.stringify(auto)}`);
  lines.push(`time: detect ${(t1 - t0).toFixed(0)} ms, recognize ${(t2 - t1).toFixed(0)} ms`);

  let labeled = 0;
  let top1 = 0;
  let top3 = 0;
  let okCount = 0;
  let okCorrect = 0;
  for (let i = 0; i < 50; i++) {
    const r = recs[i];
    const expected = LABELS[i];
    const top = r?.top ?? [];
    const topStr = top
      .map((s) => `${s.bee}:${s.score.toFixed(3)}(${s.source[0]}${s.colorSim !== undefined ? ',' + s.colorSim.toFixed(2) : ''})`)
      .join(' ');
    let flag = ' ';
    if (expected) {
      labeled++;
      if (top[0]?.bee === expected) top1++;
      if (top.some((s) => s.bee === expected)) top3++;
      if (r?.status === 'ok') {
        okCount++;
        if (r.bee === expected) okCorrect++;
      }
      flag = r?.bee === expected ? (r.status === 'ok' ? 'OK' : 'ok?') : top[0]?.bee === expected ? 'chk' : 'ERR';
    } else {
      flag = '?  ';
    }
    lines.push(
      `${String(i).padStart(2)} ${flag.padEnd(3)} exp=${(expected ?? '-').padEnd(8)} got=${(r?.bee ?? '-').padEnd(8)} st=${(r?.status ?? '-').padEnd(5)} | ${topStr}`,
    );
  }
  const unknownTop = UNKNOWN_CELLS.map((i) => `${i}:${recs[i]?.top[0]?.bee ?? '-'}(${recs[i]?.top[0]?.score.toFixed(2)})`).join(' ');
  const errs: string[] = [];
  const checks: string[] = [];
  for (let i = 0; i < 50; i++) {
    const expected = LABELS[i];
    if (!expected) continue;
    const r = recs[i];
    if (r?.bee !== expected) errs.push(`${i}:${expected}->${r?.top[0]?.bee ?? '-'}(${r?.top[0]?.score.toFixed(2)})`);
    else if (r.status !== 'ok') checks.push(`${i}:${expected}(${r.score.toFixed(2)},+${((r.top[1]?.score ?? 0) > 0 ? (r.score - r.top[1].score) : r.score).toFixed(2)})`);
  }
  const unknownStrong = UNKNOWN_CELLS.filter((i) => recs[i]?.status === 'ok').map((i) => `${i}:${recs[i]?.bee}(${recs[i]?.score.toFixed(2)})`);
  lines.unshift(
    `SUMMARY labeled=${labeled} top1=${top1}/${labeled} top3=${top3}/${labeled} statusOk=${okCount} (correct ${okCorrect})`,
    `UNKNOWN top1: ${unknownTop}`,
    `ERRS: ${errs.length ? errs.join(' ') : 'none'}`,
    `CHECKS: ${checks.length ? checks.join(' ') : 'none'}`,
    `UNKNOWN_STRONG: ${unknownStrong.length ? unknownStrong.join(' ') : 'none'}`,
    '',
  );
  const text = lines.join('\n');
  out.textContent = text;
  (window as unknown as { __RESULT__: string }).__RESULT__ = text;
  document.title = 'DONE';
}

main().catch((e) => {
  document.getElementById('out')!.textContent = 'ERROR ' + String(e?.stack ?? e);
  document.title = 'DONE';
});
