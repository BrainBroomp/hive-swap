import type { ActiveCombo } from '../lib/combos';
import type { Cell } from '../lib/hive';
import { countBees } from '../lib/hive';
import type { HiveId, SwapHint } from '../lib/uiTypes';
import { useI18n } from '../lib/i18n';
import { HiveBoard } from './HiveBoard';

interface HivePanelProps {
  id: HiveId;
  eyebrow: string;
  title: string;
  accent: 'current' | 'target';
  cells: Cell[];
  size: number;
  activeCombos: ActiveCombo[];
  selectedIdx: number | null;
  canUndo: boolean;
  canCopyFromCurrent: boolean;
  hint?: SwapHint | null;
  /** Number of combos buildable from this hive's existing bees (shown on the "Combos from my bees" button). */
  possibleCombosCount?: number;
  onShowPossibleCombos?: () => void;
  onUndo: () => void;
  onClearAll: () => void;
  onOpenImport: () => void;
  onOpenNatro: () => void;
  onGiftAll: () => void;
  onCopyFromCurrent: () => void;
  onCellClick: (idx: number, e: React.MouseEvent) => void;
  onCellContextMenu: (idx: number, e: React.MouseEvent) => void;
  onCellDrop: (idx: number, e: React.DragEvent) => void;
  onCellDragStart: (idx: number, e: React.DragEvent) => void;
  onOpenCombo: (code: string) => void;
}

export function HivePanel({
  id,
  eyebrow,
  title,
  accent,
  cells,
  size,
  activeCombos,
  selectedIdx,
  canUndo,
  canCopyFromCurrent,
  hint = null,
  possibleCombosCount = 0,
  onShowPossibleCombos,
  onUndo,
  onClearAll,
  onOpenImport,
  onOpenNatro,
  onGiftAll,
  onCopyFromCurrent,
  onCellClick,
  onCellContextMenu,
  onCellDrop,
  onCellDragStart,
  onOpenCombo,
}: HivePanelProps) {
  const { t } = useI18n();
  const filled = countBees(cells, size);
  let giftedCount = 0;
  for (let i = 0; i < size; i++) {
    if (cells[i]?.gifted) giftedCount++;
  }
  const allGifted = filled > 0 && giftedCount === filled;

  return (
    <section className={`hive-card hive-${accent}`} id={`${id}-hive-card`} aria-label={title}>
      <header className="hive-head">
        <div className="hive-head-text">
          <div className="eyebrow">{eyebrow}</div>
          <h2>{title}</h2>
          <div className="hive-meta">
            <span>{t(`${size} слотов`, `${size} slots`)}</span>
            <span className="dot-sep">·</span>
            <span>{t(`${filled} пчёл`, `${filled} bees`)}</span>
            {allGifted && (
              <>
                <span className="dot-sep">·</span>
                <span className="meta-gifted">★ {t('все подарочные', 'all gifted')}</span>
              </>
            )}
            <span className="dot-sep">·</span>
            <span className={activeCombos.length ? 'meta-combo-on' : ''}>
              {activeCombos.length
                ? t(`комбо: ${activeCombos.length}`, `combos: ${activeCombos.length}`)
                : t('комбо: 0', 'combos: 0')}
            </span>
          </div>
        </div>
        <div className="hive-actions">
          <button
            type="button"
            className="btn btn-gold btn-sm"
            onClick={onOpenImport}
            title={t('Загрузить скриншот хайва и распознать пчёл', 'Upload a hive screenshot and recognize the bees')}
          >
            <CameraIcon /> {t('Из скриншота', 'From screenshot')}
          </button>
          <button
            type="button"
            className="btn btn-natro btn-sm"
            onClick={onOpenNatro}
            title={t(
              'Natro Macro: импорт списка пчёл и экспорт этого хайва в формате Natro',
              'Natro Macro: import a bee list and export this hive in Natro format',
            )}
          >
            ⇅ Natro
          </button>
          <button
            type="button"
            className={`btn btn-ghost btn-sm gift-all-btn ${allGifted ? 'is-on' : ''}`}
            onClick={onGiftAll}
            disabled={filled === 0}
            aria-pressed={allGifted}
            title={
              allGifted
                ? t('Все пчёлы уже подарочные — нажмите, чтобы снять отметку', 'All bees are gifted — press to remove the mark')
                : t('Одарить всех пчёл в хайве ★ (подарочность можно снять повторным нажатием)', 'Mark every bee in the hive as gifted ★ (press again to undo)')
            }
          >
            ★ {t('Одарить всех', 'Gift all')}
          </button>
          {canCopyFromCurrent && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onCopyFromCurrent}
              title={t('Скопировать текущий хайв в целевой', 'Copy the current hive into the target hive')}
            >
              ↑ {t('Взять из текущего', 'Take from current')}
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={onUndo}
            disabled={!canUndo}
            title={t('Отменить последнее действие', 'Undo the last action')}
            aria-label={t('Отменить', 'Undo')}
          >
            ↶
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            onClick={onClearAll}
            title={t('Очистить хайв', 'Clear the hive')}
            aria-label={t('Очистить хайв', 'Clear the hive')}
          >
            ✕
          </button>
        </div>
      </header>

      <div className="hive-board-wrap">
        <HiveBoard
          cells={cells}
          size={size}
          combos={activeCombos}
          interactive
          selected={selectedIdx}
          hint={hint}
          onCellClick={onCellClick}
          onCellContextMenu={onCellContextMenu}
          onCellDrop={onCellDrop}
          onCellDragStart={onCellDragStart}
          ariaLabel={t(`${title}: интерактивная сетка хайва`, `${title}: interactive hive grid`)}
        />
      </div>

      <div className="hive-hint">
        {t(
          'Клик — поставить кисть · ПКМ — стереть · перетащите пчёлку на другую ячейку, чтобы поменять местами',
          'Click — paint with brush · RMB — erase · drag a bee onto another cell to swap them',
        )}
      </div>

      <footer className="hive-combos">
        {activeCombos.length === 0 ? (
          <div className="hive-combos-empty">
            <span className="combo-dot combo-dot-off" />
            {t('Активных комбо нет', 'No active combos')}
          </div>
        ) : (
          <>
            <div className="hive-combos-title">
              {t(`Активные комбо · ${activeCombos.length}`, `Active combos · ${activeCombos.length}`)}
            </div>
            <div className="combo-chips">
              {activeCombos.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  className="combo-chip combo-chip-solid"
                  style={{ ['--cc' as string]: c.color }}
                  onClick={() => onOpenCombo(c.code)}
                  title={`${c.combo.name} (${c.code}) — ${c.combo.effect.join('; ')}`}
                >
                  <span className="combo-dot" style={{ background: c.color }} />
                  <span>{c.combo.name}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {onShowPossibleCombos && (
          <button
            type="button"
            className="btn btn-sm hive-possible-btn"
            onClick={onShowPossibleCombos}
            disabled={filled === 0}
            title={
              filled === 0
                ? t('Сначала заполните текущий хайв', 'Fill the current hive first')
                : t(
                    'Показать комбо, которые можно собрать только из пчёл этого хайва — ничего не добавляя и не убирая',
                    'Show combos that can be built from this hive’s bees only — nothing added or removed',
                  )
            }
          >
            🧩 {t('Комбо из моих пчёл', 'Combos from my bees')}
            <span className="hive-possible-count">{possibleCombosCount}</span>
          </button>
        )}
      </footer>
    </section>
  );
}

function CameraIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1-1.6h6.6l1 1.6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-8Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12.5" r="3.2" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
