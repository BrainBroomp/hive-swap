import type { BeeId, MutationId } from '../data/bees';
import { BUILT_COMBOS, findActiveCombos } from './combos';
import type { Cell } from './hive';
import { MAX_SIZE, cellKey, cloneCells, emptyCells } from './hive';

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
const repeat = (bee: BeeId, n: number): BeeId[] => Array.from({ length: n }, () => bee);

const DEMO_BEES: BeeId[] = [
  // combo bees
  'Hasty', 'Ninja', 'Ninja', 'Lion', 'Bumble', 'Bumble', 'Frosty',
  'Commander', 'Demo', 'Bomber', 'Bubble', 'Tadpole', 'Cool', 'Cool',
  'Honey', 'Honey', 'Stubborn', 'Vector', 'Vector', 'Vector', 'Vicious',
  'Shocked', 'Baby', 'Looker', 'Demon', 'Windy', 'Fire', 'Spicy',
  'Digital', 'Music', 'Music',
  // spares / duplicates
  ...repeat('Precise', 4),
  ...repeat('Vector', 3),
  ...repeat('Tadpole', 2),
  'Music', 'Honey', 'Cool',
  'Riley', 'Riley', 'Cobalt', 'Crimson',
  ...repeat('Basic', 3),
];

/** Featured combo that exercises both gifted slots and a mutation group (HC311). */
const FEATURED_COMBO_CODE = 'HC311';
const FEATURED_MUTATION: MutationId = 'Energy';

export interface DemoHives {
  current: Cell[];
  target: Cell[];
  combos: { name: string; code: string }[];
}

/**
 * Builds a deterministic demo: a 50-slot "current" hive and a "target" hive
 * with the same bees rearranged to activate 8 combos (7 plain + 1 gifted &
 * mutated), including gifted and mutation cells so those paths are exercised.
 * The swap plan between them is non-trivial, so the solver output can be
 * explored right away. All rearrangements are swaps, so the full cell multiset
 * (bee, gifted, mutation) is identical between current and target.
 */
export function buildDemo(): DemoHives {
  if (DEMO_BEES.length !== MAX_SIZE) {
    throw new Error(`DEMO_BEES must have exactly ${MAX_SIZE} entries, got ${DEMO_BEES.length}`);
  }
  const rng = makeRng(20261225);
  const base: Cell[] = DEMO_BEES.map((bee) => ({ bee, gifted: false, mutation: null }));

  // Mark a few cells with gifted / mutation metadata before shuffling, so the
  // multiset is fixed up front and preserved by every subsequent swap.
  const mark = (bee: BeeId, gifted: boolean, mutation: MutationId | null) => {
    const idx = base.findIndex((c) => c?.bee === bee && !c.gifted && c.mutation === null);
    if (idx < 0) throw new Error(`Demo multiset is missing a plain ${bee}`);
    base[idx] = { bee, gifted, mutation };
  };
  // HC311: Music*, Commander*, Looker* with the Energy mutation.
  mark('Music', true, FEATURED_MUTATION);
  mark('Commander', true, FEATURED_MUTATION);
  mark('Looker', true, FEATURED_MUTATION);
  // Extra gifted / mutated cells for variety in the planner and swap plan.
  mark('Vector', true, null);
  mark('Tadpole', false, 'Gather Amount');
  mark('Honey', false, 'Convert Rate');

  const cur = emptyCells();
  const curOrder = shuffled(base, rng);
  for (let i = 0; i < MAX_SIZE; i++) cur[i] = curOrder[i];
  let tgt = cloneCells(curOrder);

  const locked = new Set<number>();
  const featured = BUILT_COMBOS.find((b) => b.combo.code === FEATURED_COMBO_CODE);
  if (!featured) throw new Error(`Missing featured demo combo ${FEATURED_COMBO_CODE}`);
  const featuredPl = featured.placements[0];
  if (!featuredPl) throw new Error(`No placement for featured demo combo ${FEATURED_COMBO_CODE}`);
  for (let i = 0; i < featured.combo.slots.length; i++) {
    const slot = featured.combo.slots[i];
    const want = cellKey({ bee: slot.bee, gifted: true, mutation: FEATURED_MUTATION });
    const donor = tgt.findIndex((c, j) => cellKey(c) === want && !locked.has(j));
    if (donor < 0) throw new Error(`Missing demo cell for ${want}`);
    const cellIdx = featuredPl.cells[i];
    const tmp = tgt[cellIdx];
    tgt[cellIdx] = tgt[donor];
    tgt[donor] = tmp;
    locked.add(cellIdx);
  }
  let appliedCount = 1;

  // Pool of plain combos whose bees are all available in the demo multiset.
  const counts = new Map<string, number>();
  for (const c of base) if (c) counts.set(c.bee, (counts.get(c.bee) ?? 0) + 1);
  const plain = BUILT_COMBOS.filter((b) => {
    if (b.combo.mutation) return false;
    if (b.combo.slots.some((s) => s.gifted)) return false;
    const need = new Map<string, number>();
    for (const s of b.combo.slots) need.set(s.bee, (need.get(s.bee) ?? 0) + 1);
    for (const [bee, n] of need) if ((counts.get(bee) ?? 0) < n) return false;
    return b.placements.some((pl) => pl.cells.every((c) => c < MAX_SIZE));
  });
  // Prefer bigger combos, then variety.
  plain.sort((a, b) => b.slotCount - a.slotCount || a.index - b.index);

  for (const b of plain) {
    if (appliedCount >= 8) break;
    // Candidate placement that doesn't touch locked cells.
    const options = b.placements.filter((pl) => pl.cells.every((c) => c < MAX_SIZE && !locked.has(c)));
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
      for (let j = 0; j < MAX_SIZE; j++) {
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
      tgt = snapshot;
      continue;
    }
    bestPl.cells.forEach((c) => locked.add(c));
    appliedCount++;
  }

  // Sanity: remove accidental full-hive equality.
  const active = findActiveCombos(tgt, MAX_SIZE);
  return { current: cur, target: tgt, combos: active.map((a) => ({ name: a.combo.name, code: a.code })) };
}
