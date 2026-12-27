/** Pure view-model helpers for PlanPanel (QR-65 / QR-66, qa11 proposal). */

import type { ActiveCombo } from "./combos";
import { giftedMarker, mutationDotColor, mutationDotLabel } from "./beeVisual";
import type { Cell } from "./hive";
import { parseKey } from "./hive";
import type { PlanResult, SwapStep } from "./solver";
import { simulateStates } from "./solver";
import {
  beeName,
  formatCount,
  mutationName,
  PLURAL_FORMS,
  slotPosition,
  type Lang,
} from "./i18n/format";

export interface TokenInfo {
  bee: string;
  gifted: boolean;
  mutation: string | null;
}

export interface TokenBadge {
  /** ★ for gifted, empty otherwise (beeVisual.giftedMarker). */
  gifted: string;
  /** Short mutation code (beeVisual.mutationDotLabel), empty when no mutation. */
  mutation: string;
  /** Badge background colour (beeVisual.mutationDotColor), empty when no mutation. */
  mutationColor: string;
  /** Localized tooltip for the mutation badge. */
  mutationTitle: string;
}

export interface SwapStepView {
  index: number;
  number: number;
  a: number;
  b: number;
  infoA: TokenInfo | null;
  infoB: TokenInfo | null;
  nameA: string;
  nameB: string;
  tokenA: string;
  tokenB: string;
  badgeA: TokenBadge;
  badgeB: TokenBadge;
  ariaLabel: string;
  title: string;
  copyLine: string;
}

const EMPTY_TOKEN: Record<Lang, string> = { ru: "пусто", en: "empty" };

function tokenOf(cell: Cell | undefined): TokenInfo | null {
  return cell
    ? { bee: cell.bee, gifted: cell.gifted, mutation: cell.mutation }
    : null;
}

/** Full localized token label including ★ and mutation name (aria-label / clipboard). */
export function formatToken(info: TokenInfo | null, lang: Lang): string {
  if (!info) return EMPTY_TOKEN[lang];
  const star = giftedMarker({ gifted: info.gifted });
  return (
    beeName(info.bee, lang) +
    (star ? " " + star : "") +
    (info.mutation ? " [" + mutationName(info.mutation, lang) + "]" : "")
  );
}

/** Compact badge data for step rows and diff lists (reuses F15 beeVisual helpers). */
export function tokenBadges(info: TokenInfo | null, lang: Lang): TokenBadge {
  if (!info) {
    return { gifted: "", mutation: "", mutationColor: "", mutationTitle: "" };
  }
  return {
    gifted: giftedMarker({ gifted: info.gifted }),
    mutation: info.mutation ? mutationDotLabel(info.mutation) : "",
    mutationColor: info.mutation ? mutationDotColor(info.mutation) : "",
    mutationTitle: info.mutation
      ? (lang === "ru" ? "Мутация: " : "Mutation: ") +
        mutationName(info.mutation, lang)
      : "",
  };
}

/**
 * Deterministic identity token for a plan. Changes iff plan content or abort
 * reason changes; an identical recomputed plan keeps the same token so the
 * player is not reset on unrelated hive edits.
 */
export function planResetToken(plan: PlanResult): string {
  return [
    plan.feasible ? "1" : "0",
    plan.abortReason,
    plan.matched,
    plan.mismatched,
    plan.cycleCount,
    plan.cycleSizes.join(","),
    plan.swaps.map((s) => `${s.a}:${s.b}`).join(","),
    plan.diff.missing.map((m) => `${m.key}#${m.count}`).join(","),
    plan.diff.extra.map((m) => `${m.key}#${m.count}`).join(","),
  ].join("|");
}

/** Builds the accessible action label, resulting-state tooltip and copy line for one swap. */
export function describeSwapStep(
  states: Cell[][],
  swap: SwapStep,
  i: number,
  lang: Lang,
): SwapStepView {
  const before = states[i] ?? [];
  const infoA = tokenOf(before[swap.a]);
  const infoB = tokenOf(before[swap.b]);
  const nameA = infoA ? beeName(infoA.bee, lang) : EMPTY_TOKEN[lang];
  const nameB = infoB ? beeName(infoB.bee, lang) : EMPTY_TOKEN[lang];
  const tokenA = formatToken(infoA, lang);
  const tokenB = formatToken(infoB, lang);
  const n = i + 1;
  const a = swap.a + 1;
  const b = swap.b + 1;
  const posA = slotPosition(swap.a, lang);
  const posB = slotPosition(swap.b, lang);
  const ariaLabel =
    lang === "ru"
      ? `Шаг ${n}: поменять слот ${a} (${tokenA}, ${posA}) со слотом ${b} (${tokenB}, ${posB})`
      : `Step ${n}: swap slot ${a} (${tokenA}, ${posA}) with slot ${b} (${tokenB}, ${posB})`;
  // F9: describe the contents after step N, not merely the affected slots.
  const title =
    lang === "ru"
      ? `После шага ${n}: в слоте ${a} — ${tokenB}, в слоте ${b} — ${tokenA}`
      : `After step ${n}: slot ${a} holds ${tokenB}, slot ${b} holds ${tokenA}`;
  const copyLine =
    lang === "ru"
      ? `${n}. Слот ${a} (${tokenA}) ⇄ слот ${b} (${tokenB})`
      : `${n}. Slot ${a} (${tokenA}) ⇄ slot ${b} (${tokenB})`;
  return {
    index: i,
    number: n,
    a: swap.a,
    b: swap.b,
    infoA,
    infoB,
    nameA,
    nameB,
    tokenA,
    tokenB,
    badgeA: tokenBadges(infoA, lang),
    badgeB: tokenBadges(infoB, lang),
    ariaLabel,
    title,
    copyLine,
  };
}

const viewCache = new WeakMap<
  Cell[][],
  WeakMap<SwapStep[], Map<Lang, SwapStepView[]>>
>();

/** Memoized step view-model: cached by states/swaps identity and language. */
export function buildStepViews(
  states: Cell[][],
  swaps: SwapStep[],
  lang: Lang,
): SwapStepView[] {
  let bySwaps = viewCache.get(states);
  if (!bySwaps) {
    bySwaps = new WeakMap();
    viewCache.set(states, bySwaps);
  }
  let byLang = bySwaps.get(swaps);
  if (!byLang) {
    byLang = new Map();
    bySwaps.set(swaps, byLang);
  }
  const hit = byLang.get(lang);
  if (hit) return hit;
  const views = swaps.map((swap, i) => describeSwapStep(states, swap, i, lang));
  byLang.set(lang, views);
  return views;
}

/** Range-input aria-valuetext: step position plus resulting slot contents. */
export function formatStepValueText(
  step: number,
  views: readonly SwapStepView[],
  lang: Lang,
): string {
  if (step <= 0) {
    return lang === "ru"
      ? `До шага 1 из ${views.length}`
      : `Before step 1 of ${views.length}`;
  }
  const view = views[step - 1];
  if (!view) return `${step} / ${views.length}`;
  return lang === "ru"
    ? `После шага ${step} из ${views.length}: слот ${view.a + 1} (${view.tokenB}), слот ${view.b + 1} (${view.tokenA})`
    : `After step ${step} of ${views.length}: slot ${view.a + 1} holds ${view.tokenB}, slot ${view.b + 1} holds ${view.tokenA}`;
}

/** Localized count label for missing / extra diff rows. */
export function formatDiffCount(
  count: number,
  kind: "missing" | "extra",
  lang: Lang,
): string {
  if (kind === "missing") {
    return lang === "ru"
      ? `нужно +${formatCount("ru", count, PLURAL_FORMS.bees.ru)}`
      : `need +${formatCount("en", count, PLURAL_FORMS.bees.en)}`;
  }
  return `−${formatCount(lang, count)}`;
}

export interface PlanTextInput {
  current: Cell[];
  plan: PlanResult;
  size: number;
  activeCurrent: ActiveCombo[];
  activeTarget: ActiveCombo[];
  lang: Lang;
}

/**
 * Honest localized clipboard export. Only claims minimality when
 * `plan.abortReason === 'exact'`; heuristic plans state the stop reason.
 */
export function formatPlanText(input: PlanTextInput): string {
  const { current, plan, size, activeCurrent, activeTarget, lang } = input;
  const lines: string[] = [];
  lines.push(
    lang === "ru"
      ? "HiveSwap — план для Bee Swarm Simulator (Slot-Swapper)"
      : "HiveSwap — plan for Bee Swarm Simulator (Slot-Swapper)",
  );
  lines.push(
    lang === "ru" ? `Слотов в хайве: ${size}` : `Hive size: ${size} slots`,
  );
  const stepsCount = plan.swaps.length;
  if (plan.feasible) {
    if (plan.abortReason === "exact") {
      lines.push(
        lang === "ru"
          ? `Минимальное число использований Слот-Сваппера: ${stepsCount}`
          : `Minimum Slot-Swapper uses: ${stepsCount}`,
      );
    } else {
      lines.push(
        lang === "ru"
          ? `План решателя (${stepsCount} свапов, не гарантированно минимальный; остановка: ${plan.abortReason})`
          : `Solver plan (${stepsCount} swaps, not guaranteed minimal; stopped: ${plan.abortReason})`,
      );
    }
    lines.push(
      lang === "ru"
        ? `Совпадает слотов: ${plan.matched} из ${size}; перемешано: ${plan.mismatched}; циклов: ${plan.cycleCount}`
        : `Matched slots: ${plan.matched} of ${size}; mismatched: ${plan.mismatched}; cycles: ${plan.cycleCount}`,
    );
    lines.push("");
    // Reuse solver.simulateStates instead of duplicating swap semantics.
    const states = simulateStates(current, plan.swaps);
    for (const view of buildStepViews(states, plan.swaps, lang)) {
      lines.push(view.copyLine);
    }
    if (!stepsCount) {
      lines.push(
        lang === "ru"
          ? "Хайв уже совпадает с целью — свапы не нужны."
          : "The hive already matches the target — no swaps needed.",
      );
    }
  } else {
    lines.push(
      lang === "ru"
        ? "Только свапами цель недостижима: набор пчёл отличается."
        : "Target is unreachable with swaps only: the bee sets differ.",
    );
    for (const m of plan.diff.missing) {
      const info = parseKey(m.key);
      if (info) {
        lines.push(
          lang === "ru"
            ? `Не хватает: ${m.count}× ${formatToken(info, lang)}`
            : `Missing: ${m.count}× ${formatToken(info, lang)}`,
        );
      }
    }
    for (const m of plan.diff.extra) {
      const info = parseKey(m.key);
      if (info) {
        lines.push(
          lang === "ru"
            ? `Лишняя: ${m.count}× ${formatToken(info, lang)}`
            : `Extra: ${m.count}× ${formatToken(info, lang)}`,
        );
      }
    }
  }
  lines.push("");
  const none = lang === "ru" ? "нет" : "none";
  const comboList = (list: ActiveCombo[]) =>
    list.length
      ? list.map((c) => `${c.combo.name} [${c.code}]`).join(", ")
      : none;
  lines.push(
    lang === "ru"
      ? `Комбо сейчас: ${comboList(activeCurrent)}`
      : `Combos now: ${comboList(activeCurrent)}`,
  );
  lines.push(
    lang === "ru"
      ? `Комбо в цели: ${comboList(activeTarget)}`
      : `Combos in target: ${comboList(activeTarget)}`,
  );
  return lines.join("\n");
}
