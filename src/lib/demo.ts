import { BUILT_COMBOS, findActiveCombos } from './combos';
import type { Cell } from './hive';
import { cloneCells, emptyCells } from './hive';

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function shuffled<T>(arr: T[], rng: () => number): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

// Multiset tailored for several plain 3–4 bee combos:
// Battle Momentum, Detonation Team, Puddle Buddies, Money Mark, Triangle Trap,
// Peekaboo, Pyronado, Synthesizers, Snowball Fighters, plus spares.
const DEMO_BEES: string[] = [
  // combo bees
  'Hasty', 'Ninja', 'Ninja', 'Lion', 'Bumble', 'Bumble', 'Frosty',
  'Commander', 'Demo', 'Bomber', 'Bubble', 'Tadpole', 'Cool', 'Cool',
  'Honey', 'Honey', 'Stubborn', 'Vector', 'Vector', 'Vector', 'Vicious',
  'Shocked', 'Baby', 'Looker', 'Demon', 'Windy', 'Fire', 'Spicy',
  'Digital', 'Music', 'Music',
  // spares / duplicates
  ...Array(4).fill('Precise'),
  ...Array(3).fill('Vector'),
  ...Array(2).fill('Tadpole'),
  'Music', 'Honey', 'Cool',
  'Riley', 'Riley', 'Cobalt', 'Crimson',
  ...Array(3).fill('Basic'),
];

export interface DemoHives {
  current: Cell[];
  target: Cell[];
  combos: { name: string; code: string }[];
}

/**
 * Builds a deterministic demo: a 50-slot "current" hive and a "target" hive
 * with the same bees rearranged to activate several 3-bee Hive Combos. The
 * swap plan between them is non-trivial, so the solver output can be explored
 * right away.
 */
export function buildDemo(): DemoHives {
  const rng = makeRng(20261225);
  const base: Cell[] = DEMO_BEES.slice(0, 50).map((bee) => ({ bee, gifted: false, mutation: null }));
  const cur = emptyCells();
  const tgt = emptyCells();
  const curOrder = shuffled(base, rng);
  const tgtOrder = curOrder.slice();
  for (let i = 0; i < 50; i++) {
    cur[i] = curOrder[i];
    tgt[i] = tgtOrder[i];
  }

  // Pool of plain combos whose bees are all available in the demo multiset.
  const counts = new Map<string, number>();
  for (const c of base) if (c) counts.set(c.bee, (counts.get(c.bee) ?? 0) + 1);
  const plain = BUILT_COMBOS.filter((b) => {
    if (b.combo.mutation) return false;
    if (b.combo.slots.some((s) => s.gifted)) return false;
    const need = new Map<string, number>();
    for (const s of b.combo.slots) need.set(s.bee, (need.get(s.bee) ?? 0) + 1);
    for (const [bee, n] of need) if ((counts.get(bee) ?? 0) < n) return false;
    return b.placements.some((pl) => pl.cells.every((c) => c < 50));
  });
  // Prefer bigger combos, then variety.
  plain.sort((a, b) => b.slotCount - a.slotCount || a.index - b.index);

  const locked = new Set<number>();
  const applied: { name: string; code: string }[] = [];
  for (const b of plain) {
    if (applied.length >= 8) break;
    // Candidate placement that doesn't touch locked cells.
    const options = b.placements.filter((pl) => pl.cells.every((c) => c < 50 && !locked.has(c)));
    if (!options.length) continue;
    // Reuse the first placement with most matches.
    let bestPl = options[0];
    let bestScore = -Infinity;
    for (const pl of options) {
      let sc = 0;
      for (let i = 0; i < b.combo.slots.length; i++) {
        if (tgt[pl.cells[i]]?.bee === b.combo.slots[i].bee) sc += 1;
      }
      if (sc > bestScore) {
        bestScore = sc;
        bestPl = pl;
      }
    }
    // Stamp while preserving the multiset: swap displaced bees with unlocked cells.
    const snapshot = cloneCells(tgt);
    let ok = true;
    for (let i = 0; i < b.combo.slots.length; i++) {
      const cellIdx = bestPl.cells[i];
      const needBee = b.combo.slots[i].bee;
      if (tgt[cellIdx]?.bee === needBee) continue;
      // find unlocked cell (not part of this combo) holding needBee
      let donor = -1;
      for (let j = 0; j < 50; j++) {
        if (j === cellIdx || locked.has(j) || bestPl.cells.includes(j)) continue;
        if (tgt[j]?.bee === needBee) {
          donor = j;
          break;
        }
      }
      if (donor < 0) {
        ok = false;
        break;
      }
      const tmp = tgt[cellIdx];
      tgt[cellIdx] = tgt[donor];
      tgt[donor] = tmp;
    }
    if (!ok) {
      for (let i = 0; i < 50; i++) tgt[i] = snapshot[i];
      continue;
    }
    bestPl.cells.forEach((c) => locked.add(c));
    applied.push({ name: b.combo.name, code: b.combo.code });
  }

  // Sanity: remove accidental full-hive equality.
  const active = findActiveCombos(tgt, 50);
  return { current: cur, target: tgt, combos: active.map((a) => ({ name: a.combo.name, code: a.code })) };
}
