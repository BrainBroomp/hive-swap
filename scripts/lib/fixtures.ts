#!/usr/bin/env bun
/** Shared fixture loader for headless recognition benchmarks (QR-86 D1/P3). */
import * as C from '../../src/lib/recognizeCore';
import type { GameTemplate, TemplatePatch } from '../../src/lib/recognizeCore';

export interface RgbaPatchJson {
  bee: string;
  src?: number;
  rgbaB64: string;
  kind?: string;
}

export const PATCH_BYTES = C.N * C.N * 4;

export function decodeB64(b64: string, label = 'patch'): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(Buffer.from(b64, 'base64'));
  if (rgba.length !== PATCH_BYTES) {
    throw new Error(`${label}: expected ${PATCH_BYTES} RGBA bytes, got ${rgba.length}`);
  }
  return rgba;
}

export function loadTemplatePatches(entries: RgbaPatchJson[], label = 'fixture'): TemplatePatch[] {
  return entries.map((p, i) => ({
    bee: p.bee,
    src: p.src ?? -1,
    rgba: decodeB64(p.rgbaB64, `${label}[${i}] ${p.bee}`),
  }));
}

export function buildTemplates(entries: RgbaPatchJson[], core: typeof C = C, label = 'fixture'): GameTemplate[] {
  return core.buildTemplatesFromPatches(loadTemplatePatches(entries, label));
}

/** Committed 56 template patches + 14 frozen synthcomp fixtures. */
export function loadCommittedFixtures(entries: RgbaPatchJson[], core: typeof C = C): {
  templates: GameTemplate[];
  synthcomp: RgbaPatchJson[];
} {
  const synthcomp = entries.filter((f) => f.kind === 'synthcomp');
  return { templates: buildTemplates(entries.filter((f) => f.kind !== 'synthcomp'), core), synthcomp };
}
