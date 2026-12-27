import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
  formatPercent,
  langFromUrlParam,
  mutationName,
  plural,
  rarityLabel,
  searchHaystack,
  slotPosition,
} from './format';
import { BEE_BY_ID } from '../../data/bees';

const ROOT = resolve(import.meta.dir, '../../..');

/** Template-generated keys that have no literal key reference in src/. */
const TEMPLATE_GENERATED_KEYS = new Set(['tab.planner', 'tab.help']);

function srcSources(): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (
        (entry.name.endsWith('.ts') || entry.name.endsWith('.svelte')) &&
        entry.name !== 'messages.ts' &&
        entry.name !== 'messages.test.ts'
      ) {
        files.push(path);
      }
    }
  };
  walk(join(ROOT, 'src'));
  return files.map((f) => readFileSync(f, 'utf8')).join('\n');
}

describe('message catalog', () => {
  test('EN and RU have identical key sets and non-empty values', () => {
    const enKeys = Object.keys(messages.en).sort();
    const ruKeys = Object.keys(messages.ru).sort();
    expect(enKeys).toEqual(ruKeys);
    expect(enKeys.length).toBeGreaterThan(120);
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

  test('typed t() throws on missing placeholder in dev and stays sane in prod', async () => {
    expect(() => (t as (...args: unknown[]) => string)('ru', 'hive.slotLabel')).toThrow(/Missing vars/);
    expect(() => t('ru', 'hive.slotLabel', {} as never)).toThrow(/Missing var "n"/);

    const prev = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      const prodSpec: string = './messages.ts?prod=1';
      const prod = await import(prodSpec);
      expect(prod.t('ru', 'hive.slotLabel')).toBe('Слот {n}');
      expect(prod.t('ru', 'hive.slotLabel', {} as never)).toBe('Слот {n}');
      expect(prod.t('ru', 'hive.slotLabel', { n: 3 })).toBe('Слот 3');
    } finally {
      process.env.NODE_ENV = prev;
    }
  });

  test('every catalog key is reachable from src/ (no dead keys)', () => {
    const corpus = srcSources();
    expect(corpus).toContain('t(`tab.${tb}`)');
    const unreachable = (Object.keys(messages.en) as Array<keyof typeof messages.en>).filter(
      (key) => !TEMPLATE_GENERATED_KEYS.has(key) && !corpus.includes(key),
    );
    expect(unreachable).toEqual([]);
  });

  test('tr() ratchet: zero bypass calls in production src files', () => {
    // QA baseline: 441 bypasses; F16 pinned the ceiling at 441.
    // F33 migrated 174 tr() calls + 9 inline lang branches → 263.
    // F34 migrated 141 tr() calls + 3 inline lang branches → 122.
    // F35 migrated the remaining 122 tr() calls + 1 inline lang branch and
    // deleted tr() from i18n.svelte.ts, pinning production src at 0.
    // Scope: every .ts/.svelte under src/ EXCEPT *.test.ts, so this file's own
    // ratchet/comment literals and DOM-shim assertions are not counted.
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (
          (entry.name.endsWith('.ts') || entry.name.endsWith('.svelte')) &&
          !entry.name.endsWith('.test.ts')
        ) {
          files.push(path);
        }
      }
    };
    walk(join(ROOT, 'src'));
    const offenders = files
      .map((f) => [f, readFileSync(f, 'utf8').match(/\btr\s*\(/g)?.length ?? 0] as const)
      .filter(([, n]) => n > 0);
    expect(offenders).toEqual([]);
  });
});

describe('DOM language sync (QR-77)', () => {
  const GLOBAL_KEYS = ['$state', 'document', 'localStorage', 'navigator', 'window'] as const;

  function stubGlobals(values: Record<string, unknown>): () => void {
    const saved = GLOBAL_KEYS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    for (const [key, value] of Object.entries(values)) {
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
    return () => {
      for (const [key, desc] of saved) {
        if (desc) Object.defineProperty(globalThis, key, desc);
        else delete (globalThis as Record<string, unknown>)[key];
      }
    };
  }

  test('applyLangToDom runs at startup for RU first load and setLang syncs + clears ?lang=', async () => {
    const meta = {
      attrs: {} as Record<string, string>,
      setAttribute(k: string, v: string) {
        this.attrs[k] = v;
      },
    };
    const doc = {
      documentElement: { lang: 'en' },
      title: messages.en['app.title'] as string,
      querySelector: (sel: string) => (sel === 'meta[name="description"]' ? meta : null),
    };
    const store = new Map<string, string>([['hiveswap:lang', 'ru']]);
    let clearedUrl = '';
    const restore = stubGlobals({
      $state: <T>(v: T) => v,
      document: doc,
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
      navigator: { languages: ['ru-RU'], language: 'ru-RU' },
      window: {
        location: { search: '', href: 'https://example.test/?lang=RU', pathname: '/', hash: '' },
        history: {
          replaceState: (_s: unknown, _t: string, url: string) => {
            clearedUrl = url;
          },
        },
      },
    });
    try {
      const domSpec: string = '../i18n.svelte.ts?dom=1';
      const mod = await import(domSpec);
      expect(mod.i18n.lang).toBe('ru');
      expect(doc.documentElement.lang).toBe('ru');
      expect(doc.title).toBe(messages.ru['app.title']);
      expect(meta.attrs.content).toBe(messages.ru['app.metaDescription']);

      expect(mod.t('app.title')).toBe(messages.ru['app.title']);
      expect(mod.t('hive.slotLabel', { n: 3 })).toBe('Слот 3');

      mod.setLang('en');
      expect(mod.i18n.lang).toBe('en');
      expect(store.get(mod.LANG_KEY)).toBe('en');
      expect(clearedUrl).toBe('/');
      expect(doc.documentElement.lang).toBe('en');
      expect(doc.title).toBe(messages.en['app.title']);
      expect(meta.attrs.content).toBe(messages.en['app.metaDescription']);

      // Guarded non-DOM / private-mode paths must not throw.
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: { get documentElement() { throw new Error('no DOM'); } },
      });
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        writable: true,
        value: { setItem() { throw new Error('blocked'); } },
      });
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: { get location() { throw new Error('no window'); } },
      });
      mod.applyLangToDom('ru');
      mod.setLang('ru');
      expect(mod.i18n.lang).toBe('ru');
    } finally {
      restore();
    }
  });

  test('initialLang falls back to EN when detection throws', async () => {
    const restore = stubGlobals({
      $state: <T>(v: T) => v,
      document: undefined,
      window: {
        get location() {
          throw new Error('blocked');
        },
      },
    });
    try {
      const fallbackSpec: string = '../i18n.svelte.ts?dom-fallback=1';
      const mod = await import(fallbackSpec);
      expect(mod.i18n.lang).toBe('en');
    } finally {
      restore();
    }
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
    expect(plural('ru', 24, f)).toBe('слота');
    expect(plural('ru', 25, f)).toBe('слотов');
  });

  test('Russian bees, swaps, gifted, giftedAttr and cycles: 1 / 2-4 / 21-24', () => {
    for (const [forms, one, few, many] of [
      [PLURAL_FORMS.bees.ru, 'пчёла', 'пчёлы', 'пчёл'],
      [PLURAL_FORMS.swaps.ru, 'свап', 'свапа', 'свапов'],
      [PLURAL_FORMS.gifted.ru, 'подарочная', 'подарочных', 'подарочных'],
      [PLURAL_FORMS.giftedAttr.ru, 'подарочная', 'подарочные', 'подарочных'],
      [PLURAL_FORMS.cycles.ru, 'цикл', 'цикла', 'циклов'],
    ] as const) {
      expect(plural('ru', 1, forms)).toBe(one);
      expect(plural('ru', 2, forms)).toBe(few);
      expect(plural('ru', 4, forms)).toBe(few);
      expect(plural('ru', 5, forms)).toBe(many);
      expect(plural('ru', 11, forms)).toBe(many);
      expect(plural('ru', 21, forms)).toBe(one);
      expect(plural('ru', 22, forms)).toBe(few);
      expect(plural('ru', 24, forms)).toBe(few);
      expect(plural('ru', 25, forms)).toBe(many);
    }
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
    expect(ru).toBe(new Intl.NumberFormat('ru', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(0.685));
  });

  test('formatPercent never collapses tiny/near-1 fractions and guards non-finite', () => {
    expect(formatPercent('ru', 0.0001)).toBe('<0,1 %');
    expect(formatPercent('en', 0.0001)).toBe('<0.1%');
    expect(formatPercent('ru', 0.9999)).toBe('>99,9 %');
    expect(formatPercent('en', 0.9999)).toBe('>99.9%');
    expect(formatPercent('en', 0)).toBe('0.0%');
    expect(formatPercent('en', 1)).toBe('100.0%');
    expect(formatPercent('ru', NaN)).toBe('—');
    expect(formatPercent('en', Infinity)).toBe('—');
  });

  test('formatCount', () => {
    expect(formatCount('ru', 3, PLURAL_FORMS.slots.ru)).toBe('3 слота');
    expect(formatCount('en', 3, PLURAL_FORMS.slots.en)).toBe('3 slots');
    expect(formatCount('en', 1234)).toBe('1,234');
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
    expect(rarityLabel('Mythic', 'ru')).toBe('Мифическая');
    expect(rarityLabel('Mythic', 'en')).toBe('Mythic');
    expect(colorLabel('None', 'en')).toBe('Colorless');
    expect(colorLabel('None', 'ru')).toBe('Бесцветная');
    expect(slotPosition(12, 'ru')).toBe('столбец 3, ряд 3');
    expect(slotPosition(12, 'en')).toBe('column 3, row 3');
  });

  test('comboNeedsLabel RU gifted pluralization', () => {
    expect(comboNeedsLabel({ bee: 'Vector', count: 2, gifted: 1 }, 'ru')).toBe('2× Вектор · 1 подарочная');
    expect(comboNeedsLabel({ bee: 'Vector', count: 2, gifted: 2 }, 'ru')).toBe('2× Вектор · все подарочные');
    expect(comboNeedsLabel({ bee: 'Vector', count: 5, gifted: 5 }, 'ru')).toBe('5× Вектор · все подарочные');
    expect(comboNeedsLabel({ bee: 'Vector', count: 1, gifted: 1 }, 'ru')).toBe('1× Вектор · подарочная');
    expect(comboNeedsLabel({ bee: 'Vector', count: 3, gifted: 2 }, 'ru')).toBe('3× Вектор · 2 подарочные');
    expect(comboNeedsLabel({ bee: 'Vector', count: 3, gifted: 5 }, 'ru')).toBe('3× Вектор · все подарочные');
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
  test('langFromUrlParam is case/whitespace tolerant', () => {
    expect(langFromUrlParam('?lang=ru')).toBe('ru');
    expect(langFromUrlParam('lang=en&x=1')).toBe('en');
    expect(langFromUrlParam('?lang=RU')).toBe('ru');
    expect(langFromUrlParam('?lang=%20En%20')).toBe('en');
    expect(langFromUrlParam('?lang=fr')).toBeNull();
    expect(langFromUrlParam('')).toBeNull();
  });

  test('detectBrowserLang respects q-weights and exact primary subtags', () => {
    expect(detectBrowserLang(['ru-RU'])).toBe('ru');
    expect(detectBrowserLang(['rune'])).toBe('en');
    expect(detectBrowserLang(['fr-FR;q=1.0', 'ru-RU;q=0.1', 'en-US;q=0.9'])).toBe('en');
    expect(detectBrowserLang(['ru-RU;q=0.9', 'en-US;q=0.9'])).toBe('ru');
    expect(detectBrowserLang(['en-US;q=0.2', 'ru;q=0.8'])).toBe('ru');
    expect(detectBrowserLang(['ru;q=0', 'en;q=0.5'])).toBe('en');
    expect(detectBrowserLang(['RU_ru;q=0.7', 'en-US;q=0.3'])).toBe('ru');
    expect(detectBrowserLang([])).toBe('en');
  });

  test('detectLang precedence: ?lang= → stored → navigator → en', () => {
    const get = (v: string | null) => () => v;
    expect(detectLang('?lang=en', get('ru'), ['ru-RU'])).toBe('en');
    expect(detectLang('?lang=RU', get('en'), ['en-US'])).toBe('ru');
    expect(detectLang('', get('ru'), ['en-US'])).toBe('ru');
    expect(detectLang('', get(' RU '), ['en-US'])).toBe('ru');
    expect(detectLang('', get(null), ['ru-RU', 'en-US'])).toBe('ru');
    expect(detectLang('', get(null), ['fr-FR', 'en-US'])).toBe('en');
    expect(detectLang('', get(null), [])).toBe('en');
    expect(detectLang('', () => { throw new Error('blocked'); }, ['ru'])).toBe('ru');
  });
});
