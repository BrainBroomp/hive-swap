<script lang="ts">
  import { catalogBtnGhostSm as btnGhostSm, catalogBtnTarget as btnTarget, catalogStatusChip as statusChip } from "../lib/uiStyle";
  import BeeTile from "./BeeTile.svelte";
  import {
    GIFT_TREAT,
    MUTATION_TREAT,
    type ComboAvailability,
    type ComboPlan,
  } from "../lib/combos";
  import type { IndexedCombo } from "../lib/comboCatalogModel";
  import ComboShape from "./ComboShape.svelte";
  import {
    beeName,
    comboNeedsLabel,
    formatCount,
    mutationName,
    plural,
    PLURAL_FORMS,
  } from "../lib/i18n/index";
  import type { Lang, PluralForms } from "../lib/i18n/index";
  import { i18n, t } from "../lib/i18n.svelte";

  const STEP_FORMS: Record<Lang, PluralForms> = {
    en: { one: "step", other: "steps" },
    ru: { one: "шаг", few: "шага", many: "шагов", other: "шагов" },
  };

  interface Props {
    entry: IndexedCombo;
    av: ComboAvailability;
    fits: boolean;
    inCurrent: boolean;
    inTarget: boolean;
    highlighted: boolean;
    plan: ComboPlan | undefined;
    size: number;
    hasCurrent: boolean;
    blockedMessage: string | null;
    onTogglePlan: (open: boolean) => void;
    onApply: () => void;
    onGoPlanner: () => void;
  }

  let {
    entry,
    av,
    fits,
    inCurrent,
    inTarget,
    highlighted,
    plan,
    size,
    hasCurrent,
    blockedMessage,
    onTogglePlan,
    onApply,
    onGoPlanner,
  }: Props = $props();

  const c = $derived(entry.combo);
  const mut = $derived(entry.mutation);
  const missingMap = $derived(
    new Map(av.missing.map((m) => [m.bee + "|" + m.gifted, m.count])),
  );

  function treatLabel(treat: string | null): string {
    if (treat === GIFT_TREAT) return t("catalog.treatStar");
    if (treat === MUTATION_TREAT) return t("catalog.treatBitterberries");
    return treat ?? "";
  }
</script>


        <article
          id="combo-card-{c.code}"
          class="panel-card hover:border-gold/40 data-[highlight=true]:outline-gold relative flex min-w-0 scroll-mt-[90px] flex-col gap-2.5 p-3 transition-colors [contain-intrinsic-size:auto_250px] [content-visibility:auto] data-[highlight=true]:outline-3 data-[target=true]:outline-2 data-[target=true]:outline-green-700"
          data-highlight={highlighted}
          data-target={inTarget && !highlighted}
        >
          <div class="flex flex-col gap-3 md:flex-row md:items-start">
            <div
              class="rounded-control border-line-2 bg-input flex min-h-[92px] w-full flex-[0_0_126px] items-center justify-center border p-1 max-md:min-h-[68px] max-md:flex-[0_0_auto] md:w-auto"
              role="img"
              aria-label={t("catalog.shapeAria", {
                name: c.name,
                needs: entry.needs
                  .map((n) => beeName(n.bee, i18n.lang) + " ×" + n.count)
                  .join(", "),
              })}
            >
              <ComboShape
                combo={c}
                maxW={118}
                maxH={88}
                frame={entry.built.color === "#ffffff"
                  ? "var(--color-frame-a)"
                  : entry.built.color}
              />
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="text-faint font-mono text-[11px] font-semibold tabular-nums"
                  >{c.code}</span
                >
                <h3 class=" text-text text-[22px] leading-[1.05] font-semibold">
                  {c.name}
                </h3>
              </div>
              <div class="mt-1.5 flex flex-wrap gap-[5px]">
                <span
                  class="text-faint text-[11.5px] font-semibold tabular-nums"
                  >{plural(
                    i18n.lang,
                    c.slots.length,
                    PLURAL_FORMS.bees[i18n.lang],
                  )}</span
                >
                {#if entry.needGifted}
                  <span
                    class={statusChip +
                      " border-gold-deep/50 !text-gold-soft !bg-transparent"}
                    >★ {t("label.giftedRequired")}</span
                  >
                {/if}
                {#if mut}
                  <span
                    class={statusChip +
                      " border-violet/40 !bg-violet/10 !text-violet-soft"}
                    title={t("catalog.mutationGroupTitle", {
                      group: i18n.lang === "ru" ? mut.ru : mut.en,
                    })}
                  >
                    {t("label.mutation")}: {mutationName(mut.id, i18n.lang)}
                  </span>
                {/if}
                {#if inCurrent}
                  <span
                    class={statusChip +
                      " border-cyan/30 !bg-cyan/10 !text-mint-soft"}
                    >{t("label.activeNow")}</span
                  >
                {/if}
                {#if inTarget}
                  <span
                    class={statusChip +
                      " border-green/40 !bg-green/10 !text-green-soft"}
                    >✓ {t("label.inTarget")}</span
                  >
                {/if}
              </div>
              <ul
                class="text-muted marker:text-gold-deep mt-2 list-disc pl-4 text-[12.5px] leading-[1.45]"
                lang="en"
              >
                {#each c.effect as e}
                  <li>{e}</li>
                {/each}
              </ul>
            </div>
          </div>

          <div class="border-line flex flex-col gap-2 border-t pt-2">
            <div class="flex flex-wrap gap-[5px]">
              {#each entry.needs as n (n.bee + "|" + n.gifted)}
                {const miss = $derived(
                  missingMap.get(n.bee + "|" + n.gifted) ?? 0,
                )}
                <span
                  class="inline-flex items-center gap-1 rounded-[9px] border py-0.5 pr-1.5 pl-[3px] text-[11px] font-bold whitespace-nowrap tabular-nums {miss >
                  0
                    ? 'border-hazard/40 bg-hazard/10 text-hazard-soft'
                    : 'border-line bg-panel-2 text-text'}"
                  title={comboNeedsLabel(n, i18n.lang) +
                    (miss > 0
                      ? t("catalog.missingCount", { count: miss })
                      : "")}
                >
                  <BeeTile bee={n.bee} gifted={n.gifted > 0} imgClass="bee-tile size-5 rounded-[5px] object-contain p-px" />
                  <span
                    >{n.count}× {beeName(n.bee, i18n.lang)}</span
                  >
                </span>
              {/each}
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              {#if hasCurrent}
                {#if !fits}
                  <span
                    class="text-hazard-soft text-[11.5px] leading-[1.3] font-bold"
                    >{t("catalog.doesNotFitShort", { size })}</span
                  >
                {:else if av.status === "ready"}
                  <span
                    class="text-[11.5px] leading-[1.3] font-bold text-green-800"
                    title={t("catalog.allBeesInHive")}
                  >
                    ✓ {t("label.buildableFromYours")}
                  </span>
                {:else if av.status === "upgradeable"}
                  <span
                    class="text-gold text-[11.5px] leading-[1.3] font-bold"
                    title={t("catalog.allSpeciesInHive")}
                  >
                    {t("catalog.upgradeSteps", {
                      count: formatCount(
                        i18n.lang,
                        av.upgradeSteps,
                        STEP_FORMS[i18n.lang],
                      ),
                    })}
                  </span>
                {:else}
                  <span
                    class="text-hazard-soft text-[11.5px] leading-[1.3] font-bold"
                    title={av.missing
                      .map((m) => comboNeedsLabel(m, i18n.lang))
                      .join(", ")}
                  >
                    {t("catalog.missing")}: {av.missing
                      .map((m) => comboNeedsLabel(m, i18n.lang))
                      .join(", ")}
                  </span>
                {/if}
              {:else}
                <span></span>
              {/if}
              <button
                type="button"
                class={btnTarget}
                disabled={!fits}
                onclick={onApply}
                title={fits
                  ? t("catalog.stampTitle")
                  : t("catalog.doesNotFitLong", { size })}
              >
                + {t("action.toTarget")}
              </button>
            </div>
            {#if blockedMessage}
              <div
                class="rounded-control border-hazard/40 bg-hazard/10 text-hazard-soft border px-2.5 py-2 text-[11.5px] leading-[1.4]"
                role="alert"
              >
                <span>{blockedMessage}</span>
                <button
                  type="button"
                  class={btnGhostSm + " mt-1.5"}
                  onclick={onGoPlanner}>{t("catalog.openSwapPlan")}</button
                >
              </div>
            {/if}
            {#if av.status !== "ready"}
              <details
                class="border-line border-t pt-2"
                ontoggle={(e) => onTogglePlan(e.currentTarget.open)}
              >
                <summary
                  class="text-faint hover:text-gold-soft cursor-pointer text-[11.5px] leading-[1.3] font-bold"
                >
                  {#if plan}
                    {#if av.status === "needs-bees"}
                      {plan.steps.filter((s) => s.action === "obtain").length >
                        0 &&
                      plan.steps.length >
                        plan.steps.filter((s) => s.action === "obtain").length
                        ? t("catalog.stepsNeedBeesAndUpgrades", {
                            count: plan.steps.length,
                          })
                        : t("catalog.stepsNeedBees", {
                            count: plan.steps.length,
                          })}
                    {:else}
                      {t("catalog.stepsFromYourBees", {
                        count: plan.steps.length,
                      })}
                    {/if}
                  {:else}
                    {t("catalog.stepsEllipsis")}
                  {/if}
                </summary>
                {#if plan}
                  <ol
                    class="mt-1.5 list-none pl-0 text-[11.5px] leading-[1.45]"
                  >
                    {#each plan.steps as step (step.order)}
                      <li class="border-line border-b py-1 last:border-b-0">
                        <b class="text-gold tabular-nums">{step.order}.</b>
                        {#if step.action === "obtain"}
                          {t("catalog.actionObtain")}
                          <span class="text-muted"
                            >({t("catalog.notInHive")})</span
                          >
                        {:else if step.action === "gift"}
                          {t("catalog.actionGift")}
                        {:else if step.action === "apply-mutation"}
                          {t("catalog.actionApplyMutation")}
                        {:else if step.action === "reroll-mutation"}
                          {t("catalog.actionRerollMutation")}
                        {/if}
                        · {t("catalog.slot")}
                        {step.slotIdx + 1}
                        · {beeName(step.bee, i18n.lang)}
                        {#if step.from && step.to && step.from !== step.to}
                          · {mutationName(step.from, i18n.lang)} → {mutationName(
                            step.to,
                            i18n.lang,
                          )}
                        {:else if step.to}
                          · {mutationName(step.to, i18n.lang)}
                        {/if}
                        {#if step.treat}
                          · <b>{treatLabel(step.treat)}</b>
                        {/if}
                        {#if step.action === "reroll-mutation"}
                          <span class="text-muted block pl-4">
                            {t("catalog.rerollHint")}
                          </span>
                        {/if}
                      </li>
                    {/each}
                  </ol>
                {/if}
              </details>
            {/if}
          </div>
        </article>
