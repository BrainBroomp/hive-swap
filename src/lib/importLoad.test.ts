import { afterEach, describe, expect, test } from 'bun:test';
import { importCapsForPointer, PendingObjectUrls } from './importFlow';
import { decodeImportImage, type DecodeImportImageDeps, type DecodableImage } from './importLoad';
import type { ImageSource } from './recognize';

const MESSAGES = {
  notImage: 'not an image',
  tooLarge: 'file too large',
  imageTooLarge: 'image too large',
  recognitionFailed: 'recognition failed',
  openImageFailed: 'open failed',
};

const restore = () => {
  (URL as unknown as Record<string, unknown>).createObjectURL = undefined;
  (URL as unknown as Record<string, unknown>).revokeObjectURL = undefined;
  console.error = originalError;
};
const originalError = console.error;

interface Harness {
  deps: DecodeImportImageDeps;
  image: DecodableImage;
  revoked: string[];
  seq: number;
  currentSeq: () => number;
  setCurrentSeq: (n: number) => void;
  ensureTemplates: () => Promise<void>;
  setEnsureTemplates: (fn: () => Promise<void>) => void;
}

function harness(): Harness {
  const revoked: string[] = [];
  (URL as unknown as Record<string, unknown>).revokeObjectURL = (u: string) => revoked.push(u);
  (URL as unknown as Record<string, unknown>).createObjectURL = () => 'blob:new';
  const urls = new PendingObjectUrls();
  const image: DecodableImage = {
    onload: null,
    onerror: null,
    src: '',
    naturalWidth: 100,
    naturalHeight: 100,
  };
  let seq = 0;
  let currentSeq = 0;
  let ensureTemplates: () => Promise<void> = async () => {};
  const deps: DecodeImportImageDeps = {
    caps: importCapsForPointer(false),
    urls,
    beginLoad: () => ++seq,
    isCurrent: (s) => s === currentSeq,
    createObjectURL: () => 'blob:new',
    makeImage: () => image,
    ensureTemplates: () => ensureTemplates(),
    prepare: (img) => img as unknown as ImageSource,
    messages: MESSAGES,
  };
  return {
    deps,
    image,
    revoked,
    seq: 0,
    currentSeq: () => currentSeq,
    setCurrentSeq: (n) => {
      currentSeq = n;
    },
    ensureTemplates: () => ensureTemplates(),
    setEnsureTemplates: (fn) => {
      ensureTemplates = fn;
    },
  };
}

const file = (type = 'image/png', size = 1000) => ({ type, size }) as File;

describe('decodeImportImage', () => {
  afterEach(restore);

  test('rejects non-images and oversized files without starting a load', async () => {
    const h = harness();
    expect(await decodeImportImage(file('text/plain'), h.deps)).toEqual({
      ok: false,
      reason: 'validation',
      seq: null,
      msg: MESSAGES.notImage,
      kind: 'warn',
    });
    expect(await decodeImportImage(file('image/png', 30 * 1024 * 1024), h.deps)).toEqual({
      ok: false,
      reason: 'validation',
      seq: null,
      msg: MESSAGES.tooLarge,
      kind: 'error',
    });
    expect(h.currentSeq()).toBe(0);
    expect(h.revoked).toEqual([]);
  });

  test('decodes, gates templates, downscales and revokes stale URLs', async () => {
    const h = harness();
    h.deps.urls.add('blob:old');
    h.setCurrentSeq(1);
    const p = decodeImportImage(file(), h.deps);
    expect(h.image.src).toBe('blob:new');
    h.image.onload?.(new Event('load'));
    const result = await p;
    expect(result).toEqual({ ok: true, seq: 1, url: 'blob:new', image: h.image as unknown as ImageSource });
    expect(h.revoked).toEqual(['blob:old']);
    expect(h.deps.urls.current).toBe('blob:new');
  });

  test('decode error revokes pending URLs and reports failure', async () => {
    const h = harness();
    h.setCurrentSeq(1);
    const p = decodeImportImage(file(), h.deps);
    h.image.onerror?.(new Event('error'));
    expect(await p).toEqual({
      ok: false,
      reason: 'failure',
      seq: 1,
      msg: MESSAGES.openImageFailed,
      kind: 'warn',
    });
    expect(h.revoked).toEqual(['blob:new']);
  });

  test('caps exceeded revokes pending URLs and reports failure', async () => {
    const h = harness();
    h.setCurrentSeq(1);
    h.image.naturalWidth = 9000;
    const p = decodeImportImage(file(), h.deps);
    h.image.onload?.(new Event('load'));
    expect(await p).toEqual({
      ok: false,
      reason: 'failure',
      seq: 1,
      msg: MESSAGES.imageTooLarge,
      kind: 'error',
    });
    expect(h.revoked).toEqual(['blob:new']);
  });

  test('template load failure revokes pending URLs and reports failure', async () => {
    const h = harness();
    h.setCurrentSeq(1);
    console.error = () => {};
    h.setEnsureTemplates(() => Promise.reject(new Error('templates')));
    const p = decodeImportImage(file(), h.deps);
    h.image.onload?.(new Event('load'));
    expect(await p).toEqual({
      ok: false,
      reason: 'failure',
      seq: 1,
      msg: MESSAGES.recognitionFailed,
      kind: 'error',
    });
    expect(h.revoked).toEqual(['blob:new']);
  });

  test('stale loads never revoke URLs or report failure', async () => {
    const h = harness();
    h.setCurrentSeq(2); // a newer load started before this one decoded
    const p = decodeImportImage(file(), h.deps);
    h.image.onerror?.(new Event('error'));
    const r = await p;
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('stale');
    expect(h.revoked).toEqual([]);

    // stale after decode (before caps/templates)
    h.setCurrentSeq(3);
    const p2 = decodeImportImage(file(), h.deps);
    h.image.onload?.(new Event('load'));
    const r2 = await p2;
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toBe('stale');
    expect(h.revoked).toEqual([]);

    // stale after templates resolved
    const h3 = harness();
    h3.setCurrentSeq(1);
    let resolveTemplates!: () => void;
    h3.setEnsureTemplates(() => new Promise<void>((res) => (resolveTemplates = res)));
    const p3 = decodeImportImage(file(), h3.deps);
    h3.image.onload?.(new Event('load'));
    await new Promise((r) => setTimeout(r, 0));
    h3.setCurrentSeq(2);
    resolveTemplates();
    const r3 = await p3;
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.reason).toBe('stale');
    expect(h3.revoked).toEqual([]);
  });
});
