import { afterEach, describe, expect, test } from 'bun:test';
import {
  BoundedCache,
  clipboardImageFile,
  cropPreviewDataUrl,
  exceedsImageCaps,
  focusableIn,
  gridDelta,
  IMPORT_ROWS,
  importCapsForPointer,
  isEditableTarget,
  PendingObjectUrls,
  progressPercent,
  trapFocus,
  validateImportFile,
} from './importFlow';

const restoreGlobals = () => {
  delete (globalThis as Record<string, unknown>).HTMLElement;
  delete (globalThis as Record<string, unknown>).document;
  (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL = undefined;
};

describe('import caps and file validation', () => {
  test('coarse pointers get tighter caps, working caps stay constant', () => {
    const fine = importCapsForPointer(false);
    const coarse = importCapsForPointer(true);
    expect(fine.MAX_FILE_BYTES).toBe(25 * 1024 * 1024);
    expect(fine.MAX_PIXELS).toBe(40_000_000);
    expect(fine.MAX_SIDE).toBe(8192);
    expect(coarse.MAX_PIXELS).toBe(12_000_000);
    expect(coarse.MAX_SIDE).toBe(4096);
    expect(coarse.WORKING_MAX_SIDE).toBe(2048);
    expect(coarse.WORKING_MAX_PIXELS).toBe(4_000_000);
    expect(coarse.COLOR_CACHE_LIMIT).toBe(50);
  });

  test('validateImportFile distinguishes non-images and oversized files', () => {
    const max = 100;
    expect(validateImportFile({ type: 'image/png', size: 100 }, max)).toBe('ok');
    expect(validateImportFile({ type: 'text/plain', size: 10 }, max)).toBe('notImage');
    expect(validateImportFile({ type: 'image/jpeg', size: 101 }, max)).toBe('tooLarge');
  });

  test('exceedsImageCaps checks both pixel count and side length', () => {
    const caps = { MAX_PIXELS: 100, MAX_SIDE: 20 };
    expect(exceedsImageCaps(10, 10, caps)).toBe(false);
    expect(exceedsImageCaps(20, 20, caps)).toBe(true);
    expect(exceedsImageCaps(21, 1, caps)).toBe(true);
    expect(exceedsImageCaps(1, 21, caps)).toBe(true);
  });

  test('IMPORT_ROWS has EN and RU plural forms', () => {
    expect(IMPORT_ROWS.en.other).toBe('rows');
    expect(IMPORT_ROWS.ru.one).toBe('ряд');
    expect(IMPORT_ROWS.ru.few).toBe('ряда');
  });
});

describe('paste and clipboard guards', () => {
  class FakeHTMLElement {
    constructor(
      public tagName: string,
      public isContentEditable = false,
    ) {}
  }

  test('isEditableTarget detects form controls and contenteditable', () => {
    (globalThis as Record<string, unknown>).HTMLElement = FakeHTMLElement;
    const asEl = (x: unknown) => x as HTMLElement;
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget(asEl({}))).toBe(false);
    expect(isEditableTarget(asEl(new FakeHTMLElement('DIV')))).toBe(false);
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(isEditableTarget(asEl(new FakeHTMLElement(tag)))).toBe(true);
    }
    expect(isEditableTarget(asEl(new FakeHTMLElement('DIV', true)))).toBe(true);
  });

  test('clipboardImageFile returns first image file or null', () => {
    const f = { name: 'shot.png' } as File;
    expect(clipboardImageFile(null)).toBeNull();
    expect(clipboardImageFile([] as unknown as DataTransferItemList)).toBeNull();
    const items = [
      { kind: 'string', type: 'text/plain', getAsFile: () => null },
      { kind: 'file', type: 'text/plain', getAsFile: () => null },
      { kind: 'file', type: 'image/png', getAsFile: () => f },
      { kind: 'file', type: 'image/png', getAsFile: () => ({ name: 'second' }) as File },
    ] as unknown as DataTransferItemList;
    expect(clipboardImageFile(items)).toBe(f);
  });
});

describe('progress, grid delta and focus trap', () => {
  test('progressPercent rounds and guards zero total', () => {
    expect(progressPercent(0, 0)).toBe(0);
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(2, 3)).toBe(67);
    expect(progressPercent(50, 50)).toBe(100);
  });

  test('gridDelta reports the largest absolute parameter change', () => {
    const a = { cx: 100, cy: 200, cw: 60, ch: 60 };
    expect(gridDelta(a, { cx: 100, cy: 200, cw: 60, ch: 60 })).toBe(0);
    expect(gridDelta(a, { cx: 100.4, cy: 200, cw: 60, ch: 60 })).toBeCloseTo(0.4);
    expect(gridDelta(a, { cx: 100, cy: 190, cw: 60, ch: 60 })).toBe(10);
    expect(gridDelta(a, { cx: 100, cy: 200, cw: 60, ch: 58 })).toBe(2);
  });

  test('focusableIn filters hidden elements except the active one', () => {
    const first = { offsetParent: {} } as unknown as HTMLElement;
    const hidden = { offsetParent: null } as unknown as HTMLElement;
    const input = { offsetParent: {} } as unknown as HTMLElement;
    const root = {
      querySelectorAll: () => [first, hidden, input],
    } as unknown as ParentNode;
    expect(focusableIn(root, null)).toEqual([first, input]);
    expect(focusableIn(root, hidden)).toEqual([first, hidden, input]);
  });

  test('trapFocus wraps Tab and Shift+Tab at the edges', () => {
    const first = { offsetParent: {}, focus: () => {} } as unknown as HTMLElement;
    const last = { offsetParent: {}, focus: () => {} } as unknown as HTMLElement;
    let firstFocused = 0;
    let lastFocused = 0;
    first.focus = () => firstFocused++;
    last.focus = () => lastFocused++;
    const root = {
      querySelectorAll: () => [first, last],
      contains: (el: Element | null) => el === first || el === last,
    } as unknown as HTMLElement;
    const outside = {} as Element;

    const key = (shiftKey: boolean) =>
      ({ key: 'Tab', shiftKey, preventDefault: () => {} }) as unknown as KeyboardEvent;

    trapFocus({ key: 'Enter', shiftKey: false } as unknown as KeyboardEvent, root, last);
    trapFocus(key(false), root, last);
    expect(firstFocused).toBe(1);
    trapFocus(key(true), root, first);
    expect(lastFocused).toBe(1);
    trapFocus(key(false), root, outside);
    expect(firstFocused).toBe(2);
    trapFocus(key(true), root, outside);
    expect(lastFocused).toBe(2);
    trapFocus(key(false), root, first);
    expect(firstFocused).toBe(2);
  });
});

describe('BoundedCache', () => {
  test('evicts the oldest entry at the limit and clears', () => {
    const cache = new BoundedCache<string, number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.has('a')).toBe(true);
    expect(cache.get('b')).toBe(2);
    expect(cache.size).toBe(2);
    cache.set('c', 3);
    expect(cache.has('a')).toBe(false);
    expect(cache.get('b')).toBe(2);
    expect(cache.get('c')).toBe(3);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.get('c')).toBeUndefined();
  });
});

describe('PendingObjectUrls', () => {
  afterEach(restoreGlobals);

  test('revokes stale URLs while keeping the active one', () => {
    const revoked: string[] = [];
    (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = (u: string) =>
      revoked.push(u);
    const urls = new PendingObjectUrls();
    urls.add('blob:1');
    urls.add('blob:2');
    expect(urls.current).toBe('blob:2');
    urls.revokeExcept('blob:2');
    expect(revoked).toEqual(['blob:1']);
    expect(urls.current).toBe('blob:2');
    urls.clear();
    expect(revoked).toEqual(['blob:1', 'blob:2']);
    expect(urls.current).toBeNull();
  });
});

describe('cropPreviewDataUrl', () => {
  afterEach(restoreGlobals);

  test('draws a 132x132 crop and returns the data URL', () => {
    const calls: unknown[][] = [];
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        fillStyle: '',
        fillRect: (...a: unknown[]) => calls.push(['fillRect', ...a]),
        drawImage: (...a: unknown[]) => calls.push(['drawImage', ...a]),
      }),
      toDataURL: (fmt: string) => 'data:' + fmt,
    } as unknown as HTMLCanvasElement;
    const makeCanvas = (w: number, h: number) => {
      fakeCanvas.width = w;
      fakeCanvas.height = h;
      return fakeCanvas;
    };
    expect(cropPreviewDataUrl({} as CanvasImageSource, 100, 200, 50, makeCanvas)).toBe(
      'data:image/png',
    );
    expect(fakeCanvas.width).toBe(132);
    expect(fakeCanvas.height).toBe(132);
    expect(calls[0]).toEqual(['fillRect', 0, 0, 132, 132]);
    expect(calls[1]).toEqual(['drawImage', {}, 80, 180, 40, 40, 0, 0, 132, 132]);
  });

  test('returns null when 2d context is unavailable', () => {
    const fakeCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    expect(cropPreviewDataUrl({} as CanvasImageSource, 0, 0, 10, () => fakeCanvas)).toBeNull();
  });

  test('default canvas factory uses document.createElement', () => {
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({ fillRect: () => {}, drawImage: () => {} }),
      toDataURL: () => 'data:image/png;base64,AA',
    } as unknown as HTMLCanvasElement;
    (globalThis as Record<string, unknown>).document = {
      createElement: (tag: string) => {
        expect(tag).toBe('canvas');
        return fakeCanvas;
      },
    };
    expect(cropPreviewDataUrl({} as CanvasImageSource, 0, 0, 10)).toBe('data:image/png;base64,AA');
    expect(fakeCanvas.width).toBe(132);
  });
});
