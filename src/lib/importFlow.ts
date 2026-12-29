/**
 * Pure helpers for the screenshot-import flow (F37f extraction, verbatim behavior).
 *
 * File validation, image caps, clipboard/paste guards, progress math, grid delta,
 * focus-trap query, bounded color-check cache, pending object-URL registry and
 * cell crop preview live here so ImportModal.svelte only orchestrates UI state.
 */

import type { Lang, PluralForms } from './i18n/format';
import type { GridParams } from './recognize';

export type ImportStep = 'upload' | 'calibrate' | 'review';

export const IMPORT_ROWS: Record<Lang, PluralForms> = {
  en: { one: 'row', other: 'rows' },
  ru: { one: 'ряд', few: 'ряда', many: 'рядов', other: 'рядов' },
};

export interface ImportCaps {
  MAX_FILE_BYTES: number;
  MAX_PIXELS: number;
  MAX_SIDE: number;
  WORKING_MAX_SIDE: number;
  WORKING_MAX_PIXELS: number;
  COLOR_CACHE_LIMIT: number;
}

/** Coarse pointers get a tighter input cap; every device downscales before RGBA. */
export function importCapsForPointer(coarsePointer: boolean): ImportCaps {
  return {
    MAX_FILE_BYTES: 25 * 1024 * 1024,
    MAX_PIXELS: coarsePointer ? 12_000_000 : 40_000_000,
    MAX_SIDE: coarsePointer ? 4096 : 8192,
    WORKING_MAX_SIDE: 2048,
    WORKING_MAX_PIXELS: 4_000_000,
    COLOR_CACHE_LIMIT: 50,
  };
}

export type FileValidation = 'ok' | 'notImage' | 'tooLarge';

export function validateImportFile(
  file: Pick<File, 'type' | 'size'>,
  maxBytes: number,
): FileValidation {
  if (!file.type.startsWith('image/')) return 'notImage';
  if (file.size > maxBytes) return 'tooLarge';
  return 'ok';
}

export function exceedsImageCaps(
  w: number,
  h: number,
  caps: Pick<ImportCaps, 'MAX_PIXELS' | 'MAX_SIDE'>,
): boolean {
  return w * h > caps.MAX_PIXELS || w > caps.MAX_SIDE || h > caps.MAX_SIDE;
}

/** Paste must not hijack typing in form controls. */
export function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    el.isContentEditable
  );
}

/** First image file in a clipboard payload, if any. */
export function clipboardImageFile(items: DataTransferItemList | null): File | null {
  if (!items) return null;
  for (const it of items) {
    if (it.kind === 'file' && it.type.startsWith('image/')) {
      const f = it.getAsFile();
      if (f) return f;
    }
  }
  return null;
}

export function progressPercent(done: number, total: number): number {
  return total > 0 ? Math.round((done / total) * 100) : 0;
}

/** Largest center/cell-size change between two grids (snap no-change detection). */
export function gridDelta(a: GridParams, b: GridParams): number {
  return Math.max(
    Math.abs(b.cx - a.cx),
    Math.abs(b.cy - a.cy),
    Math.abs(b.cw - a.cw),
    Math.abs(b.ch - a.ch),
  );
}

/** Visible Tab stops inside the modal shell, in DOM order. */
export function focusableIn(root: ParentNode, active: Element | null): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ),
  ].filter((el) => el.offsetParent !== null || el === active);
}

/** Wrap Tab / Shift+Tab inside the modal shell (focus trap). */
export function trapFocus(e: KeyboardEvent, root: HTMLElement, active: Element | null): void {
  if (e.key !== "Tab") return;
  const items = focusableIn(root, active);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && (active === first || !root.contains(active))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (active === last || !root.contains(active))) {
    e.preventDefault();
    first.focus();
  }
}

/** FIFO-bounded cache (color checks are capped to keep memory bounded). */
export class BoundedCache<K, V> {
  private readonly map = new Map<K, V>();

  constructor(private readonly limit: number) {}

  has(key: K): boolean {
    return this.map.has(key);
  }

  get(key: K): V | undefined {
    return this.map.get(key);
  }

  set(key: K, value: V): void {
    if (this.map.size >= this.limit) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }

  get size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }
}

/** Tracks created object URLs so stale loads never leak or revoke the active one. */
export class PendingObjectUrls {
  private readonly pending = new Set<string>();
  current: string | null = null;

  add(url: string): void {
    this.pending.add(url);
    this.current = url;
  }

  revokeExcept(keep?: string): void {
    for (const u of this.pending) {
      if (u === keep) continue;
      URL.revokeObjectURL(u);
      this.pending.delete(u);
      if (this.current === u) this.current = null;
    }
  }

  clear(): void {
    this.revokeExcept();
  }
}

function defaultCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** 132x132 PNG crop centered on (x, y) with side 0.8 * ch. */
export function cropPreviewDataUrl(
  img: CanvasImageSource,
  x: number,
  y: number,
  ch: number,
  makeCanvas: (w: number, h: number) => HTMLCanvasElement = defaultCanvas,
): string | null {
  const c = makeCanvas(132, 132);
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const s = 0.8 * ch;
  ctx.fillStyle = '#20160a';
  ctx.fillRect(0, 0, 132, 132);
  ctx.drawImage(img, x - s / 2, y - s / 2, s, s, 0, 0, 132, 132);
  return c.toDataURL('image/png');
}
