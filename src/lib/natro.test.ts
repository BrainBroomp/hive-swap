import { entriesToCells, hiveSizeForTotal, lookupBee, parseNatroBeeList } from './natro';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error('natro.test failed: ' + msg);
}

// 1. Real Natro Macro export format ("Export Hive Bee List (for Hive Builder)").
const natroJson =
  '{"type":"natro","basic":{"amount":2,"gifted":true},"vector":{"amount":"16","gifted":false},"honey":{"amount":4,"gifted":false},"precise":{"amount":8,"gifted":true}}';
const r1 = parseNatroBeeList(natroJson);
assert(r1.ok, 'natro json parses');
assert(r1.format === 'natro-json', 'natro format detected');
assert(r1.total === 30, 'total 30, got ' + r1.total);
assert(r1.giftedTotal === 10, 'gifted 10, got ' + r1.giftedTotal);
assert(r1.entries.find((e) => e.bee === 'Vector')?.count === 16, 'vector 16');
assert(r1.entries.find((e) => e.bee === 'Basic')?.gifted === true, 'basic gifted');

// 2. Plain JSON with a nested "bees" wrapper and zero amounts.
const r2 = parseNatroBeeList('{"bees":{"Bumble":3,"Tadpole":{"amount":2,"gifted":true},"Bear":0}}');
assert(r2.ok, 'plain json parses');
assert(r2.total === 5, 'total 5, got ' + r2.total);
assert(r2.entries.length === 2, 'zero entries skipped');

// 3. JSON array of instances.
const r3 = parseNatroBeeList('[{"bee":"Vector","gifted":true},{"bee":"Vector"},{"bee":"Honey"}]');
assert(r3.ok && r3.entries.find((e) => e.bee === 'Vector' && e.gifted)?.count === 1, 'array gifted');
assert(r3.entries.find((e) => e.bee === 'Vector' && !e.gifted)?.count === 1, 'array normal');
assert(r3.total === 3, 'array total');

// 4. Text lines: count-first, x-suffix, colon, bare name, gifted marker, comma separated.
const text = '16 Vector, Precise x8 gifted, Honey: 4, Bumble, 2× Tadpole ★, 3 Bear';
const r4 = parseNatroBeeList(text);
assert(r4.ok, 'text parses: ' + r4.error + ' ' + (r4.unknown ?? []).join('|'));
assert(r4.total === 34, 'text total ' + r4.total);
assert(r4.entries.find((e) => e.bee === 'Precise')?.gifted === true, 'text gifted');
assert(r4.entries.find((e) => e.bee === 'Bumble')?.count === 1, 'bare name count 1');
const r4b = parseNatroBeeList('16 Vector\nPrecise x8 gifted\nHoney: 4\nBumble\n2x Tadpole ★\n3 Bear');
assert(r4b.ok && r4b.total === 34, 'multi-line text parses');
const r4c = parseNatroBeeList('Vector x2 # comment\nHoney // note');
assert(r4c.ok && r4c.total === 3, 'comments ignored');

// 5. Russian names work too.
const r5 = parseNatroBeeList('16 Вектор\nТочная x8');
assert(r5.ok && r5.total === 24, 'russian names');

// 6. Errors.
assert(parseNatroBeeList('').error === 'empty', 'empty');
assert(parseNatroBeeList('{"type":"natro"}').error === 'noneFound', 'no bees');
assert(parseNatroBeeList('{"type":"natro","notabee":{"amount":1}}').error === 'unknown', 'unknown bee');
assert(parseNatroBeeList('{"type":"natro","vector":{"amount":"abc"}}').error === 'badAmount', 'bad amount');
assert(parseNatroBeeList('{broken').error === 'invalid', 'broken json');
assert(parseNatroBeeList('5 Notabee').error === 'unknown', 'unknown text');

// 7. Name lookup.
assert(lookupBee('Vector Bee') === 'Vector', 'lookup suffix');
assert(lookupBee('шмель') === 'Bumble', 'lookup ru');
assert(lookupBee('Головастик') === 'Tadpole', 'lookup ru 2');

// 8. Placement + size helpers.
assert(hiveSizeForTotal(1) === 25, 'size 25');
assert(hiveSizeForTotal(25) === 25, 'size 25 exact');
assert(hiveSizeForTotal(26) === 30, 'size 30');
assert(hiveSizeForTotal(50) === 50, 'size 50');
assert(hiveSizeForTotal(51) === null, 'too many');
const cells = entriesToCells(r1.entries, 50);
assert(cells[0]?.bee === 'Basic' && cells[0]?.gifted === true, 'slot 1 basic gifted');
assert(cells[2]?.bee === 'Vector' && !cells[2]?.gifted, 'slot 3 vector');
assert(cells[29]?.bee === 'Precise' && cells[29]?.gifted === true, 'slot 30 precise');
assert(cells[30] === null, 'slot 31 empty');
const small = entriesToCells([{ bee: 'Vector', count: 10, gifted: false }], 25);
assert(small.filter(Boolean).length === 10, 'truncated to size');

console.log('natro.test: all checks passed');
