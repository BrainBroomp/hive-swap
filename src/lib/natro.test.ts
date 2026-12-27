import { describe, expect, it } from "bun:test";
import {
  MAX_ENTRIES,
  cellsToNatro,
  entriesToCells,
  hiveSizeForTotal,
  lookupBee,
  parseNatroBeeList,
} from "./natro";
import { emptyCells } from "./hive";
import { assertWithinTiming } from "./test-utils";

describe("parseNatroBeeList", () => {
  // 1. Real Natro Macro export format ("Export Hive Bee List (for Hive Builder)").
  it("parses Natro Macro JSON", () => {
    const natroJson =
      '{"type":"natro","basic":{"amount":2,"gifted":true},"vector":{"amount":"16","gifted":false},"honey":{"amount":4,"gifted":false},"precise":{"amount":8,"gifted":true}}';
    const r1 = parseNatroBeeList(natroJson);
    expect(r1.ok).toBe(true);
    expect(r1.format).toBe("natro-json");
    expect(r1.total).toBe(30);
    expect(r1.giftedTotal).toBe(10);
    expect(r1.entries.find((e) => e.bee === "Vector")?.count).toBe(16);
    expect(r1.entries.find((e) => e.bee === "Basic")?.gifted).toBe(true);
  });

  // 2. Plain JSON with a nested "bees" wrapper and zero amounts.
  it("parses plain JSON with a bees wrapper and skips zero amounts", () => {
    const r2 = parseNatroBeeList(
      '{"bees":{"Bumble":3,"Tadpole":{"amount":2,"gifted":true},"Bear":0}}',
    );
    expect(r2.ok).toBe(true);
    expect(r2.total).toBe(5);
    expect(r2.entries.length).toBe(2);
  });

  // 3. JSON array of instances.
  it("parses JSON arrays of bee instances", () => {
    const r3 = parseNatroBeeList(
      '[{"bee":"Vector","gifted":true},{"bee":"Vector"},{"bee":"Honey"}]',
    );
    expect(r3.ok).toBe(true);
    expect(r3.entries.find((e) => e.bee === "Vector" && e.gifted)?.count).toBe(
      1,
    );
    expect(r3.entries.find((e) => e.bee === "Vector" && !e.gifted)?.count).toBe(
      1,
    );
    expect(r3.total).toBe(3);
  });

  // 4. Text lines: count-first, x-suffix, colon, bare name, gifted marker, comma separated.
  it("parses text lines and comma-separated entries", () => {
    const text =
      "16 Vector, Precise x8 gifted, Honey: 4, Bumble, 2× Tadpole ★, 3 Bear";
    const r4 = parseNatroBeeList(text);
    expect(r4.ok).toBe(true);
    expect(r4.total).toBe(34);
    expect(r4.entries.find((e) => e.bee === "Precise")?.gifted).toBe(true);
    expect(r4.entries.find((e) => e.bee === "Bumble")?.count).toBe(1);
    const r4b = parseNatroBeeList(
      "16 Vector\nPrecise x8 gifted\nHoney: 4\nBumble\n2x Tadpole ★\n3 Bear",
    );
    expect(r4b.ok).toBe(true);
    expect(r4b.total).toBe(34);
    const r4c = parseNatroBeeList("Vector x2 # comment\nHoney // note");
    expect(r4c.ok).toBe(true);
    expect(r4c.total).toBe(3);
  });

  // 5. Russian names work too.
  it("parses Russian bee names", () => {
    const r5 = parseNatroBeeList("16 Вектор\nТочная x8");
    expect(r5.ok).toBe(true);
    expect(r5.total).toBe(24);
  });

  // 6. Errors.
  it("reports empty, unknown, badAmount, invalid and noneFound", () => {
    expect(parseNatroBeeList("").error).toBe("empty");
    expect(parseNatroBeeList('{"type":"natro"}').error).toBe("noneFound");
    expect(
      parseNatroBeeList('{"type":"natro","notabee":{"amount":1}}').error,
    ).toBe("unknown");
    expect(
      parseNatroBeeList('{"type":"natro","vector":{"amount":"abc"}}').error,
    ).toBe("badAmount");
    expect(parseNatroBeeList("{broken").error).toBe("invalid");
    expect(parseNatroBeeList("5 Notabee").error).toBe("unknown");
  });

  // 7. Name lookup.
  it("looks up English and Russian names", () => {
    expect(lookupBee("Vector Bee")).toBe("Vector");
    expect(lookupBee("шмель")).toBe("Bumble");
    expect(lookupBee("Головастик")).toBe("Tadpole");
  });

  // 8. Placement + size helpers.
  it("computes hive sizes and places entries", () => {
    expect(hiveSizeForTotal(1)).toBe(25);
    expect(hiveSizeForTotal(25)).toBe(25);
    expect(hiveSizeForTotal(26)).toBe(30);
    expect(hiveSizeForTotal(50)).toBe(50);
    expect(hiveSizeForTotal(51)).toBe(null);
    const natroJson =
      '{"type":"natro","basic":{"amount":2,"gifted":true},"vector":{"amount":"16","gifted":false},"honey":{"amount":4,"gifted":false},"precise":{"amount":8,"gifted":true}}';
    const r1 = parseNatroBeeList(natroJson);
    const cells = entriesToCells(r1.entries, 50);
    expect(cells[0]?.bee).toBe("Basic");
    expect(cells[0]?.gifted).toBe(true);
    expect(cells[2]?.bee).toBe("Vector");
    expect(cells[2]?.gifted).toBe(false);
    expect(cells[29]?.bee).toBe("Precise");
    expect(cells[29]?.gifted).toBe(true);
    expect(cells[30]).toBe(null);
    const small = entriesToCells(
      [{ bee: "Vector", count: 10, gifted: false }],
      25,
    );
    expect(small.filter(Boolean).length).toBe(10);
  });

  // 9. Export to Natro format (same shape as Natro Macro's own "Export Hive Bee List").
  it("exports to Natro format and round-trips", () => {
    const ex = emptyCells();
    ex[0] = { bee: "Basic", gifted: true, mutation: "Attack" };
    ex[1] = { bee: "Basic", gifted: true, mutation: null };
    ex[2] = { bee: "Vector", gifted: false, mutation: null };
    ex[3] = { bee: "Vector", gifted: false, mutation: null };
    ex[4] = { bee: "Vector", gifted: false, mutation: null };
    ex[5] = { bee: "Honey", gifted: false, mutation: null };
    ex[6] = { bee: "Honey", gifted: true, mutation: null };
    const out = cellsToNatro(ex, 50);
    expect(out.json).toBe(
      '{"type":"natro","basic":{"amount":2,"gifted":true},"honey":{"amount":2,"gifted":false},"vector":{"amount":3,"gifted":false}}',
    );
    expect(out.total).toBe(7);
    expect(out.gifted).toBe(3);
    expect(out.kinds).toBe(3);
    expect(out.entries.length).toBe(3);
    expect(out.entries[0].bee).toBe("Basic");
    expect(out.entries[0].gifted).toBe(true);
    expect(out.mixed.length).toBe(1);
    expect(out.mixed[0].bee).toBe("Honey");
    expect(out.mixed[0].gifted).toBe(1);
    expect(out.mixed[0].total).toBe(2);
    // Round-trip: our own parser reads the export back (gifted is per species, mixed Honey counts as normal).
    const back = parseNatroBeeList(out.json);
    expect(back.ok).toBe(true);
    expect(back.format).toBe("natro-json");
    expect(back.total).toBe(7);
    expect(back.giftedTotal).toBe(2);
    expect(back.entries.find((e) => e.bee === "Vector")?.count).toBe(3);

    // Species order follows Natro Macro's fixed bee list (basic … vector, bear … windy).
    const ex2 = emptyCells();
    ex2[0] = { bee: "Windy", gifted: false, mutation: null };
    ex2[1] = { bee: "Bear", gifted: true, mutation: null };
    ex2[2] = { bee: "Basic", gifted: false, mutation: null };
    expect(cellsToNatro(ex2, 50).json).toBe(
      '{"type":"natro","basic":{"amount":1,"gifted":false},"bear":{"amount":1,"gifted":true},"windy":{"amount":1,"gifted":false}}',
    );

    // Only slots inside the chosen hive size are exported.
    const limited = cellsToNatro(ex, 4);
    expect(limited.json).toBe(
      '{"type":"natro","basic":{"amount":2,"gifted":true},"vector":{"amount":2,"gifted":false}}',
    );
    expect(limited.total).toBe(4);
    expect(limited.mixed.length).toBe(0);

    // Empty hive: valid header only, nothing to import.
    const none = cellsToNatro(emptyCells(), 50);
    expect(none.json).toBe('{"type":"natro"}');
    expect(none.total).toBe(0);
    expect(none.entries.length).toBe(0);
    expect(none.kinds).toBe(0);
    expect(parseNatroBeeList(none.json).error).toBe("noneFound");
  });

  it("recognises Russian gifted phrases (Cyrillic-aware, mixed case)", () => {
    const a = parseNatroBeeList("16 Вектор подарочная");
    expect(a.ok).toBe(true);
    expect(a.total).toBe(16);
    expect(a.giftedTotal).toBe(16);
    expect(a.entries[0]?.bee).toBe("Vector");
    expect(a.entries[0]?.gifted).toBe(true);

    const b = parseNatroBeeList("Вектор одарённая");
    expect(b.ok).toBe(true);
    expect(b.total).toBe(1);
    expect(b.giftedTotal).toBe(1);

    const c = parseNatroBeeList("16 Вектор ПОДАРОЧНАЯ\nТочная Одаренная x2");
    expect(c.ok).toBe(true);
    expect(c.total).toBe(18);
    expect(c.giftedTotal).toBe(18);
  });

  it("extracts JSON surrounded by prose without mangling it", () => {
    const a = parseNatroBeeList(
      'Here is my hive: {"type":"natro","vector":{"amount":16,"gifted":false}} done',
    );
    expect(a.ok).toBe(true);
    expect(a.format).toBe("natro-json");
    expect(a.total).toBe(16);

    const b = parseNatroBeeList(
      'Мой хайв: {"type":"natro","basic":{"amount":2}} // комментарий',
    );
    expect(b.ok).toBe(true);
    expect(b.total).toBe(2);

    const c = parseNatroBeeList(
      'prefix [{"bee":"Vector","gifted":true},{"bee":"Honey"}] suffix',
    );
    expect(c.ok).toBe(true);
    expect(c.total).toBe(2);
    expect(c.giftedTotal).toBe(1);
  });

  it("accepts trailing commas in JSON", () => {
    const r = parseNatroBeeList(
      '{"type":"natro","vector":{"amount":2,},"basic":{"amount":1,},}',
    );
    expect(r.ok).toBe(true);
    expect(r.total).toBe(3);
  });

  it("rejects negative, float, exponential, huge and oversized amounts", () => {
    for (const amount of [
      -5,
      2.5,
      1e20,
      "999999999999999999999999999999",
      51,
      "-3",
      "2.5",
      "1e20",
    ]) {
      const r = parseNatroBeeList(JSON.stringify({ vector: { amount } }));
      expect(r.error).toBe("badAmount");
      expect(r.total).toBe(0);
    }
    expect(parseNatroBeeList('{"vector":{"amount":50}}').ok).toBe(true);
    expect(parseNatroBeeList('{"vector":{"amount":50}}').total).toBe(50);
  });

  it("handles __proto__ and constructor keys without pollution or throwing", () => {
    const r = parseNatroBeeList(
      '{"__proto__":{"amount":2},"constructor":{"amount":3},"vector":{"amount":1}}',
    );
    expect(r.ok).toBe(false);
    expect(r.error).toBe("unknown");
    expect(r.entries.find((e) => e.bee === "Vector")?.count).toBe(1);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(
      (Object.prototype as Record<string, unknown>).polluted,
    ).toBeUndefined();
    expect(() =>
      entriesToCells([{ bee: "__proto__", count: 2, gifted: false }], 25),
    ).not.toThrow();
  });

  it("does not silently skip META_KEYS-named bee-shaped objects", () => {
    const r = parseNatroBeeList(
      '{"type":"natro","size":{"amount":2,"gifted":true},"vector":{"amount":1}}',
    );
    expect(r.error).toBe("unknown");
    expect(r.unknown).toContain("size");
    expect(r.entries.find((e) => e.bee === "Vector")?.count).toBe(1);
    // Numeric metadata is still ignored.
    const meta = parseNatroBeeList(
      '{"type":"natro","version":1,"size":50,"vector":{"amount":2}}',
    );
    expect(meta.ok).toBe(true);
    expect(meta.total).toBe(2);
  });

  it("merges duplicate keys differing only by case", () => {
    const r = parseNatroBeeList(
      '{"Vector":2,"vector":3,"VECTOR":{"amount":4,"gifted":true}}',
    );
    expect(r.ok).toBe(true);
    expect(r.total).toBe(9);
    expect(r.giftedTotal).toBe(4);
    expect(r.entries.find((e) => e.bee === "Vector" && !e.gifted)?.count).toBe(
      5,
    );
  });

  it("handles CRLF text", () => {
    const r = parseNatroBeeList("16 Vector\r\nPrecise x8 gifted\r\nHoney: 4");
    expect(r.ok).toBe(true);
    expect(r.total).toBe(28);
    expect(r.giftedTotal).toBe(8);
  });

  it("handles empty and garbage inputs", () => {
    expect(parseNatroBeeList("   \r\n ").error).toBe("empty");
    expect(parseNatroBeeList("???!!!").error).toBe("unknown");
    expect(parseNatroBeeList("{broken").error).toBe("invalid");
    expect(parseNatroBeeList("[broken").error).toBe("invalid");
    expect(parseNatroBeeList("null").error).toBe("unknown");
    expect(parseNatroBeeList("123").error).toBe("unknown");
  });

  it("guards against oversized inputs and caps diagnostics", () => {
    const manyKeys = Array.from(
      { length: MAX_ENTRIES + 1 },
      (_, i) => `"k${i}":1`,
    ).join(",");
    expect(parseNatroBeeList(`{${manyKeys}}`).error).toBe("invalid");
    const manyLines = Array.from(
      { length: MAX_ENTRIES + 1 },
      () => "Vector",
    ).join("\n");
    expect(parseNatroBeeList(manyLines).error).toBe("invalid");
    const manyUnknown =
      Array.from({ length: 300 }, (_, i) => `"u${i}":1`).join(",") +
      ',"vector":1';
    const r = parseNatroBeeList(`{${manyUnknown}}`);
    expect(r.error).toBe("unknown");
    expect(r.unknown?.slice(0, 6).length).toBe(6);
    expect(r.unknownTotal).toBe(300);
    expect(r.unknown?.[6]).toBe("+294 more");
  });
});

describe("qa09 / qa16 probe regressions", () => {
  // QR-51 P0-1: text path must use the same toCount caps as JSON.
  it("QR-51: enforces amount caps on all text count paths", () => {
    for (const s of [
      "51 Vector",
      "9999999999999999999999999 Vector",
      "Vector x51",
      "Vector: 51",
      "51 Вектор",
    ]) {
      const r = parseNatroBeeList(s);
      expect(r.error, s).toBe("badAmount");
      expect(r.total, s).toBe(0);
    }
    const partial = parseNatroBeeList("16 Vector\n51 Precise");
    expect(partial.error).toBe("badAmount");
    expect(partial.total).toBe(16);
    expect(parseNatroBeeList("0 Vector").error).toBe("noneFound");
    const zeroAndValid = parseNatroBeeList("0 Vector\n16 Honey");
    expect(zeroAndValid.ok).toBe(true);
    expect(zeroAndValid.total).toBe(16);
  });

  // QR-51 P0-2: nested arrays, junk items, amountGifted.
  it("QR-51: caps nested arrays and validates every item", () => {
    const huge =
      '{"vector":[' +
      Array.from({ length: 6000 }, () => '{"gifted":true}').join(",") +
      "]}";
    const t0 = Date.now();
    const r = parseNatroBeeList(huge);
    expect(r.error).toBe("badAmount");
    expect(r.total).toBe(0);
    expect(r.badAmountTotal).toBe(1); // bounded nested-array rejection
    assertWithinTiming("natro/6000-nested-array", Date.now() - t0);

    const junk = parseNatroBeeList('{"vector":[1,2,3]}');
    expect(junk.error).toBe("unknown");
    expect(junk.total).toBe(0);
    expect(junk.unknown).toEqual(["1", "2", "3"]);

    const mixed = parseNatroBeeList(
      '{"vector":[null,{"bee":"Vector","gifted":true},[1],"подарочная"]}',
    );
    expect(mixed.error).toBe("unknown");
    expect(mixed.total).toBe(2);
    expect(mixed.giftedTotal).toBe(2);

    const boundary = parseNatroBeeList(
      '{"vector":[' +
        Array.from({ length: 50 }, () => '{"gifted":true}').join(",") +
        "]}",
    );
    expect(boundary.ok).toBe(true);
    expect(boundary.total).toBe(50);
    expect(boundary.giftedTotal).toBe(50);
  });

  it("QR-51: validates amountGifted and clamps g <= c", () => {
    const clamped = parseNatroBeeList(
      '{"vector":{"amount":2,"amountGifted":9}}',
    );
    expect(clamped.ok).toBe(true);
    expect(clamped.total).toBe(2);
    expect(clamped.giftedTotal).toBe(2);

    const split = parseNatroBeeList('{"vector":{"amount":4,"amountGifted":2}}');
    expect(split.ok).toBe(true);
    expect(split.total).toBe(4);
    expect(split.giftedTotal).toBe(2);

    for (const bad of ['"abc"', "-1", "51", "2.5"]) {
      const r = parseNatroBeeList(
        '{"vector":{"amount":4,"amountGifted":' + bad + "}}",
      );
      expect(r.error, bad).toBe("badAmount");
      expect(r.total, bad).toBe(0);
    }
  });

  // QR-52 P1-1: JSON block selection and unbalanced delimiters.
  it("QR-52: prefers Natro/bee-key blocks and reports unbalanced JSON as invalid", () => {
    expect(
      parseNatroBeeList('{"type":"natro","vector":{"amount":16},"basic":')
        .error,
    ).toBe("invalid");
    expect(parseNatroBeeList('{"vector":2} and {broken').error).toBe("invalid");

    const multi = parseNatroBeeList(
      '{"a":1} and {"type":"natro","vector":{"amount":16}}',
    );
    expect(multi.ok).toBe(true);
    expect(multi.format).toBe("natro-json");
    expect(multi.total).toBe(16);

    const prose = parseNatroBeeList(
      'Note {foo} here: {"type":"natro","vector":{"amount":16}} done',
    );
    expect(prose.ok).toBe(true);
    expect(prose.total).toBe(16);

    const beeKey = parseNatroBeeList('{"a":1} and {"vector":{"amount":7}}');
    expect(beeKey.ok).toBe(true);
    expect(beeKey.total).toBe(7);
  });

  // QR-52 P1-2: narrow META_KEYS bee-shaped exception.
  it("QR-52: ignores boolean/config metadata with a gifted field", () => {
    const settings = parseNatroBeeList(
      '{"type":"natro","settings":{"gifted":true},"vector":{"amount":2}}',
    );
    expect(settings.ok).toBe(true);
    expect(settings.total).toBe(2);
    const mutations = parseNatroBeeList(
      '{"type":"natro","mutations":{"gifted":["Attack"]},"vector":{"amount":2}}',
    );
    expect(mutations.ok).toBe(true);
    expect(mutations.total).toBe(2);
    const amountMeta = parseNatroBeeList(
      '{"type":"natro","size":{"amount":2,"gifted":true},"vector":{"amount":1}}',
    );
    expect(amountMeta.error).toBe("unknown");
    expect(amountMeta.unknown).toContain("size");
  });

  // QR-52 P1-3: RU gifted flags shared between text and JSON.
  it("QR-52: shares RU gifted-marker logic between text and JSON", () => {
    const flag = parseNatroBeeList(
      '{"vector":{"amount":16,"gifted":"подарочная"}}',
    );
    expect(flag.ok).toBe(true);
    expect(flag.giftedTotal).toBe(16);

    const arr = parseNatroBeeList('{"vector":["подарочная","подарочная"]}');
    expect(arr.ok).toBe(true);
    expect(arr.total).toBe(2);
    expect(arr.giftedTotal).toBe(2);

    const ruKey = parseNatroBeeList('{"vector":{"amount":2,"одаренная":true}}');
    expect(ruKey.ok).toBe(true);
    expect(ruKey.total).toBe(2);
    expect(ruKey.giftedTotal).toBe(2);

    const gift = parseNatroBeeList("16 Vector gift");
    expect(gift.ok).toBe(true);
    expect(gift.total).toBe(16);
    expect(gift.giftedTotal).toBe(16);

    const giftBee = parseNatroBeeList("16 Vector giftedbee");
    expect(giftBee.ok).toBe(true);
    expect(giftBee.total).toBe(16);
    expect(giftBee.giftedTotal).toBe(16);

    const noSpecies = parseNatroBeeList('["подарочная","подарочная"]');
    expect(noSpecies.error).toBe("unknown");
  });

  // QR-53 (parser part): diagnostics truncation reports total dropped count.
  it("QR-53: reports total dropped diagnostics beyond the 6 shown", () => {
    const manyUnknown =
      Array.from({ length: 500 }, (_, i) => '"u' + i + '":1').join(",") +
      ',"vector":1';
    const u = parseNatroBeeList("{" + manyUnknown + "}");
    expect(u.error).toBe("unknown");
    expect(u.unknown?.slice(0, 6)).toEqual([
      "u0",
      "u1",
      "u2",
      "u3",
      "u4",
      "u5",
    ]);
    expect(u.unknownTotal).toBe(500);
    expect(u.unknown?.[6]).toBe("+494 more");

    const manyBad =
      Array.from(
        { length: 300 },
        (_, i) => '"Vector' + " ".repeat(i + 1) + '":51',
      ).join(",") + ',"honey":1';
    const b = parseNatroBeeList("{" + manyBad + "}");
    expect(b.error).toBe("badAmount");
    expect(b.badAmountTotal).toBe(300);
    expect(b.unknown?.[6]).toBe("+294 more");

    const comma = parseNatroBeeList("16 Vector, ???");
    expect(comma.error).toBe("unknown");
    expect(comma.total).toBe(16);
    expect(comma.unknown).toEqual(["???"]);

    const comma2 = parseNatroBeeList("16 Vector, 8 Precise, ???");
    expect(comma2.error).toBe("unknown");
    expect(comma2.total).toBe(24);
    expect(comma2.unknown).toEqual(["???"]);

    const comment = parseNatroBeeList("16 Vector // note [foo]");
    expect(comment.ok).toBe(true);
    expect(comment.total).toBe(16);
  });

  // QR-54 (parser part): bounded scan for pathological unbalanced paste.
  it("QR-54: bounds jsonCandidateBlocks scan work on unbalanced input", () => {
    const t0 = Date.now();
    const r = parseNatroBeeList("{".repeat(100_000));
    expect(r.error).toBe("invalid");
    expect(r.total).toBe(0);
    assertWithinTiming("natro/100k-unbalanced", Date.now() - t0);
  });
});

describe("natro edge branches", () => {
  it("validates nested array instances and top-level array items", () => {
    const normal = parseNatroBeeList(
      '{"vector":[{"bee":"Vector"},"Vector","Honey",{"amount":51}]}',
    );
    expect(normal.error).toBe("unknown");
    expect(normal.unknown).toContain("Honey");
    expect(normal.badAmountTotal).toBe(1); // {"amount":51} rejected

    const clean = parseNatroBeeList('{"vector":[{"bee":"Vector"},"Vector"]}');
    expect(clean.ok).toBe(true);
    expect(clean.total).toBe(2);
    expect(clean.giftedTotal).toBe(0);

    const badValue = parseNatroBeeList('{"vector":true}');
    expect(badValue.error).toBe("badAmount");

    const top = parseNatroBeeList('[{"bee":"nope"},1,"Vector gifted"]');
    expect(top.error).toBe("unknown");
    expect(top.unknown).toContain("nope");
    expect(top.unknown).toContain("1");
    expect(top.total).toBe(1);
    expect(top.giftedTotal).toBe(1);

    const hugeTop =
      "[" +
      Array.from({ length: MAX_ENTRIES + 1 }, () => '"Vector"').join(",") +
      "]";
    expect(parseNatroBeeList(hugeTop).error).toBe("invalid");
  });

  it("reports unknown trailing-count names and rejects broken lenient JSON", () => {
    expect(parseNatroBeeList("Notabee x16").error).toBe("unknown");
    expect(parseNatroBeeList('{"vector":,}').error).toBe("invalid");
    expect(parseNatroBeeList('Note 123 here: {"vector":2} done').total).toBe(2);
  });
});
