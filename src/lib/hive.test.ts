import { describe, expect, test } from "bun:test";
import {
  BEES,
  MUTATION_GROUPS,
  isBeeId,
  isMutationId,
  lookupBee,
  lookupMutation,
} from "../data/bees";
import { findActiveCombos } from "./combos";
import { buildDemo } from "./demo";
import {
  COLS,
  EMPTY_KEY,
  HIVE_SIZES,
  MAX_ROWS,
  MAX_SIZE,
  cellCenter,
  cellKey,
  cellsForSize,
  cloneCell,
  cloneCells,
  colRow,
  countBees,
  emptyCells,
  hexPoints,
  idxOf,
  parseKey,
  rowsForSize,
  sameCell,
  slotNumber,
  slotPositionRu,
  type Cell,
} from "./hive";

const bee = (
  name: string,
  gifted = false,
  mutation: string | null = null,
): Cell => ({
  bee: name,
  gifted,
  mutation,
});

describe("constants and empty board", () => {
  test("grid constants match the in-game honeycomb", () => {
    expect(COLS).toBe(5);
    expect(MAX_ROWS).toBe(10);
    expect(MAX_SIZE).toBe(50);
    expect(HIVE_SIZES).toEqual([25, 30, 35, 40, 45, 50]);
    expect(EMPTY_KEY).toBe("__empty__");
  });

  test("emptyCells returns 50 nulls in a fresh array", () => {
    const a = emptyCells();
    expect(a.length).toBe(MAX_SIZE);
    expect(a.every((c) => c === null)).toBe(true);
    a[0] = bee("Basic");
    expect(emptyCells()[0]).toBeNull();
  });
});

describe("cloneCell / cloneCells", () => {
  test("cloneCell copies cell fields and passes null through", () => {
    expect(cloneCell(null)).toBeNull();
    const original = bee("Vector", true, "Attack");
    const copy = cloneCell(original);
    expect(copy).toEqual(original);
    expect(copy).not.toBe(original);
    if (copy) copy.bee = "Basic";
    expect(original?.bee).toBe("Vector");
  });

  test("cloneCells pads short arrays to MAX_SIZE with nulls", () => {
    const src = [bee("Basic"), null, bee("Vector", true, "Attack")];
    const out = cloneCells(src);
    expect(out.length).toBe(MAX_SIZE);
    expect(out.slice(0, 3)).toEqual(src);
    expect(out.slice(3).every((c) => c === null)).toBe(true);
    expect(out[0]).not.toBe(src[0]);
  });

  test("cloneCells normalizes empty and exact-size arrays", () => {
    expect(cloneCells([]).every((c) => c === null)).toBe(true);
    const src = Array.from({ length: MAX_SIZE }, (_, i) => bee("Bee" + i));
    const out = cloneCells(src);
    expect(out.length).toBe(MAX_SIZE);
    expect(out).toEqual(src);
    expect(out[49]).not.toBe(src[49]);
  });

  test("cloneCells truncates arrays longer than MAX_SIZE", () => {
    const src = Array.from({ length: MAX_SIZE + 7 }, (_, i) => bee("Bee" + i));
    const out = cloneCells(src);
    expect(out.length).toBe(MAX_SIZE);
    expect(out[0]).toEqual(src[0]);
    expect(out[MAX_SIZE - 1]).toEqual(src[MAX_SIZE - 1]);
  });
});

describe("cellsForSize (HTTP publish-length contract)", () => {
  test("50-length input produces an exact-size output for every HIVE_SIZES entry", () => {
    const full = Array.from({ length: MAX_SIZE }, (_, i) =>
      i % 3 === 0 ? null : bee("Bee" + i, i % 2 === 0, i % 5 === 0 ? "Attack" : null),
    );
    for (const size of HIVE_SIZES) {
      const out = cellsForSize(full, size);
      expect(out.length).toBe(size);
      expect(out).toEqual(full.slice(0, size));
      expect(out[1]).not.toBe(full[1]);
      expect(out[2]).not.toBe(full[2]);
    }
  });

  test("pads short inputs with nulls and ignores hidden tail", () => {
    const short = [bee("Basic"), bee("Vector", true, "Attack")];
    const out = cellsForSize(short, 25);
    expect(out.length).toBe(25);
    expect(out.slice(0, 2)).toEqual(short);
    expect(out.slice(2).every((c) => c === null)).toBe(true);
    expect(out[0]).not.toBe(short[0]);
  });

  test("rejects unsupported sizes with RangeError", () => {
    const full = emptyCells();
    for (const size of [0, 24, 26, 51, -25, NaN, 7.5]) {
      expect(() => cellsForSize(full, size)).toThrow(RangeError);
    }
  });
});

describe("identity lookups (prototype-safe)", () => {
  test("null-prototype maps and lookup helpers reject inherited keys", () => {
    for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
      expect(lookupBee(key)).toBeUndefined();
      expect(lookupMutation(key)).toBeUndefined();
      expect(isBeeId(key)).toBe(false);
      expect(isMutationId(key)).toBe(false);
    }
    expect(lookupBee("constructor")).toBeUndefined();
    expect(lookupMutation("constructor")).toBeUndefined();
  });

  test("lookup helpers resolve every derived BeeId / MutationId", () => {
    expect(BEES.length).toBe(46);
    expect(MUTATION_GROUPS.length).toBe(8);
    for (const b of BEES) {
      expect(isBeeId(b.id)).toBe(true);
      expect(lookupBee(b.id)).toBe(b);
    }
    for (const m of MUTATION_GROUPS) {
      expect(isMutationId(m.id)).toBe(true);
      expect(lookupMutation(m.id)).toBe(m);
    }
  });
});

describe("demo hive invariants", () => {
  const demo = buildDemo();
  const multiset = (cells: Cell[]) => {
    const m = new Map<string, number>();
    for (const c of cells) if (c) m.set(cellKey(c), (m.get(cellKey(c)) ?? 0) + 1);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  };

  test("preserves the full cell multiset between current and target", () => {
    expect(demo.current.length).toBe(MAX_SIZE);
    expect(demo.target.length).toBe(MAX_SIZE);
    expect(multiset(demo.current)).toEqual(multiset(demo.target));
    for (const c of demo.current) if (c) expect(isBeeId(c.bee)).toBe(true);
  });

  test("keeps 0 active combos in current and 8 in target", () => {
    expect(findActiveCombos(demo.current, MAX_SIZE)).toHaveLength(0);
    expect(findActiveCombos(demo.target, MAX_SIZE)).toHaveLength(8);
    expect(demo.combos).toHaveLength(8);
  });

  test("exercises gifted and mutation cells (including a gifted+mutation combo)", () => {
    const all = [...demo.current, ...demo.target];
    expect(all.some((c) => c?.gifted)).toBe(true);
    expect(all.some((c) => c?.mutation !== null && c?.mutation !== undefined)).toBe(true);
    expect(all.some((c) => c?.gifted && c?.mutation)).toBe(true);
    const active = findActiveCombos(demo.target, MAX_SIZE);
    expect(active.some((a) => a.combo.slots.some((s) => s.gifted) && a.combo.mutation)).toBe(true);
  });
});

describe("rowsForSize", () => {
  test("maps every supported hive size to its row count", () => {
    for (const size of HIVE_SIZES) {
      expect(rowsForSize(size)).toBe(size / COLS);
    }
    expect(rowsForSize(25)).toBe(5);
    expect(rowsForSize(50)).toBe(10);
  });

  test("throws RangeError for unsupported sizes", () => {
    for (const size of [0, 24, 26, 55, 7.5, -25, NaN]) {
      expect(() => rowsForSize(size)).toThrow(RangeError);
      expect(() => rowsForSize(size)).toThrow(
        "rowsForSize: expected one of 25, 30, 35, 40, 45, 50",
      );
    }
  });
});

describe("idxOf / colRow", () => {
  test("round-trips all 50 indices (column-major, row 0 = bottom)", () => {
    for (let idx = 0; idx < MAX_SIZE; idx++) {
      const { col, row } = colRow(idx);
      expect(col).toBeGreaterThanOrEqual(0);
      expect(col).toBeLessThan(COLS);
      expect(row).toBeGreaterThanOrEqual(0);
      expect(row).toBeLessThan(MAX_ROWS);
      expect(idxOf(col, row)).toBe(idx);
    }
    expect(colRow(0)).toEqual({ col: 0, row: 0 });
    expect(colRow(1)).toEqual({ col: 1, row: 0 });
    expect(colRow(5)).toEqual({ col: 0, row: 1 });
    expect(colRow(49)).toEqual({ col: 4, row: 9 });
  });

  test("no runtime bounds check (documented assumption)", () => {
    expect(idxOf(COLS, 0)).toBe(5);
    expect(idxOf(0, MAX_ROWS)).toBe(50);
    expect(idxOf(-1, 0)).toBe(-1);
    expect(colRow(-1)).toEqual({ col: -1, row: -1 });
    expect(colRow(MAX_SIZE)).toEqual({ col: 0, row: MAX_ROWS });
    expect(colRow(55)).toEqual({ col: 0, row: 11 });
  });
});

describe("slotNumber / slotPositionRu", () => {
  test("slotNumber is 1-based with slot 1 = bottom-left", () => {
    expect(slotNumber(0)).toBe(1);
    expect(slotNumber(4)).toBe(5);
    expect(slotNumber(5)).toBe(6);
    expect(slotNumber(49)).toBe(50);
  });

  test("slotPositionRu returns exact Russian column/row strings", () => {
    expect(slotPositionRu(0)).toBe("столбец 1, ряд 1");
    expect(slotPositionRu(2)).toBe("столбец 3, ряд 1");
    expect(slotPositionRu(5)).toBe("столбец 1, ряд 2");
    expect(slotPositionRu(37)).toBe("столбец 3, ряд 8");
    expect(slotPositionRu(49)).toBe("столбец 5, ряд 10");
    for (let idx = 0; idx < MAX_SIZE; idx++) {
      const { col, row } = colRow(idx);
      expect(slotPositionRu(idx)).toBe(`столбец ${col + 1}, ряд ${row + 1}`);
    }
  });
});

describe("cellKey / parseKey", () => {
  test("cellKey encodes a collision-proof JSON triple", () => {
    expect(cellKey(null)).toBe(EMPTY_KEY);
    expect(cellKey(bee("Basic"))).toBe('["Basic",0,null]');
    expect(cellKey(bee("Vector", true, "Attack"))).toBe(
      '["Vector",1,"Attack"]',
    );
    expect(cellKey(bee("Basic", true))).toBe('["Basic",1,null]');
    expect(cellKey(bee("Basic", false, "Attack"))).toBe('["Basic",0,"Attack"]');
  });

  test("round-trips new JSON format including pipes and quotes in bee names", () => {
    const cases: Cell[] = [
      bee("Basic"),
      bee("Vector", true, "Attack"),
      bee("Bee|1|Attack", false, null),
      bee("A|B", true, "Attack|Defense"),
      bee('Quote"Name', false, 'Mut"Group'),
      bee(EMPTY_KEY, true, "Attack"),
    ];
    for (const c of cases) {
      const key = cellKey(c);
      expect(key).not.toBe(EMPTY_KEY);
      expect(parseKey(key)).toEqual(c);
    }
  });

  test("parses legacy bee|g|mut keys", () => {
    expect(parseKey("Bee|1|Attack")).toEqual(bee("Bee", true, "Attack"));
    expect(parseKey("Bee|0|Attack")).toEqual(bee("Bee", false, "Attack"));
    expect(parseKey("Bee|1|")).toEqual(bee("Bee", true, null));
    expect(parseKey("Bee|0|")).toEqual(bee("Bee", false, null));
    expect(parseKey("Bee|1")).toEqual(bee("Bee", true, null));
    expect(parseKey("Bee|true|Attack")).toEqual(bee("Bee", false, "Attack"));
    expect(parseKey("A|B|1|Attack")).toEqual(bee("A", false, "1|Attack"));
  });

  test("rejects empty key, malformed JSON, and invalid triples", () => {
    expect(parseKey(EMPTY_KEY)).toBeNull();
    for (const key of [
      "",
      "not-a-key",
      "|1|Attack",
      "{}",
      '"Basic"',
      "42",
      '["Basic",1]',
      '["Basic",1,null,2]',
      '["Basic",2,null]',
      "[1,1,null]",
      '["Basic",1,42]',
      '["Basic",true,null]',
    ]) {
      expect(parseKey(key)).toBeNull();
    }
  });

  test("JSON triple takes precedence over legacy pipe fallback", () => {
    expect(parseKey('["Bee|1|Attack",1,null]')).toEqual(
      bee("Bee|1|Attack", true, null),
    );
  });
});

describe("sameCell", () => {
  test("compares all cell fields and nulls", () => {
    expect(sameCell(null, null)).toBe(true);
    expect(sameCell(null, bee("Basic"))).toBe(false);
    expect(sameCell(bee("Basic"), null)).toBe(false);
    expect(
      sameCell(bee("Vector", true, "Attack"), bee("Vector", true, "Attack")),
    ).toBe(true);
    expect(
      sameCell(
        bee("Vector", true, "Attack"),
        cloneCell(bee("Vector", true, "Attack")),
      ),
    ).toBe(true);
    expect(
      sameCell(bee("Vector", true, "Attack"), bee("Vector", false, "Attack")),
    ).toBe(false);
    expect(
      sameCell(bee("Vector", true, "Attack"), bee("Vector", true, "Defense")),
    ).toBe(false);
    expect(sameCell(bee("Vector"), bee("Basic"))).toBe(false);
  });

  test("does not confuse legacy pipe collisions", () => {
    expect(sameCell(bee("A|1|Attack"), bee("A", true, "Attack"))).toBe(false);
  });
});

describe("countBees", () => {
  test("counts occupied slots up to size, truncating when size < length", () => {
    const cells: Cell[] = Array.from({ length: 60 }, (_, i) =>
      i % 2 === 0 ? bee("Bee" + i) : null,
    );
    expect(countBees(cells, 60)).toBe(30);
    expect(countBees(cells, 25)).toBe(13); // indices 0,2,...,24
    expect(countBees(cells, 10)).toBe(5);
    expect(countBees(cells, 0)).toBe(0);
    expect(countBees([], 50)).toBe(0);
    expect(countBees(emptyCells(), 50)).toBe(0);
    expect(countBees([bee("Basic"), bee("Vector")], 50)).toBe(2);
  });
});

describe("hexPoints", () => {
  test("produces six flat-top hexagon vertices spanning w by h", () => {
    const pts = hexPoints(100, 50, 40, 20)
      .split(" ")
      .map((p) => p.split(",").map(Number));
    expect(pts).toEqual([
      [90, 40],
      [110, 40],
      [120, 50],
      [110, 60],
      [90, 60],
      [80, 50],
    ]);
    expect(pts.length).toBe(6);
    const xs = pts.map(([x]) => x);
    const ys = pts.map(([, y]) => y);
    expect(Math.max(...xs) - Math.min(...xs)).toBe(40);
    expect(Math.max(...ys) - Math.min(...ys)).toBe(20);
  });

  test("formats coordinates to two decimal places", () => {
    expect(hexPoints(10.126, 5.555, 30, 20)).toBe(
      "2.63,-4.45 17.63,-4.45 25.13,5.55 17.63,15.55 2.63,15.55 -4.87,5.55",
    );
  });
});

describe("cellCenter", () => {
  const grid = { cx: 100, cy: 400, cw: 40, ch: 50 };

  test("bottom-row origin and odd-column half-step for rows = 5", () => {
    expect(cellCenter(0, 5, grid)).toEqual({ x: 100, y: 600 });
    expect(cellCenter(1, 5, grid)).toEqual({ x: 140, y: 575 });
    expect(cellCenter(2, 5, grid)).toEqual({ x: 180, y: 600 });
    expect(cellCenter(3, 5, grid)).toEqual({ x: 220, y: 575 });
    expect(cellCenter(4, 5, grid)).toEqual({ x: 260, y: 600 });
    expect(cellCenter(20, 5, grid)).toEqual({ x: 100, y: 400 }); // top row, col 0
    expect(cellCenter(21, 5, grid)).toEqual({ x: 140, y: 375 }); // top row, col 1
    expect(cellCenter(24, 5, grid)).toEqual({ x: 260, y: 400 }); // top row, col 4
  });

  test("bottom-row origin and odd-column half-step for rows = 10", () => {
    expect(cellCenter(0, 10, grid)).toEqual({ x: 100, y: 850 });
    expect(cellCenter(1, 10, grid)).toEqual({ x: 140, y: 825 });
    expect(cellCenter(2, 10, grid)).toEqual({ x: 180, y: 850 });
    expect(cellCenter(3, 10, grid)).toEqual({ x: 220, y: 825 });
    expect(cellCenter(4, 10, grid)).toEqual({ x: 260, y: 850 });
    expect(cellCenter(46, 10, grid)).toEqual({ x: 140, y: 375 }); // top row, col 1
    expect(cellCenter(49, 10, grid)).toEqual({ x: 260, y: 400 }); // top row, col 4
  });

  test("odd columns are always shifted up by ch / 2", () => {
    for (const rows of [5, 10]) {
      for (let idx = 0; idx < rows * COLS; idx++) {
        const { col, row } = colRow(idx);
        const { x, y } = cellCenter(idx, rows, grid);
        expect(x).toBe(grid.cx + col * grid.cw);
        expect(y).toBe(
          grid.cy +
            (rows - 1 - row) * grid.ch -
            (col % 2 === 1 ? grid.ch / 2 : 0),
        );
      }
    }
  });
});
