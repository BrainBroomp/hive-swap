import {
  detectLang,
  LANG_KEY,
  messages,
  t as translateFn,
  type Lang,
  type MessageKey,
  type MessageVars,
} from './i18n/index';

export {
  messages,
  plural,
  PLURAL_FORMS,
  formatCount,
  formatPercent,
  beeName,
  beeLabel,
  mutationName,
  rarityLabel,
  colorLabel,
  slotPosition,
  comboNeedsLabel,
  RARITY_STEMS,
  searchHaystack,
  LANG_KEY,
  detectLang,
} from './i18n/index';
export type {
  Lang,
  MessageKey,
  MessageVars,
  PluralCategory,
  PluralForms,
  ComboNeedLike,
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

/** Sync <html lang>, <title> and <meta name="description"> with the active locale. */
export function applyLangToDom(l: Lang): void {
  try {
    document.documentElement.lang = l;
    document.title = messages[l]['app.title'];
    const meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', messages[l]['app.metaDescription']);
  } catch {
    // non-DOM environment
  }
}

// RU first load (URL param, stored choice or browser language) must not leave EN metadata.
applyLangToDom(i18n.lang);

export function setLang(l: Lang): void {
  i18n.lang = l;
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    // private mode / file restrictions
  }
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('lang')) {
      url.searchParams.delete('lang');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // non-DOM environment
  }
  applyLangToDom(l);
}

export function t<K extends MessageKey>(
  key: K,
  ...args: keyof MessageVars<K> extends never ? [] : [MessageVars<K>]
): string {
  const fn = translateFn as (
    lang: Lang,
    key: MessageKey,
    vars?: Record<string, string | number>,
  ) => string;
  return fn(i18n.lang, key, args[0] as Record<string, string | number> | undefined);
}

/**
 * Reactive inline RU/EN fallback for labels not yet in the typed catalog.
 * @deprecated Migrate to t('key'); new tr() calls are blocked by the ratchet test.
 */
export function tr(ru: string, en: string): string {
  return i18n.lang === 'ru' ? ru : en;
}
