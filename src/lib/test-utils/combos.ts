import { cell, hiveOf } from './cells';
import type { Cell } from '../hive';

/** Canonical recurring combo recipes (50-slot hives with null holes). */
export const hc301Hive = (): Cell[] =>
  hiveOf(50, { 0: cell('Hasty'), 5: cell('Ninja'), 10: cell('Lion') });

export const hc369PlainHive = (): Cell[] =>
  hiveOf(50, { 0: cell('Fuzzy'), 1: cell('Rage'), 2: cell('Lion') });

export const hc312PlainHive = (): Cell[] =>
  hiveOf(50, {
    0: cell('Stubborn'),
    1: cell('Exhausted'),
    2: cell('Tabby'),
  });

export const hc471PartialHive = (): Cell[] =>
  hiveOf(50, {
    0: cell('Tadpole', false, 'Gather Amount'),
    1: cell('Bomber', false, 'Gather Amount'),
  });
