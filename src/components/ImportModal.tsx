import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, PointerEvent as ReactPointerEvent } from 'react';
import { BEES, BEE_BY_ID, MUTATION_BY_ID, MUTATION_GROUPS, RARITY_ORDER } from '../data/bees';
import type { Rarity } from '../data/bees';
import type { Cell } from '../lib/hive';
import { cellCenter, cloneCells, emptyCells, hexPoints } from '../lib/hive';
import {
  COLOR_MID,
  COLOR_OK,
  autoDetectGrid,
  colorCheckBucket,
  colorCheckForBee,
  defaultGrid,
  recognizeGrid,
} from '../lib/recognize';
import type { CellRecognition, ColorCheck, GridParams } from '../lib/recognize';
import { BEE_ICON } from '../lib/beeAssets';
import type { ToastKind } from '../lib/uiTypes';
import { beeName, colorLabel, mutationName, rarityLabel, slotPosition, useI18n } from '../lib/i18n';

interface ImportModalProps {
  hiveTitle: string;
  size: number;
  onClose: () => void;
  onApply: (cells: Cell[]) => void;
  onToast: (text: string, kind?: ToastKind) => void;
}

type Step = 'upload' | 'calibrate' | 'review';

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  cx0: number;
  cy0: number;
  rectW: number;
  rectH: number;
}

function rgbCss(c: [number, number, number]): string {
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

type SimLevel = 'ok' | 'mid' | 'bad';
const simLevel = (v: number): SimLevel => (v >= COLOR_OK ? 'ok' : v >= COLOR_MID ? 'mid' : 'bad');
const levelMark = (lvl: SimLevel): string => (lvl === 'ok' ? '✓' : lvl === 'mid' ? '≈' : '✕');
const bucketClass = (b: 'match' | 'mid' | 'bad'): string => (b === 'match' ? 'ok' : b === 'mid' ? 'mid' : 'bad');

const RARITY_FILTER_LABELS: Record<Rarity, [string, string]> = {
  Common: ['Обычные', 'Common'],
  Rare: ['Редкие', 'Rare'],
  Epic: ['Эпические', 'Epic'],
  Legendary: ['Легендарные', 'Legendary'],
  Mythic: ['Мифические', 'Mythic'],
  Event: ['Ивентовые', 'Event'],
};

/** Searchable rarity words (stems in EN + RU) so "мифик", "mythic", "легенд", "эпик"… all find bees. */
const RARITY_HAY: Record<Rarity, string> = {
  Common: 'common обычн обычная',
  Rare: 'rare редк редкая',
  Epic: 'epic эпик эпическая',
  Legendary: 'legendary легенд легендарная',
  Mythic: 'mythic мифик мифическая',
  Event: 'event ивент ивентовая ивентовые',
};

export function ImportModal({ hiveTitle, size, onClose, onApply, onToast }: ImportModalProps) {
  const { t, lang } = useI18n();
  const rows = Math.round(size / 5);
  const [step, setStep] = useState<Step>('upload');
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const [grid, setGrid] = useState<GridParams | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const [recs, setRecs] = useState<(CellRecognition | null)[]>(() => new Array(50).fill(null));
  const [edited, setEdited] = useState<(Cell | null)[]>(() => emptyCells());
  const [manual, setManual] = useState<boolean[]>(() => new Array(50).fill(false));
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [autoNext, setAutoNext] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(true);
  // Review search: bee picker (query + rarity) and the slot finder (query + filter).
  const [beeQuery, setBeeQuery] = useState('');
  const [beeRarity, setBeeRarity] = useState<Rarity | 'all'>('all');
  const [slotQuery, setSlotQuery] = useState('');
  const [slotFilter, setSlotFilter] = useState<'all' | 'problems'>('all');

  const fileRef = useRef<HTMLInputElement>(null);
  const urlRef = useRef<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const paletteSearchRef = useRef<HTMLInputElement>(null);
  const paletteRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const loadFile = useCallback(
    (file: File) => {
      if (!file.type.startsWith('image/')) {
        onToast(
          t(
            'Это не изображение. Нужен PNG/JPG/WebP со скриншотом хайва.',
            'That is not an image. A PNG/JPG/WebP screenshot of the hive is required.',
          ),
          'warn',
        );
        return;
      }
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(file);
      urlRef.current = url;
      const image = new Image();
      image.onload = () => {
        setImg(image);
        setImgUrl(url);
        setFileName(file.name || t('скриншот из буфера', 'clipboard screenshot'));
        setNatural({ w: image.naturalWidth, h: image.naturalHeight });
        setGrid(autoDetectGrid(image, rows));
        setRecs(new Array(50).fill(null));
        setEdited(emptyCells());
        setManual(new Array(50).fill(false));
        setSelectedIdx(null);
        setBeeQuery('');
        setBeeRarity('all');
        setSlotQuery('');
        setSlotFilter('all');
        setPaletteOpen(true);
        setStep('calibrate');
        setBusy(false);
      };
      image.onerror = () => onToast(t('Не удалось открыть изображение', 'Could not open the image'), 'warn');
      image.src = url;
    },
    [onToast, rows, t],
  );

  // Paste an image from the clipboard (Ctrl+V) while the modal is open.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (step !== 'upload') return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const it of items) {
        if (it.kind === 'file' && it.type.startsWith('image/')) {
          const f = it.getAsFile();
          if (f) {
            e.preventDefault();
            loadFile(f);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [loadFile, step]);

  const onDropFile = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) loadFile(f);
  };

  // ------------------------------------------------------------------ grid drag
  const onSvgPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (step !== 'calibrate' || !grid || !svgRef.current) return;
    if (e.button !== 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      cx0: grid.cx,
      cy0: grid.cy,
      rectW: rect.width,
      rectH: rect.height,
    };
  };
  const onSvgPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId || !grid) return;
    const dx = ((e.clientX - d.startX) / d.rectW) * natural.w;
    const dy = ((e.clientY - d.startY) / d.rectH) * natural.h;
    setGrid({ ...grid, cx: d.cx0 + dx, cy: d.cy0 + dy });
  };
  const onSvgPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
  };

  const runRecognition = async () => {
    if (!img || !grid) return;
    setBusy(true);
    setProgress(0);
    try {
      const { recs: r, edited: e } = await recognizeGrid(img, grid, size, (done, total) => setProgress(done / total));
      setRecs(r);
      setEdited(e);
      setManual(new Array(50).fill(false));
      const firstProblem = (() => {
        for (let i = 0; i < size; i++) {
          const x = r[i];
          if (!x || x.status !== 'ok') return i;
        }
        return null;
      })();
      setSelectedIdx(firstProblem ?? (size > 0 ? 0 : null));
      setStep('review');
    } catch (err) {
      console.error(err);
      onToast(t('Ошибка распознавания. Попробуйте ещё раз.', 'Recognition failed. Please try again.'), 'warn');
    } finally {
      setBusy(false);
    }
  };

  const pickForSelected = (bee: string) => {
    if (selectedIdx == null) return;
    const idx = selectedIdx;
    setEdited((prev) => {
      const next = prev.slice();
      const cur = next[idx];
      next[idx] = { bee, gifted: cur?.gifted ?? false, mutation: cur?.mutation ?? null };
      return next;
    });
    setManual((prev) => {
      const next = prev.slice();
      next[idx] = true;
      return next;
    });
    if (autoNext) advanceToNextProblem(idx);
  };

  const updateSelected = (fn: (c: Cell) => Cell) => {
    if (selectedIdx == null) return;
    setEdited((prev) => {
      const next = prev.slice();
      next[selectedIdx] = fn(next[selectedIdx] ?? null);
      return next;
    });
    setManual((prev) => {
      if (prev[selectedIdx]) return prev;
      const next = prev.slice();
      next[selectedIdx] = true;
      return next;
    });
  };

  const isResolved = (i: number) => manual[i] || recs[i]?.status === 'ok';
  const slotStatus = (i: number): 'ok' | 'check' | 'none' => {
    if (isResolved(i)) return 'ok';
    return recs[i]?.status === 'check' && edited[i] ? 'check' : 'none';
  };

  const advanceToNextProblem = (from: number) => {
    for (let k = 1; k <= size; k++) {
      const j = (from + k) % size;
      if (!isResolved(j)) {
        setSelectedIdx(j);
        return;
      }
    }
    setSelectedIdx(null);
  };

  const nextProblem = () => {
    const start = selectedIdx == null ? -1 : selectedIdx;
    for (let k = 1; k <= size; k++) {
      const j = (start + k) % size;
      if (!isResolved(j)) {
        setSelectedIdx(j);
        return;
      }
    }
    onToast(t('Спорных ячеек больше нет — можно применять', 'No uncertain cells left — ready to apply'), 'ok');
  };

  // Previous / next slot (wraps around; with nothing selected picks the first / last slot).
  const stepSlot = useCallback(
    (delta: number) => {
      setSelectedIdx((cur) => {
        if (size <= 0) return cur;
        if (cur == null) return delta >= 0 ? 0 : size - 1;
        return (cur + delta + size) % size;
      });
    },
    [size],
  );

  // Opens the bee picker and focuses its search field (also bound to the "/" key).
  const focusBeeSearch = useCallback(() => {
    setPaletteOpen(true);
    window.requestAnimationFrame(() => {
      paletteRef.current?.scrollIntoView({ block: 'nearest' });
      paletteSearchRef.current?.focus();
      paletteSearchRef.current?.select();
    });
  }, []);

  const summary = useMemo(() => {
    let ok = 0;
    let check = 0;
    let none = 0;
    for (let i = 0; i < size; i++) {
      const st = slotStatus(i);
      if (st === 'ok') ok++;
      else if (st === 'check') check++;
      else none++;
    }
    return { ok, check, none, total: size, problem: check + none };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manual, recs, edited, size]);

  // Slots shown in the slot finder: filtered by status and by the query
  // (slot number, bee name in EN/RU, gifted ★, mutation, empty).
  const slotList = useMemo(() => {
    const tokens = slotQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out: number[] = [];
    for (let i = 0; i < size; i++) {
      if (slotFilter === 'problems' && isResolved(i)) continue;
      if (tokens.length) {
        const cell = edited[i];
        const bee = cell ? BEE_BY_ID[cell.bee] : null;
        const mut = cell?.mutation ? MUTATION_BY_ID[cell.mutation] : null;
        const hay = [
          cell
            ? `${cell.bee} ${bee?.ru ?? ''} ${bee ? RARITY_HAY[bee.rarity] : ''} bee пчела пчёлка слот slot`
            : 'пусто empty слот slot',
          cell?.gifted ? '★ gifted подарочная пчёлка' : '',
          mut ? `${mut.id} ${mut.ru} ${mut.en}` : '',
        ]
          .join(' ')
          .toLowerCase();
        const match = tokens.every((tok) => {
          if (/^\d+$/.test(tok)) {
            const n = parseInt(tok, 10);
            if (n >= 1 && n <= size) return n === i + 1;
            return String(i + 1).includes(tok);
          }
          return hay.includes(tok);
        });
        if (!match) continue;
      }
      out.push(i);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotQuery, slotFilter, edited, manual, recs, size, lang]);

  // Bees shown in the review palette: search by EN/RU name, rarity, colour.
  const paletteFiltered = useMemo(() => {
    const tokens = beeQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return BEES.filter((b) => {
      if (beeRarity !== 'all' && b.rarity !== beeRarity) return false;
      if (!tokens.length) return true;
      const hay = `${b.id} ${b.ru} ${b.rarity} ${b.rarityRu} ${RARITY_HAY[b.rarity]} ${colorLabel(b.color, lang)} bee пчела пчёлка`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [beeQuery, beeRarity, lang]);

  const rarityFilters: { value: Rarity | 'all'; label: string }[] = [
    { value: 'all', label: t('Все', 'All') },
    ...RARITY_ORDER.map((r) => ({ value: r as Rarity | 'all', label: t(...RARITY_FILTER_LABELS[r]) })),
  ];

  // Review keyboard shortcuts: "/" focuses the bee search, Alt+←/→ walks slots.
  useEffect(() => {
    if (step !== 'review' || busy) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing =
        !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if (typing) return;
      if (e.key === '/') {
        e.preventDefault();
        focusBeeSearch();
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSlot(-1);
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        stepSlot(1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, busy, focusBeeSearch, stepSlot]);

  const filledCount = useMemo(() => {
    let n = 0;
    for (let i = 0; i < size; i++) if (edited[i]) n++;
    return n;
  }, [edited, size]);

  const selRec = selectedIdx != null ? recs[selectedIdx] : null;
  const selCell = selectedIdx != null ? edited[selectedIdx] : null;

  const selPreview = useMemo(() => {
    if (!img || !grid || selectedIdx == null) return null;
    const { x, y } = cellCenter(selectedIdx, rows, grid);
    const c = document.createElement('canvas');
    c.width = 132;
    c.height = 132;
    const ctx = c.getContext('2d')!;
    const s = 0.8 * grid.ch;
    ctx.fillStyle = '#20160a';
    ctx.fillRect(0, 0, 132, 132);
    ctx.drawImage(img, x - s / 2, y - s / 2, s, s, 0, 0, 132, 132);
    return c.toDataURL('image/png');
  }, [img, grid, selectedIdx, rows]);

  // Colour check for the bee selected in the review panel: compares the bee
  // colour and the cell ("box") colour on the screenshot with the reference
  // templates of the chosen bee.
  const selColor = useMemo(() => {
    if (!img || !grid || selectedIdx == null || !selCell) return null;
    const { x, y } = cellCenter(selectedIdx, rows, grid);
    return colorCheckForBee(img, x, y, grid.ch, selCell.bee);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, grid, selectedIdx, selCell?.bee, rows]);

  const apply = () => {
    const out = cloneCells(edited);
    onApply(out);
  };

  const overlayCells = useMemo(() => {
    if (!grid) return [];
    const W = grid.cw / 0.75;
    const H = grid.ch;
    const out: { idx: number; points: string; x: number; y: number }[] = [];
    for (let idx = 0; idx < size; idx++) {
      const { x, y } = cellCenter(idx, rows, grid);
      out.push({ idx, points: hexPoints(x, y, W, H), x, y });
    }
    return out;
  }, [grid, rows, size]);

  const cwRange = useMemo(() => {
    return { min: Math.max(8, natural.w * 0.012), max: Math.max(40, natural.w * 0.22), step: 0.5 };
  }, [natural.w]);
  const chRange = useMemo(() => {
    return { min: Math.max(8, natural.h * 0.018), max: Math.max(40, natural.h * 0.28), step: 0.5 };
  }, [natural.h]);

  // Colour check for every suggestion of the selected cell (for the dots in
  // the suggestion buttons) — same bee + box logic as the main colour panel.
  const suggColors = useMemo(() => {
    if (!img || !grid || selectedIdx == null || !selRec) return null;
    const { x, y } = cellCenter(selectedIdx, rows, grid);
    const map: Record<string, ColorCheck | null> = {};
    for (const s of selRec.top) map[s.bee] = colorCheckForBee(img, x, y, grid.ch, s.bee);
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, grid, selectedIdx, rows, selRec]);

  // Overall colour verdict: the bee colour AND the box (rarity cell) colour
  // must both match; if either is clearly off the cell is flagged.
  const colorVerdict = (() => {
    if (selColor == null) return null;
    const bucket = colorCheckBucket(selColor.beeSim, selColor.boxSim);
    if (bucket === 'match') {
      return {
        cls: 'is-match',
        icon: '✓',
        text: t('цвет пчелы и бокс совпадают', 'bee color and box match'),
      };
    }
    if (bucket === 'mid') {
      return {
        cls: 'is-mid',
        icon: '≈',
        text: t('совпадает частично — проверьте', 'partly matches — double-check'),
      };
    }
    const beeBad = selColor.beeSim < COLOR_MID;
    const boxBad = selColor.boxSim < COLOR_MID;
    const text =
      beeBad && boxBad
        ? t('цвет пчелы и бокс не совпадают', 'bee color and box differ')
        : beeBad
          ? t('цвет пчелы не совпадает', 'bee color differs')
          : t('цвет бокса не совпадает', 'box color differs');
    return { cls: 'is-bad', icon: '!', text };
  })();

  // ---------------------------------------------------------------------------
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="modal import-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t(`Импорт скриншота: ${hiveTitle}`, `Screenshot import: ${hiveTitle}`)}
      >
        <header className="modal-head">
          <div>
            <div className="eyebrow">{t(`Импорт из скриншота · ${hiveTitle}`, `Screenshot import · ${hiveTitle}`)}</div>
            <h2>
              {step === 'upload' && t('Загрузите скриншот хайва', 'Upload a hive screenshot')}
              {step === 'calibrate' && t('Совместите сетку с сотами', 'Align the grid with the cells')}
              {step === 'review' && t('Проверьте распознанных пчёл', 'Review the recognized bees')}
            </h2>
          </div>
          <div className="modal-head-right">
            <span className="badge">{t(`${size} слотов · ${rows} рядов`, `${size} slots · ${rows} rows`)}</span>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              disabled={busy}
              title={t('Закрыть', 'Close')}
              aria-label={t('Закрыть', 'Close')}
            >
              ✕
            </button>
          </div>
        </header>

        {/* ---------------------------------------------------------- UPLOAD */}
        {step === 'upload' && (
          <div className="modal-body">
            <div className="shot-guide" role="note">
              <div className="shot-guide-title">
                <span className="shot-guide-emoji" aria-hidden="true">
                  📸
                </span>
                {t('Как сделать скриншот, чтобы пчёлы распознались', 'How to take a screenshot so bees are recognized')}
              </div>
              <ol className="shot-guide-steps">
                <li>
                  <span className="shot-step-no">1</span>
                  <span>
                    <b>{t('Снимите все биквипы с пчёл', 'Take off all beequips from your bees')}</b>
                    <span className="shot-step-sub">
                      {t(
                        'Биквипы (шляпы, цветы, инструменты) закрывают морды пчёл, и распознавание ошибается.',
                        'Bequips (hats, flowers, instruments) cover bee faces and make recognition guess wrong.',
                      )}
                    </span>
                  </span>
                </li>
                <li>
                  <span className="shot-step-no">2</span>
                  <span>
                    <b>
                      {t(
                        'Войдите в просмотр хайва (Hive View) и сделайте скриншот всего экрана',
                        'Enter Hive View and take a screenshot of the whole screen',
                      )}
                    </b>
                    <span className="shot-step-sub">
                      {t(
                        'Не одного окна и не части экрана — нужен весь экран целиком, как в игре.',
                        'Not a single window or a part of the screen — the full screen, straight from the game.',
                      )}
                    </span>
                  </span>
                </li>
                <li>
                  <span className="shot-step-no">3</span>
                  <span>
                    <b>{t('Не обрезайте хайв и заранее выберите число слотов', 'Do not crop the hive and pick the slot count first')}</b>
                    <span className="shot-step-sub">
                      {t(
                        'Число слотов (25–50) выбирается вверху планировщика — сетка построится по нижним рядам.',
                        'Pick the slot count (25–50) at the top of the planner — the grid is built from the bottom rows.',
                      )}
                    </span>
                  </span>
                </li>
              </ol>
            </div>

            <div
              className={`dropzone ${dragOver ? 'is-over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDropFile}
              onClick={() => fileRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click();
              }}
            >
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) loadFile(f);
                  e.target.value = '';
                }}
              />
              <div className="dropzone-icon">
                <svg width="46" height="46" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M4 15.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5M12 4v11m0-11L8 8m4-4 4 4"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <h3>{t('Перетащите скриншот сюда', 'Drop the screenshot here')}</h3>
              <p>
                {lang === 'ru' ? (
                  <>
                    или <span className="link-like">выберите файл</span>, или вставьте из буфера обмена (<kbd>Ctrl</kbd>+
                    <kbd>V</kbd>)
                  </>
                ) : (
                  <>
                    or <span className="link-like">choose a file</span>, or paste from the clipboard (<kbd>Ctrl</kbd>+
                    <kbd>V</kbd>)
                  </>
                )}
              </p>
              <p className="muted small">
                {t(
                  'Лучше всего — полный скриншот вида хайва, как в игре (PNG, JPG, WebP). Картинка обрабатывается только в вашем браузере и никуда не загружается.',
                  'Best is a full Hive View screenshot straight from the game (PNG, JPG, WebP). The image is processed only in your browser and never uploaded.',
                )}
              </p>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------- CALIBRATE */}
        {step === 'calibrate' && img && imgUrl && grid && (
          <div className="modal-body cal-body">
            <div className="cal-stage-wrap">
              <div className="cal-stage">
                <img
                  src={imgUrl}
                  alt={t('Скриншот хайва', 'Hive screenshot')}
                  draggable={false}
                  className="cal-img"
                />
                <svg
                  ref={svgRef}
                  className="cal-svg"
                  viewBox={`0 0 ${natural.w} ${natural.h}`}
                  preserveAspectRatio="none"
                  onPointerDown={onSvgPointerDown}
                  onPointerMove={onSvgPointerMove}
                  onPointerUp={onSvgPointerUp}
                  onPointerCancel={onSvgPointerUp}
                >
                  {overlayCells.map(({ idx, points, x, y }) => (
                    <g key={idx}>
                      <polygon
                        points={points}
                        fill="rgba(255, 216, 74, 0.10)"
                        stroke="rgba(255,255,255,0.92)"
                        strokeWidth={2}
                        vectorEffect="non-scaling-stroke"
                        strokeLinejoin="round"
                      />
                      <circle
                        cx={x}
                        cy={y}
                        r={Math.max(2, grid.ch * 0.045)}
                        fill="rgba(255, 216, 74, 0.95)"
                        stroke="#1c1206"
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                      />
                      <text
                        x={x}
                        y={y - grid.ch * 0.22}
                        textAnchor="middle"
                        fontSize={Math.max(9, grid.ch * 0.2)}
                        fill="#fff"
                        stroke="#1c1206"
                        strokeWidth={Math.max(2, grid.ch * 0.045)}
                        paintOrder="stroke"
                        fontWeight={700}
                        style={{ pointerEvents: 'none', userSelect: 'none' }}
                      >
                        {idx + 1}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
              <div className="cal-caption">
                <span className="file-chip">{fileName}</span>
                <span className="muted small">
                  {natural.w}×{natural.h} px ·{' '}
                  {t('тяните сетку мышкой, размер — ползунками справа', 'drag the grid with the mouse, resize with the sliders on the right')}
                </span>
              </div>
            </div>

            <aside className="cal-controls">
              <div className="cal-tip">
                {lang === 'ru' ? (
                  <>
                    Двигайте <b>всю сетку</b>, потянув мышкой по картинке. Белые шестиугольники должны лечь ровно на
                    золотые соты хайва. Номера на сетке — это номера слотов (1 — нижний левый).
                  </>
                ) : (
                  <>
                    Drag the <b>whole grid</b> by pulling the mouse over the picture. The white hexagons should sit right
                    on the golden hive cells. Numbers on the grid are slot numbers (1 — bottom-left).
                  </>
                )}
              </div>
              <label className="slider-row">
                <span>
                  {t('Шаг колонок', 'Column step')} <b>{grid.cw.toFixed(1)} px</b>
                </span>
                <input
                  type="range"
                  min={cwRange.min}
                  max={cwRange.max}
                  step={cwRange.step}
                  value={Math.min(cwRange.max, Math.max(cwRange.min, grid.cw))}
                  onChange={(e) => {
                    const cw = Number(e.target.value);
                    setGrid({ ...grid, cw });
                  }}
                />
              </label>
              <label className="slider-row">
                <span>
                  {t('Шаг рядов', 'Row step')} <b>{grid.ch.toFixed(1)} px</b>
                </span>
                <input
                  type="range"
                  min={chRange.min}
                  max={chRange.max}
                  step={chRange.step}
                  value={Math.min(chRange.max, Math.max(chRange.min, grid.ch))}
                  onChange={(e) => {
                    const ch = Number(e.target.value);
                    setGrid({ ...grid, ch });
                  }}
                />
              </label>
              <div className="row gap-8 wrap">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setGrid(autoDetectGrid(img, rows))}>
                  {t('Автоопределение', 'Auto-detect')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setGrid(defaultGrid(natural.w, natural.h, rows))}
                >
                  {t('По центру картинки', 'Center of image')}
                </button>
              </div>
              <div className="cal-note muted small">
                {t(
                  'Подсказка: если хайв на 25–45 слотов, закройте окно и выберите нужное число слотов вверху планировщика — сетка построится по нижним рядам.',
                  'Tip: if the hive has 25–45 slots, close the window and pick the slot count at the top of the planner — the grid is built from the bottom rows.',
                )}
              </div>

              {busy && (
                <div className="progress-box">
                  <div className="progress-label">
                    {t(`Распознаём пчёлок… ${Math.round(progress * 100)}%`, `Recognizing bees… ${Math.round(progress * 100)}%`)}
                  </div>
                  <div className="progress-bar">
                    <div className="progress-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                </div>
              )}

              <div className="cal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setStep('upload')} disabled={busy}>
                  ← {t('Другой скриншот', 'Another screenshot')}
                </button>
                <button type="button" className="btn btn-primary" onClick={runRecognition} disabled={busy}>
                  {busy ? t('Распознаём…', 'Recognizing…') : t('Распознать пчёлок →', 'Recognize bees →')}
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* ---------------------------------------------------------- REVIEW */}
        {step === 'review' && img && imgUrl && grid && (
          <div className="modal-body rev-body">
            <div className="rev-topline">
              <div className="rev-summary">
                <span className="rev-pill rev-ok">✓ {t('уверенно', 'confident')}: {summary.ok}</span>
                <span className="rev-pill rev-check">? {t('проверить', 'check')}: {summary.check}</span>
                <span className="rev-pill rev-none">✕ {t('не распознано', 'not recognized')}: {summary.none}</span>
                <label className="check-label">
                  <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
                  {t('подсветить только спорные', 'highlight only uncertain cells')}
                </label>
              </div>
              <div className="rev-top-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep('calibrate')} disabled={busy}>
                  ← {t('Сетка', 'Grid')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={runRecognition} disabled={busy}>
                  {busy
                    ? t(`Распознаём… ${Math.round(progress * 100)}%`, `Recognizing… ${Math.round(progress * 100)}%`)
                    : t('↻ Распознать заново', '↻ Re-run recognition')}
                </button>
                <button type="button" className="btn btn-primary" onClick={apply} disabled={busy || filledCount === 0}>
                  {t(`Применить к хайву (${filledCount})`, `Apply to hive (${filledCount})`)}
                </button>
              </div>
            </div>

            <div className="rev-grid">
              <div className="rev-stage-wrap">
                <div className="rev-stage">
                  <img
                    src={imgUrl}
                    alt={t('Скриншот хайва', 'Hive screenshot')}
                    draggable={false}
                    className="rev-img"
                  />
                  <svg className="rev-svg" viewBox={`0 0 ${natural.w} ${natural.h}`} preserveAspectRatio="none">
                    {overlayCells.map(({ idx, points, x, y }) => {
                      const status = slotStatus(idx);
                      const selected = selectedIdx === idx;
                      const dimmed = onlyProblems && status === 'ok' && !selected;
                      const stroke = status === 'ok' ? '#4ade80' : status === 'check' ? '#fbbf24' : '#f87171';
                      const fill =
                        status === 'ok'
                          ? 'rgba(74,222,128,0.10)'
                          : status === 'check'
                            ? 'rgba(251,191,36,0.24)'
                            : 'rgba(248,113,113,0.24)';
                      return (
                        <g
                          key={idx}
                          className="rev-cell"
                          data-idx={idx}
                          data-slot={idx + 1}
                          onClick={() => setSelectedIdx(idx)}
                          style={{ cursor: 'pointer' }}
                        >
                          <polygon
                            points={points}
                            fill={selected ? 'rgba(255,255,255,0.20)' : dimmed ? 'rgba(0,0,0,0.45)' : fill}
                            stroke={selected ? '#ffffff' : stroke}
                            strokeWidth={selected ? 4 : 2}
                            vectorEffect="non-scaling-stroke"
                            strokeLinejoin="round"
                            opacity={dimmed ? 0.55 : 1}
                          />
                          <text
                            x={x}
                            y={y + grid.ch * 0.02}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fontSize={Math.max(10, grid.ch * 0.28)}
                            fill={selected ? '#fff' : dimmed ? 'rgba(255,255,255,0.45)' : '#fff'}
                            stroke="#1c1206"
                            strokeWidth={Math.max(2, grid.ch * 0.055)}
                            paintOrder="stroke"
                            fontWeight={800}
                            style={{ pointerEvents: 'none', userSelect: 'none' }}
                          >
                            {idx + 1}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
                <div className="cal-caption">
                  <span className="rev-legend">
                    <i className="lg lg-ok" /> {t('уверенно', 'confident')}
                  </span>
                  <span className="rev-legend">
                    <i className="lg lg-check" /> {t('проверьте', 'check')}
                  </span>
                  <span className="rev-legend">
                    <i className="lg lg-none" /> {t('не распознано', 'not recognized')}
                  </span>
                  <span className="muted small">
                    {t(
                      'Кликните по ячейке на скриншоте, чтобы исправить пчёлку справа.',
                      'Click a cell on the screenshot to fix its bee on the right.',
                    )}
                  </span>
                </div>

                <div className="rev-slots" role="group" aria-label={t('Список слотов и поиск', 'Slot list and search')}>
                  <div className="rev-slots-bar">
                    <button
                      type="button"
                      className="icon-btn rev-slot-step"
                      onClick={() => stepSlot(-1)}
                      title={t('Предыдущий слот (Alt+←)', 'Previous slot (Alt+←)')}
                      aria-label={t('Предыдущий слот', 'Previous slot')}
                    >
                      ‹
                    </button>
                    <span className="rev-slot-pos" aria-live="polite">
                      {selectedIdx == null
                        ? t(`Слот не выбран · всего ${size}`, `No slot selected · ${size} total`)
                        : t(`Слот ${selectedIdx + 1} из ${size}`, `Slot ${selectedIdx + 1} of ${size}`)}
                    </span>
                    <button
                      type="button"
                      className="icon-btn rev-slot-step"
                      onClick={() => stepSlot(1)}
                      title={t('Следующий слот (Alt+→)', 'Next slot (Alt+→)')}
                      aria-label={t('Следующий слот', 'Next slot')}
                    >
                      ›
                    </button>
                    <label className="rev-slot-search-wrap">
                      <span className="visually-hidden">{t('Поиск по слотам', 'Search slots')}</span>
                      <input
                        className="input input-sm rev-slot-search"
                        type="search"
                        value={slotQuery}
                        onChange={(e) => setSlotQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (slotList.length > 0) setSelectedIdx(slotList[0]);
                          } else if (e.key === 'Escape') {
                            e.stopPropagation();
                            e.nativeEvent.stopImmediatePropagation();
                            if (slotQuery) setSlotQuery('');
                            else (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        placeholder={t('Поиск: номер слота или пчёлка (Vector, Вектор)…', 'Find: slot number or bee (Vector, Вектор)…')}
                        aria-label={t('Поиск по слотам: номер или пчёлка', 'Search slots: number or bee')}
                      />
                    </label>
                    <div className="rev-slot-filters" role="group" aria-label={t('Фильтр слотов', 'Slot filter')}>
                      <button
                        type="button"
                        className={`chip chip-xs ${slotFilter === 'all' ? 'is-active' : ''}`}
                        onClick={() => setSlotFilter('all')}
                      >
                        {t('Все', 'All')} <span className="chip-n">{size}</span>
                      </button>
                      <button
                        type="button"
                        className={`chip chip-xs ${slotFilter === 'problems' ? 'is-active' : ''}`}
                        onClick={() => setSlotFilter('problems')}
                      >
                        {t('Спорные', 'Uncertain')} <span className="chip-n">{summary.problem}</span>
                      </button>
                    </div>
                  </div>
                  <div className="rev-slot-list">
                    {slotList.length === 0 ? (
                      <div className="rev-slot-empty muted small">
                        {t('Ничего не найдено — измените запрос или фильтр.', 'Nothing matches — change the query or filter.')}
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => {
                            setSlotQuery('');
                            setSlotFilter('all');
                          }}
                        >
                          {t('Сбросить', 'Reset')}
                        </button>
                      </div>
                    ) : (
                      slotList.map((i) => {
                        const st = slotStatus(i);
                        const cell = edited[i];
                        const sel = selectedIdx === i;
                        const name = cell ? beeName(cell.bee, lang) : t('пусто', 'empty');
                        const statusText =
                          st === 'ok'
                            ? manual[i]
                              ? t('выбрано вручную', 'chosen manually')
                              : t('уверенно', 'confident')
                            : st === 'check'
                              ? t('проверить', 'check')
                              : t('не распознано', 'not recognized');
                        return (
                          <button
                            key={i}
                            type="button"
                            className={`rev-slot-chip is-${st} ${sel ? 'is-selected' : ''}`}
                            data-slot={i + 1}
                            onClick={() => setSelectedIdx(i)}
                            title={t(
                              `Слот ${i + 1} (${slotPosition(i, lang)}) · ${name}${cell?.gifted ? ' ★' : ''} · ${statusText}`,
                              `Slot ${i + 1} (${slotPosition(i, lang)}) · ${name}${cell?.gifted ? ' ★' : ''} · ${statusText}`,
                            )}
                          >
                            <span className="rev-slot-no">{i + 1}</span>
                            {cell ? (
                              <img src={BEE_ICON[cell.bee]} alt="" />
                            ) : (
                              <span className="rev-slot-empty-ico" aria-hidden="true">
                                —
                              </span>
                            )}
                            <span className="rev-slot-mark" aria-hidden="true">
                              {st === 'ok' ? '✓' : st === 'check' ? '?' : '✕'}
                            </span>
                            {cell?.gifted && (
                              <span className="rev-slot-star" aria-hidden="true">
                                ★
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              <aside className="rev-panel">
                {selectedIdx == null ? (
                  <div className="rev-no-sel">
                    <div className="plan-empty-icon">✓</div>
                    <h3>{t('Все ячейки проверены', 'All cells checked')}</h3>
                    <p className="muted">
                      {t(
                        'Если всё верно, нажмите «Применить к хайву». Можно кликнуть любую ячейку на скриншоте, чтобы изменить её вручную.',
                        'If everything looks right, press “Apply to hive”. You can click any cell on the screenshot to edit it by hand.',
                      )}
                    </p>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={nextProblem}>
                      {t('Найти спорную ячейку', 'Find an uncertain cell')}
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="rev-sel-head">
                      <div>
                        <div className="rev-sel-title">
                          {t(`Слот ${selectedIdx + 1}`, `Slot ${selectedIdx + 1}`)}
                          <span className="muted small"> · {slotPosition(selectedIdx, lang)}</span>
                        </div>
                        <div className="rev-sel-status">
                          {manual[selectedIdx] ? (
                            <span className="rev-pill rev-ok">{t('выбрано вручную', 'chosen manually')}</span>
                          ) : selRec?.status === 'ok' ? (
                            <span className="rev-pill rev-ok">
                              {t('распознано уверенно', 'confident match')} · {Math.round(selRec.score * 100)}%
                            </span>
                          ) : selRec?.status === 'check' && selRec.bee ? (
                            <span className="rev-pill rev-check">
                              {t('под вопросом', 'uncertain')} · {Math.round(selRec.score * 100)}%
                            </span>
                          ) : (
                            <span className="rev-pill rev-none">{t('не распознано', 'not recognized')}</span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={nextProblem}
                        title={t('Перейти к следующей спорной ячейке', 'Jump to the next uncertain cell')}
                      >
                        {t('Спорная →', 'Uncertain →')}
                      </button>
                    </div>

                    <div className="rev-compare">
                      <div className="rev-preview">
                        <div className="rev-preview-label">{t('На скриншоте', 'In screenshot')}</div>
                        {selPreview && <img src={selPreview} alt={t('Фрагмент скриншота', 'Screenshot crop')} />}
                      </div>
                      <div className="rev-preview">
                        <div className="rev-preview-label">{t('В хайве', 'In hive')}</div>
                        <div className="rev-picked">
                          {selCell ? (
                            <>
                              <img src={BEE_ICON[selCell.bee]} alt="" className="rev-picked-icon" />
                              <div>
                                <div className="rev-picked-name">{beeName(selCell.bee, lang)}</div>
                                <div className="muted small">
                                  {selCell.bee}
                                  {selCell.gifted ? ' · ★' : ''}
                                </div>
                              </div>
                            </>
                          ) : (
                            <span className="muted">{t('пусто', 'empty')}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {selCell && selColor && colorVerdict && (() => {
                      const beeLvl = simLevel(selColor.beeSim);
                      const boxLvl = simLevel(selColor.boxSim);
                      return (
                        <div className={`rev-color ${colorVerdict.cls}`}>
                          <div className="rev-color-head">
                            <span className="rev-label">
                              {t('Проверка цвета: пчела + бокс', 'Color check: bee + box')}
                            </span>
                            <span className="rev-color-verdict">
                              {colorVerdict.icon} {colorVerdict.text}
                            </span>
                          </div>
                          <div className="rev-color-rows">
                            <div className="rev-color-row" title={t('на скриншоте → ожидается', 'in screenshot → expected')}>
                              <span className="rev-color-row-label">{t('Пчела', 'Bee')}</span>
                              <span className="swatch-pair">
                                <i style={{ background: rgbCss(selColor.cropBee) }} />
                                <span className="swatch-arrow" aria-hidden="true">
                                  →
                                </span>
                                <i style={{ background: rgbCss(selColor.expectedBee) }} />
                              </span>
                              <span className="swatch-score">
                                <b>{Math.round(selColor.beeSim * 100)}%</b>
                              </span>
                              <span className={`rev-color-mark is-${beeLvl}`}>{levelMark(beeLvl)}</span>
                            </div>
                            <div
                              className="rev-color-row"
                              title={t('цвет соты вокруг пчелы: на скриншоте → ожидается', 'cell color around the bee: in screenshot → expected')}
                            >
                              <span className="rev-color-row-label">{t('Бокс (редкость)', 'Box (rarity)')}</span>
                              <span className="swatch-pair">
                                <i style={{ background: rgbCss(selColor.cropBox) }} />
                                <span className="swatch-arrow" aria-hidden="true">
                                  →
                                </span>
                                <i style={{ background: rgbCss(selColor.expectedBox) }} />
                              </span>
                              <span className="swatch-score">
                                <b>{Math.round(selColor.boxSim * 100)}%</b>
                              </span>
                              <span className={`rev-color-mark is-${boxLvl}`}>{levelMark(boxLvl)}</span>
                            </div>
                          </div>
                          <div className="rev-color-note">
                            {t(
                              'Слева — цвет на скриншоте, справа — ожидаемый для выбранной пчелы. Если цвет пчелы или бокса (соты редкости) не сошёлся, пчелу может закрывать биквип или она распознана неверно — выберите её вручную.',
                              'Left is the color in the screenshot, right is what the chosen bee should look like. If the bee or box (rarity cell) color does not match, a beequip may cover the bee or it was recognized wrong — pick the bee by hand.',
                            )}
                          </div>
                        </div>
                      );
                    })()}
                    {selCell && !selColor && (
                      <div className="rev-color is-unknown">
                        <div className="rev-color-note">
                          {t(
                            `Для пчёлки «${beeName(selCell.bee, lang)}» пока нет эталонного шаблона цвета — ориентируйтесь на подсказки и сравнение со скриншотом.`,
                            `There is no color reference template for “${beeName(selCell.bee, lang)}” yet — rely on the suggestions and the screenshot crop.`,
                          )}
                        </div>
                      </div>
                    )}

                    {selRec && selRec.top.length > 0 && (
                      <div className="rev-suggest">
                        <div className="rev-label">{t('Подсказки распознавания', 'Recognition suggestions')}</div>
                        <div className="suggest-row">
                          {selRec.top.map((s) => {
                            const cc = suggColors?.[s.bee] ?? null;
                            const bucket = cc ? colorCheckBucket(cc.beeSim, cc.boxSim) : null;
                            const colorHint = cc
                              ? t(
                                  ` · пчела ${Math.round(cc.beeSim * 100)}%, бокс ${Math.round(cc.boxSim * 100)}%`,
                                  ` · bee ${Math.round(cc.beeSim * 100)}%, box ${Math.round(cc.boxSim * 100)}%`,
                                )
                              : '';
                            return (
                              <button
                                key={s.bee}
                                type="button"
                                className={`suggest-btn ${selCell?.bee === s.bee ? 'is-current' : ''}`}
                                onClick={() => pickForSelected(s.bee)}
                                title={`${beeName(s.bee, lang)} (${s.bee}) · ${Math.round(s.score * 100)}%${colorHint}${
                                  s.source === 'shape' ? t(' · по форме иконки', ' · by icon shape') : ''
                                }`}
                              >
                                <img src={BEE_ICON[s.bee]} alt="" />
                                <span className="suggest-name">{beeName(s.bee, lang)}</span>
                                <span className="suggest-score">{Math.round(s.score * 100)}%</span>
                                {bucket && (
                                  <span
                                    className={`suggest-color is-${bucketClass(bucket)}`}
                                    title={
                                      cc
                                        ? t(
                                            `цвет: пчела ${Math.round(cc.beeSim * 100)}% · бокс ${Math.round(cc.boxSim * 100)}%`,
                                            `color: bee ${Math.round(cc.beeSim * 100)}% · box ${Math.round(cc.boxSim * 100)}%`,
                                          )
                                        : undefined
                                    }
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="rev-controls">
                      <button
                        type="button"
                        className={`toggle-chip ${selCell?.gifted ? 'is-on' : ''}`}
                        onClick={() => updateSelected((c) => (c ? { ...c, gifted: !c.gifted } : c))}
                        aria-pressed={!!selCell?.gifted}
                        disabled={!selCell}
                      >
                        ★ {t('Подарочная', 'Gifted')}
                      </button>
                      <label className="dock-select">
                        <span>{t('Мутация', 'Mutation')}</span>
                        <select
                          value={selCell?.mutation ?? ''}
                          onChange={(e) => updateSelected((c) => (c ? { ...c, mutation: e.target.value || null } : c))}
                          disabled={!selCell}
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
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setEdited((prev) => {
                            const next = prev.slice();
                            next[selectedIdx] = null;
                            return next;
                          });
                          setManual((prev) => {
                            const next = prev.slice();
                            next[selectedIdx] = true;
                            return next;
                          });
                        }}
                        disabled={!selCell}
                      >
                        {t('Очистить слот', 'Clear slot')}
                      </button>
                    </div>

                    <label className="check-label rev-autonext">
                      <input type="checkbox" checked={autoNext} onChange={(e) => setAutoNext(e.target.checked)} />
                      {t('после выбора сразу переходить к следующей спорной ячейке', 'jump to the next uncertain cell right after picking')}
                    </label>
                  </>
                )}

                <div className="rev-palette" ref={paletteRef}>
                  <div className="rev-palette-head">
                    <button
                      type="button"
                      className="rev-palette-toggle"
                      onClick={() => setPaletteOpen((v) => !v)}
                      aria-expanded={paletteOpen}
                    >
                      {paletteOpen ? '▾' : '▸'}{' '}
                      {t(`Все пчёлки (${BEES.length}) — поставить в слот`, `All bees (${BEES.length}) — place into the slot`)}
                    </button>
                    <span className="rev-pal-target muted small">
                      {selectedIdx == null
                        ? t('слот не выбран', 'no slot selected')
                        : t(`→ слот ${selectedIdx + 1}`, `→ slot ${selectedIdx + 1}`)}
                    </span>
                  </div>
                  {paletteOpen && (
                    <>
                      <div className="rev-pal-search-row">
                        <input
                          ref={paletteSearchRef}
                          className="input input-sm rev-pal-search"
                          type="search"
                          value={beeQuery}
                          onChange={(e) => setBeeQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (selectedIdx != null && paletteFiltered.length > 0) pickForSelected(paletteFiltered[0].id);
                            } else if (e.key === 'Escape') {
                              e.stopPropagation();
                              e.nativeEvent.stopImmediatePropagation();
                              if (beeQuery) setBeeQuery('');
                              else (e.currentTarget as HTMLInputElement).blur();
                            }
                          }}
                          placeholder={t('Поиск пчёлки: Vector, Вектор, мифик…', 'Search bee: Vector, Вектор, mythic…')}
                          aria-label={t('Поиск пчёлки для выбранного слота', 'Search a bee for the selected slot')}
                        />
                        <kbd
                          className="rev-kbd"
                          title={t('Нажмите / в любом месте проверки, чтобы перейти к поиску пчёлки', 'Press / anywhere in review to jump to the bee search')}
                        >
                          /
                        </kbd>
                      </div>
                      <div className="rev-pal-rarity rarity-chips" role="group" aria-label={t('Редкость', 'Rarity')}>
                        {rarityFilters.map((r) => (
                          <button
                            key={r.value}
                            type="button"
                            className={`chip chip-xs ${beeRarity === r.value ? 'is-active' : ''}`}
                            onClick={() => setBeeRarity(r.value)}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                      {paletteFiltered.length === 0 ? (
                        <div className="rev-pal-empty muted small">
                          {t('Пчёлка не найдена.', 'No bee found.')}
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => {
                              setBeeQuery('');
                              setBeeRarity('all');
                            }}
                          >
                            {t('Сбросить поиск', 'Clear search')}
                          </button>
                        </div>
                      ) : (
                        <div className="rev-palette-grid">
                          {paletteFiltered.map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              className={`rev-pal-btn ${selCell?.bee === b.id ? 'is-current' : ''}`}
                              onClick={() => pickForSelected(b.id)}
                              title={`${beeName(b.id, lang)} (${b.id}) · ${rarityLabel(b.rarity, lang)}`}
                              disabled={selectedIdx == null}
                            >
                              <img src={BEE_ICON[b.id]} alt={beeName(b.id, lang)} />
                              <span>{beeName(b.id, lang)}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="rev-pal-foot muted small">
                        {t(
                          `Найдено: ${paletteFiltered.length} из ${BEES.length}${beeQuery || beeRarity !== 'all' ? ' · Enter — выбрать первую' : ''}`,
                          `Showing ${paletteFiltered.length} of ${BEES.length}${beeQuery || beeRarity !== 'all' ? ' · Enter picks the first' : ''}`,
                        )}
                        {selectedIdx == null && (
                          <span>
                            {' '}
                            · {t('сначала выберите слот на скриншоте или в списке слотов', 'select a slot on the screenshot or in the slot list first')}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </aside>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
