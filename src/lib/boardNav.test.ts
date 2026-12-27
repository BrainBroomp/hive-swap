import { describe, expect, test } from "bun:test";
import { clampFocusIdx, nextFocusIdx } from "./boardNav";

describe("clampFocusIdx", () => {
  test("keeps in-range indices", () => {
    expect(clampFocusIdx(0, 50)).toBe(0);
    expect(clampFocusIdx(49, 50)).toBe(49);
    expect(clampFocusIdx(7, 25)).toBe(7);
  });

  test("clamps above the hive size (shrink 50 -> 25)", () => {
    expect(clampFocusIdx(50, 50)).toBe(49);
    expect(clampFocusIdx(30, 25)).toBe(24);
    expect(clampFocusIdx(49, 25)).toBe(24);
  });

  test("clamps below zero", () => {
    expect(clampFocusIdx(-1, 50)).toBe(0);
  });
});

describe("nextFocusIdx", () => {
  const at50 = (cur: number, key: string) => nextFocusIdx(cur, key, 50, 10);

  test("ArrowRight/ArrowLeft move within the row and clamp at edges", () => {
    expect(at50(0, "ArrowRight")).toBe(1);
    expect(at50(4, "ArrowRight")).toBe(4);
    expect(at50(49, "ArrowRight")).toBe(49);
    expect(at50(6, "ArrowLeft")).toBe(5);
    expect(at50(5, "ArrowLeft")).toBe(5);
    expect(at50(0, "ArrowLeft")).toBe(0);
  });

  test("ArrowUp/ArrowDown move between rows (row 0 is the bottom row)", () => {
    expect(at50(0, "ArrowUp")).toBe(5);
    expect(at50(45, "ArrowUp")).toBe(45);
    expect(at50(49, "ArrowUp")).toBe(49);
    expect(at50(7, "ArrowDown")).toBe(2);
    expect(at50(5, "ArrowDown")).toBe(0);
    expect(at50(0, "ArrowDown")).toBe(0);
  });

  test("Home/End jump within the current row", () => {
    expect(at50(7, "Home")).toBe(5);
    expect(at50(0, "Home")).toBe(0);
    expect(at50(5, "End")).toBe(9);
    expect(at50(47, "End")).toBe(49);
  });

  test("respects a shrunken hive (size 25, 5 rows)", () => {
    const at25 = (cur: number, key: string) => nextFocusIdx(cur, key, 25, 5);
    expect(at25(20, "ArrowUp")).toBe(20);
    expect(at25(21, "End")).toBe(24);
    expect(at25(24, "ArrowRight")).toBe(24);
    expect(at25(24, "ArrowDown")).toBe(19);
  });

  test("returns null for non-navigation keys", () => {
    for (const key of ["Enter", " ", "Delete", "Backspace", "x", ""]) {
      expect(at50(10, key)).toBeNull();
    }
  });
});
