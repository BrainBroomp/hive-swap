/**
 * Pure, framework-agnostic Intl formatting and label helpers for HiveSwap.
 * No window / localStorage / navigator access except the explicitly guarded
 * platformShortcut() helper (SSR-safe fallback to Ctrl).
 */

import { BEE_BY_ID, MUTATION_BY_ID } from '../../data/bees';
import type { Bee, BeeColor, Rarity } from '../../data/bees';
import { t } from './messages';
import type { Lang, MessageKey } from './messages';

export type { Lang } from './messages';

// ---------------------------------------------------------------- pluralization

export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';
export type PluralForms = Partial<Record<PluralCategory, string>> & { other: string };

/** Select a CLDR plural form via Intl.PluralRules (handles RU 1/2-4/5+/21/22/25). */
export function plural(lang: Lang, count: number, forms: PluralForms): string {
  const category = new Intl.PluralRules(lang).select(count) as PluralCategory;
  return forms[category] ?? forms.other;
}

export const PLURAL_FORMS = {
  slots: {
    en: { one: 'slot', other: 'slots' },
    ru: { one: 'слот', few: 'слота', many: 'слотов', other: 'слотов' },
  },
  bees: {
    en: { one: 'bee', other: 'bees' },
    ru: { one: 'пчела', few: 'пчелы', many: 'пчёл', other: 'пчёл' },
  },
  swaps: {
    en: { one: 'swap', other: 'swaps' },
    ru: { one: 'свап', few: 'свапа', many: 'свапов', other: 'свапов' },
  },
  /** Mirrors PlanPanel's "использование / использования / использований Слот-Сваппера". */
  swapUses: {
    en: { one: 'Slot-Swapper use', other: 'Slot-Swapper uses' },
    ru: {
      one: 'использование Слот-Сваппера',
      few: 'использования Слот-Сваппера',
      many: 'использований Слот-Сваппера',
      other: 'использований Слот-Сваппера',
    },
  },
  /** "комбо" is invariable in Russian. */
  combos: {
    en: { one: 'combo', other: 'combos' },
    ru: { one: 'комбо', few: 'комбо', many: 'комбо', other: 'комбо' },
  },
  gifted: {
    en: { one: 'gifted', other: 'gifted' },
    ru: { one: 'подарочная', few: 'подарочных', many: 'подарочных', other: 'подарочных' },
  },
  cycles: {
    en: { one: 'cycle', other: 'cycles' },
    ru: { one: 'цикл', few: 'цикла', many: 'циклов', other: 'циклов' },
  },
} as const satisfies Record<string, Record<Lang, PluralForms>>;

// ---------------------------------------------------------------- number formatting

export function formatNumber(
  lang: Lang,
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(lang, options).format(value);
}

/** Formatted count, optionally followed by a localized plural noun. */
export function formatCount(lang: Lang, count: number, forms?: PluralForms): string {
  const num = formatNumber(lang, count);
  return forms ? `${num} ${plural(lang, count, forms)}` : num;
}

/** 0..1 fraction → localized percentage (ru-RU uses decimal comma and NBSP before %). */
export function formatPercent(lang: Lang, fraction: number): string {
  return new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 1 }).format(fraction);
}

export function formatPx(lang: Lang, value: number, maximumFractionDigits = 1): string {
  return `${formatNumber(lang, value, { maximumFractionDigits })} px`;
}

// ---------------------------------------------------------------- data labels

/** Bee display name: Russian name in RU, English bee id in EN. */
export function beeName(id: string, lang: Lang): string {
  const bee = BEE_BY_ID[id];
  if (!bee) return id;
  return lang === 'ru' ? bee.ru : bee.id;
}

/** Dual-name label for tooltips/accessibility: "Базовая (Basic)" / "Basic (Базовая)". */
export function beeLabel(id: string | null | undefined, lang: Lang): string {
  if (!id) return lang === 'ru' ? 'Пусто' : 'Empty';
  const bee = BEE_BY_ID[id];
  if (!bee) return id;
  return lang === 'ru' ? `${bee.ru} (${bee.id})` : `${bee.id} (${bee.ru})`;
}

export function mutationName(id: string | null | undefined, lang: Lang): string {
  if (!id) return '';
  const m = MUTATION_BY_ID[id];
  if (!m) return id;
  return lang === 'ru' ? m.ru : m.en;
}

export function mutationShort(id: string | null | undefined): string {
  if (!id) return '';
  return MUTATION_BY_ID[id]?.short ?? id;
}

const RARITY_KEY: Record<Rarity, MessageKey> = {
  Common: 'rarity.common',
  Rare: 'rarity.rare',
  Epic: 'rarity.epic',
  Legendary: 'rarity.legendary',
  Mythic: 'rarity.mythic',
  Event: 'rarity.event',
};

export function rarityLabel(rarity: Rarity, lang: Lang): string {
  return t(lang, RARITY_KEY[rarity] ?? rarity);
}

const COLOR_KEY: Record<BeeColor, MessageKey> = {
  None: 'color.none',
  Blue: 'color.blue',
  Red: 'color.red',
};

export function colorLabel(color: BeeColor, lang: Lang): string {
  return t(lang, COLOR_KEY[color] ?? color);
}

/** "column 3, row 8" (EN) / "столбец 3, ряд 8" (RU) for a 0-based cell index. */
export function slotPosition(idx: number, lang: Lang): string {
  const col = (idx % 5) + 1;
  const row = Math.floor(idx / 5) + 1;
  return lang === 'ru' ? `столбец ${col}, ряд ${row}` : `column ${col}, row ${row}`;
}

/** Structural subset of combos.ts ComboNeed (keeps this module framework/data-light). */
export interface ComboNeedLike {
  bee: string;
  count: number;
  gifted: number;
  mutation?: string | null;
}

/** Lang-aware replacement for combos.ts comboNeedsLabel(). */
export function comboNeedsLabel(need: ComboNeedLike, lang: Lang): string {
  const parts = [`${need.count}× ${beeName(need.bee, lang)}`];
  if (need.gifted > 0) {
    if (lang === 'ru') {
      const word = plural('ru', need.gifted, PLURAL_FORMS.gifted.ru);
      parts.push(need.gifted === need.count ? 'подарочная' : `${need.gifted} ${word}`);
    } else {
      parts.push(need.gifted === need.count ? 'gifted' : `${need.gifted} gifted`);
    }
  }
  if (need.mutation) parts.push(mutationName(need.mutation, lang));
  return parts.join(' · ');
}

/** Rarity stems used by palette / slot search ("мифик", "легенд", "обычн", …). */
export const RARITY_STEMS: Record<Rarity, string> = {
  Common: 'common обычн обычная обычные',
  Rare: 'rare редк редкая редкие',
  Epic: 'epic эпик эпическая эпические',
  Legendary: 'legendary легенд легендарная легендарные',
  Mythic: 'mythic мифик мифическая мифические',
  Event: 'event ивент ивентовая ивентовые',
};

/** Lowercase EN+RU search haystack: id, names, rarity stems, colors, abilities. */
export function searchHaystack(bee: Bee, lang: Lang): string {
  return [
    bee.id,
    bee.ru,
    bee.rarity,
    bee.rarityRu,
    RARITY_STEMS[bee.rarity],
    rarityLabel(bee.rarity, lang),
    bee.color,
    bee.colorRu,
    colorLabel(bee.color, lang),
    bee.giftedDesc,
    bee.abilities.join(' '),
    'bee пчела пчёлка',
  ]
    .join(' ')
    .toLowerCase();
}

// ---------------------------------------------------------------- shortcuts

export type ShortcutKey =
  | 'paste'
  | 'confirm'
  | 'prevSlot'
  | 'nextSlot'
  | 'search'
  | 'undo'
  | 'copy'
  | 'cancel';

export function isApplePlatform(platform?: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform ?? '');
}

/** Pure shortcut label for an injected platform string (testable without navigator). */
export function shortcutLabel(key: ShortcutKey, platform?: string): string {
  const mod = isApplePlatform(platform) ? '⌘' : 'Ctrl';
  switch (key) {
    case 'paste':
      return `${mod}+V`;
    case 'confirm':
      return `${mod}+Enter`;
    case 'prevSlot':
      return 'Alt+←';
    case 'nextSlot':
      return 'Alt+→';
    case 'search':
      return '/';
    case 'undo':
      return `${mod}+Z`;
    case 'copy':
      return `${mod}+C`;
    case 'cancel':
      return 'Escape';
  }
}

/** SSR-safe wrapper reading navigator.platform (falls back to Ctrl). */
export function platformShortcut(key: ShortcutKey): string {
  let platform: string | undefined;
  try {
    if (typeof navigator !== 'undefined') platform = navigator.platform;
  } catch {
    platform = undefined;
  }
  return shortcutLabel(key, platform);
}

// ---------------------------------------------------------------- language detection

export const LANG_KEY = 'hiveswap:lang';

/** Extract ?lang=ru|en from a search string; null if absent or unsupported. */
export function langFromUrlParam(search: string): Lang | null {
  try {
    const value = new URLSearchParams(search).get('lang');
    return value === 'ru' || value === 'en' ? value : null;
  } catch {
    return null;
  }
}

/** First supported language in a browser language pool, English otherwise. */
export function detectBrowserLang(languages: readonly string[] = []): Lang {
  for (const raw of languages) {
    const l = String(raw || '').toLowerCase();
    if (l.startsWith('ru')) return 'ru';
    if (l.startsWith('en')) return 'en';
  }
  return 'en';
}

/** Resolution order: ?lang= → stored choice → navigator.languages → 'en'. */
export function detectLang(
  search = '',
  storageGet?: (key: string) => string | null,
  navigatorLangs: readonly string[] = [],
): Lang {
  const fromUrl = langFromUrlParam(search);
  if (fromUrl) return fromUrl;
  try {
    const saved = storageGet?.(LANG_KEY);
    if (saved === 'ru' || saved === 'en') return saved;
  } catch {
    // ignore storage errors (private mode, file://)
  }
  return detectBrowserLang(navigatorLangs);
}
