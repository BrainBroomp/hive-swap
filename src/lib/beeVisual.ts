import { BEE_BY_ID } from '../data/bees';
import type { Rarity } from '../data/bees';

export const RARITY_COLOR: Record<Rarity, string> = {
  Common: '#9ca3af',
  Rare: '#60a5fa',
  Epic: '#c084fc',
  Legendary: '#fbbf24',
  Mythic: '#fb7185',
  Event: '#2dd4bf',
};

/** Cell background for a bee: event = mint, blue = lilac, red = coral, colorless = honey. */
export function cellBackground(beeId: string): string {
  const bee = BEE_BY_ID[beeId];
  if (!bee) return 'linear-gradient(160deg,#ffe78f,#ffd257)';
  if (bee.rarity === 'Event') return 'linear-gradient(160deg,#c4f7ea 0%,#9aebd8 60%,#7cdcc8 100%)';
  if (bee.color === 'Blue') return 'linear-gradient(160deg,#d2ccff 0%,#b7aff8 55%,#9e95ee 100%)';
  if (bee.color === 'Red') return 'linear-gradient(160deg,#ffc19e 0%,#ff9f74 60%,#f78a5f 100%)';
  return 'linear-gradient(160deg,#ffe995 0%,#ffd666 55%,#f7c544 100%)';
}

export const MUTATION_COLORS: Record<string, string> = {
  Attack: '#ef4444',
  'Convert Rate': '#f59e0b',
  'Gather Amount': '#22c55e',
  Energy: '#38bdf8',
  'Instant Conversion': '#a78bfa',
  Movespeed: '#ec4899',
  'Critical Chance': '#fb923c',
  'Ability Rate': '#14b8a6',
};

export function beeLabel(beeId: string | null | undefined): string {
  if (!beeId) return 'Пусто';
  const b = BEE_BY_ID[beeId];
  return b ? `${b.ru} (${b.id})` : beeId;
}
