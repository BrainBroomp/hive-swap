import { describe, expect, test } from 'bun:test';
import { messages, t } from './messages';
import {
  PLURAL_FORMS,
  beeLabel,
  beeName,
  colorLabel,
  comboNeedsLabel,
  detectBrowserLang,
  detectLang,
  formatCount,
  formatNumber,
  formatPercent,
  formatPx,
  langFromUrlParam,
  mutationName,
  mutationShort,
  plural,
  platformShortcut,
  rarityLabel,
  searchHaystack,
  shortcutLabel,
  slotPosition,
} from './format';
import { BEE_BY_ID } from '../../data/bees';

describe('message catalog', () => {
  test('EN and RU have identical key sets and non-empty values', () => {
    const enKeys = Object.keys(messages.en).sort();
    const ruKeys = Object.keys(messages.ru).sort();
    expect(enKeys).toEqual(ruKeys);
    expect(enKeys.length).toBeGreaterThan(120);
    expect(enKeys.length).toBeLessThanOrEqual(180);
    for (const key of enKeys as Array<keyof typeof messages.en>) {
      expect(messages.en[key].length).toBeGreaterThan(0);
      expect(messages.ru[key].length).toBeGreaterThan(0);
    }
  });

  test('placeholder names match across locales and interpolate', () => {
    const slots = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(messages.en) as Array<keyof typeof messages.en>) {
      expect(slots(messages.ru[key])).toEqual(slots(messages.en[key]));
    }
    expect(t('ru', 'hive.slotLabel', { n: 7 })).toBe('Слот 7');
    expect(t('en', 'hive.slotLabel', { n: 7 })).toBe('Slot 7');
  });
});

describe('plural()', () => {
  test('English one / other', () => {
    expect(plural('en', 1, PLURAL_FORMS.slots.en)).toBe('slot');
    expect(plural('en', 0, PLURAL_FORMS.slots.en)).toBe('slots');
    expect(plural('en', 2, PLURAL_FORMS.slots.en)).toBe('slots');
  });

  test('Russian slots: 1 / 2-4 / 5+ / 21 / 22 / 25', () => {
    const f = PLURAL_FORMS.slots.ru;
    expect(plural('ru', 1, f)).toBe('слот');
    expect(plural('ru', 2, f)).toBe('слота');
    expect(plural('ru', 4, f)).toBe('слота');
    expect(plural('ru', 5, f)).toBe('слотов');
    expect(plural('ru', 11, f)).toBe('слотов');
    expect(plural('ru', 21, f)).toBe('слот');
    expect(plural('ru', 22, f)).toBe('слота');
    expect(plural('ru', 25, f)).toBe('слотов');
  });

  test('Russian combos are invariable and swapUses mirrors PlanPanel', () => {
    expect(plural('ru', 1, PLURAL_FORMS.combos.ru)).toBe('комбо');
    expect(plural('ru', 5, PLURAL_FORMS.combos.ru)).toBe('комбо');
    expect(plural('ru', 1, PLURAL_FORMS.swapUses.ru)).toBe('использование Слот-Сваппера');
    expect(plural('ru', 3, PLURAL_FORMS.swapUses.ru)).toBe('использования Слот-Сваппера');
    expect(plural('ru', 5, PLURAL_FORMS.swapUses.ru)).toBe('использований Слот-Сваппера');
  });
});

describe('number formatting', () => {
  test('formatPercent uses decimal comma in RU and differs from EN', () => {
    const ru = formatPercent('ru', 0.685);
    const en = formatPercent('en', 0.685);
    expect(ru).toContain(',');
    expect(ru).not.toBe(en);
    expect(ru).toBe(new Intl.NumberFormat('ru', { style: 'percent', maximumFractionDigits: 1 }).format(0.685));
  });

  test('formatCount and formatPx', () => {
    expect(formatCount('ru', 3, PLURAL_FORMS.slots.ru)).toBe('3 слота');
    expect(formatCount('en', 3, PLURAL_FORMS.slots.en)).toBe('3 slots');
    expect(formatNumber('en', 1234)).toBe('1,234');
    expect(formatPx('en', 12.5)).toBe('12.5 px');
    expect(formatPx('ru', 12.5)).toContain(',');
  });
});

describe('label helpers', () => {
  test('beeName and beeLabel in both languages + unknown fallback', () => {
    expect(beeName('Vector', 'en')).toBe('Vector');
    expect(beeName('Vector', 'ru')).toBe('Вектор');
    expect(beeName('NoSuchBee', 'ru')).toBe('NoSuchBee');
    expect(beeLabel('Vector', 'ru')).toBe('Вектор (Vector)');
    expect(beeLabel('Vector', 'en')).toBe('Vector (Вектор)');
    expect(beeLabel(null, 'ru')).toBe('Пусто');
    expect(beeLabel(undefined, 'en')).toBe('Empty');
    expect(beeLabel('NoSuchBee', 'en')).toBe('NoSuchBee');
  });

  test('mutation, rarity, color and slotPosition', () => {
    expect(mutationName('Attack', 'ru')).toBe('Атака');
    expect(mutationName('Attack', 'en')).toBe('Attack');
    expect(mutationName(null, 'en')).toBe('');
    expect(mutationShort('Attack')).toBe('ATK');
    expect(rarityLabel('Mythic', 'ru')).toBe('Мифическая');
    expect(rarityLabel('Mythic', 'en')).toBe('Mythic');
    expect(colorLabel('None', 'en')).toBe('Colorless');
    expect(colorLabel('None', 'ru')).toBe('Бесцветная');
    expect(slotPosition(12, 'ru')).toBe('столбец 3, ряд 3');
    expect(slotPosition(12, 'en')).toBe('column 3, row 3');
  });

  test('comboNeedsLabel RU gifted pluralization', () => {
    expect(comboNeedsLabel({ bee: 'Vector', count: 2, gifted: 1 }, 'ru')).toBe('2× Вектор · 1 подарочная');
    expect(comboNeedsLabel({ bee: 'Vector', count: 2, gifted: 2 }, 'ru')).toBe('2× Вектор · подарочная');
    expect(comboNeedsLabel({ bee: 'Vector', count: 3, gifted: 2 }, 'ru')).toBe('3× Вектор · 2 подарочных');
    expect(comboNeedsLabel({ bee: 'Vector', count: 2, gifted: 2 }, 'en')).toBe('2× Vector · gifted');
    expect(comboNeedsLabel({ bee: 'Vector', count: 2, gifted: 1, mutation: 'Attack' }, 'ru')).toBe(
      '2× Вектор · 1 подарочная · Атака',
    );
    expect(comboNeedsLabel({ bee: 'Fuzzy', count: 3, gifted: 0, mutation: 'Convert Rate' }, 'ru')).toBe(
      '3× Пушистая · Скорость конвертации',
    );
    expect(comboNeedsLabel({ bee: 'Vector', count: 2, gifted: 2, mutation: 'Attack' }, 'en')).toBe(
      '2× Vector · gifted · Attack',
    );
  });

  test('searchHaystack contains id, ru name and rarity stems', () => {
    const hay = searchHaystack(BEE_BY_ID['Vector'], 'ru');
    expect(hay).toContain('vector');
    expect(hay).toContain('вектор');
    expect(hay).toContain('мифик');
    expect(hay).toContain('мифическая');
    expect(hay).toContain('mythic');
    expect(hay).toBe(hay.toLowerCase());
  });
});

describe('language detection', () => {
  test('langFromUrlParam', () => {
    expect(langFromUrlParam('?lang=ru')).toBe('ru');
    expect(langFromUrlParam('lang=en&x=1')).toBe('en');
    expect(langFromUrlParam('?lang=fr')).toBeNull();
    expect(langFromUrlParam('')).toBeNull();
  });

  test('detectLang precedence: ?lang= → stored → navigator → en', () => {
    const get = (v: string | null) => () => v;
    expect(detectLang('?lang=en', get('ru'), ['ru-RU'])).toBe('en');
    expect(detectLang('?lang=ru', get('en'), ['en-US'])).toBe('ru');
    expect(detectLang('', get('ru'), ['en-US'])).toBe('ru');
    expect(detectLang('', get(null), ['ru-RU', 'en-US'])).toBe('ru');
    expect(detectLang('', get(null), ['fr-FR', 'en-US'])).toBe('en');
    expect(detectLang('', get(null), [])).toBe('en');
    expect(detectLang('', () => { throw new Error('blocked'); }, ['ru'])).toBe('ru');
    expect(detectBrowserLang(['ru-RU'])).toBe('ru');
  });
});

describe('shortcuts', () => {
  test('shortcutLabel darwin vs win32', () => {
    expect(shortcutLabel('paste', 'MacIntel')).toBe('⌘+V');
    expect(shortcutLabel('confirm', 'MacIntel')).toBe('⌘+Enter');
    expect(shortcutLabel('paste', 'Win32')).toBe('Ctrl+V');
    expect(shortcutLabel('confirm', 'Linux x86_64')).toBe('Ctrl+Enter');
    expect(shortcutLabel('prevSlot', 'MacIntel')).toBe('Alt+←');
    expect(shortcutLabel('nextSlot', 'Win32')).toBe('Alt+→');
    expect(platformShortcut('paste')).toMatch(/^(⌘|Ctrl)\+V$/);
  });
});
