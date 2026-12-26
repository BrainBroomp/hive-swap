import { describe, expect, test } from 'bun:test';
import fixturesJson from './recognize.fixtures.json';
import {
  COLOR_MID,
  COLOR_OK,
  autoDetectGridCore,
  buildTemplatesFromPatches,
  clampGrid,
  colorCheckBucket,
  colorCheckForBeeCore,
  defaultGrid,
  descriptorFromRgba,
  isGold,
  recognizePatchCore,
  samplePatch,
  summarizeRecognition,
} from './recognizeCore';
import type { RgbaImage, TemplatePatch } from './recognizeCore';

interface Fixture {
  bee: string;
  src: number;
  rgbaB64: string;
}

const fixtures = fixturesJson as Fixture[];
const patches: TemplatePatch[] = fixtures.map((f) => ({
  bee: f.bee,
  src: f.src,
  rgba: new Uint8ClampedArray(Buffer.from(f.rgbaB64, 'base64')),
}));
const templates = buildTemplatesFromPatches(patches);

/** Wraps a 32x32 patch in a 32x32 image so samplePatch at ch=32/0.72 is identity. */
const CH = 32 / 0.72;
function patchImage(rgba: Uint8ClampedArray): RgbaImage {
  return { width: 32, height: 32, data: rgba };
}

describe('recognizeCore fixtures', () => {
  test('all 56 templates decode to 32x32 RGBA covering 46 bees', () => {
    expect(patches.length).toBe(56);
    expect(new Set(patches.map((p) => p.bee)).size).toBe(46);
    for (const p of patches) expect(p.rgba.length).toBe(32 * 32 * 4);
  });

  test('descriptorFromRgba is deterministic', () => {
    const a = descriptorFromRgba(patches[0].rgba);
    const b = descriptorFromRgba(patches[0].rgba);
    expect(Array.from(a.rgb)).toEqual(Array.from(b.rgb));
    expect(Array.from(a.edge)).toEqual(Array.from(b.edge));
    expect(Array.from(a.hist)).toEqual(Array.from(b.hist));
    expect(Array.from(a.innerHist)).toEqual(Array.from(b.innerHist));
    expect(a.box).toEqual(b.box);
    expect(a.mean).toEqual(b.mean);
    expect(a.innerMean).toEqual(b.innerMean);
  });

  test('samplePatch at integer-aligned 32x32 crop is identity', () => {
    const out = samplePatch(patchImage(patches[0].rgba), 16, 16, CH, 0, 0);
    for (let i = 0; i < patches[0].rgba.length; i++) {
      expect(out[i]).toBe(patches[0].rgba[i]);
    }
  });

  test('self-match accuracy on template patches', () => {
    let real = 0;
    let realTotal = 0;
    let synth = 0;
    let synthTotal = 0;
    const misses: string[] = [];
    for (const p of patches) {
      const r = recognizePatchCore(patchImage(p.rgba), 16, 16, CH, templates);
      const hit = r.top[0]?.bee === p.bee;
      if (p.src < 1000) {
        realTotal++;
        if (hit) real++;
      } else {
        synthTotal++;
        if (hit) synth++;
      }
      if (!hit) misses.push(`${p.bee}(src=${p.src})->${r.top[0]?.bee ?? '-'}`);
    }
    console.log(`self-match real=${real}/${realTotal} synth=${synth}/${synthTotal} misses=${misses.join(', ')}`);
    expect(real / realTotal).toBeGreaterThanOrEqual(0.9);
    expect((real + synth) / patches.length).toBeGreaterThanOrEqual(0.8);
  });

  test('colorCheckForBeeCore: matching bee beats a different box cluster', () => {
    const p = patches.find((x) => x.bee === 'Basic' && x.src < 1000)!;
    const img = patchImage(p.rgba);
    const match = colorCheckForBeeCore(img, 16, 16, CH, 'Basic', templates)!;
    const wrong = colorCheckForBeeCore(img, 16, 16, CH, 'Crimson', templates)!;
    expect(match).not.toBeNull();
    expect(match.beeSim).toBeGreaterThan(0.7);
    expect(match.beeSim).toBeGreaterThan(wrong.beeSim);
    expect(colorCheckBucket(match.beeSim, match.boxSim)).toBe('match');
    expect(colorCheckBucket(0.2, 0.9)).toBe('bad');
    expect(COLOR_OK).toBeGreaterThan(COLOR_MID);
  });

  test('autoDetectGridCore smoke on synthetic gold blob', () => {
    const W = 480;
    const H = 300;
    const data = new Uint8ClampedArray(W * H * 4);
    // Gold-ish rectangle with hive aspect (5.767 / 10.5 ~ 0.549) at 240-wide scale.
    for (let y = 30; y < 270; y++) {
      for (let x = 174; x < 306; x++) {
        const o = (y * W + x) * 4;
        data[o] = 200;
        data[o + 1] = 160;
        data[o + 2] = 40;
        data[o + 3] = 255;
      }
    }
    const g = autoDetectGridCore({ width: W, height: H, data }, 10);
    for (const v of [g.cx, g.cy, g.cw, g.ch]) expect(Number.isFinite(v)).toBe(true);
    const clamped = clampGrid(g, W, H);
    expect(g.ch).toBeGreaterThanOrEqual(H * 0.03);
    expect(g.ch).toBeLessThanOrEqual(H * 0.2);
    expect(g.cw / g.ch).toBeGreaterThan(0.85);
    expect(g.cw / g.ch).toBeLessThan(1.3);
    expect(clamped.cw).toBe(g.cw);
    const def = defaultGrid(W, H, 10);
    expect(def.ch).toBeGreaterThan(0);
    expect(isGold(200, 160, 40)).toBe(true);
    expect(isGold(30, 30, 30)).toBe(false);
  });

  test('summarizeRecognition counts ok/check/none', () => {
    const recs = [
      { bee: 'Basic', score: 0.9, status: 'ok' as const, top: [] },
      { bee: 'Bear', score: 0.5, status: 'check' as const, top: [] },
      null,
    ];
    const edited = [{ bee: 'Basic', gifted: false, mutation: null }, null, null];
    expect(summarizeRecognition(recs, edited, 3)).toEqual({ ok: 1, check: 1, none: 1 });
  });
});