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
  });

  test('RARITY_COLOR covers all Rarities', () => {
    for (const rarity of RARITY_ORDER) {
      expect(RARITY_COLOR[rarity]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
