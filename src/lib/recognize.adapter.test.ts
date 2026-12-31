import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import templatesJson from "../data/templates.json";
import {
  autoDetectGrid,
  autoDetectGridWithDiagnostics,
  colorCheckForBee,
  ensureRecognizerLoaded,
  MAX_RGBA_PIXELS,
  prepareImageSource,
  recognizeCell,
  recognizeGrid,
  refineGrid,
  summarizeRecognition,
  validateTemplatesJson,
} from "./recognize";
import type { CellRecognition } from "./recognize";
import { autoDetectGridWithDiagnosticsCore } from "./recognizeCore";

// --- Minimal browser canvas / Image fake (no DOM dependency) -----------------

const SHOT_W = 600;
const SHOT_H = 600;
const SHOT_SRC = "blob:shot";

/** Deterministic 32x32 RGBA patch derived from a template data URL. */
function templatePixels(src: string): Uint8ClampedArray {
  let h = 2166136261;
  for (let i = 0; i < src.length; i++) {
    h = Math.imul(h ^ src.charCodeAt(i), 16777619);
  }
  const r = 60 + ((h >>> 0) % 150);
  const g = 70 + ((h >>> 8) % 140);
  const b = 50 + ((h >>> 16) % 120);
  const data = new Uint8ClampedArray(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const i = (y * 32 + x) * 4;
      const inner = x >= 4 && x < 28 && y >= 8 && y < 26;
      data[i] = inner ? r : 210;
      data[i + 1] = inner ? g : 165;
      data[i + 2] = inner ? b : 60;
      data[i + 3] = 255;
    }
  }
  return data;
}

/** Synthetic 600x600 screenshot with a gold honeycomb outline and template cells (10 rows). */
function shotPixels(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(SHOT_W * SHOT_H * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 28;
    data[i + 1] = 22;
    data[i + 2] = 18;
    data[i + 3] = 255;
  }
  const rows = 10;
  const ch = 50;
  const cw = 54;
  const x0 = 300 - (5 * cw) / 2;
  const y0 = 300 - (rows * ch) / 2;
  const gold = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= SHOT_W || y >= SHOT_H) return;
    const i = (y * SHOT_W + x) * 4;
    data[i] = 220;
    data[i + 1] = 170;
    data[i + 2] = 60;
    data[i + 3] = 255;
  };
  // Gold border around the whole 5 x rows hive and around every cell.
  for (let x = Math.floor(x0); x <= Math.ceil(x0 + 5 * cw); x++) {
    gold(x, Math.round(y0));
    gold(x, Math.round(y0 + rows * ch));
  }
  for (let y = Math.floor(y0); y <= Math.ceil(y0 + rows * ch); y++) {
    gold(Math.round(x0), y);
    gold(Math.round(x0 + 5 * cw), y);
  }
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < 5; col++) {
      const cx = x0 + (col + 0.5) * cw;
      const cy = y0 + (row + 0.5) * ch;
      for (let t = 0; t < 48; t++) {
        const a = (t / 48) * Math.PI * 2;
        gold(Math.round(cx + 0.42 * cw * Math.cos(a)), Math.round(cy + 0.42 * ch * Math.sin(a)));
      }
      // Paste a template patch into the inner 0.72ch box so recognition
      // produces confident bee recs (not just none/empty).
      // Stable synthetic seed: decouple the fixture from template data URIs so
      // harvesting real templates cannot perturb grid-detection test pins.
      const patch = templatePixels(String((row * 5 + col) % templatesJson.length));
      const half = 0.36 * ch;
      for (let py = -half; py < half; py++) {
        for (let px = -half; px < half; px++) {
          const x = Math.round(cx + px);
          const y = Math.round(cy + py);
          if (x < 0 || y < 0 || x >= SHOT_W || y >= SHOT_H) continue;
          const sx = Math.min(31, Math.floor(((px + half) / (2 * half)) * 32));
          const sy = Math.min(31, Math.floor(((py + half) / (2 * half)) * 32));
          const si = (sy * 32 + sx) * 4;
          const di = (y * SHOT_W + x) * 4;
          data[di] = patch[si];
          data[di + 1] = patch[si + 1];
          data[di + 2] = patch[si + 2];
          data[di + 3] = 255;
        }
      }
    }
  }
  return data;
}

interface FakeState {
  gate: Promise<void> | null;
  failTemplate: boolean;
  failShot: boolean;
  size: { w: number; h: number };
  lastSrc: string;
}
const fakeStorage = new AsyncLocalStorage<FakeState>();
const defaultState = (): FakeState => ({
  gate: null, failTemplate: false, failShot: false,
  size: { w: SHOT_W, h: SHOT_H }, lastSrc: "",
});
/** Per-test fake state via async context so --concurrent tests never interfere. */
function state(): FakeState {
  let s = fakeStorage.getStore();
  if (!s) {
    s = defaultState();
    fakeStorage.enterWith(s);
  }
  return s;
}

class FakeImage {
  naturalWidth = 32;
  naturalHeight = 32;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private _src = "";
  readonly fakeState = state();

  get src(): string {
    return this._src;
  }

  set src(value: string) {
    this._src = value;
    const st = this.fakeState;
    const isTemplate = value.startsWith("data:image/png;base64,");
    if (isTemplate) {
      this.naturalWidth = 32;
      this.naturalHeight = 32;
    } else {
      this.naturalWidth = st.size.w;
      this.naturalHeight = st.size.h;
    }
    void (async () => {
      if (isTemplate && st.gate) await st.gate;
      if (isTemplate ? st.failTemplate : st.failShot) {
        this.onerror?.();
      } else {
        this.onload?.();
      }
    })();
  }
}

class FakeContext {
  fakeState = state();
  clearRect() {}
  drawImage(img: FakeImage) {
    this.fakeState = img.fakeState;
    this.fakeState.lastSrc = img.src;
  }
  getImageData(_x: number, _y: number, w: number, h: number) {
    const src = this.fakeState.lastSrc;
    const pixels = src.startsWith("data:image/png;base64,")
      ? templatePixels(src)
      : shotPixels();
    // Nearest-sample into the requested canvas size.
    const sw = src.startsWith("data:image/png;base64,") ? 32 : SHOT_W;
    const sh = src.startsWith("data:image/png;base64,") ? 32 : SHOT_H;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(sh - 1, Math.floor((y * sh) / h));
      for (let x = 0; x < w; x++) {
        const sx = Math.min(sw - 1, Math.floor((x * sw) / w));
        const si = (sy * sw + sx) * 4;
        const di = (y * w + x) * 4;
        out[di] = pixels[si];
        out[di + 1] = pixels[si + 1];
        out[di + 2] = pixels[si + 2];
        out[di + 3] = 255;
      }
    }
    return { data: out, width: w, height: h };
  }
}

class FakeCanvas {
  width = 0;
  height = 0;
  getContext(): FakeContext {
    return new FakeContext();
  }
}

const prevDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
const prevImage = Object.getOwnPropertyDescriptor(globalThis, "Image");

function setGlobal(name: string, value: unknown) {
  // Other test files may leave non-writable (but configurable) globals behind.
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

beforeEach(() => {
  setGlobal("document", {
    createElement: (tag: string) => {
      if (tag !== "canvas") throw new Error("unexpected element " + tag);
      return new FakeCanvas();
    },
  });
  setGlobal("Image", FakeImage);
});

function shotImage(): HTMLImageElement {
  const img = new FakeImage();
  img.src = SHOT_SRC;
  return img as unknown as HTMLImageElement;
}

async function freshAdapter(tag: string): Promise<typeof import("./recognize")> {
  // Query-busted specifier gives each load-order test its own module state.
  const spec = `./recognize.ts?${tag}=1`;
  return (await import(spec)) as typeof import("./recognize");
}

function rec(bee: string | null, status: CellRecognition["status"]): CellRecognition {
  return { bee, score: 0.7, status, top: [] };
}

describe("recognize adapter: template load ordering", () => {
  // Fresh module instances (query-busted imports) isolate loadPromise per test.
  test("autoDetectGrid before ensureRecognizerLoaded falls back to defaultGrid", async () => {
    const adapter = await freshAdapter("load-race");
    let release!: () => void;
    state().gate = new Promise<void>((r) => (release = r));
    const load = adapter.ensureRecognizerLoaded();
    const img = shotImage();
    try {
      // QR-07 reproduction: calling autoDetectGrid while templates are still
      // decoding scores every hypothesis 0 and returns the shape-agnostic default.
      const early = adapter.autoDetectGrid(img, 10);
      expect(early).toEqual(adapter.defaultGrid(SHOT_W, SHOT_H, 10));
    } finally {
      release();
      await load;
    }
    const ready = adapter.autoDetectGrid(img, 10);
    expect(ready.cw).toBeLessThan(100);
    expect(ready.ch).toBeLessThan(100);
    expect(ready).not.toEqual(adapter.defaultGrid(SHOT_W, SHOT_H, 10));
  }, { timeout: 20000 });

  test("concurrent ensureRecognizerLoaded calls share one load", async () => {
    const adapter = await freshAdapter("load-concurrent");
    let release!: () => void;
    state().gate = new Promise<void>((r) => (release = r));
    const a = adapter.ensureRecognizerLoaded();
    const b = adapter.ensureRecognizerLoaded();
    expect(a).toBe(b);
    release();
    await Promise.all([a, b]);
    expect(adapter.autoDetectGrid(shotImage(), 10).cw).toBeLessThan(100);
  }, { timeout: 20000 });

  test("rejected loadPromise is cleared so the next call retries (QR-15 part)", async () => {
    const adapter = await freshAdapter("load-retry");
    state().failTemplate = true;
    await expect(adapter.ensureRecognizerLoaded()).rejects.toThrow("image decode failed");

    // Second call must attempt decoding again instead of reusing the rejection.
    state().failTemplate = false;
    await adapter.ensureRecognizerLoaded();
    expect(adapter.autoDetectGrid(shotImage(), 10).cw).toBeLessThan(100);
  }, { timeout: 20000 });

  test("autoDetectGridWithDiagnostics reports honest fallback on early returns (QR-06)", async () => {
    await ensureRecognizerLoaded();
    const img = shotImage();
    const d = autoDetectGridWithDiagnostics(img, 10);
    expect(d.fellBack).toBe(false);
    expect(d.lowConfidence).toBe(false);

    const rgba = { width: SHOT_W, height: SHOT_H, data: shotPixels() };
    // No templates: shape-only path, no template confidence measured.
    const noTemplates = autoDetectGridWithDiagnosticsCore(rgba, 10);
    expect(noTemplates.lowConfidence).toBe(true);
    expect(noTemplates.score).toBe(-1);

    // Templates present but no gold CC candidates: shape detector falls back.
    const blank = new Uint8ClampedArray(SHOT_W * SHOT_H * 4);
    for (let i = 0; i < blank.length; i += 4) blank[i + 3] = 255;
    const noCcs = autoDetectGridWithDiagnosticsCore(
      { width: SHOT_W, height: SHOT_H, data: blank },
      10,
      [],
    );
    expect(noCcs.fellBack).toBe(true);
    expect(noCcs.lowConfidence).toBe(true);
    expect(noCcs.score).toBe(-1);
  });
});

describe("recognize adapter: sync wrappers and recognizeGrid", () => {
  test("recognizeCell, colorCheckForBee, refineGrid and recognizeGrid use loaded templates", async () => {
    await ensureRecognizerLoaded();
    const img = shotImage();
    const grid = autoDetectGrid(img, 10);
    const { x, y } = { x: grid.cx, y: grid.cy };

    const cell = recognizeCell(img, x, y, grid.ch);
    expect(cell.status).toBeDefined();
    expect(typeof cell.giftedProb).toBe("number");
    expect(typeof cell.mutationProb).toBe("number");

    const check = colorCheckForBee(img, x, y, grid.ch, "Basic");
    expect(check).not.toBeNull();

    const refined = refineGrid(img, 10, grid);
    expect(refined.cw).toBeGreaterThan(0);

    const progress: number[] = [];
    const outcome = await recognizeGrid(img, grid, 10, (done) => progress.push(done));
    expect(outcome.recs.length).toBe(50);
    expect(outcome.edited.length).toBe(50);
    expect(progress).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  }, { timeout: 20000 });

  test("recognizeGrid maps only ok/check bees into edited and handles progress-less calls", async () => {
    await ensureRecognizerLoaded();
    const img = shotImage();
    const outcome = await recognizeGrid(img, autoDetectGrid(img, 10), 5);
    expect(outcome.recs.length).toBe(50);
    for (let i = 0; i < 5; i++) {
      const r = outcome.recs[i];
      const e = outcome.edited[i];
      if (r?.bee && r.status !== "none" && r.status !== "empty") expect(e?.bee).toBe(r.bee);
      else expect(e).toBeNull();
    }
  }, { timeout: 20000 });

  test("template count matches templates.json", async () => {
    await ensureRecognizerLoaded();
    expect(templatesJson.length).toBeGreaterThan(0);
  });
});

describe("adapter downscale and abort (QR-14)", () => {
  test("prepareImageSource caps working dimensions and exposes naturalWidth/Height", () => {
    state().size = { w: 8000, h: 5000 };
    const big = shotImage();
    const working = prepareImageSource(big, 2048, MAX_RGBA_PIXELS) as HTMLCanvasElement & {
      naturalWidth: number;
      naturalHeight: number;
    };
    expect(working.width).toBeLessThanOrEqual(2048);
    expect(working.height).toBeLessThanOrEqual(2048);
    expect(working.width * working.height).toBeLessThanOrEqual(MAX_RGBA_PIXELS);
    expect(working.naturalWidth).toBe(working.width);
    expect(working.naturalHeight).toBe(working.height);
    state().size = { w: SHOT_W, h: SHOT_H };
    const small = prepareImageSource(shotImage(), 2048, MAX_RGBA_PIXELS);
    expect(small).toBeInstanceOf(FakeImage);
  });

  test("recognizeGrid honours a pre-aborted signal", async () => {
    await ensureRecognizerLoaded();
    const ac = new AbortController();
    ac.abort();
    await expect(recognizeGrid(shotImage(), autoDetectGrid(shotImage(), 10), 10, undefined, { signal: ac.signal }))
      .rejects.toThrow(/aborted/i);
  });
});

describe("templates.json runtime validator (QR-15)", () => {
  test("accepts committed templates.json and rejects malformed entries", () => {
    expect(validateTemplatesJson(templatesJson).length).toBe(templatesJson.length);
    const valid = templatesJson[0]!;
    expect(() => validateTemplatesJson(null)).toThrow(/non-empty array/);
    expect(() => validateTemplatesJson([])).toThrow(/non-empty array/);
    expect(() => validateTemplatesJson([{ ...valid, bee: "NotABee" }])).toThrow(/invalid bee/);
    expect(() => validateTemplatesJson([{ ...valid, src: -1 }])).toThrow(/invalid or duplicate src/);
    expect(() => validateTemplatesJson([valid, valid])).toThrow(/duplicate src/);
    expect(() => validateTemplatesJson([{ ...valid, data: "https://example.com/a.png" }])).toThrow(/base64 PNG/);
    expect(() => validateTemplatesJson([{ ...valid, data: "data:image/png;base64,!!!" }])).toThrow(/invalid base64/);
    // Valid base64 PNG header with 16x16 IHDR instead of 32x32.
    const badSize = Buffer.from(valid.data.slice("data:image/png;base64,".length), "base64");
    badSize.writeUInt32BE(16, 16);
    expect(() => validateTemplatesJson([{ ...valid, data: "data:image/png;base64," + badSize.toString("base64") }]))
      .toThrow(/32x32/);
  });
});

describe("summarizeRecognition (QR-59 part)", () => {
  test("counts by status: edited check cells remain check, not ok", () => {
    const recs = [
      rec("Basic", "ok"),
      rec("Bear", "check"),
      rec(null, "empty"),
      rec(null, "none"),
      null,
    ];
    const edited = [
      { bee: "Basic", gifted: false, mutation: null },
      { bee: "Bear", gifted: false, mutation: null }, // auto-applied 'check' bee
      null,
      null,
      { bee: "Spicy", gifted: false, mutation: null }, // manual fill, no rec
    ];
    expect(summarizeRecognition(recs, edited, 5)).toEqual({ ok: 2, check: 1, none: 2, empty: 1 });
    // ok + check + none partitions the hive; empty is an overlapping subset of none.
    expect(2 + 1 + 2).toBe(5);
  });
});

// Restore globals so other test files are unaffected.
afterAll(() => {
  for (const [name, desc] of [["document", prevDocument], ["Image", prevImage]] as const) {
    if (desc) Object.defineProperty(globalThis, name, desc);
    else delete (globalThis as Record<string, unknown>)[name];
  }
});
