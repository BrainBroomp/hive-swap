import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { BEE_BY_ID, MUTATION_BY_ID } from '../data/bees';
import type { BeeColor, Rarity } from '../data/bees';

export type Lang = 'ru' | 'en';

export const LANG_KEY = 'hiveswap:lang';

/**
 * Picks the interface language from the browser's language pool
 * (navigator.languages): the first supported language wins, English otherwise.
 */
export function detectBrowserLang(): Lang {
  let list: readonly string[] = [];
  try {
    if (typeof navigator !== 'undefined') {
      list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
    }
  } catch {
    list = [];
  }
  for (const raw of list) {
    const l = String(raw || '').toLowerCase();
    if (l.startsWith('ru')) return 'ru';
    if (l.startsWith('en')) return 'en';
  }
  return 'en';
}

/** Resolution order on entry: ?lang= → saved choice → browser language pool. */
export function resolveInitialLang(): Lang {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('lang');
    if (fromUrl === 'ru' || fromUrl === 'en') return fromUrl;
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'ru' || saved === 'en') return saved;
  } catch {
    // ignore storage / URL errors (private mode, file://)
  }
  return detectBrowserLang();
}

export function persistLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore
  }
}

export interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  /** Inline translation: t('Russian text', 'English text'). English is the primary language. */
  t: (ru: string, en: string) => string;
}

const I18nContext = createContext<I18n>({
  lang: 'en',
  setLang: () => {},
  t: (_ru, en) => en,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => resolveInitialLang());
  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    persistLang(next);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title =
      lang === 'ru'
        ? 'HiveSwap — минимум свапов для Hive Combos в Bee Swarm Simulator'
        : 'HiveSwap — minimum swaps for Hive Combos in Bee Swarm Simulator';
    const meta = document.querySelector('meta[name="description"]');
    if (meta) {
      meta.setAttribute(
        'content',
        lang === 'ru'
          ? 'HiveSwap — планировщик свапов для Bee Swarm Simulator: минимальное число Slot-Swapper для нужного хайва, 204 Hive Combo, импорт скриншотов и Natro Macro.'
          : 'HiveSwap — swap planner for Bee Swarm Simulator: minimum Slot-Swapper uses for your target hive, 204 Hive Combos, screenshot and Natro Macro import.',
      );
    }
  }, [lang]);
  const value = useMemo<I18n>(
    () => ({
      lang,
      setLang,
      t: (ru, en) => (lang === 'ru' ? ru : en),
    }),
    [lang, setLang],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}

// ------------------------------------------------------------- data labels
/** Bee display name: Russian name in RU, English bee id in EN. */
export function beeName(id: string, lang: Lang): string {
  const bee = BEE_BY_ID[id];
  if (!bee) return id;
  return lang === 'ru' ? bee.ru : bee.id;
}

export function mutationName(id: string | null | undefined, lang: Lang): string {
  if (!id) return '';
  const m = MUTATION_BY_ID[id];
  if (!m) return id;
  return lang === 'ru' ? m.ru : m.en;
}

const RARITY_EN: Record<Rarity, string> = {
  Common: 'Common',
  Rare: 'Rare',
  Epic: 'Epic',
  Legendary: 'Legendary',
  Mythic: 'Mythic',
  Event: 'Event',
};

export function rarityLabel(r: Rarity, lang: Lang): string {
  if (lang === 'en') return RARITY_EN[r];
  return BEE_BY_ID_BY_RARITY_RU[r] ?? r;
}

const BEE_BY_ID_BY_RARITY_RU: Record<Rarity, string> = {
  Common: 'Обычная',
  Rare: 'Редкая',
  Epic: 'Эпическая',
  Legendary: 'Легендарная',
  Mythic: 'Мифическая',
  Event: 'Ивентовая',
};

const COLOR_EN: Record<BeeColor, string> = { None: 'Colorless', Blue: 'Blue', Red: 'Red' };
const COLOR_RU: Record<BeeColor, string> = { None: 'Бесцветная', Blue: 'Синяя', Red: 'Красная' };

export function colorLabel(c: BeeColor, lang: Lang): string {
  return lang === 'en' ? COLOR_EN[c] : COLOR_RU[c];
}

/** "column 3, row 8" (EN) / "столбец 3, ряд 8" (RU) for a 0-based cell index. */
export function slotPosition(idx: number, lang: Lang): string {
  const col = (idx % 5) + 1;
  const row = Math.floor(idx / 5) + 1;
  return lang === 'ru' ? `столбец ${col}, ряд ${row}` : `column ${col}, row ${row}`;
}
