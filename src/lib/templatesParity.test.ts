import { describe, expect, test } from "bun:test";
import templatesJson from "../data/templates.json";
import fixturesJson from "./recognize.fixtures.json";
import { BEE_IDS, SYNTH_SRC_BASE } from "./recognizeCore";
import { decodePngToRgba } from "./test-utils";

interface TemplateEntry {
  bee: string;
  src: number;
  data: string;
}
interface FixtureEntry {
  bee: string;
  src: number;
  rgbaB64: string;
  kind?: "synthcomp";
}

const templates = templatesJson as TemplateEntry[];
const fixtures = (fixturesJson as FixtureEntry[]).filter((f) => !f.kind);

/**
 * QR-15 parity subpart: the runtime loader contract in recognize.ts consumes
 * templates.json as { bee, src, data:image/png;base64,... } and decodes each
 * PNG to a 32x32 RGBA patch. This asserts that contract and byte parity with
 * the headless RGBA fixtures without editing recognize.ts (the schema
 * validator itself belongs to F08).
 */
describe("templates.json loader contract and fixture parity (QR-15)", () => {
  test("every template decodes to a 32x32 RGBA patch with valid bee/src", () => {
    expect(templates.length).toBeGreaterThan(0);
    expect(new Set(templates.map((t) => t.src)).size).toBe(templates.length);
    for (const t of templates) {
      expect(BEE_IDS, `bee ${t.bee}`).toContain(t.bee);
      expect(Number.isInteger(t.src) && t.src >= 0).toBe(true);
      const { width, height, rgba } = decodePngToRgba(t.data);
      expect(width, `src ${t.src}`).toBe(32);
      expect(height, `src ${t.src}`).toBe(32);
      expect(rgba.length).toBe(32 * 32 * 4);
    }
    expect(templates.some((t) => t.src < SYNTH_SRC_BASE)).toBe(true);
    expect(templates.some((t) => t.src >= SYNTH_SRC_BASE)).toBe(true);
  });

  test("decoded template pixels match recognize.fixtures.json byte-for-byte", () => {
    expect(fixtures.length).toBe(templates.length);
    for (let i = 0; i < templates.length; i++) {
      const t = templates[i]!;
      const f = fixtures[i]!;
      expect(f.bee, `index ${i} bee`).toBe(t.bee);
      expect(f.src, `index ${i} src`).toBe(t.src);
      const expected = Buffer.from(f.rgbaB64, "base64");
      expect(expected.length).toBe(32 * 32 * 4);
      expect(Buffer.from(decodePngToRgba(t.data).rgba), `pixels for src ${t.src}`).toEqual(expected);
    }
  });
});
