import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent, MouseEvent } from 'react';
import type { ActiveCombo } from '../lib/combos';
import type { Cell } from '../lib/hive';
import { BEE_BY_ID, MUTATION_BY_ID } from '../data/bees';
import { BEE_ICON } from '../lib/beeAssets';
import { MUTATION_COLORS, cellBackground } from '../lib/beeVisual';
import { COLS, cellKey, colRow } from '../lib/hive';
import { useI18n } from '../lib/i18n';
import type { SwapHint } from '../lib/uiTypes';

export const BASE_CELL_W = 124;
export const BASE_CELL_H = 86;
export const BASE_DX = 93;
export const BASE_BOARD_W = 4 * BASE_DX + BASE_CELL_W; // 496
export const BASE_STEP_Y = BASE_CELL_H;

interface HiveBoardProps {
  cells: Cell[];
  size: number;
  combos: ActiveCombo[];
  interactive?: boolean;
  selected?: number | null;
  highlight?: number[];
  hint?: SwapHint | null;
  showNumbers?: boolean;
  maxScale?: number;
  onCellClick?: (idx: number, e: MouseEvent) => void;
  onCellContextMenu?: (idx: number, e: MouseEvent) => void;
  onCellDrop?: (idx: number, e: DragEvent) => void;
  onCellDragStart?: (idx: number, e: DragEvent) => void;
  ariaLabel?: string;
  dimEmpty?: boolean;
}

export function HiveBoard({
  cells,
  size,
  combos,
  interactive = false,
  selected = null,
  highlight,
  hint = null,
  showNumbers = true,
  maxScale = 1,
  onCellClick,
  onCellContextMenu,
  onCellDrop,
  onCellDragStart,
  ariaLabel,
  dimEmpty = false,
}: HiveBoardProps) {
  const { t } = useI18n();
  const rows = Math.round(size / COLS);
  const baseH = rows * BASE_CELL_H + BASE_CELL_H / 2;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: maxScale, offsetX: 0 });
  const rawId = useId();
  const gradId = 'hint-grad-' + rawId.replace(/[^a-zA-Z0-9_-]/g, '');

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const s = Math.min(maxScale, w / BASE_BOARD_W);
      setFit({ scale: s, offsetX: Math.max(0, (w - BASE_BOARD_W * s) / 2) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [maxScale]);

  const comboByCell = new Map<number, string>();
  for (const c of combos) for (const idx of c.cells) comboByCell.set(idx, c.color);

  const hl = new Set(highlight ?? []);
  const [dragOver, setDragOver] = useState<number | null>(null);

  /** Centre of a cell in board base coordinates. */
  const centerOf = (idx: number): { x: number; y: number } => {
    const { col, row } = colRow(idx);
    return {
      x: col * BASE_DX + BASE_CELL_W / 2,
      y: BASE_CELL_H + (rows - 1 - row) * BASE_STEP_Y - (col % 2 === 1 ? BASE_CELL_H / 2 : 0),
    };
  };

  // Curved, double-headed arrow between the two hinted slots.
  const arrow = useMemo(() => {
    if (!hint || hint.showArrow === false || hint.a === hint.b) return null;
    const A = centerOf(hint.a);
    const B = centerOf(hint.b);
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.001) return null;
    const nx = -dy / d;
    const ny = dx / d;
    const bow = Math.min(52, Math.max(26, d * 0.24));
    const cx = (A.x + B.x) / 2 + nx * bow;
    const cy = (A.y + B.y) / 2 + ny * bow;
    const head = (P: { x: number; y: number }, C: { x: number; y: number }): string => {
      const ux = C.x - P.x;
      const uy = C.y - P.y;
      const len = Math.hypot(ux, uy) || 1;
      const u = { x: ux / len, y: uy / len };
      const perp = { x: -u.y, y: u.x };
      const tip = { x: P.x + u.x * 29, y: P.y + u.y * 29 };
      const base = { x: P.x + u.x * 46, y: P.y + u.y * 46 };
      const w = 9;
      return [
        `${tip.x.toFixed(1)},${tip.y.toFixed(1)}`,
        `${(base.x + perp.x * w).toFixed(1)},${(base.y + perp.y * w).toFixed(1)}`,
        `${(base.x - perp.x * w).toFixed(1)},${(base.y - perp.y * w).toFixed(1)}`,
      ].join(' ');
    };
    return {
      path: `M ${A.x.toFixed(1)} ${A.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${B.x.toFixed(1)} ${B.y.toFixed(1)}`,
      headA: head(A, { x: cx, y: cy }),
      headB: head(B, { x: cx, y: cy }),
      x1: A.x,
      y1: A.y,
      x2: B.x,
      y2: B.y,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hint, rows]);

  return (
    <div
      className="board-fit"
      ref={wrapRef}
      style={{ height: baseH * fit.scale }}
      role="img"
      aria-label={ariaLabel ?? t('Сетка хайва', 'Hive grid')}
    >
      <div
        className={`board ${hint ? 'has-hint' : ''}`}
        style={{
          width: BASE_BOARD_W,
          height: baseH,
          transform: `translateX(${fit.offsetX}px) scale(${fit.scale})`,
        }}
      >
        {Array.from({ length: size }, (_, idx) => {
          const col = idx % COLS;
          const row = Math.floor(idx / COLS);
          const x = col * BASE_DX;
          const y = BASE_CELL_H / 2 + (rows - 1 - row) * BASE_STEP_Y - (col % 2 === 1 ? BASE_CELL_H / 2 : 0);
          const cell = cells[idx] ?? null;
          const comboColor = comboByCell.get(idx);
          const bee = cell ? BEE_BY_ID[cell.bee] : undefined;
          const mut = cell?.mutation ? MUTATION_BY_ID[cell.mutation] : undefined;
          const isSelected = selected === idx;
          const isHl = hl.has(idx);
          const isEmpty = !cell;
          const hintRole = hint && hint.a === idx ? 'a' : hint && hint.b === idx ? 'b' : null;
          const cls = [
            'hex',
            isEmpty ? 'is-empty' : '',
            comboColor ? 'is-combo' : '',
            cell?.gifted ? 'is-gifted' : '',
            isSelected ? 'is-selected' : '',
            isHl ? 'is-hl' : '',
            hintRole === 'a' ? 'is-hint-a' : '',
            hintRole === 'b' ? 'is-hint-b' : '',
            interactive ? 'is-interactive' : '',
            dragOver === idx ? 'is-dragover' : '',
            dimEmpty && isEmpty ? 'is-dim' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const style = {
            left: x,
            top: y,
            width: BASE_CELL_W,
            height: BASE_CELL_H,
            '--frame': comboColor ?? undefined,
          } as CSSProperties;
          const title = cell
            ? t(
                `Слот ${idx + 1} (${col + 1}-й столбец, ${row + 1}-й ряд): ${bee?.ru ?? cell.bee} (${cell.bee})${
                  cell.gifted ? ' · подарочная ★' : ''
                }${mut ? ` · мутация: ${mut.ru}` : ''}`,
                `Slot ${idx + 1} (column ${col + 1}, row ${row + 1}): ${bee?.id ?? cell.bee} (${cell.bee})${
                  cell.gifted ? ' · gifted ★' : ''
                }${mut ? ` · mutation: ${mut.en}` : ''}`,
              )
            : t(`Слот ${idx + 1} — пусто`, `Slot ${idx + 1} — empty`);
          return (
            <div
              key={idx}
              className={cls}
              style={style}
              data-idx={idx}
              data-key={cellKey(cell)}
              title={title}
              draggable={interactive && !isEmpty}
              onClick={(e) => interactive && onCellClick?.(idx, e)}
              onContextMenu={(e) => {
                if (!interactive) return;
                onCellContextMenu?.(idx, e);
              }}
              onDragStart={(e) => {
                if (!interactive || isEmpty) {
                  e.preventDefault();
                  return;
                }
                onCellDragStart?.(idx, e);
              }}
              onDragOver={(e) => {
                if (!interactive) return;
                e.preventDefault();
                if (dragOver !== idx) setDragOver(idx);
              }}
              onDragLeave={() => {
                if (dragOver === idx) setDragOver(null);
              }}
              onDrop={(e) => {
                if (!interactive) return;
                e.preventDefault();
                setDragOver(null);
                onCellDrop?.(idx, e);
              }}
            >
              <div
                className="hex-inner"
                style={{ background: isEmpty ? undefined : cellBackground(cell!.bee) }}
              >
                {cell && (
                  <>
                    <img className="hex-face" src={BEE_ICON[cell.bee]} alt="" draggable={false} />
                    {showNumbers && <span className="hex-slotno">{idx + 1}</span>}
                    {cell.gifted && (
                      <span className="hex-gifted" title={t('Подарочная пчела', 'Gifted bee')}>
                        ★
                      </span>
                    )}
                    {mut && (
                      <span
                        className="hex-mut"
                        style={{ background: MUTATION_COLORS[mut.id] ?? '#a78bfa' }}
                        title={t(`Мутация: ${mut.ru}`, `Mutation: ${mut.en}`)}
                      >
                        {mut.short}
                      </span>
                    )}
                  </>
                )}
                {isEmpty && interactive && <span className="hex-plus">+</span>}
                {hintRole && (
                  <span
                    className={`hex-hint-badge hint-badge-${hintRole}`}
                    title={
                      hintRole === 'a'
                        ? t('Слот A — меняется местами с B', 'Slot A — swaps with B')
                        : t('Слот B — меняется местами с A', 'Slot B — swaps with A')
                    }
                  >
                    {hintRole.toUpperCase()}
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {arrow && (
          <svg
            className="board-hint-svg"
            width={BASE_BOARD_W}
            height={baseH}
            viewBox={`0 0 ${BASE_BOARD_W} ${baseH}`}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1={arrow.x1} y1={arrow.y1} x2={arrow.x2} y2={arrow.y2}>
                <stop offset="0" stopColor="#22d3ee" />
                <stop offset="1" stopColor="#fb7185" />
              </linearGradient>
            </defs>
            <path d={arrow.path} fill="none" stroke="#140c04" strokeWidth={10} strokeLinecap="round" opacity={0.85} />
            <path d={arrow.path} fill="none" stroke={`url(#${gradId})`} strokeWidth={5} strokeLinecap="round" />
            <polygon points={arrow.headA} fill={`url(#${gradId})`} stroke="#140c04" strokeWidth={2.5} strokeLinejoin="round" />
            <polygon points={arrow.headB} fill={`url(#${gradId})`} stroke="#140c04" strokeWidth={2.5} strokeLinejoin="round" />
          </svg>
        )}
      </div>
    </div>
  );
}
