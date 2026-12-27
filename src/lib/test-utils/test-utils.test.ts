import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join } from "node:path";
import {
  assertWithinTiming,
  cell,
  cellsOf,
  decodePngToRgba,
  hiveOf,
  hc301Hive,
  hc312PlainHive,
  hc369PlainHive,
  hc471PartialHive,
  installGlobals,
  installLocalStorage,
  jsonResponse,
  lcg,
  memoryKV,
  memoryLocalStorage,
  mulberry32,
  multiset,
  sameMultiset,
  serialTest,
  shuffle,
  snapshotGlobals,
  timingLimit,
  withFetch,
  withGlobals,
  withLocalStorage,
  withTempDir,
} from "./index";

describe("test-utils helpers", () => {
  test("cell factories and multiset", () => {
    expect(cell("Basic")).toEqual({ bee: "Basic", gifted: false, mutation: null });
    expect(cell("Rad", true, "Attack")).toEqual({
      bee: "Rad",
      gifted: true,
      mutation: "Attack",
    });
    expect(hiveOf(3, { 1: cell("Cool") })).toEqual([
      null,
      { bee: "Cool", gifted: false, mutation: null },
      null,
    ]);
    expect(cellsOf("Basic", 2)).toEqual([cell("Basic"), cell("Basic")]);
    const a = multiset([cell("Basic"), cell("Basic"), null]);
    const b = multiset([cell("Basic"), cell("Basic")]);
    expect(sameMultiset(a, b)).toBe(true);
    expect(sameMultiset(a, multiset([cell("Basic")]))).toBe(false);
    expect(sameMultiset(a, multiset([cell("Rad"), cell("Rad")]))).toBe(false);
  });

  test("canonical combo recipes", () => {
    expect(hc301Hive().length).toBe(50);
    expect(hc301Hive()[0]).toEqual(cell("Hasty"));
    expect(hc301Hive()[5]).toEqual(cell("Ninja"));
    expect(hc301Hive()[10]).toEqual(cell("Lion"));
    expect(hc369PlainHive().slice(0, 3)).toEqual([
      cell("Fuzzy"),
      cell("Rage"),
      cell("Lion"),
    ]);
    expect(hc312PlainHive().slice(0, 3)).toEqual([
      cell("Stubborn"),
      cell("Exhausted"),
      cell("Tabby"),
    ]);
    expect(hc471PartialHive().slice(0, 2)).toEqual([
      cell("Tadpole", false, "Gather Amount"),
      cell("Bomber", false, "Gather Amount"),
    ]);
  });

  test("deterministic PRNGs and shuffle", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    const c = lcg(0x5eed1234);
    const d = lcg(0x5eed1234);
    expect([c(), c()]).toEqual([d(), d()]);
    const src = [1, 2, 3, 4, 5];
    expect(shuffle(src, mulberry32(7))).toEqual(shuffle(src, mulberry32(7)));
    expect(shuffle(src, mulberry32(7)).slice().sort()).toEqual(src);
  });

  test("globals install/restore is descriptor-safe and repeatable", () => {
    const key = "__hiveswap_test_util_probe__";
    expect((globalThis as Record<string, unknown>)[key]).toBeUndefined();
    const restore = installGlobals({ [key]: 1 });
    expect((globalThis as Record<string, unknown>)[key]).toBe(1);
    restore();
    restore(); // idempotent
    expect((globalThis as Record<string, unknown>)[key]).toBeUndefined();
    expect(withGlobals({ [key]: 2 }, () => (globalThis as Record<string, unknown>)[key])).toBe(2);
    expect((globalThis as Record<string, unknown>)[key]).toBeUndefined();
    const snap = snapshotGlobals([key]);
    (globalThis as Record<string, unknown>)[key] = 3;
    snap();
    expect((globalThis as Record<string, unknown>)[key]).toBeUndefined();
    snap(); // repeatable
  });

  test("storage fakes", () => {
    const kv = memoryKV();
    kv.setItem("a", "1");
    expect(kv.getItem("a")).toBe("1");
    expect(kv.getItem("b")).toBeNull();
    const store = memoryLocalStorage();
    store.setItem("x", "9");
    expect(store.length).toBe(1);
    expect(store.key(0)).toBe("x");
    expect(store.getItem("x")).toBe("9");
    store.removeItem("x");
    expect(store.length).toBe(0);
    store.setItem("y", "2");
    store.clear();
    expect(store.length).toBe(0);
    const installed = installLocalStorage();
    expect(localStorage.getItem("y")).toBeNull();
    installed.restore();
    withLocalStorage(new Map([["k", "v"]]), (s) => {
      expect(s.getItem("k")).toBe("v");
    });
  });

  test("fetch mocks and jsonResponse", async () => {
    const res = jsonResponse({ ok: true }, { status: 201 });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    await withFetch(() => jsonResponse({ stub: 1 }), async () => {
      const r = await fetch("https://example.test");
      expect(await r.json()).toEqual({ stub: 1 });
    });
  });

  test("timing baselines with generous margins", () => {
    expect(timingLimit("solver/16-key-p95")).toBeGreaterThan(100);
    expect(() => assertWithinTiming("solver/16-key-p95", 1)).not.toThrow();
    expect(() => assertWithinTiming("solver/16-key-p95", 1e9)).toThrow(/exceeded/);
    expect(() => timingLimit("missing/key")).toThrow(/No timing baseline/);
  });

  test("temp dir helper cleans up", async () => {
    const root = await withTempDir(async (dir) => {
      expect(dir).toContain("hiveswap-test-");
      await Bun.write(join(dir, "probe.txt"), "ok");
      return dir;
    });
    expect(existsSync(root)).toBe(false);
  });

  test("PNG decoder handles 8-bit non-interlaced color types and filters", () => {
    const crcTable = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc32 = (buf: Buffer) => {
      let c = 0xffffffff;
      for (const b of buf) c = crcTable[(c ^ b) & 255]! ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(body));
      return Buffer.concat([len, body, crc]);
    };
    const png = (colorType: number, filter: number, pixel: number[]) => {
      const ihdr = Buffer.alloc(13);
      ihdr.writeUInt32BE(1, 0);
      ihdr.writeUInt32BE(1, 4);
      ihdr[8] = 8;
      ihdr[9] = colorType;
      const raw = Buffer.from([filter, ...pixel]);
      return (
        "data:image/png;base64," +
        Buffer.concat([
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
          chunk("IHDR", ihdr),
          chunk("IDAT", deflateSync(raw)),
          chunk("IEND", Buffer.alloc(0)),
        ]).toString("base64")
      );
    };
    expect([...decodePngToRgba(png(0, 0, [42])).rgba]).toEqual([42, 42, 42, 255]);
    expect([...decodePngToRgba(png(2, 0, [10, 20, 30])).rgba]).toEqual([10, 20, 30, 255]);
    expect([...decodePngToRgba(png(4, 0, [50, 128])).rgba]).toEqual([50, 50, 50, 128]);
    expect([...decodePngToRgba(png(6, 0, [1, 2, 3, 4])).rgba]).toEqual([1, 2, 3, 4]);
    for (const filter of [1, 2, 3, 4]) {
      expect([...decodePngToRgba(png(6, filter, [7, 8, 9, 10])).rgba]).toEqual([7, 8, 9, 10]);
    }
    expect(() => decodePngToRgba("data:text/plain;base64,AA==")).toThrow(/not a base64 PNG/);
    expect(() => decodePngToRgba("data:image/png;base64,AA==")).toThrow(/invalid PNG signature/);
    const badFilter = png(6, 9, [1, 2, 3, 4]);
    expect(() => decodePngToRgba(badFilter)).toThrow(/unsupported PNG filter/);
  });

  serialTest("serialTest executes registered tests", () => {
    expect(true).toBe(true);
  });
});
