import { describe, expect, test } from 'bun:test';
import { MUTATION_GROUPS, lookupMutation } from '../data/bees';
import {
  GAME_MUTATION_COLORS,
  GIFTED_MARKER,
  MUTATION_COLORS,
  UNKNOWN_MUTATION_DOT_COLOR,
  cellBackground,
  giftedMarker,
  mutationDotColor,
  mutationDotLabel,
} from './beeVisual';

describe('beeVisual', () => {
  test('all 8 mutation ids are present in both color maps', () => {
    expect(MUTATION_GROUPS).toHaveLength(8);
    for (const { id } of MUTATION_GROUPS) {
      expect(MUTATION_COLORS[id]).toMatch(/^#[0-9a-f]{6}$/);
      expect(GAME_MUTATION_COLORS[id]).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(Object.keys(GAME_MUTATION_COLORS)).toHaveLength(8);
    expect(Object.keys(MUTATION_COLORS)).toHaveLength(8);
  });

  test('cellBackground returns a string for an unknown bee', () => {
    expect(typeof cellBackground('NoSuchBee')).toBe('string');
    expect(cellBackground('NoSuchBee')).toBe(cellBackground(''));
    expect(cellBackground('NoSuchBee')).toBe(
      'linear-gradient(160deg,#ffe78f,#ffd257)',
    );
  });

  test('cellBackground is prototype-safe', () => {
    for (const key of ['constructor', '__proto__', 'toString']) {
      expect(cellBackground(key)).toBe(cellBackground('NoSuchBee'));
    }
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

  test('mutation dot colours are distinct across all 8 groups and prototype-safe', () => {
    const colors = MUTATION_GROUPS.map((m) => mutationDotColor(m.id));
    expect(new Set(colors).size).toBe(MUTATION_GROUPS.length);
    for (const id of MUTATION_GROUPS.map((m) => m.id)) {
      expect(mutationDotColor(id)).toBe(MUTATION_COLORS[id]);
    }
    for (const key of ['constructor', '__proto__', 'toString', 'NoSuchMutation']) {
      expect(mutationDotColor(key)).toBe(UNKNOWN_MUTATION_DOT_COLOR);
      expect(MUTATION_COLORS[key]).toBeUndefined();
      expect(GAME_MUTATION_COLORS[key]).toBeUndefined();
    }
  });

  test('mutation dot labels use short codes and fall back safely', () => {
    for (const m of MUTATION_GROUPS) {
      expect(mutationDotLabel(m.id)).toBe(m.short);
      expect(lookupMutation(m.id)).toBeDefined();
    }
    expect(mutationDotLabel('constructor')).toBe('constructor');
  });

  test('gifted marker survives combo, selection, drag and hint states', () => {
    expect(GIFTED_MARKER).toBe('★');
    expect(giftedMarker(null)).toBe('');
    expect(giftedMarker({ gifted: false })).toBe('');
    const state = { hintRole: 'a', combo: { code: 'HC311' }, selected: true, dragOver: true };
    expect(giftedMarker({ gifted: true }, state)).toBe(GIFTED_MARKER);
    expect(giftedMarker({ gifted: true })).toBe(GIFTED_MARKER);
  });
});
