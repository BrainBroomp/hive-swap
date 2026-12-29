/**
 * Bounded color-check cache and cell crop preview for ImportReview (QR-60).
 * ImportModal owns one instance and clears it on reset / rerun / recognition.
 */

import { cellCenter } from './hive';
import { BoundedCache, cropPreviewDataUrl } from './importFlow';
import { colorCheckForBee, type ColorCheck, type GridParams, type ImageSource } from './recognize';

export interface PreviewContext {
  img: ImageSource | null;
  grid: GridParams | null;
  rows: number;
  templatesReady: boolean;
}

export type ColorCheckFn = (
  img: ImageSource,
  cx: number,
  cy: number,
  ch: number,
  bee: string,
) => ColorCheck | null;

export class ImportPreview {
  private readonly cache: BoundedCache<string, ColorCheck | null>;

  constructor(
    private readonly context: () => PreviewContext,
    limit: number,
    private readonly checkBee: ColorCheckFn = colorCheckForBee,
    private readonly crop: typeof cropPreviewDataUrl = cropPreviewDataUrl,
  ) {
    this.cache = new BoundedCache<string, ColorCheck | null>(limit);
  }

  clear(): void {
    this.cache.clear();
  }

  colorCheckFor(idx: number, bee: string): ColorCheck | null {
    const { img, grid, rows, templatesReady } = this.context();
    if (!img || !grid || !templatesReady) return null;
    const key = `${idx}|${bee}`;
    if (this.cache.has(key)) return this.cache.get(key) ?? null;
    const { x, y } = cellCenter(idx, rows, grid);
    const result = this.checkBee(img, x, y, grid.ch, bee);
    this.cache.set(key, result);
    return result;
  }

  cropPreviewFor(idx: number): string | null {
    const { img, grid, rows } = this.context();
    if (!img || !grid) return null;
    const { x, y } = cellCenter(idx, rows, grid);
    return this.crop(img, x, y, grid.ch);
  }
}
