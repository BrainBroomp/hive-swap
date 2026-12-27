import { lookupBee, lookupMutation } from '../data/bees';

/**
 * Planner UI cell background for a bee: event = mint, blue = lilac, red = coral, colorless = honey.
 * UI-only legend — NOT the in-game hive box colour truth. Recognition uses measured template
 * colours instead; see src/data/templates.NOTICE.txt for the empirical taxonomy verdict.
 * Legend colours are intentionally unchanged pending the user decision (INDEX §5).
 */
export function cellBackground(beeId: string): string {
  const bee = lookupBee(beeId);
  if (!bee) return 'linear-gradient(160deg,#ffe78f,#ffd257)';
  if (bee.rarity === 'Event') return 'linear-gradient(160deg,#c4f7ea 0%,#9aebd8 60%,#7cdcc8 100%)';
  if (bee.color === 'Blue') return 'linear-gradient(160deg,#d2ccff 0%,#b7aff8 55%,#9e95ee 100%)';
  if (bee.color === 'Red') return 'linear-gradient(160deg,#ffc19e 0%,#ff9f74 60%,#f78a5f 100%)';
  return 'linear-gradient(160deg,#ffe995 0%,#ffd666 55%,#f7c544 100%)';
}

/** Null-prototype colour map keyed by MUTATION_GROUPS ids (prototype-safe indexing). */
function nullProtoColors(entries: Record<string, string>): Readonly<Record<string, string>> {
  return Object.assign(Object.create(null) as Record<string, string>, entries);
}

/** Planner badge palette for the 8 mutation groups. */
export const MUTATION_COLORS: Readonly<Record<string, string>> = nullProtoColors({
  Attack: '#ef4444',
  'Convert Rate': '#f59e0b',
  'Gather Amount': '#22c55e',
  Energy: '#38bdf8',
  'Instant Conversion': '#a78bfa',
  Movespeed: '#ec4899',
  'Critical Chance': '#fb923c',
  'Ability Rate': '#14b8a6',
});

/**
 * In-game level-number colours per mutation, keyed by MUTATION_GROUPS ids.
 * Source: Bee Swarm Simulator Wiki, "Mutation" (https://beeswarmsimulatorwiki.com/wiki/Mutation).
 * Used for recognizer mutation hints (level-number colour in hive screenshots);
 * distinct from MUTATION_COLORS, the planner's app badge palette.
 */
export const GAME_MUTATION_COLORS: Readonly<Record<string, string>> = nullProtoColors({
  'Convert Rate': '#feca41',
  Attack: '#e83a36',
  'Gather Amount': '#ceff80',
  Energy: '#ac8c58',
  'Instant Conversion': '#f3fe1e',
  Movespeed: '#4fb8f0',
  'Critical Chance': '#47cf72',
  'Ability Rate': '#b8a5ed',
});

/**
 * Stable identity hues for active-combo groups on the board (Okabe-Ito based,
 * colorblind-distinguishable) in high-lightness/high-saturation variants so
 * perimeters pop on saturated bee hexes; the outline's dark casing stroke
 * (ComboOutlines) keeps light hues visible on pale cells. Indexed by a combo's position in the board's
 * active-combo list and always paired with a non-color cue (the same index
 * rendered as a number badge), so groups stay traceable when hues repeat
 * after the eighth combo.
 */
export const COMBO_HUES: readonly { bg: string; fg: string }[] = [
  { bg: '#FFB300', fg: '#231a00' },
  { bg: '#4CC9FF', fg: '#06283d' },
  { bg: '#00D084', fg: '#052e1b' },
  { bg: '#FFEB3B', fg: '#231a00' },
  { bg: '#2D9CFF', fg: '#06283d' },
  { bg: '#FF6B35', fg: '#2b0e00' },
  { bg: '#FF8FBA', fg: '#3d0a1e' },
  { bg: '#D4D4D4', fg: '#171717' },
];

/** Neutral fallback for unknown mutation ids (never a prototype key). */
export const UNKNOWN_MUTATION_DOT_COLOR = '#e5e7eb';

/**
 * Distinct dot colour for a mutation group, drawn from MUTATION_COLORS so the
 * three board dots convey mutation identity instead of three identical whites.
 */
export function mutationDotColor(id: string): string {
  return Object.hasOwn(MUTATION_COLORS, id) ? MUTATION_COLORS[id] : UNKNOWN_MUTATION_DOT_COLOR;
}

/** Short mutation code for dot labels/tooltips (e.g. "ATK"), or the raw id if unknown. */
export function mutationDotLabel(id: string): string {
  return lookupMutation(id)?.short ?? id;
}

/** Dedicated gifted badge, separate from the gold ring used for hints/drag/combos. */
export const GIFTED_MARKER = '★';

/** Presentation state that must never hide a gifted bee's dedicated marker. */
export interface CellPresentationState {
  hintRole?: unknown;
  combo?: unknown;
  selected?: boolean;
  dragOver?: boolean;
}

/**
 * Returns the gifted badge for a gifted cell regardless of combo, selection,
 * drag-over or swap-hint state. F20 wires this as a dedicated layer in
 * HiveBoard so gifted status survives hintRole a/b.
 */
export function giftedMarker(
  cell: { gifted: boolean } | null | undefined,
  _state?: CellPresentationState,
): string {
  return cell?.gifted ? GIFTED_MARKER : '';
}
