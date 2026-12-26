import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILT_COMBOS,
  COMBOS,
  comboAvailability,
  comboFitsSize,
  comboNeeds,
  comboNeedsLabel,
  countBuildableCombos,
} from '../lib/combos';
import type { Combo } from '../lib/combos';
import type { Cell } from '../lib/hive';
import { BEE_BY_ID, MUTATION_BY_ID } from '../data/bees';
import { BEE_ICON } from '../lib/beeAssets';
import { ComboShape } from './ComboShape';
import { beeName, mutationName, useI18n } from '../lib/i18n';

interface ComboCatalogProps {
  current: Cell[];
  target: Cell[];
  size: number;
  activeCurrentCodes: Set<string>;
  activeTargetCodes: Set<string>;
  hasCurrent: boolean;
  focusCode: string | null;
  focusNonce: number;
  /** 'buildable' opens the catalog pre-filtered to combos buildable from the current hive's bees only. */
  presetMode: 'all' | 'buildable';
  presetNonce: number;
  onApply: (code: string) => void;
  onGoPlanner: () => void;
}

function comboMatchesQuery(combo: Combo, q: string): boolean {
  if (!q) return true;
  const hay = [
    combo.code,
    combo.name,
    combo.slug,
    ...combo.effect,
    ...combo.slots.map((s) => `${s.bee} ${BEE_BY_ID[s.bee]?.ru ?? ''} ${BEE_BY_ID[s.bee]?.id ?? ''}`),
    combo.mutation ? `${MUTATION_BY_ID[combo.mutation]?.ru ?? ''} ${MUTATION_BY_ID[combo.mutation]?.en ?? ''}` : '',
  ]
    .join(' ')
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((part) => hay.includes(part));
}

export function ComboCatalog({
  current,
  target,
  size,
  activeCurrentCodes,
  activeTargetCodes,
  hasCurrent,
  focusCode,
  focusNonce,
  presetMode,
  presetNonce,
  onApply,
  onGoPlanner,
}: ComboCatalogProps) {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState('');
  const [sizeFilter, setSizeFilter] = useState(0);
  const [giftedFilter, setGiftedFilter] = useState<'all' | 'yes' | 'no'>('all');
  const [mutationFilter, setMutationFilter] = useState<'all' | 'yes' | 'no'>('all');
  const [onlyBuildable, setOnlyBuildable] = useState(presetMode === 'buildable' && hasCurrent);
  const [sort, setSort] = useState<'default' | 'size' | 'name'>('default');
  const [highlight, setHighlight] = useState<string | null>(null);
  const highlightTimer = useRef<number | null>(null);

  // One-click preset from the "Combos from my bees" button: show buildable combos only.
  useEffect(() => {
    if (!presetNonce) return;
    setQuery('');
    setSizeFilter(0);
    setGiftedFilter('all');
    setMutationFilter('all');
    setSort('default');
    setOnlyBuildable(presetMode === 'buildable' && hasCurrent);
  }, [presetMode, presetNonce, hasCurrent]);

  const sizeFilters = [
    { value: 0, label: t('Любой размер', 'Any size') },
    { value: 3, label: t('3 пчелы', '3 bees') },
    { value: 4, label: t('4 пчелы', '4 bees') },
    { value: 5, label: t('5 пчёл', '5 bees') },
    { value: 6, label: t('6 пчёл', '6 bees') },
  ];

  useEffect(() => {
    if (!focusCode || !focusNonce) return;
    setQuery(focusCode);
    setSizeFilter(0);
    setGiftedFilter('all');
    setMutationFilter('all');
    setOnlyBuildable(false);
    setHighlight(focusCode);
    const tmr = window.setTimeout(() => {
      const el = document.getElementById(`combo-card-${focusCode}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    if (highlightTimer.current) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlight(null), 3200);
    return () => window.clearTimeout(tmr);
  }, [focusCode, focusNonce]);

  const availability = useMemo(() => {
    const map = new Map<string, ReturnType<typeof comboAvailability>>();
    for (const c of COMBOS) map.set(c.code, comboAvailability(c, current, size));
    return map;
  }, [current, size]);

  const buildableCount = useMemo(() => countBuildableCombos(current, size), [current, size]);

  const filtered = useMemo(() => {
    const list = BUILT_COMBOS.filter((b) => {
      const c = b.combo;
      if (!comboMatchesQuery(c, query)) return false;
      if (sizeFilter && c.slots.length !== sizeFilter) return false;
      const needGifted = c.slots.some((s) => s.gifted);
      if (giftedFilter === 'yes' && !needGifted) return false;
      if (giftedFilter === 'no' && needGifted) return false;
      if (mutationFilter === 'yes' && !c.mutation) return false;
      if (mutationFilter === 'no' && c.mutation) return false;
      if (onlyBuildable) {
        if (!comboFitsSize(c, size)) return false;
        if (!availability.get(c.code)?.buildable) return false;
      }
      return true;
    });
    if (sort === 'size') {
      list.sort((a, b) => b.slotCount - a.slotCount || a.index - b.index);
    } else if (sort === 'name') {
      list.sort((a, b) => a.combo.name.localeCompare(b.combo.name));
    }
    return list;
  }, [query, sizeFilter, giftedFilter, mutationFilter, onlyBuildable, sort, availability, size]);

  const resetFilters = () => {
    setQuery('');
    setSizeFilter(0);
    setGiftedFilter('all');
    setMutationFilter('all');
    setOnlyBuildable(false);
    setSort('default');
  };

  const anyFilter =
    !!query || sizeFilter !== 0 || giftedFilter !== 'all' || mutationFilter !== 'all' || onlyBuildable || sort !== 'default';

  return (
    <div className="catalog">
      <div className="catalog-head">
        <div>
          <div className="eyebrow">{t('Справочник · обновление 25.12.2026', 'Catalog · December 25, 2026 update')}</div>
          <h2>Hive Combo · {t('204 фигуры', '204 shapes')}</h2>
          <p className="catalog-lead">
            {lang === 'ru' ? (
              <>
                Сложите пчёл в нужную фигуру в любом месте хайва — комбо включится. Форму <b>нельзя поворачивать или
                отражать</b>, только сдвигать. Пчёлка может участвовать только в одном активном комбо. Нажмите «+ В цель»,
                чтобы собрать фигуру в целевом хайве (лишние пчёлы в цели потом можно поправить в конструкторе).
              </>
            ) : (
              <>
                Arrange bees into a shape anywhere in the hive and the combo activates. Shapes <b>cannot be rotated or
                mirrored</b> — only moved. A bee can take part in one active combo at a time. Press “+ To target” to stamp a
                shape into the target hive (extra bees can be fixed in the builder afterwards).
              </>
            )}
          </p>
        </div>
        <div className="catalog-stats">
          <div className="cat-stat">
            <b>204</b>
            <span>{t('комбо', 'combos')}</span>
          </div>
          <div className="cat-stat">
            <b>{buildableCount}</b>
            <span>{t('собираются из ваших пчёл', 'buildable from your bees')}</span>
          </div>
          <div className="cat-stat">
            <b>{activeTargetCodes.size}</b>
            <span>{t('активны в цели', 'active in target')}</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onGoPlanner}>
            {t('← К плану свапов', '← Back to swap plan')}
          </button>
        </div>
      </div>

      <div className="catalog-toolbar">
        <div className="catalog-search-row">
          <input
            className="input"
            type="search"
            placeholder={t(
              'Поиск: название, код (HC306), эффект, пчёлка (Vector / Вектор)…',
              'Search: name, code (HC306), effect, bee (Vector / Вектор)…',
            )}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('Поиск по комбо', 'Search combos')}
          />
          <select
            className="input input-select"
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            aria-label={t('Сортировка', 'Sorting')}
          >
            <option value="default">{t('Сортировка: по коду', 'Sort: by code')}</option>
            <option value="size">{t('Сначала большие', 'Largest first')}</option>
            <option value="name">{t('По названию (A→Z)', 'By name (A→Z)')}</option>
          </select>
        </div>
        <div className="catalog-filters">
          <div className="filter-group">
            <span className="filter-label">{t('Размер', 'Size')}</span>
            <div className="chips-row">
              {sizeFilters.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className={`chip ${sizeFilter === s.value ? 'is-active' : ''}`}
                  onClick={() => setSizeFilter(s.value)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <div className="filter-group">
            <span className="filter-label">{t('Подарок', 'Gifted')}</span>
            <div className="chips-row">
              <button
                type="button"
                className={`chip ${giftedFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setGiftedFilter('all')}
              >
                {t('Неважно', 'Any')}
              </button>
              <button
                type="button"
                className={`chip ${giftedFilter === 'no' ? 'is-active' : ''}`}
                onClick={() => setGiftedFilter('no')}
              >
                {t('Без подарочных', 'No gifted')}
              </button>
              <button
                type="button"
                className={`chip ${giftedFilter === 'yes' ? 'is-active' : ''}`}
                onClick={() => setGiftedFilter('yes')}
              >
                ★ {t('Нужны подарочные', 'Gifted required')}
              </button>
            </div>
          </div>
          <div className="filter-group">
            <span className="filter-label">{t('Мутация', 'Mutation')}</span>
            <div className="chips-row">
              <button
                type="button"
                className={`chip ${mutationFilter === 'all' ? 'is-active' : ''}`}
                onClick={() => setMutationFilter('all')}
              >
                {t('Неважно', 'Any')}
              </button>
              <button
                type="button"
                className={`chip ${mutationFilter === 'no' ? 'is-active' : ''}`}
                onClick={() => setMutationFilter('no')}
              >
                {t('Без мутации', 'No mutation')}
              </button>
              <button
                type="button"
                className={`chip ${mutationFilter === 'yes' ? 'is-active' : ''}`}
                onClick={() => setMutationFilter('yes')}
              >
                {t('С мутацией', 'With mutation')}
              </button>
            </div>
          </div>
          <div className="filter-group">
            <span className="filter-label">{t('Наличие', 'Availability')}</span>
            <div className="chips-row">
              <button
                type="button"
                className={`chip ${onlyBuildable ? 'is-active' : ''}`}
                onClick={() => setOnlyBuildable((v) => !v)}
                disabled={!hasCurrent}
                title={
                  hasCurrent
                    ? t(
                        'Показать только комбо, для которых в текущем хайве есть все пчёлы (с учётом подарка и мутации)',
                        'Show only combos whose bees are all present in the current hive (gifted status and mutations included)',
                      )
                    : t('Сначала заполните текущий хайв', 'Fill the current hive first')
                }
              >
                ✓ {t('Собираются из моих пчёл', 'Buildable from my bees')}
              </button>
              {anyFilter && (
                <button type="button" className="chip chip-reset" onClick={resetFilters}>
                  ✕ {t('Сбросить фильтры', 'Reset filters')}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {onlyBuildable && hasCurrent && (
        <div className="catalog-preset-banner" role="note">
          <span className="catalog-preset-ico" aria-hidden="true">
            🐝
          </span>
          <span className="catalog-preset-text">
            {lang === 'ru' ? (
              <>
                Показаны только комбо, которые можно собрать <b>только из пчёл текущего хайва</b> — ничего не добавляя и
                не убирая. Доступно <b>{buildableCount}</b> из {COMBOS.length}.
              </>
            ) : (
              <>
                Showing only combos you can build <b>from your current hive’s bees only</b> — nothing added or removed.{' '}
                <b>{buildableCount}</b> of {COMBOS.length} available.
              </>
            )}
          </span>
          <button type="button" className="chip chip-reset" onClick={resetFilters}>
            {t('Показать все 204', 'Show all 204')}
          </button>
        </div>
      )}

      <div className="catalog-result-line">
        {lang === 'ru' ? (
          <>
            Показано <b>{filtered.length}</b> из {COMBOS.length}
          </>
        ) : (
          <>
            Showing <b>{filtered.length}</b> of {COMBOS.length}
          </>
        )}
        {!hasCurrent && (
          <span className="muted">
            {' '}
            · {t('заполните текущий хайв, чтобы видеть, какие комбо вам доступны', 'fill the current hive to see which combos you can build')}
          </span>
        )}
        {hasCurrent && (
          <span className="muted">
            {' '}
            · {t('доступно из ваших пчёл', 'buildable from your bees')}: <b>{buildableCount}</b>{' '}
            {t(`(для хайва на ${size} слотов)`, `(for a ${size}-slot hive)`)}
          </span>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="catalog-empty">
          <div className="plan-empty-icon">🔍</div>
          <h3>{t('Ничего не найдено', 'Nothing found')}</h3>
          <p className="muted">
            {t('Попробуйте изменить запрос или сбросить фильтры.', 'Try changing the query or resetting the filters.')}
          </p>
          <button type="button" className="btn btn-ghost" onClick={resetFilters}>
            {t('Сбросить фильтры', 'Reset filters')}
          </button>
        </div>
      ) : (
        <div className="combo-grid">
          {filtered.map((b) => {
            const c = b.combo;
            const av = availability.get(c.code)!;
            const needs = comboNeeds(c);
            const fits = comboFitsSize(c, size);
            const mut = c.mutation ? MUTATION_BY_ID[c.mutation] : null;
            const inTarget = activeTargetCodes.has(c.code);
            const inCurrent = activeCurrentCodes.has(c.code);
            const needGifted = c.slots.some((s) => s.gifted);
            const missingMap = new Map<string, number>();
            for (const m of av.missing) missingMap.set(`${m.bee}|${m.gifted}`, m.count);
            const cardClass = [
              'combo-card',
              highlight === c.code ? 'is-highlight' : '',
              inTarget ? 'is-active-target' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <article key={c.code} id={`combo-card-${c.code}`} className={cardClass}>
                <div className="combo-card-top">
                  <div className="combo-shape-wrap" style={{ ['--cc' as string]: b.color }}>
                    <ComboShape combo={c} maxW={118} maxH={88} frame={b.color === '#ffffff' ? '#ffe08a' : b.color} />
                  </div>
                  <div className="combo-card-main">
                    <div className="combo-card-title-row">
                      <span className="combo-code">{c.code}</span>
                      <h3>{c.name}</h3>
                    </div>
                    <div className="combo-badges">
                      <span className="badge">
                        {lang === 'ru'
                          ? `${c.slots.length} ${c.slots.length >= 5 ? 'пчёл' : 'пчелы'}`
                          : `${c.slots.length} bees`}
                      </span>
                      {needGifted && <span className="badge badge-gifted">★ {t('нужны подарочные', 'gifted required')}</span>}
                      {mut && (
                        <span
                          className="badge badge-mut"
                          title={t(
                            `Требуется мутация группы «${mut.ru}» у всех пчёл фигуры`,
                            `Every bee of the shape needs the “${mut.en}” mutation group`,
                          )}
                        >
                          {t('мутация', 'mutation')}: {mutationName(mut.id, lang)}
                        </span>
                      )}
                      {inCurrent && <span className="badge badge-on">{t('активно сейчас', 'active now')}</span>}
                      {inTarget && <span className="badge badge-target">✓ {t('в цели', 'in target')}</span>}
                    </div>
                    <ul className="combo-effects" lang="en">
                      {c.effect.map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="combo-card-bottom">
                  <div className="combo-needs">
                    {needs.map((n) => {
                      const miss = missingMap.get(`${n.bee}|${n.gifted}`) ?? 0;
                      return (
                        <span
                          key={`${n.bee}|${n.gifted}`}
                          className={`need-chip ${miss > 0 ? 'is-missing' : ''}`}
                          title={`${comboNeedsLabel(n)}${miss > 0 ? t(` · не хватает ${miss}`, ` · missing ${miss}`) : ''}`}
                        >
                          <img src={BEE_ICON[n.bee]} alt="" />
                          <span>
                            {n.count}× {beeName(n.bee, lang)}
                            {n.gifted ? ' ★' : ''}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                  <div className="combo-card-actions">
                    {hasCurrent &&
                      (av.buildable ? (
                        <span className="avail avail-ok" title={t('Все нужные пчёлы есть в текущем хайве', 'All required bees are in the current hive')}>
                          ✓ {t('можно собрать из ваших', 'buildable from yours')}
                        </span>
                      ) : (
                        <span className="avail avail-no" title={av.missing.map(comboNeedsLabel).join(', ')}>
                          {t('не хватает', 'missing')}:{' '}
                          {av.missing
                            .map((m) => `${m.count}× ${beeName(m.bee, lang)}${m.gifted ? '★' : ''}`)
                            .join(', ')}
                        </span>
                      ))}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!fits}
                      onClick={() => onApply(c.code)}
                      title={
                        fits
                          ? t(
                              'Собрать фигуру в целевом хайве (выгодное размещение подберётся автоматически)',
                              'Stamp the shape into the target hive (the best placement is picked automatically)',
                            )
                          : t(`Фигура не помещается в хайв на ${size} слотов`, `The shape does not fit a ${size}-slot hive`)
                      }
                    >
                      + {t('В цель', 'To target')}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
