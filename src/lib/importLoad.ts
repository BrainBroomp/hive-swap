/**
 * Image file → bounded working source pipeline for ImportModal (F01 load-race,
 * QR-14 downscale caps, F08 template gating). Pure w.r.t. Svelte state: the
 * caller owns loadSeq and state assignment, injected deps make races testable.
 */

import {
  exceedsImageCaps,
  validateImportFile,
  type ImportCaps,
  type PendingObjectUrls,
} from './importFlow';
import type { ImageSource } from './recognize';

export type ImportNotifyKind = 'ok' | 'info' | 'warn' | 'error';

export interface DecodableImage {
  onload: ((ev: Event) => unknown) | null;
  onerror: ((ev: Event) => unknown) | null;
  src: string;
  naturalWidth: number;
  naturalHeight: number;
}

export interface DecodeImportMessages {
  notImage: string;
  tooLarge: string;
  imageTooLarge: string;
  recognitionFailed: string;
  openImageFailed: string;
}

export interface DecodeImportImageDeps {
  caps: ImportCaps;
  urls: PendingObjectUrls;
  beginLoad: () => number;
  isCurrent: (seq: number) => boolean;
  createObjectURL: (file: File) => string;
  makeImage: () => DecodableImage;
  ensureTemplates: () => Promise<void>;
  prepare: (img: HTMLImageElement, maxSide: number, maxPixels: number) => ImageSource;
  messages: DecodeImportMessages;
}

export type DecodeImportResult =
  | { ok: true; seq: number; url: string; image: ImageSource }
  | {
      ok: false;
      reason: 'validation' | 'failure' | 'stale';
      seq: number | null;
      msg: string;
      kind: ImportNotifyKind;
    };

export async function decodeImportImage(
  file: File,
  deps: DecodeImportImageDeps,
): Promise<DecodeImportResult> {
  const validation = validateImportFile(file, deps.caps.MAX_FILE_BYTES);
  if (validation === 'notImage') {
    return { ok: false, reason: 'validation', seq: null, msg: deps.messages.notImage, kind: 'warn' };
  }
  if (validation === 'tooLarge') {
    return { ok: false, reason: 'validation', seq: null, msg: deps.messages.tooLarge, kind: 'error' };
  }
  const seq = deps.beginLoad();
  const url = deps.createObjectURL(file);
  deps.urls.add(url);
  const image = deps.makeImage();
  const fail = (msg: string, kind: ImportNotifyKind): DecodeImportResult => {
    if (!deps.isCurrent(seq)) return { ok: false, reason: 'stale', seq, msg, kind };
    // Consistent reset on failure: release the failed URL and the previous one.
    deps.urls.clear();
    return { ok: false, reason: 'failure', seq, msg, kind };
  };
  const decoded = await new Promise<DecodableImage>((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('image decode failed'));
    image.src = url;
  }).catch(() => null);
  if (!decoded) return fail(deps.messages.openImageFailed, 'warn');
  // Out-of-order load: let the active load or resetState own cleanup.
  if (!deps.isCurrent(seq)) return { ok: false, reason: 'stale', seq, msg: '', kind: 'warn' };
  if (exceedsImageCaps(decoded.naturalWidth, decoded.naturalHeight, deps.caps)) {
    return fail(deps.messages.imageTooLarge, 'error');
  }
  // Templates must be decoded before any template-dependent auto-detection;
  // otherwise autoDetectGrid scores every hypothesis 0 and falls back to
  // the shape-agnostic default grid.
  try {
    await deps.ensureTemplates();
  } catch (err) {
    console.error(err);
    return fail(deps.messages.recognitionFailed, 'error');
  }
  if (!deps.isCurrent(seq)) return { ok: false, reason: 'stale', seq, msg: '', kind: 'warn' };
  // Downscale before any RGBA snapshot so the working set stays bounded.
  const working = deps.prepare(
    decoded as unknown as HTMLImageElement,
    deps.caps.WORKING_MAX_SIDE,
    deps.caps.WORKING_MAX_PIXELS,
  );
  // Only now that the new image decoded, passed limits and templates are
  // ready is it safe to release the previous object URL.
  deps.urls.revokeExcept(url);
  return { ok: true, seq, url, image: working };
}
