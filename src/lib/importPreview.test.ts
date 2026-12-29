import { describe, expect, test } from 'bun:test';
import { ImportPreview, type PreviewContext } from './importPreview';
import type { ColorCheck } from './recognize';

const GRID = { cx: 100, cy: 100, cw: 60, ch: 60 };

describe('ImportPreview', () => {
  test('returns null without image, grid or templates', () => {
    const ctx: PreviewContext = { img: null, grid: null, rows: 10, templatesReady: false };
    const p = new ImportPreview(() => ctx, 2);
    expect(p.colorCheckFor(0, 'Basic')).toBeNull();
    expect(p.cropPreviewFor(0)).toBeNull();
  });

  test('caches color checks by idx|bee, bounds the cache and clears', () => {
    const calls: string[] = [];
    const ctx: PreviewContext = {
      img: {} as PreviewContext['img'],
      grid: GRID,
      rows: 10,
      templatesReady: true,
    };
    const check = (_img: unknown, x: number, y: number, ch: number, bee: string): ColorCheck | null => {
      calls.push(`${x}|${y}|${ch}|${bee}`);
      return null;
    };
    const p = new ImportPreview(() => ctx, 2, check);
    expect(p.colorCheckFor(0, 'Basic')).toBeNull();
    expect(p.colorCheckFor(0, 'Basic')).toBeNull();
    expect(calls).toHaveLength(1);
    p.colorCheckFor(1, 'Basic');
    p.colorCheckFor(2, 'Basic');
    expect(calls).toHaveLength(3);
    expect(p.colorCheckFor(0, 'Basic')).toBeNull();
    expect(calls).toHaveLength(4); // evicted at limit
    p.clear();
    expect(p.colorCheckFor(2, 'Basic')).toBeNull();
    expect(calls).toHaveLength(5);
  });

  test('cropPreviewFor forwards cell center and cell height', () => {
    const calls: unknown[][] = [];
    const ctx: PreviewContext = {
      img: {} as PreviewContext['img'],
      grid: GRID,
      rows: 10,
      templatesReady: true,
    };
    const crop = (...args: unknown[]): string | null => {
      calls.push(args);
      return 'data:image/png';
    };
    const p = new ImportPreview(() => ctx, 2, undefined, crop);
    expect(p.cropPreviewFor(0)).toBe('data:image/png');
    expect(calls[0]?.slice(1)).toEqual([100, 640, 60]);
    ctx.templatesReady = false;
    expect(p.cropPreviewFor(0)).toBe('data:image/png');
  });
});
