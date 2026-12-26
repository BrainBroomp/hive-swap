import { useMemo, useState } from 'react';
import type { DragEvent } from 'react';
import { BEES, BEE_BY_ID, MUTATION_BY_ID, MUTATION_GROUPS } from '../data/bees';
import type { Rarity } from '../data/bees';
import type { Cell } from '../lib/hive';
import { BEE_ICON } from '../lib/beeAssets';
import { MUTATION_COLORS, RARITY_COLOR } from '../lib/beeVisual';
import type { Brush, SelectedCell, Tool } from '../lib/uiTypes';
import { DRAG_BEE_MIME } from '../lib/uiTypes';
import { beeName, colorLabel, mutationName, rarityLabel, useI18n } from '../lib/i18n';

interface PaletteDockProps {
  tool: Tool;
  onToolChange: (t: Tool) => void;
  brush: Brush;
  onBrushChange: (b: Brush) => void;
  selected: SelectedCell | null;
  selectedCell: Cell;
  selectedHiveLabel: string;
  onSelectedCellChange: (updater: (c: Cell) => Cell) => void;
  onClearSelected: () => void;
  onDeselect: () => void;
}

export function PaletteDock({
  tool,
  onToolChange,
  brush,
  onBrushChange,
  selected,
  selectedCell,
  selectedHiveLabel,
  onSelectedCellChange,
  onClearSelected,
  onDeselect,
}: PaletteDockProps) {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState('');
  const [rarity, setRarity] = useState<Rarity | 'all'>('all');
  const [collapsed, setCollapsed] = useState(false);

  const rarityFilters: { value: Rarity | 'all'; label: string }[] = [
    { value: 'all', label: t('Все', 'All') },
    { value: 'Common', label: t('Обычные', 'Common') },
    { value: 'Rare', label: t('Редкие', 'Rare') },
    { value: 'Epic', label: t('Эпические', 'Epic') },
    { value: 'Legendary', label: t('Легендарные', 'Legendary') },
    { value: 'Mythic', label: t('Мифические', 'Mythic') },
    { value: 'Event', label: t('Ивентовые', 'Event') },
  ];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BEES.filter((b) => {
      if (rarity !== 'all' && b.rarity !== rarity) return false;
      if (!q) return true;
      return (
        b.id.toLowerCase().includes(q) ||
        b.ru.toLowerCase().includes(q) ||
        b.rarityRu.toLowerCase().includes(q) ||
        rarityLabel(b.rarity, lang).toLowerCase().includes(q) ||
        b.giftedDesc.toLowerCase().includes(q)
      );
    });
  }, [query, rarity, lang]);

  const brushBee = brush.bee ? BEE_BY_ID[brush.bee] : null;
  const selBee = selectedCell ? BEE_BY_ID[selectedCell.bee] : null;
  const selMut = selectedCell?.mutation ? MUTATION_BY_ID[selectedCell.mutation] : null;

  const pickBee = (id: string) => {
    onBrushChange({ ...brush, bee: id });
    onToolChange('brush');
  };

  const onPaletteDragStart = (e: DragEvent, bee: string) => {
    e.dataTransfer.setData(DRAG_BEE_MIME, bee);
    e.dataTransfer.setData('text/plain', bee);
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <section className={`dock ${collapsed ? 'is-collapsed' : ''}`} aria-label={t('Палитра и инструменты', 'Palette and tools')}>
      <div className="dock-top">
        <div className="dock-left">
          <div className="dock-title">
            <span className="dock-dot" />
            {t('Редактор хайва', 'Hive editor')}
          </div>
          <div className="seg" role="group" aria-label={t('Инструмент', 'Tool')}>
            <button
              type="button"
              className={`seg-btn ${tool === 'brush' ? 'is-active' : ''}`}
              onClick={() => onToolChange('brush')}
              title={t(
                'Кисть: кликните по ячейке, чтобы поставить выбранную пчёлку',
                'Brush: click a cell to place the selected bee',
              )}
            >
              {t('Кисть', 'Brush')}
            </button>
            <button
              type="button"
              className={`seg-btn ${tool === 'select' ? 'is-active' : ''}`}
              onClick={() => onToolChange('select')}
              title={t(
                'Выбор: кликните по ячейке, чтобы изменить подарок или мутацию',
                'Select: click a cell to edit its gifted status or mutation',
              )}
            >
              {t('Выбор', 'Select')}
            </button>
            <button
              type="button"
              className={`seg-btn ${tool === 'erase' ? 'is-active' : ''}`}
              onClick={() => onToolChange('erase')}
              title={t('Ластик: кликните по ячейке, чтобы очистить её', 'Eraser: click a cell to clear it')}
            >
              {t('Ластик', 'Eraser')}
            </button>
          </div>
          <div className="brush-chip" title={t('Текущая кисть', 'Current brush')}>
            {brushBee ? (
              <>
                <img src={BEE_ICON[brushBee.id]} alt="" />
                <span className="brush-name">{beeName(brushBee.id, lang)}</span>
              </>
            ) : (
              <span className="brush-empty">{t('Пчёлка не выбрана', 'No bee selected')}</span>
            )}
            {brush.gifted && (
              <span className="brush-star" title={t('Кисть ставит подарочных пчёл', 'The brush places gifted bees')}>
                ★
              </span>
            )}
          </div>
          <button
            type="button"
            className={`toggle-chip ${brush.gifted ? 'is-on' : ''}`}
            onClick={() => onBrushChange({ ...brush, gifted: !brush.gifted })}
            aria-pressed={brush.gifted}
            title={t(
              'Ставить подарочных пчёл (нужно для некоторых комбо)',
              'Place gifted bees (some combos require them)',
            )}
          >
            ★ {t('Подарочная', 'Gifted')}
          </button>
          <label className="dock-select" title={t('Группа мутации для кисти', 'Mutation group for the brush')}>
            <span>{t('Мутация', 'Mutation')}</span>
            <select
              value={brush.mutation ?? ''}
              onChange={(e) => onBrushChange({ ...brush, mutation: e.target.value || null })}
            >
              <option value="">{t('нет', 'none')}</option>
              {MUTATION_GROUPS.map((m) => (
                <option key={m.id} value={m.id}>
                  {mutationName(m.id, lang)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn btn-ghost btn-sm dock-collapse"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            title={collapsed ? t('Развернуть палитру', 'Expand the palette') : t('Свернуть палитру', 'Collapse the palette')}
          >
            {collapsed ? t('▲ Палитра', '▲ Palette') : t('▼ Свернуть', '▼ Collapse')}
          </button>
        </div>

        <div className="dock-filters">
          <input
            className="input input-sm"
            type="search"
            placeholder={t('Поиск пчёлки: Vector, Вектор, мифик…', 'Search bee: Vector, Precise, mythic…')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('Поиск пчёлки', 'Search bee')}
          />
          <div className="rarity-chips">
            {rarityFilters.map((r) => (
              <button
                key={r.value}
                type="button"
                className={`chip ${rarity === r.value ? 'is-active' : ''}`}
                onClick={() => setRarity(r.value)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {!collapsed && (
        <div className="dock-body">
          {selected && (
            <div className="cell-editor" role="group" aria-label={t('Выбранная ячейка', 'Selected cell')}>
              <div className="cell-editor-main">
                <span className="slot-pill">{t(`Слот ${selected.idx + 1}`, `Slot ${selected.idx + 1}`)}</span>
                <span className="muted small">{selectedHiveLabel}</span>
                {selBee ? (
                  <>
                    <img className="cell-editor-icon" src={BEE_ICON[selBee.id]} alt="" />
                    <span className="cell-editor-name">{beeName(selBee.id, lang)}</span>
                    <span className="muted small">({selBee.id})</span>
                  </>
                ) : (
                  <span className="cell-editor-empty">
                    {t('пусто — выберите пчёлку в палитре', 'empty — pick a bee in the palette')}
                  </span>
                )}
              </div>
              {selectedCell && (
                <div className="cell-editor-controls">
                  <button
                    type="button"
                    className={`toggle-chip ${selectedCell.gifted ? 'is-on' : ''}`}
                    onClick={() => onSelectedCellChange((c) => (c ? { ...c, gifted: !c.gifted } : c))}
                    aria-pressed={selectedCell.gifted}
                  >
                    ★ {t('Подарочная', 'Gifted')}
                  </button>
                  <label className="dock-select">
                    <span>{t('Мутация', 'Mutation')}</span>
                    <select
                      value={selectedCell.mutation ?? ''}
                      onChange={(e) =>
                        onSelectedCellChange((c) => (c ? { ...c, mutation: e.target.value || null } : c))
                      }
                      style={{
                        borderColor: selMut ? MUTATION_COLORS[selMut.id] : undefined,
                      }}
                    >
                      <option value="">{t('нет', 'none')}</option>
                      {MUTATION_GROUPS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {mutationName(m.id, lang)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={onClearSelected}>
                    {t('Очистить', 'Clear')}
                  </button>
                </div>
              )}
              <button
                type="button"
                className="icon-btn"
                onClick={onDeselect}
                title={t('Снять выделение', 'Deselect')}
                aria-label={t('Снять выделение', 'Deselect')}
              >
                ✕
              </button>
            </div>
          )}

          <div className="palette" role="listbox" aria-label={t('Пчёлы', 'Bees')}>
            {filtered.map((b) => {
              const active = brush.bee === b.id;
              const name = beeName(b.id, lang);
              return (
                <button
                  key={b.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`pal-item ${active ? 'is-active' : ''}`}
                  onClick={() => pickBee(b.id)}
                  draggable
                  onDragStart={(e) => onPaletteDragStart(e, b.id)}
                  title={`${name} (${b.id}) · ${rarityLabel(b.rarity, lang)} · ${colorLabel(b.color, lang)}${
                    b.giftedDesc ? ` · ★ ${b.giftedDesc}` : ''
                  }${b.abilities.length ? ` · ${t('Способности', 'Abilities')}: ${b.abilities.join(', ')}` : ''}`}
                  style={{ ['--rar' as string]: RARITY_COLOR[b.rarity] }}
                >
                  <img src={BEE_ICON[b.id]} alt={name} draggable={false} />
                  <span className="pal-name">{name}</span>
                  <span className="pal-dot" />
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="pal-empty">
                {t(
                  'Ничего не найдено. Попробуйте другой запрос или сбросьте фильтр редкости.',
                  'Nothing found. Try another query or reset the rarity filter.',
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {collapsed && (
        <div className="dock-collapsed-line">
          {brushBee ? (
            <>
              {t('Кисть', 'Brush')}: <img src={BEE_ICON[brushBee.id]} alt="" /> <b>{beeName(brushBee.id, lang)}</b>
              {brush.gifted ? ' ★' : ''}
              {brush.mutation ? ` · ${t('мутация', 'mutation')}: ${mutationName(brush.mutation, lang)}` : ''}
            </>
          ) : (
            t(
              'Палитра свёрнута — нажмите «▲ Палитра», чтобы выбрать пчёлку.',
              'Palette is collapsed — press “▲ Palette” to pick a bee.',
            )
          )}
        </div>
      )}
    </section>
  );
}
