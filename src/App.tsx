import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { DragEvent, MouseEvent } from 'react';
import { BEE_BY_ID } from './data/bees';
import { COMBOS, applyComboToCells, countBuildableCombos, findActiveCombos } from './lib/combos';
import type { Cell } from './lib/hive';
import { HIVE_SIZES, cloneCell, cloneCells, countBees, emptyCells } from './lib/hive';
import { planSwaps } from './lib/solver';
import { buildDemo } from './lib/demo';
import { loadPersisted, savePersisted } from './lib/storage';
import type { Brush, HiveId, SelectedCell, SwapHint, ToastKind, ToastMsg, Tool } from './lib/uiTypes';
import { DRAG_BEE_MIME, DRAG_CELL_MIME, cellDragPayload } from './lib/uiTypes';
import type { CellDragPayload } from './lib/uiTypes';
import { entriesToCells, hiveSizeForTotal } from './lib/natro';
import type { NatroEntry } from './lib/natro';
import { beeName, useI18n } from './lib/i18n';
import { HivePanel } from './components/HivePanel';
import { PlanPanel } from './components/PlanPanel';
import { PaletteDock } from './components/PaletteDock';
import { ComboCatalog } from './components/ComboCatalog';
import { HelpPage } from './components/HelpPage';
import { ImportModal } from './components/ImportModal';
import { NatroModal } from './components/NatroModal';

type Tab = 'planner' | 'combos' | 'help';

interface HivesState {
  size: number;
  current: Cell[];
  target: Cell[];
  history: { current: Cell[][]; target: Cell[][] };
}

type HivesAction =
  | { type: 'setSize'; size: number }
  | { type: 'edit'; hive: HiveId; fn: (prev: Cell[]) => Cell[] }
  | { type: 'setCells'; hive: HiveId; cells: Cell[] }
  | { type: 'importCells'; hive: HiveId; cells: Cell[]; size: number }
  | { type: 'giftAll'; hive: HiveId }
  | { type: 'undo'; hive: HiveId }
  | { type: 'swap'; hive: HiveId; a: number; b: number }
  | { type: 'copyCurrentToTarget' }
  | { type: 'clear'; hive: HiveId }
  | { type: 'resetAll' }
  | { type: 'loadDemo'; current: Cell[]; target: Cell[] };

const HISTORY_LIMIT = 40;

function pushHistory(list: Cell[][], cells: Cell[]): Cell[][] {
  return [...list.slice(-(HISTORY_LIMIT - 1)), cloneCells(cells)];
}

function updateHiveIn(state: HivesState, hive: HiveId, next: Cell[], record = true): HivesState {
  if (record) {
    return {
      ...state,
      [hive]: next,
      history: { ...state.history, [hive]: pushHistory(state.history[hive], state[hive]) },
    } as HivesState;
  }
  return { ...state, [hive]: next } as HivesState;
}

function hivesReducer(state: HivesState, action: HivesAction): HivesState {
  switch (action.type) {
    case 'setSize':
      return { ...state, size: action.size };
    case 'edit': {
      const prev = state[action.hive];
      const next = action.fn(prev);
      if (next === prev) return state;
      return updateHiveIn(state, action.hive, next, true);
    }
    case 'setCells':
      return updateHiveIn(state, action.hive, cloneCells(action.cells), true);
    case 'importCells': {
      const next = updateHiveIn(state, action.hive, cloneCells(action.cells), true);
      return { ...next, size: action.size };
    }
    case 'giftAll': {
      const prev = state[action.hive];
      let filled = 0;
      let gifted = 0;
      for (let i = 0; i < state.size; i++) {
        if (prev[i]) {
          filled++;
          if (prev[i]!.gifted) gifted++;
        }
      }
      if (filled === 0) return state;
      const makeGifted = gifted < filled;
      const next = prev.map((c, i) => (i < state.size && c ? { ...c, gifted: makeGifted } : c));
      return updateHiveIn(state, action.hive, next, true);
    }
    case 'undo': {
      const hist = state.history[action.hive];
      if (!hist.length) return state;
      const prev = hist[hist.length - 1];
      return {
        ...state,
        [action.hive]: prev,
        history: { ...state.history, [action.hive]: hist.slice(0, -1) },
      } as HivesState;
    }
    case 'swap': {
      if (action.a === action.b) return state;
      const prev = state[action.hive];
      const next = prev.slice();
      const tmp = next[action.a] ?? null;
      next[action.a] = next[action.b] ?? null;
      next[action.b] = tmp;
      return updateHiveIn(state, action.hive, next, true);
    }
    case 'copyCurrentToTarget': {
      return {
        ...state,
        target: cloneCells(state.current),
        history: { ...state.history, target: pushHistory(state.history.target, state.target) },
      };
    }
    case 'clear': {
      return updateHiveIn(state, action.hive, emptyCells(), true);
    }
    case 'resetAll':
      return { size: 50, current: emptyCells(), target: emptyCells(), history: { current: [], target: [] } };
    case 'loadDemo':
      return {
        size: 50,
        current: cloneCells(action.current),
        target: cloneCells(action.target),
        history: { current: [], target: [] },
      };
    default:
      return state;
  }
}

function initHives(): HivesState {
  const saved = loadPersisted();
  if (saved) {
    return { size: saved.size, current: saved.current, target: saved.target, history: { current: [], target: [] } };
  }
  return { size: 50, current: emptyCells(), target: emptyCells(), history: { current: [], target: [] } };
}

let toastSeq = 0;

export default function App() {
  const { t, lang, setLang } = useI18n();
  const [state, dispatch] = useReducer(hivesReducer, undefined, initHives);
  const [tab, setTab] = useState<Tab>('planner');
  const [tool, setTool] = useState<Tool>('brush');
  const [brush, setBrush] = useState<Brush>({ bee: null, gifted: false, mutation: null });
  const [selected, setSelected] = useState<SelectedCell | null>(null);
  const [importHive, setImportHive] = useState<HiveId | null>(null);
  const [natroHive, setNatroHive] = useState<HiveId | null>(null);
  const [hintStep, setHintStep] = useState<number | null>(null);
  const [comboFocus, setComboFocus] = useState<{ code: string | null; nonce: number }>({ code: null, nonce: 0 });
  const [catalogPreset, setCatalogPreset] = useState<{ mode: 'all' | 'buildable'; nonce: number }>({
    mode: 'all',
    nonce: 0,
  });
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const timers = useRef<number[]>([]);

  const pushToast = useCallback((text: string, kind: ToastKind = 'info') => {
    const id = ++toastSeq;
    setToasts((prev) => [...prev.slice(-2), { id, text, kind }]);
    const tmr = window.setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 4600);
    timers.current.push(tmr);
  }, []);

  useEffect(() => {
    return () => {
      timers.current.forEach((tmr) => window.clearTimeout(tmr));
    };
  }, []);

  useEffect(() => {
    savePersisted({ size: state.size, current: state.current, target: state.target });
  }, [state.size, state.current, state.target]);

  const activeCurrent = useMemo(() => findActiveCombos(state.current, state.size), [state.current, state.size]);
  const activeTarget = useMemo(() => findActiveCombos(state.target, state.size), [state.target, state.size]);
  const activeCurrentCodes = useMemo(() => new Set(activeCurrent.map((c) => c.code)), [activeCurrent]);
  const activeTargetCodes = useMemo(() => new Set(activeTarget.map((c) => c.code)), [activeTarget]);
  const plan = useMemo(() => planSwaps(state.current, state.target, state.size), [state.current, state.target, state.size]);
  const hasCurrent = countBees(state.current, state.size) > 0;
  // Combos that can be built from the current hive's bees only (nothing added or removed).
  const buildableCount = useMemo(() => countBuildableCombos(state.current, state.size), [state.current, state.size]);

  // Swap hint shown on the hives for the hovered / selected plan step.
  const hintCurrent = useMemo<SwapHint | null>(() => {
    if (hintStep == null || !plan.feasible) return null;
    const sw = plan.swaps[hintStep];
    if (!sw) return null;
    return { a: sw.a, b: sw.b, step: hintStep + 1, showArrow: true };
  }, [hintStep, plan]);
  const hintTarget = useMemo<SwapHint | null>(
    () => (hintCurrent ? { ...hintCurrent, showArrow: false } : null),
    [hintCurrent],
  );

  // ------------------------------------------------------------- navigation
  const switchTab = (next: Tab) => {
    setTab(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const openCatalog = () => {
    setComboFocus({ code: null, nonce: 0 });
    setCatalogPreset((p) => ({ mode: 'all', nonce: p.nonce + 1 }));
    switchTab('combos');
  };
  // One-click list of combos achievable with the current bees only (no bees added or removed).
  const openBuildableCombos = () => {
    if (!hasCurrent) {
      pushToast(
        t('Сначала заполните текущий хайв — тогда покажем комбо из ваших пчёл', 'Fill the current hive first — then we will show combos from your bees'),
        'info',
      );
      return;
    }
    setComboFocus({ code: null, nonce: 0 });
    setCatalogPreset((p) => ({ mode: 'buildable', nonce: p.nonce + 1 }));
    switchTab('combos');
  };
  const openCombo = (code: string) => {
    setComboFocus({ code, nonce: Date.now() });
    setCatalogPreset((p) => ({ mode: 'all', nonce: p.nonce + 1 }));
    switchTab('combos');
  };

  // ---------------------------------------------------------- hive editing
  const paintCell = (hive: HiveId, idx: number, bee: string) => {
    dispatch({
      type: 'edit',
      hive,
      fn: (prev) => {
        const cur = prev[idx];
        if (cur && cur.bee === bee && cur.gifted === brush.gifted && (cur.mutation ?? null) === (brush.mutation ?? null)) {
          return prev;
        }
        const next = prev.slice();
        next[idx] = { bee, gifted: brush.gifted, mutation: brush.mutation };
        return next;
      },
    });
  };

  const clearCell = (hive: HiveId, idx: number) => {
    dispatch({
      type: 'edit',
      hive,
      fn: (prev) => {
        if (!prev[idx]) return prev;
        const next = prev.slice();
        next[idx] = null;
        return next;
      },
    });
  };

  const handleToolChange = (toolNext: Tool) => {
    setTool(toolNext);
    if (toolNext !== 'select') setSelected(null);
  };

  const handleBrushChange = (b: Brush) => {
    setBrush(b);
    if (b.bee) setTool('brush');
  };

  const handleCellClick = (hive: HiveId, idx: number, e: MouseEvent) => {
    if (e.shiftKey) {
      clearCell(hive, idx);
      return;
    }
    if (tool === 'select') {
      setSelected({ hive, idx });
      return;
    }
    if (tool === 'erase') {
      clearCell(hive, idx);
      return;
    }
    if (!brush.bee) {
      pushToast(
        t(
          'Сначала выберите пчёлку в палитре внизу — потом кликайте по ячейкам',
          'Pick a bee in the palette below first, then click the cells',
        ),
        'info',
      );
      return;
    }
    paintCell(hive, idx, brush.bee);
  };

  const handleCellContextMenu = (hive: HiveId, idx: number, e: MouseEvent) => {
    e.preventDefault();
    clearCell(hive, idx);
  };

  const handleCellDragStart = (hive: HiveId, idx: number, e: DragEvent) => {
    e.dataTransfer.setData(DRAG_CELL_MIME, cellDragPayload(hive, idx));
    e.dataTransfer.setData('text/plain', `${hive}:${idx}`);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleCellDrop = (hive: HiveId, idx: number, e: DragEvent) => {
    const rawCell = e.dataTransfer.getData(DRAG_CELL_MIME);
    if (rawCell) {
      try {
        const payload = JSON.parse(rawCell) as CellDragPayload;
        if (payload.hive === hive) {
          dispatch({ type: 'swap', hive, a: payload.idx, b: idx });
          if (selected && selected.hive === hive) setSelected(null);
        } else {
          const srcCell = (payload.hive === 'current' ? state.current : state.target)[payload.idx] ?? null;
          if (!srcCell) return;
          dispatch({
            type: 'edit',
            hive,
            fn: (prev) => {
              const next = prev.slice();
              next[idx] = cloneCell(srcCell);
              return next;
            },
          });
          pushToast(
            t(
              `Скопировано из ${payload.hive === 'current' ? 'текущего' : 'целевого'} хайва: ${
                BEE_BY_ID[srcCell.bee]?.ru ?? srcCell.bee
              } → слот ${idx + 1}`,
              `Copied from the ${payload.hive === 'current' ? 'current' : 'target'} hive: ${beeName(
                srcCell.bee,
                lang,
              )} → slot ${idx + 1}`,
            ),
            'info',
          );
        }
        return;
      } catch {
        // fall through to palette drop
      }
    }
    const bee = e.dataTransfer.getData(DRAG_BEE_MIME) || e.dataTransfer.getData('text/plain');
    if (bee && BEE_BY_ID[bee]) {
      paintCell(hive, idx, bee);
    }
  };

  const handleSelectedCellChange = (updater: (c: Cell) => Cell) => {
    if (!selected) return;
    const { hive, idx } = selected;
    dispatch({
      type: 'edit',
      hive,
      fn: (prev) => {
        const next = prev.slice();
        next[idx] = updater(next[idx] ?? null);
        return next;
      },
    });
  };

  // -------------------------------------------------------------- top actions
  const changeSize = (nextSize: number) => {
    if (nextSize === state.size) return;
    if (nextSize < state.size) {
      let hidden = 0;
      for (let i = nextSize; i < 50; i++) {
        if (state.current[i] || state.target[i]) hidden++;
      }
      if (hidden > 0) {
        pushToast(
          t(
            `Слоты выше ${nextSize}-го скрыты из расчёта (не удалены — вернутся при увеличении хайва)`,
            `Slots above ${nextSize} are hidden from the calculation (not deleted — they return when you enlarge the hive)`,
          ),
          'info',
        );
      }
    }
    setSelected(null);
    dispatch({ type: 'setSize', size: nextSize });
  };

  const loadDemo = () => {
    const d = buildDemo();
    dispatch({ type: 'loadDemo', current: d.current, target: d.target });
    setSelected(null);
    setTool('brush');
    pushToast(
      t(
        'Пример загружен: 50 слотов, 8 комбо в цели. План — в панели «План свапов»',
        'Demo loaded: 50 slots, 8 combos in the target. The plan is in the “Swap plan” panel',
      ),
      'ok',
    );
  };

  const resetAll = () => {
    if (!window.confirm(t('Очистить оба хайва и вернуть настройки по умолчанию?', 'Clear both hives and reset everything to defaults?'))) return;
    dispatch({ type: 'resetAll' });
    setSelected(null);
    setTool('brush');
    pushToast(t('Всё очищено', 'Everything cleared'), 'info');
  };

  const copyCurrentToTarget = () => {
    if (countBees(state.current, state.size) === 0) {
      pushToast(t('Текущий хайв пуст — сначала заполните его', 'The current hive is empty — fill it first'), 'info');
      return;
    }
    dispatch({ type: 'copyCurrentToTarget' });
    setSelected(null);
    pushToast(
      t(
        'Целевой хайв = текущий. Теперь переставляйте пчёл или добавляйте комбо из каталога',
        'Target hive = current hive. Now rearrange bees or add combos from the catalog',
      ),
      'ok',
    );
  };

  const clearHive = (hive: HiveId) => {
    const had = countBees(hive === 'current' ? state.current : state.target, state.size) > 0;
    dispatch({ type: 'clear', hive });
    if (selected?.hive === hive) setSelected(null);
    if (had) {
      pushToast(
        t(
          `${hive === 'current' ? 'Текущий' : 'Целевой'} хайв очищен (можно отменить кнопкой ↶)`,
          `${hive === 'current' ? 'Current' : 'Target'} hive cleared (undo with ↶)`,
        ),
        'info',
      );
    }
  };

  const giftAll = (hive: HiveId) => {
    const cells = hive === 'current' ? state.current : state.target;
    let filled = 0;
    let gifted = 0;
    for (let i = 0; i < state.size; i++) {
      if (cells[i]) {
        filled++;
        if (cells[i]!.gifted) gifted++;
      }
    }
    if (filled === 0) {
      pushToast(
        t('Хайв пуст — сначала добавьте пчёл', 'The hive is empty — add some bees first'),
        'info',
      );
      return;
    }
    dispatch({ type: 'giftAll', hive });
    if (gifted === filled) {
      pushToast(
        t(
          `Подарочность снята со всех пчёл (${filled}) — можно вернуть кнопкой ↶`,
          `Gifted mark removed from all bees (${filled}) — undo with ↶`,
        ),
        'info',
      );
    } else {
      pushToast(
        t(
          `Все пчёлы в хайве отмечены как подарочные ★ (${filled}) — можно отменить кнопкой ↶`,
          `All bees in the hive are marked as gifted ★ (${filled}) — undo with ↶`,
        ),
        'ok',
      );
    }
  };

  const applyNatro = (hive: HiveId, entries: NatroEntry[]) => {
    const total = entries.reduce((s, e) => s + e.count, 0);
    const needed = hiveSizeForTotal(total);
    if (!needed) {
      pushToast(
        t(
          'В списке больше 50 пчёл — хайв вмещает максимум 50',
          'More than 50 bees in the list — a hive holds at most 50',
        ),
        'warn',
      );
      return;
    }
    const nextSize = Math.max(state.size, needed);
    const cells = entriesToCells(entries, nextSize);
    dispatch({ type: 'importCells', hive, cells, size: nextSize });
    setNatroHive(null);
    setSelected(null);
    const hiveLabel = hive === 'current' ? t('Текущий хайв', 'Current hive') : t('Целевой хайв', 'Target hive');
    const sizeNote =
      nextSize > state.size
        ? t(` · размер хайва увеличен до ${nextSize}`, ` · hive size increased to ${nextSize}`)
        : '';
    pushToast(
      t(
        `Natro Macro: ${hiveLabel} заполнен — ${total} пчёл${sizeNote}`,
        `Natro Macro: ${hiveLabel} filled — ${total} bees${sizeNote}`,
      ),
      'ok',
    );
  };

  const applyCombo = (code: string) => {
    const combo = COMBOS.find((c) => c.code === code);
    if (!combo) return;
    const res = applyComboToCells(state.target, combo, state.size);
    if (!res) {
      pushToast(
        t(
          `Комбо «${combo.name}» не помещается в хайв на ${state.size} слотов`,
          `Combo “${combo.name}” does not fit a ${state.size}-slot hive`,
        ),
        'warn',
      );
      return;
    }
    dispatch({ type: 'setCells', hive: 'target', cells: res.cells });
    setSelected(null);
    const bits = [t(`Комбо «${combo.name}» в цели`, `Combo “${combo.name}” added to target`)];
    if (res.matched) bits.push(t(`на месте: ${res.matched}`, `in place: ${res.matched}`));
    if (res.upgraded) bits.push(t(`усилено: ${res.upgraded}`, `upgraded: ${res.upgraded}`));
    if (res.swapped) bits.push(t(`переставлено из других слотов: ${res.swapped}`, `moved from other slots: ${res.swapped}`));
    if (res.overwritten) bits.push(t(`перекрыто: ${res.overwritten}`, `overwritten: ${res.overwritten}`));
    if (res.emptyFilled) bits.push(t(`в пустые: ${res.emptyFilled}`, `into empty slots: ${res.emptyFilled}`));
    const lostBees = res.overwritten > 0;
    let extra = '';
    if (!res.active) {
      extra = t(
        ' — фигуру перекрывает более крупное активное комбо, попробуйте сдвинуть её вручную',
        ' — a larger active combo overlaps the shape, try moving it by hand',
      );
    } else if (lostBees) {
      extra = t(' — набор пчёл изменился, проверьте план свапов', ' — the bee set changed, check the swap plan');
    } else if (res.swapped > 0 || res.emptyFilled > 0) {
      extra = t(' — план свапов обновлён', ' — the swap plan was updated');
    }
    pushToast(bits.join(' · ') + extra, lostBees || !res.active ? 'warn' : 'ok');
  };

  // --------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (importHive || natroHive) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.key === 'Escape') {
        setSelected(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        e.preventDefault();
        clearCell(selected.hive, selected.idx);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importHive, natroHive, selected]);

  // ------------------------------------------------------------------ render
  const selectedCell: Cell =
    selected ? (selected.hive === 'current' ? state.current : state.target)[selected.idx] ?? null : null;
  const currentTitle = t('Текущий хайв', 'Current hive');
  const targetTitle = t('Целевой хайв', 'Target hive');

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <button type="button" className="brand" onClick={() => switchTab('planner')} title={t('HiveSwap — на главную', 'HiveSwap — home')}>
            <span className="brand-logo" aria-hidden="true">
              <svg viewBox="0 0 64 64" width="38" height="38">
                <path d="M16 6h32l14 26-14 26H16L2 32z" fill="#ffc83d" />
                <path d="M16 11h32l11.5 21L48 53H16L4.5 32z" fill="#17100a" />
                <path
                  d="M22 25h16l-5-5m9 19H26l5 5"
                  fill="none"
                  stroke="#ffc83d"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="brand-text">
              <span className="brand-name">
                Hive<span>Swap</span>
              </span>
              <span className="brand-sub">Bee Swarm Simulator · Hive Combos</span>
            </span>
          </button>
          <nav className="tabs" aria-label={t('Разделы', 'Sections')}>
            <button type="button" className={`tab ${tab === 'planner' ? 'is-active' : ''}`} onClick={() => switchTab('planner')}>
              {t('Свап-план', 'Swap plan')}
            </button>
            <button type="button" className={`tab ${tab === 'combos' ? 'is-active' : ''}`} onClick={openCatalog}>
              {t('Комбо', 'Combos')} <span className="tab-badge">204</span>
            </button>
            <button type="button" className={`tab ${tab === 'help' ? 'is-active' : ''}`} onClick={() => switchTab('help')}>
              {t('Справка', 'Help')}
            </button>
          </nav>
          <div className="lang-switch" role="group" aria-label={t('Язык интерфейса', 'Interface language')}>
            <button
              type="button"
              className={`lang-btn ${lang === 'en' ? 'is-active' : ''}`}
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
              title="English"
            >
              EN
            </button>
            <button
              type="button"
              className={`lang-btn ${lang === 'ru' ? 'is-active' : ''}`}
              onClick={() => setLang('ru')}
              aria-pressed={lang === 'ru'}
              title="Русский"
            >
              RU
            </button>
          </div>
          <div
            className="topbar-note"
            title={t(
              'Хайвы сохраняются в localStorage вашего браузера. Скриншоты никуда не отправляются.',
              'Hives are saved in your browser localStorage. Screenshots are never uploaded.',
            )}
          >
            <span className="pulse-dot" /> {t('работает офлайн · данные в браузере', 'works offline · data stays in browser')}
          </div>
        </div>
      </header>

      <main className="main">
        {tab === 'planner' && (
          <div className="page">
            <div className="planner-top">
              <div className="planner-title">
                <div className="eyebrow">{t('Планировщик · Slot-Swapper', 'Planner · Slot-Swapper')}</div>
                <h1>
                  {lang === 'ru' ? (
                    <>
                      Минимум свапов до <span className="grad-text">нужного хайва</span>
                    </>
                  ) : (
                    <>
                      Minimum swaps to <span className="grad-text">your target hive</span>
                    </>
                  )}
                </h1>
                <p>
                  {t(
                    'Слева — ваш хайв, справа — цель. Загрузите скриншоты или соберите вручную: HiveSwap покажет, какие слоты поменять местами, сколько использований Слот-Сваппера нужно и какие Hive Combo загорятся.',
                    'Left is your hive, right is the target. Upload screenshots or build them by hand: HiveSwap shows which slots to swap, how many Slot-Swapper uses you need and which Hive Combos will light up.',
                  )}
                </p>
              </div>
              <div className="planner-tools">
                <div className="size-picker" role="group" aria-label={t('Число слотов в хайве', 'Number of hive slots')}>
                  <span className="size-label">{t('Слотов в хайве', 'Hive slots')}</span>
                  <div className="seg seg-lg">
                    {HIVE_SIZES.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={`seg-btn ${state.size === s ? 'is-active' : ''}`}
                        onClick={() => changeSize(s)}
                        title={
                          s === 25
                            ? t('Начальный хайв (5 рядов)', 'Starter hive (5 rows)')
                            : s === 50
                              ? t('Максимальный хайв (10 рядов)', 'Max hive (10 rows)')
                              : t(`Хайв на ${s} слотов (${s / 5} рядов)`, `Hive with ${s} slots (${s / 5} rows)`)
                        }
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="planner-buttons">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={loadDemo}
                    title={t('Загрузить готовый пример с 8 комбо в цели', 'Load a ready demo with 8 combos in the target')}
                  >
                    ✨ {t('Пример', 'Demo')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-danger-ghost"
                    onClick={resetAll}
                    title={t('Очистить оба хайва', 'Clear both hives')}
                  >
                    {t('Сбросить всё', 'Reset all')}
                  </button>
                </div>
              </div>
            </div>

            <div className="workspace">
              <HivePanel
                id="current"
                eyebrow={t('Хайв 1 · что есть сейчас', 'Hive 1 · what you have now')}
                title={currentTitle}
                accent="current"
                cells={state.current}
                size={state.size}
                activeCombos={activeCurrent}
                selectedIdx={selected?.hive === 'current' ? selected.idx : null}
                canUndo={state.history.current.length > 0}
                canCopyFromCurrent={false}
                hint={hintCurrent}
                possibleCombosCount={buildableCount}
                onShowPossibleCombos={openBuildableCombos}
                onUndo={() => dispatch({ type: 'undo', hive: 'current' })}
                onClearAll={() => clearHive('current')}
                onOpenImport={() => setImportHive('current')}
                onOpenNatro={() => setNatroHive('current')}
                onGiftAll={() => giftAll('current')}
                onCopyFromCurrent={copyCurrentToTarget}
                onCellClick={(idx, e) => handleCellClick('current', idx, e)}
                onCellContextMenu={(idx, e) => handleCellContextMenu('current', idx, e)}
                onCellDrop={(idx, e) => handleCellDrop('current', idx, e)}
                onCellDragStart={(idx, e) => handleCellDragStart('current', idx, e)}
                onOpenCombo={openCombo}
              />
              <HivePanel
                id="target"
                eyebrow={t('Хайв 2 · что хотите получить', 'Hive 2 · what you want')}
                title={targetTitle}
                accent="target"
                cells={state.target}
                size={state.size}
                activeCombos={activeTarget}
                selectedIdx={selected?.hive === 'target' ? selected.idx : null}
                canUndo={state.history.target.length > 0}
                canCopyFromCurrent={true}
                hint={hintTarget}
                onUndo={() => dispatch({ type: 'undo', hive: 'target' })}
                onClearAll={() => clearHive('target')}
                onOpenImport={() => setImportHive('target')}
                onOpenNatro={() => setNatroHive('target')}
                onGiftAll={() => giftAll('target')}
                onCopyFromCurrent={copyCurrentToTarget}
                onCellClick={(idx, e) => handleCellClick('target', idx, e)}
                onCellContextMenu={(idx, e) => handleCellContextMenu('target', idx, e)}
                onCellDrop={(idx, e) => handleCellDrop('target', idx, e)}
                onCellDragStart={(idx, e) => handleCellDragStart('target', idx, e)}
                onOpenCombo={openCombo}
              />
              <PlanPanel
                current={state.current}
                target={state.target}
                size={state.size}
                plan={plan}
                activeCurrent={activeCurrent}
                activeTarget={activeTarget}
                possibleCombosCount={buildableCount}
                onOpenCatalog={openCatalog}
                onOpenBuildable={openBuildableCombos}
                onOpenCombo={openCombo}
                onToast={pushToast}
                onHintStep={setHintStep}
              />
            </div>

            <div className="planner-footnote">
              <span>
                {lang === 'ru' ? (
                  <>
                    💡 Целевой хайв можно собрать из комбо: откройте вкладку <b>«Комбо»</b> и нажмите «+ В цель» у нужной
                    фигуры — HiveSwap поставит её в лучшее место. Или нажмите «↑ Взять из текущего» и переставьте пчёл.
                  </>
                ) : (
                  <>
                    💡 You can build the target from combos: open the <b>Combos</b> tab and press “+ To target” on a shape —
                    HiveSwap stamps it in the best spot. Or press “↑ Take from current” and rearrange the bees.
                  </>
                )}
              </span>
            </div>
          </div>
        )}

        {tab === 'combos' && (
          <div className="page">
            <ComboCatalog
              current={state.current}
              target={state.target}
              size={state.size}
              activeCurrentCodes={activeCurrentCodes}
              activeTargetCodes={activeTargetCodes}
              hasCurrent={hasCurrent}
              focusCode={comboFocus.code}
              focusNonce={comboFocus.nonce}
              presetMode={catalogPreset.mode}
              presetNonce={catalogPreset.nonce}
              onApply={applyCombo}
              onGoPlanner={() => switchTab('planner')}
            />
          </div>
        )}

        {tab === 'help' && (
          <div className="page">
            <HelpPage onGoPlanner={() => switchTab('planner')} onGoCatalog={openCatalog} />
          </div>
        )}
      </main>

      {tab === 'planner' && (
        <PaletteDock
          tool={tool}
          onToolChange={handleToolChange}
          brush={brush}
          onBrushChange={handleBrushChange}
          selected={selected}
          selectedCell={selectedCell}
          selectedHiveLabel={selected?.hive === 'current' ? currentTitle : targetTitle}
          onSelectedCellChange={handleSelectedCellChange}
          onClearSelected={() => {
            if (!selected) return;
            clearCell(selected.hive, selected.idx);
          }}
          onDeselect={() => setSelected(null)}
        />
      )}

      {importHive && (
        <ImportModal
          hiveTitle={importHive === 'current' ? currentTitle : targetTitle}
          size={state.size}
          onClose={() => setImportHive(null)}
          onApply={(cells) => {
            const hive = importHive;
            dispatch({ type: 'setCells', hive, cells });
            setImportHive(null);
            setSelected(null);
            const n = countBees(cells, state.size);
            const empty = state.size - n;
            pushToast(
              empty > 0
                ? t(
                    `Скриншот применён: ${n} пчёл распознано, ${empty} слотов пусты. Поправьте их в конструкторе.`,
                    `Screenshot applied: ${n} bees recognized, ${empty} slots are empty. Fix them in the builder.`,
                  )
                : t(
                    `Скриншот применён: ${n} пчёл распознано.`,
                    `Screenshot applied: ${n} bees recognized.`,
                  ),
              'ok',
            );
          }}
          onToast={pushToast}
        />
      )}

      {natroHive && (
        <NatroModal
          hiveId={natroHive}
          hiveTitle={natroHive === 'current' ? currentTitle : targetTitle}
          currentSize={state.size}
          cells={natroHive === 'current' ? state.current : state.target}
          onClose={() => setNatroHive(null)}
          onApply={(entries) => applyNatro(natroHive, entries)}
          onToast={pushToast}
        />
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((tm) => (
          <div key={tm.id} className={`toast toast-${tm.kind}`}>
            <span className="toast-dot" />
            <span>{tm.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
