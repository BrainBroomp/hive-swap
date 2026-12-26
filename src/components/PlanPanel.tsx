import { useEffect, useMemo, useRef, useState } from 'react';
import type { ActiveCombo } from '../lib/combos';
import { findActiveCombos } from '../lib/combos';
import type { PlanResult, SwapStep } from '../lib/solver';
import { simulateStates } from '../lib/solver';
import type { Cell } from '../lib/hive';
import { countBees, parseKey } from '../lib/hive';
import { BEE_BY_ID, MUTATION_BY_ID } from '../data/bees';
import { BEE_ICON } from '../lib/beeAssets';
import { HiveBoard } from './HiveBoard';
import { MUTATION_COLORS } from '../lib/beeVisual';
import { beeName, mutationName, slotPosition, useI18n } from '../lib/i18n';

interface PlanPanelProps {
  current: Cell[];
  target: Cell[];
  size: number;
  plan: PlanResult;
  activeCurrent: ActiveCombo[];
  activeTarget: ActiveCombo[];
  /** Combos buildable from the current hive's bees only. */
  possibleCombosCount: number;
  onOpenCatalog: () => void;
  onOpenBuildable: () => void;
  onOpenCombo: (code: string) => void;
  onToast: (msg: string, kind?: 'ok' | 'warn' | 'info') => void;
  /** Reports which swap step should be highlighted on the hives (0-based), or null. */
  onHintStep: (step: number | null) => void;
}

interface TokenInfo {
  bee: string;
  gifted: boolean;
  mutation: string | null;
}

function tokenInfo(key: string): TokenInfo | null {
  const p = parseKey(key);
  if (!p) return null;
  return p;
}

function cyclesWord(n: number, t: (ru: string, en: string) => string): string {
  if (n === 1) return t('цикл', 'cycle');
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return t('цикла', 'cycles');
  return t('циклов', 'cycles');
}

function BeeToken({ info, count, muted }: { info: TokenInfo; count?: number; muted?: boolean }) {
  const { t, lang } = useI18n();
  const mut = info.mutation ? MUTATION_BY_ID[info.mutation] : null;
  return (
    <span className={`token ${muted ? 'is-muted' : ''}`}>
      <img className="token-icon" src={BEE_ICON[info.bee]} alt="" />
      <span className="token-name">
        {beeName(info.bee, lang)}
        {count && count > 1 ? <b className="token-count"> ×{count}</b> : null}
      </span>
      {info.gifted && (
        <span className="mini-chip chip-gifted" title={t('Подарочная пчела', 'Gifted bee')}>
          ★ gifted
        </span>
      )}
      {mut && (
        <span
          className="mini-chip chip-mut"
          style={{ background: MUTATION_COLORS[mut.id] ?? '#a78bfa' }}
          title={t(`Мутация: ${mut.ru}`, `Mutation: ${mut.en}`)}
        >
          {mut.short}
        </span>
      )}
    </span>
  );
}

function CombosDiffList({
  title,
  combos,
  sign,
  onOpenCombo,
}: {
  title: string;
  combos: ActiveCombo[];
  sign: '+' | '−' | '=';
  onOpenCombo: (code: string) => void;
}) {
  if (!combos.length) return null;
  return (
    <div className="diff-group">
      <div className="diff-title">
        {title} <span className="diff-count">{sign}{combos.length}</span>
      </div>
      <div className="combo-chips">
        {combos.map((c) => (
          <button
            key={c.code}
            type="button"
            className="combo-chip"
            onClick={() => onOpenCombo(c.code)}
            title={`${c.combo.name} (${c.code}) — ${c.combo.effect.join('; ')}`}
          >
            <span className="combo-dot" style={{ background: c.color }} />
            <span>{c.combo.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function PlanPanel({
  current,
  target,
  size,
  plan,
  activeCurrent,
  activeTarget,
  possibleCombosCount,
  onOpenCatalog,
  onOpenBuildable,
  onOpenCombo,
  onToast,
  onHintStep,
}: PlanPanelProps) {
  const { t, lang } = useI18n();
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hoverStep, setHoverStep] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stepsCount = plan.swaps.length;

  useEffect(() => {
    setStep(0);
    setPlaying(false);
    setHoverStep(null);
  }, [plan]);

  useEffect(() => {
    if (!playing) return;
    if (step >= stepsCount) {
      setPlaying(false);
      return;
    }
    const tmr = window.setTimeout(() => setStep((s) => Math.min(stepsCount, s + 1)), 950);
    return () => window.clearTimeout(tmr);
  }, [playing, step, stepsCount]);

  const states = useMemo(() => {
    if (!plan.feasible) return [current];
    return simulateStates(current, plan.swaps);
  }, [current, plan]);

  const safeStep = Math.max(0, Math.min(step, stepsCount));
  const playerCells = states[safeStep] ?? current;
  const playerCombos = useMemo(() => findActiveCombos(playerCells, size), [playerCells, size]);
  const lastSwap: SwapStep | undefined = safeStep > 0 ? plan.swaps[safeStep - 1] : undefined;

  const filledCur = countBees(current, size);
  const filledTgt = countBees(target, size);
  const bothEmpty = filledCur === 0 && filledTgt === 0;

  const gained = activeTarget.filter((c) => !activeCurrent.some((x) => x.code === c.code));
  const lost = activeCurrent.filter((c) => !activeTarget.some((x) => x.code === c.code));
  const kept = activeTarget.filter((c) => activeCurrent.some((x) => x.code === c.code));

  // Hovering a step previews its hint; otherwise the currently selected step
  // stays highlighted on both hives until the plan changes.
  const hoverIdx = hoverStep != null && hoverStep < stepsCount ? hoverStep : null;
  const activeHintIdx = hoverIdx ?? (safeStep > 0 && safeStep <= stepsCount ? safeStep - 1 : null);
  useEffect(() => {
    onHintStep(activeHintIdx);
  }, [activeHintIdx, onHintStep]);
  useEffect(() => {
    return () => onHintStep(null);
  }, [onHintStep]);

  const copyPlan = async () => {
    const lines: string[] = [];
    lines.push(t('HiveSwap — план для Bee Swarm Simulator (Slot-Swapper)', 'HiveSwap — plan for Bee Swarm Simulator (Slot-Swapper)'));
    lines.push(t(`Слотов в хайве: ${size}`, `Hive size: ${size} slots`));
    if (plan.feasible) {
      lines.push(t(`Минимальное число использований Слот-Сваппера: ${stepsCount}`, `Minimum Slot-Swapper uses: ${stepsCount}`));
      lines.push(
        t(
          `Совпадает слотов: ${plan.matched} из ${size}; перемешано: ${plan.mismatched}; циклов: ${plan.cycleCount}`,
          `Matched slots: ${plan.matched} of ${size}; mismatched: ${plan.mismatched}; cycles: ${plan.cycleCount}`,
        ),
      );
      lines.push('');
      let before: Cell[] = current.map((c) => (c ? { ...c } : null));
      plan.swaps.forEach((s, i) => {
        const ca = before[s.a];
        const cb = before[s.b];
        const na = ca ? beeName(ca.bee, lang) : t('пусто', 'empty');
        const nb = cb ? beeName(cb.bee, lang) : t('пусто', 'empty');
        lines.push(
          t(
            `${i + 1}. Слот ${s.a + 1} (${na}) ⇄ слот ${s.b + 1} (${nb})`,
            `${i + 1}. Slot ${s.a + 1} (${na}) ⇄ slot ${s.b + 1} (${nb})`,
          ),
        );
        const next = before.slice();
        next[s.a] = cb;
        next[s.b] = ca;
        before = next;
      });
      if (!stepsCount) {
        lines.push(t('Хайв уже совпадает с целью — свапы не нужны.', 'The hive already matches the target — no swaps needed.'));
      }
    } else {
      lines.push(t('Только свапами цель недостижима: набор пчёл отличается.', 'Target is unreachable with swaps only: the bee sets differ.'));
      const fmt = (info: TokenInfo) =>
        `${BEE_BY_ID[info.bee] ? beeName(info.bee, lang) : info.bee}${info.gifted ? t(' (подарочная)', ' (gifted)') : ''}${
          info.mutation ? ` [${mutationName(info.mutation, lang)}]` : ''
        }`;
      for (const m of plan.diff.missing) {
        const info = tokenInfo(m.key);
        if (info) lines.push(t(`Не хватает: ${m.count}× ${fmt(info)}`, `Missing: ${m.count}× ${fmt(info)}`));
      }
      for (const m of plan.diff.extra) {
        const info = tokenInfo(m.key);
        if (info) lines.push(t(`Лишняя: ${m.count}× ${fmt(info)}`, `Extra: ${m.count}× ${fmt(info)}`));
      }
    }
    lines.push('');
    const none = t('нет', 'none');
    lines.push(
      t(
        `Комбо сейчас: ${activeCurrent.length ? activeCurrent.map((c) => `${c.combo.name} [${c.code}]`).join(', ') : none}`,
        `Combos now: ${activeCurrent.length ? activeCurrent.map((c) => `${c.combo.name} [${c.code}]`).join(', ') : none}`,
      ),
    );
    lines.push(
      t(
        `Комбо в цели: ${activeTarget.length ? activeTarget.map((c) => `${c.combo.name} [${c.code}]`).join(', ') : none}`,
        `Combos in target: ${activeTarget.length ? activeTarget.map((c) => `${c.combo.name} [${c.code}]`).join(', ') : none}`,
      ),
    );
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onToast(t('План скопирован в буфер обмена', 'Plan copied to clipboard'), 'ok');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = lines.join('\n');
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        onToast(t('План скопирован в буфер обмена', 'Plan copied to clipboard'), 'ok');
      } catch {
        onToast(t('Не удалось скопировать план', 'Could not copy the plan'), 'warn');
      }
      ta.remove();
    }
  };

  // -------------------------------------------------------------------------
  return (
    <aside className="plan-panel" aria-label={t('План свапов', 'Swap plan')}>
      <div className="plan-head">
        <div>
          <div className="eyebrow">{t('Результат', 'Result')}</div>
          <h2>{t('План свапов', 'Swap plan')}</h2>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={copyPlan}
          title={t('Скопировать текстовый план', 'Copy the plan as text')}
        >
          {t('Копировать', 'Copy')}
        </button>
      </div>

      {filledCur > 0 && (
        <div className="plan-more-combos">
          <button
            type="button"
            className="btn btn-sm plan-more-btn"
            onClick={onOpenBuildable}
            title={t(
              'Показать комбо, которые можно собрать только из пчёл текущего хайва — без добавления и удаления пчёл',
              'Show combos that can be built from the current hive’s bees only — no bees added or removed',
            )}
          >
            🧩 {t(`Комбо из моих пчёл (${possibleCombosCount})`, `Combos from my bees (${possibleCombosCount})`)}
          </button>
          <span className="muted small plan-more-hint">
            {t(
              'только из текущих пчёл — ничего не добавляя и не убирая',
              'from your current bees only — nothing added or removed',
            )}
          </span>
        </div>
      )}

      {bothEmpty && (
        <div className="plan-empty">
          <div className="plan-empty-icon">🐝</div>
          <h3>{t('Начните с хайвов', 'Start with your hives')}</h3>
          <p>
            {lang === 'ru' ? (
              <>
                Слева — ваш <b>текущий</b> хайв, справа — <b>целевой</b>. Заполните их скриншотами или конструктором,
                и здесь появится минимальный план свапов.
              </>
            ) : (
              <>
                Left is your <b>current</b> hive, right is the <b>target</b>. Fill them from screenshots or build them by
                hand, and the minimal swap plan will appear here.
              </>
            )}
          </p>
          <p className="muted">
            {t(
              'Быстрый старт: нажмите «Пример» вверху или откройте каталог комбо и добавьте готовую фигуру в цель.',
              'Quick start: press “Demo” above, or open the combo catalog and add a ready shape to the target.',
            )}
          </p>
          <button type="button" className="btn btn-ghost" onClick={onOpenCatalog}>
            {t('Открыть 204 комбо', 'Open 204 combos')}
          </button>
        </div>
      )}

      {!bothEmpty && plan.feasible && (
        <>
          <div className="plan-hero">
            <div className="plan-hero-num">{stepsCount}</div>
            <div className="plan-hero-text">
              <div className="plan-hero-title">
                {stepsCount === 0
                  ? t('свапов не нужно', 'no swaps needed')
                  : stepsCount === 1
                    ? t('использование Слот-Сваппера', 'Slot-Swapper use')
                    : stepsCount < 5
                      ? t('использования Слот-Сваппера', 'Slot-Swapper uses')
                      : t('использований Слот-Сваппера', 'Slot-Swapper uses')}
              </div>
              <div className="plan-hero-sub">{t('минимум · точно по цели', 'minimum · exact target')}</div>
            </div>
          </div>

          <div className="stat-row">
            <div className="stat">
              <span className="stat-num">{plan.matched}</span>
              <span className="stat-label">{t('совпадает', 'matched')}</span>
            </div>
            <div className="stat">
              <span className="stat-num">{plan.mismatched}</span>
              <span className="stat-label">{t('перемешано', 'mismatched')}</span>
            </div>
            <div className="stat">
              <span className="stat-num">{plan.cycleCount}</span>
              <span className="stat-label">{t('циклов', 'cycles')}</span>
            </div>
          </div>

          {stepsCount === 0 && (
            <div className="callout callout-ok">
              {lang === 'ru' ? (
                <>
                  <b>Хайв уже совпадает с целью.</b> Слот-Сваппер не нужен — можно сразу играть.
                </>
              ) : (
                <>
                  <b>The hive already matches the target.</b> No Slot-Swapper needed — you are good to go.
                </>
              )}
            </div>
          )}

          {stepsCount > 0 && (
            <>
              <div className="player">
                <div className="player-board">
                  <HiveBoard
                    cells={playerCells}
                    size={size}
                    combos={playerCombos}
                    maxScale={0.62}
                    showNumbers
                    highlight={lastSwap ? [lastSwap.a, lastSwap.b] : []}
                    ariaLabel={t(`Хайв после ${safeStep} из ${stepsCount} свапов`, `Hive after ${safeStep} of ${stepsCount} swaps`)}
                  />
                </div>
                <div className="player-controls">
                  <div className="player-caption">
                    {lang === 'ru' ? (
                      <>
                        После шага <b>{safeStep}</b> из <b>{stepsCount}</b>
                      </>
                    ) : (
                      <>
                        After step <b>{safeStep}</b> of <b>{stepsCount}</b>
                      </>
                    )}
                    {playerCombos.length > 0 && (
                      <span className="player-combos"> · {t(`комбо: ${playerCombos.length}`, `combos: ${playerCombos.length}`)}</span>
                    )}
                  </div>
                  <input
                    className="range"
                    type="range"
                    min={0}
                    max={stepsCount}
                    value={safeStep}
                    step={1}
                    onChange={(e) => {
                      setPlaying(false);
                      setStep(Number(e.target.value));
                    }}
                    aria-label={t('Шаг плана', 'Plan step')}
                  />
                  <div className="player-buttons">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setPlaying(false);
                        setStep(0);
                      }}
                      disabled={safeStep === 0}
                    >
                      ⟲ {t('В начало', 'Start')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        if (step >= stepsCount) setStep(0);
                        setPlaying((p) => !p);
                      }}
                    >
                      {playing
                        ? t('⏸ Пауза', '⏸ Pause')
                        : step >= stepsCount
                          ? t('↻ Повторить', '↻ Replay')
                          : t('▶ Проиграть', '▶ Play')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setPlaying(false);
                        setStep((s) => Math.min(stepsCount, s + 1));
                      }}
                      disabled={safeStep >= stepsCount}
                    >
                      {t('Шаг →', 'Step →')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="steps-head">
                <h3>{t('Порядок свапов', 'Swap order')}</h3>
                <span className="muted small">
                  {t(
                    'наведите на шаг — слоты подсветятся на обоих хайвах',
                    'hover a step — its slots light up on both hives',
                  )}
                </span>
              </div>
              <div className="steps-list" ref={listRef}>
                {plan.swaps.map((s, i) => {
                  const before = states[i];
                  const ca = before?.[s.a] ?? null;
                  const cb = before?.[s.b] ?? null;
                  const infoA: TokenInfo | null = ca ? { bee: ca.bee, gifted: ca.gifted, mutation: ca.mutation } : null;
                  const infoB: TokenInfo | null = cb ? { bee: cb.bee, gifted: cb.gifted, mutation: cb.mutation } : null;
                  const active = safeStep === i + 1;
                  const done = safeStep > i + 1;
                  const hovered = hoverIdx === i;
                  return (
                    <button
                      key={i}
                      type="button"
                      className={`step-item ${active ? 'is-active' : ''} ${done ? 'is-done' : ''} ${hovered ? 'is-hover' : ''}`}
                      onClick={() => {
                        setPlaying(false);
                        setStep(i + 1);
                      }}
                      onMouseEnter={() => setHoverStep(i)}
                      onMouseLeave={() => setHoverStep((h) => (h === i ? null : h))}
                      onFocus={() => setHoverStep(i)}
                      onBlur={() => setHoverStep((h) => (h === i ? null : h))}
                      title={t(
                        `После шага ${i + 1}: слот ${s.a + 1} (${slotPosition(s.a, lang)}) и слот ${s.b + 1} (${slotPosition(s.b, lang)})`,
                        `After step ${i + 1}: slot ${s.a + 1} (${slotPosition(s.a, lang)}) and slot ${s.b + 1} (${slotPosition(s.b, lang)})`,
                      )}
                    >
                      <span className="step-no">{i + 1}</span>
                      <span className="step-body">
                        <span className="step-slot step-slot-a">
                          <span className="hint-letter hint-letter-a" aria-hidden="true">
                            A
                          </span>
                          <span className="slot-pill">{t(`Слот ${s.a + 1}`, `Slot ${s.a + 1}`)}</span>
                          {infoA && <img className="step-icon" src={BEE_ICON[infoA.bee]} alt="" />}
                          <span className="step-bee">{infoA ? beeName(infoA.bee, lang) : '—'}</span>
                        </span>
                        <span className="step-arrow" aria-hidden="true">
                          ⇄
                        </span>
                        <span className="step-slot step-slot-b">
                          <span className="hint-letter hint-letter-b" aria-hidden="true">
                            B
                          </span>
                          <span className="slot-pill">{t(`Слот ${s.b + 1}`, `Slot ${s.b + 1}`)}</span>
                          {infoB && <img className="step-icon" src={BEE_ICON[infoB.bee]} alt="" />}
                          <span className="step-bee">{infoB ? beeName(infoB.bee, lang) : '—'}</span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <details className="why" open={stepsCount > 0 && stepsCount <= 12}>
            <summary>{t('Почему это минимум?', 'Why is this minimal?')}</summary>
            {plan.feasible ? (
              <>
                <p>
                  {t(
                    'Каждый перемешанный слот — это ребро «стоит пчела A → должна быть B». Так как набор пчёл одинаковый, рёбра распадаются на',
                    'Each mismatched slot is an edge “currently bee A → should be B”. Since the bee sets are equal, the edges split into',
                  )}{' '}
                  <b>
                    {plan.cycleCount} {cyclesWord(plan.cycleCount, t)}
                  </b>{' '}
                  {t('размеров', 'of sizes')} {plan.cycleSizes.length ? plan.cycleSizes.join(', ') : '—'}.
                </p>
                <p>
                  {t(
                    `Цикл из L слотов решается за L − 1 свапов, поэтому всего ${plan.mismatched} − ${plan.cycleCount} = ${stepsCount}. Один свап увеличивает число циклов максимум на 1, значит меньше ${stepsCount} свапов не хватит.`,
                    `A cycle of L slots takes L − 1 swaps, so the total is ${plan.mismatched} − ${plan.cycleCount} = ${stepsCount}. One swap increases the number of cycles by at most 1, so fewer than ${stepsCount} swaps cannot work.`,
                  )}
                </p>
                {!plan.exact && (
                  <p className="warn-text">
                    {t(
                      'Поиск упёрся в ограничитель перебора, поэтому план может быть не строго минимальным (эвристика).',
                      'The search hit its iteration limit, so the plan may not be strictly minimal (heuristic).',
                    )}
                  </p>
                )}
              </>
            ) : (
              <p>
                {t(
                  'У хайвов разные наборы пчёл, поэтому план свапов не строится.',
                  'The hives have different bee sets, so no swap plan can be built.',
                )}
              </p>
            )}
          </details>
        </>
      )}

      {!bothEmpty && !plan.feasible && (
        <>
          <div className="callout callout-bad">
            <div className="callout-title">{t('Только свапами не получится', 'Swaps alone will not get you there')}</div>
            <p>
              {lang === 'ru' ? (
                <>
                  Слот-Сваппер меняет пчёл <b>местами</b> и сохраняет их уровень, подарок и мутацию. Чтобы получить цель,
                  в хайве должен быть ровно тот же набор пчёл. Сейчас наборы различаются:
                </>
              ) : (
                <>
                  Slot-Swapper swaps two bees <b>in place</b> and keeps their level, gifted status and mutation. To reach
                  the target, the hive must contain exactly the same set of bees. Right now the sets differ:
                </>
              )}
            </p>
          </div>

          <div className="diff-block">
            {plan.diff.missing.length > 0 && (
              <div className="diff-col diff-missing">
                <div className="diff-head">{t('Не хватает в текущем хайве', 'Missing from current hive')}</div>
                {plan.diff.missing.map((m) => {
                  const info = tokenInfo(m.key);
                  return info ? (
                    <div className="diff-item" key={m.key}>
                      <BeeToken info={info} count={m.count} />
                      <span className="diff-qty">{t(`нужно +${m.count}`, `need +${m.count}`)}</span>
                    </div>
                  ) : null;
                })}
              </div>
            )}
            {plan.diff.extra.length > 0 && (
              <div className="diff-col diff-extra">
                <div className="diff-head">{t('Лишние в текущем хайве', 'Extra in current hive')}</div>
                {plan.diff.extra.map((m) => {
                  const info = tokenInfo(m.key);
                  return info ? (
                    <div className="diff-item" key={m.key}>
                      <BeeToken info={info} count={m.count} muted />
                      <span className="diff-qty">−{m.count}</span>
                    </div>
                  ) : null;
                })}
              </div>
            )}
          </div>
          <p className="muted small">
            {t(
              'Что делать: замените лишних пчёл на недостающих в игре (инкубатор / яйца) — или поправьте целевой хайв под своих пчёл. Если не хватает только подарочности или мутации, отметьте это в целевом хайве (или снимите требование), если для вас это не важно.',
              'What to do: replace extra bees with the missing ones in game (incubator / eggs) — or adjust the target hive to your bees. If only gifted status or a mutation is missing, tick it on the target hive (or drop the requirement) when it does not matter to you.',
            )}
          </p>
          <div className="row gap-8 wrap">
            <a className="btn btn-ghost btn-sm" href="#target-hive-card">
              {t('Изменить цель', 'Edit target')}
            </a>
            <button type="button" className="btn btn-ghost btn-sm" onClick={filledCur > 0 ? onOpenBuildable : onOpenCatalog}>
              {filledCur > 0
                ? t(`Подобрать комбо из моих пчёл (${possibleCombosCount})`, `Pick a combo from my bees (${possibleCombosCount})`)
                : t('Открыть каталог комбо', 'Open the combo catalog')}
            </button>
          </div>
        </>
      )}

      {filledCur > 0 && filledTgt > 0 && (
        <div className="combos-summary">
          <div className="combos-summary-head">
            <h3>{t('Активные комбо', 'Active combos')}</h3>
            <span className="combo-count-badge">
              {activeCurrent.length} → {activeTarget.length}
            </span>
          </div>
          {activeCurrent.length === 0 && activeTarget.length === 0 && (
            <p className="muted small">
              {t(
                'Пока ни одно комбо не собрано. Загляните в каталог — там 204 фигуры с эффектами.',
                'No combos assembled yet. Check the catalog — 204 shapes with effects.',
              )}
            </p>
          )}
          <CombosDiffList title={t('Получите', 'Gain')} combos={gained} sign="+" onOpenCombo={onOpenCombo} />
          <CombosDiffList title={t('Сохраните', 'Keep')} combos={kept} sign="=" onOpenCombo={onOpenCombo} />
          <CombosDiffList title={t('Потеряете', 'Lose')} combos={lost} sign="−" onOpenCombo={onOpenCombo} />
          {activeTarget.length > 0 && gained.length === 0 && lost.length === 0 && (
            <p className="muted small">
              {t('Набор активных комбо не изменится.', 'The set of active combos will not change.')}
            </p>
          )}
        </div>
      )}
    </aside>
  );
}
