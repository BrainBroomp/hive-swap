import { describe, expect, test } from 'bun:test';
import { MUTATION_GROUPS, RARITY_ORDER } from '../data/bees';
import {
  GAME_MUTATION_COLORS,
  MUTATION_COLORS,
  RARITY_COLOR,
  cellBackground,
} from './beeVisual';

describe('beeVisual', () => {
  test('all 8 mutation ids are present in both color maps', () => {
    expect(MUTATION_GROUPS).toHaveLength(8);
    for (const { id } of MUTATION_GROUPS) {
      expect(MUTATION_COLORS[id]).toMatch(/^#[0-9a-f]{6}$/);
      expect(GAME_MUTATION_COLORS[id]).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(Object.keys(GAME_MUTATION_COLORS)).toHaveLength(8);
  });

  test('cellBackground returns a string for an unknown bee', () => {
    expect(typeof cellBackground('NoSuchBee')).toBe('string');
    expect(cellBackground('NoSuchBee')).toBe(cellBackground(''));
    expect(cellBackground('NoSuchBee')).toBe(
      'linear-gradient(160deg,#ffe78f,#ffd257)',
    );
  });

  test('cellBackground distinguishes Event, Blue, Red and colorless bees', () => {
    // Event wins over color (Bear is Event/None; Cobalt is Event/Blue).
    expect(cellBackground('Bear')).toBe(
      'linear-gradient(160deg,#c4f7ea 0%,#9aebd8 60%,#7cdcc8 100%)',
    );
    expect(cellBackground('Cobalt')).toBe(cellBackground('Bear'));

    expect(cellBackground('Bumble')).toBe(
      'linear-gradient(160deg,#d2ccff 0%,#b7aff8 55%,#9e95ee 100%)',
    );
    expect(cellBackground('Rad')).toBe(
      'linear-gradient(160deg,#ffc19e 0%,#ff9f74 60%,#f78a5f 100%)',
    );
    expect(cellBackground('Basic')).toBe(
      'linear-gradient(160deg,#ffe995 0%,#ffd666 55%,#f7c544 100%)',
    );
  });

  test('RARITY_COLOR covers all Rarities', () => {
    for (const rarity of RARITY_ORDER) {
      expect(RARITY_COLOR[rarity]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
