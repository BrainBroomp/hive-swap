import { describe, expect, it } from 'bun:test';
import { MAX_ENTRIES, cellsToNatro, entriesToCells, hiveSizeForTotal, lookupBee, parseNatroBeeList } from './natro';
import { emptyCells } from './hive';

describe('parseNatroBeeList', () => {
  // 1. Real Natro Macro export format ("Export Hive Bee List (for Hive Builder)").
  it('parses Natro Macro JSON', () => {
    const natroJson =
      '{"type":"natro","basic":{"amount":2,"gifted":true},"vector":{"amount":"16","gifted":false},"honey":{"amount":4,"gifted":false},"precise":{"amount":8,"gifted":true}}';
    const r1 = parseNatroBeeList(natroJson);
    expect(r1.ok).toBe(true);
    expect(r1.format).toBe('natro-json');
    expect(r1.total).toBe(30);
    expect(r1.giftedTotal).toBe(10);
    expect(r1.entries.find((e) => e.bee === 'Vector')?.count).toBe(16);
    expect(r1.entries.find((e) => e.bee === 'Basic')?.gifted).toBe(true);
  });

  // 2. Plain JSON with a nested "bees" wrapper and zero amounts.
  it('parses plain JSON with a bees wrapper and skips zero amounts', () => {
    const r2 = parseNatroBeeList('{"bees":{"Bumble":3,"Tadpole":{"amount":2,"gifted":true},"Bear":0}}');
    expect(r2.ok).toBe(true);
    expect(r2.total).toBe(5);
    expect(r2.entries.length).toBe(2);
  });

  // 3. JSON array of instances.
  it('parses JSON arrays of bee instances', () => {
    const r3 = parseNatroBeeList('[{"bee":"Vector","gifted":true},{"bee":"Vector"},{"bee":"Honey"}]');
    expect(r3.ok).toBe(true);
    expect(r3.entries.find((e) => e.bee === 'Vector' && e.gifted)?.count).toBe(1);
    expect(r3.entries.find((e) => e.bee === 'Vector' && !e.gifted)?.count).toBe(1);
    expect(r3.total).toBe(3);
  });

  // 4. Text lines: count-first, x-suffix, colon, bare name, gifted marker, comma separated.
  it('parses text lines and comma-separated entries', () => {
    const text = '16 Vector, Precise x8 gifted, Honey: 4, Bumble, 2× Tadpole ★, 3 Bear';
    const r4 = parseNatroBeeList(text);
    expect(r4.ok).toBe(true);
    expect(r4.total).toBe(34);
    expect(r4.entries.find((e) => e.bee === 'Precise')?.gifted).toBe(true);
    expect(r4.entries.find((e) => e.bee === 'Bumble')?.count).toBe(1);
    const r4b = parseNatroBeeList('16 Vector\nPrecise x8 gifted\nHoney: 4\nBumble\n2x Tadpole ★\n3 Bear');
    expect(r4b.ok).toBe(true);
    expect(r4b.total).toBe(34);
    const r4c = parseNatroBeeList('Vector x2 # comment\nHoney // note');
    expect(r4c.ok).toBe(true);
    expect(r4c.total).toBe(3);
  });

  // 5. Russian names work too.
  it('parses Russian bee names', () => {
    const r5 = parseNatroBeeList('16 Вектор\nТочная x8');
    expect(r5.ok).toBe(true);
    expect(r5.total).toBe(24);
  });

  // 6. Errors.
  it('reports empty, unknown, badAmount, invalid and noneFound', () => {
    expect(parseNatroBeeList('').error).toBe('empty');
    expect(parseNatroBeeList('{"type":"natro"}').error).toBe('noneFound');
    expect(parseNatroBeeList('{"type":"natro","notabee":{"amount":1}}').error).toBe('unknown');
    expect(parseNatroBeeList('{"type":"natro","vector":{"amount":"abc"}}').error).toBe('badAmount');
    expect(parseNatroBeeList('{broken').error).toBe('invalid');
    expect(parseNatroBeeList('5 Notabee').error).toBe('unknown');
  });

  // 7. Name lookup.
  it('looks up English and Russian names', () => {
    expect(lookupBee('Vector Bee')).toBe('Vector');
    expect(lookupBee('шмель')).toBe('Bumble');
    expect(lookupBee('Головастик')).toBe('Tadpole');
  });

  // 8. Placement + size helpers.
  it('computes hive sizes and places entries', () => {
    expect(hiveSizeForTotal(1)).toBe(25);
    expect(hiveSizeForTotal(25)).toBe(25);
    expect(hiveSizeForTotal(26)).toBe(30);
    expect(hiveSizeForTotal(50)).toBe(50);
    expect(hiveSizeForTotal(51)).toBe(null);
    const natroJson =
      '{"type":"natro","basic":{"amount":2,"gifted":true},"vector":{"amount":"16","gifted":false},"honey":{"amount":4,"gifted":false},"precise":{"amount":8,"gifted":true}}';
    const r1 = parseNatroBeeList(natroJson);
    const cells = entriesToCells(r1.entries, 50);
    expect(cells[0]?.bee).toBe('Basic');
    expect(cells[0]?.gifted).toBe(true);
    expect(cells[2]?.bee).toBe('Vector');
    expect(cells[2]?.gifted).toBe(false);
    expect(cells[29]?.bee).toBe('Precise');
    expect(cells[29]?.gifted).toBe(true);
    expect(cells[30]).toBe(null);
    const small = entriesToCells([{ bee: 'Vector', count: 10, gifted: false }], 25);
    expect(small.filter(Boolean).length).toBe(10);
  });

  // 9. Export to Natro format (same shape as Natro Macro's own "Export Hive Bee List").
  it('exports to Natro format and round-trips', () => {
    const ex = emptyCells();
    ex[0] = { bee: 'Basic', gifted: true, mutation: 'Attack' };
    ex[1] = { bee: 'Basic', gifted: true, mutation: null };
    ex[2] = { bee: 'Vector', gifted: false, mutation: null };
    ex[3] = { bee: 'Vector', gifted: false, mutation: null };
    ex[4] = { bee: 'Vector', gifted: false, mutation: null };
    ex[5] = { bee: 'Honey', gifted: false, mutation: null };
    ex[6] = { bee: 'Honey', gifted: true, mutation: null };
    const out = cellsToNatro(ex, 50);
    expect(out.json).toBe(
      '{"type":"natro","basic":{"amount":2,"gifted":true},"honey":{"amount":2,"gifted":false},"vector":{"amount":3,"gifted":false}}',
    );
    expect(out.total).toBe(7);
    expect(out.gifted).toBe(3);
    expect(out.kinds).toBe(3);
    expect(out.entries.length).toBe(3);
    expect(out.entries[0].bee).toBe('Basic');
    expect(out.entries[0].gifted).toBe(true);
    expect(out.mixed.length).toBe(1);
    expect(out.mixed[0].bee).toBe('Honey');
    expect(out.mixed[0].gifted).toBe(1);
    expect(out.mixed[0].total).toBe(2);
    // Round-trip: our own parser reads the export back (gifted is per species, mixed Honey counts as normal).
    const back = parseNatroBeeList(out.json);
    expect(back.ok).toBe(true);
    expect(back.format).toBe('natro-json');
    expect(back.total).toBe(7);
    expect(back.giftedTotal).toBe(2);
    expect(back.entries.find((e) => e.bee === 'Vector')?.count).toBe(3);

    // Species order follows Natro Macro's fixed bee list (basic … vector, bear … windy).
    const ex2 = emptyCells();
    ex2[0] = { bee: 'Windy', gifted: false, mutation: null };
    ex2[1] = { bee: 'Bear', gifted: true, mutation: null };
    ex2[2] = { bee: 'Basic', gifted: false, mutation: null };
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
    expect(parseNatroBeeList(none.json).error).toBe('noneFound');
  });

  it('recognises Russian gifted phrases (Cyrillic-aware, mixed case)', () => {
    const a = parseNatroBeeList('16 Вектор подарочная');
    expect(a.ok).toBe(true);
    expect(a.total).toBe(16);
    expect(a.giftedTotal).toBe(16);
    expect(a.entries[0]?.bee).toBe('Vector');
    expect(a.entries[0]?.gifted).toBe(true);

    const b = parseNatroBeeList('Вектор одарённая');
    expect(b.ok).toBe(true);
    expect(b.total).toBe(1);
    expect(b.giftedTotal).toBe(1);

    const c = parseNatroBeeList('16 Вектор ПОДАРОЧНАЯ\nТочная Одаренная x2');
    expect(c.ok).toBe(true);
    expect(c.total).toBe(18);
    expect(c.giftedTotal).toBe(18);
  });

  it('extracts JSON surrounded by prose without mangling it', () => {
    const a = parseNatroBeeList('Here is my hive: {"type":"natro","vector":{"amount":16,"gifted":false}} done');
    expect(a.ok).toBe(true);
    expect(a.format).toBe('natro-json');
    expect(a.total).toBe(16);

    const b = parseNatroBeeList('Мой хайв: {"type":"natro","basic":{"amount":2}} // комментарий');
    expect(b.ok).toBe(true);
    expect(b.total).toBe(2);

    const c = parseNatroBeeList('prefix [{"bee":"Vector","gifted":true},{"bee":"Honey"}] suffix');
    expect(c.ok).toBe(true);
    expect(c.total).toBe(2);
    expect(c.giftedTotal).toBe(1);
  });

  it('accepts trailing commas in JSON', () => {
    const r = parseNatroBeeList('{"type":"natro","vector":{"amount":2,},"basic":{"amount":1,},}');
    expect(r.ok).toBe(true);
    expect(r.total).toBe(3);
  });

  it('rejects negative, float, exponential, huge and oversized amounts', () => {
    for (const amount of [-5, 2.5, 1e20, '999999999999999999999999999999', 51, '-3', '2.5', '1e20']) {
      const r = parseNatroBeeList(JSON.stringify({ vector: { amount } }));
      expect(r.error).toBe('badAmount');
      expect(r.total).toBe(0);
    }
    expect(parseNatroBeeList('{"vector":{"amount":50}}').ok).toBe(true);
    expect(parseNatroBeeList('{"vector":{"amount":50}}').total).toBe(50);
  });

  it('handles __proto__ and constructor keys without pollution or throwing', () => {
    const r = parseNatroBeeList('{"__proto__":{"amount":2},"constructor":{"amount":3},"vector":{"amount":1}}');
    expect(r.ok).toBe(false);
    expect(r.error).toBe('unknown');
    expect(r.entries.find((e) => e.bee === 'Vector')?.count).toBe(1);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
    expect(() => entriesToCells([{ bee: '__proto__', count: 2, gifted: false }], 25)).not.toThrow();
  });

  it('does not silently skip META_KEYS-named bee-shaped objects', () => {
    const r = parseNatroBeeList('{"type":"natro","size":{"amount":2,"gifted":true},"vector":{"amount":1}}');
    expect(r.error).toBe('unknown');
    expect(r.unknown).toContain('size');
    expect(r.entries.find((e) => e.bee === 'Vector')?.count).toBe(1);
    // Numeric metadata is still ignored.
    const meta = parseNatroBeeList('{"type":"natro","version":1,"size":50,"vector":{"amount":2}}');
    expect(meta.ok).toBe(true);
    expect(meta.total).toBe(2);
  });

  it('merges duplicate keys differing only by case', () => {
    const r = parseNatroBeeList('{"Vector":2,"vector":3,"VECTOR":{"amount":4,"gifted":true}}');
    expect(r.ok).toBe(true);
    expect(r.total).toBe(9);
    expect(r.giftedTotal).toBe(4);
    expect(r.entries.find((e) => e.bee === 'Vector' && !e.gifted)?.count).toBe(5);
  });

  it('handles CRLF text', () => {
    const r = parseNatroBeeList('16 Vector\r\nPrecise x8 gifted\r\nHoney: 4');
    expect(r.ok).toBe(true);
    expect(r.total).toBe(28);
    expect(r.giftedTotal).toBe(8);
  });

  it('handles empty and garbage inputs', () => {
    expect(parseNatroBeeList('   \r\n ').error).toBe('empty');
    expect(parseNatroBeeList('???!!!').error).toBe('unknown');
    expect(parseNatroBeeList('{broken').error).toBe('invalid');
    expect(parseNatroBeeList('[broken').error).toBe('invalid');
    expect(parseNatroBeeList('null').error).toBe('unknown');
    expect(parseNatroBeeList('123').error).toBe('unknown');
  });

  it('guards against oversized inputs and caps diagnostics', () => {
    const manyKeys = Array.from({ length: MAX_ENTRIES + 1 }, (_, i) => `"k${i}":1`).join(',');
    expect(parseNatroBeeList(`{${manyKeys}}`).error).toBe('invalid');
    const manyLines = Array.from({ length: MAX_ENTRIES + 1 }, () => 'Vector').join('\n');
    expect(parseNatroBeeList(manyLines).error).toBe('invalid');
    const manyUnknown = Array.from({ length: 300 }, (_, i) => `"u${i}":1`).join(',') + ',"vector":1';
    const r = parseNatroBeeList(`{${manyUnknown}}`);
    expect(r.error).toBe('unknown');
    expect(r.unknown?.length).toBe(6);
  });
});
