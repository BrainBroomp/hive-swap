import { detectLang, messages, t as translateFn, type Lang } from './i18n/index';

export {
  messages,
  translate,
  plural,
  PLURAL_FORMS,
  formatNumber,
  formatCount,
  formatPercent,
  formatPx,
  beeName,
  beeLabel,
  mutationName,
  mutationShort,
  rarityLabel,
  colorLabel,
  slotPosition,
  comboNeedsLabel,
  RARITY_STEMS,
  searchHaystack,
  isApplePlatform,
  shortcutLabel,
  platformShortcut,
  LANG_KEY,
  langFromUrlParam,
  detectBrowserLang,
  detectLang,
} from './i18n/index';
export type {
  Lang,
  MessageKey,
  PluralCategory,
  PluralForms,
  ComboNeedLike,
  ShortcutKey,
} from './i18n/index';

function initialLang(): Lang {
  try {
    return detectLang(
      typeof window !== 'undefined' ? window.location.search : '',
      (key) => (typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null),
      typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language ?? ''] : [],
    );
  } catch {
    return 'en';
  }
}

export const i18n = $state<{ lang: Lang }>({ lang: initialLang() });

export function setLang(l: Lang): void {
  i18n.lang = l;
  try {
    localStorage.setItem('hiveswap:lang', l);
  } catch {
    // private mode / file restrictions
  }
  try {
    document.documentElement.lang = l;
    document.title = messages[l]['app.title'];
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', messages[l]['app.metaDescription']);
  } catch {
    // non-DOM environment
  }
}

export function t(key: Parameters<typeof translateFn>[1], vars?: Record<string, string | number>): string {
  return translateFn(i18n.lang, key, vars);
}

/**
 * Reactive inline RU/EN fallback for labels not yet in the typed catalog.
 * The catalog is capped at 180 keys by messages.test.ts, so component-local
 * strings use this helper instead of growing messages.ts.
 */
export function tr(ru: string, en: string): string {
  return i18n.lang === 'ru' ? ru : en;
}
