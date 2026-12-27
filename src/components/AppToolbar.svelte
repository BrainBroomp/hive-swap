<script lang="ts">
  import { appBtnDangerGhost as btnDangerGhost, appBtnGhost as btnGhost, appBtnPrimary as btnPrimary, appBtnSm as btnSm, appIconBtn as iconBtn } from "../lib/uiStyle";
  import { HIVE_SIZES } from "../lib/hive";
  import {
    formatCount,
    i18n,
    PLURAL_FORMS,
    t,
    type Lang,
    type PluralForms,
  } from "../lib/i18n.svelte";

  const ROWS: Record<Lang, PluralForms> = {
    en: { one: 'row', other: 'rows' },
    ru: { one: 'ряд', few: 'ряда', many: 'рядов', other: 'рядов' },
  };

  interface Props {
    size: number;
    hasCurrent: boolean;
    hasTarget: boolean;
    confirmReset: boolean;
    canUndo: boolean;
    canRedo: boolean;
    onChangeSize: (size: number) => void;
    onLoadDemo: () => void;
    onOpenPublish: () => void;
    onArmReset: () => void;
    onConfirmReset: () => void;
    onCancelReset: () => void;
    onUndo: () => void;
    onRedo: () => void;
  }

  let {
    size,
    hasCurrent,
    hasTarget,
    confirmReset,
    canUndo,
    canRedo,
    onChangeSize,
    onLoadDemo,
    onOpenPublish,
    onArmReset,
    onConfirmReset,
    onCancelReset,
    onUndo,
    onRedo,
  }: Props = $props();
</script>

        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="min-w-0 flex-1">
            <div class="eyebrow xl:hidden">{t("app.eyebrow")}</div>
            <h1
              class="mt-1 text-[clamp(24px,3vw,34px)] leading-tight font-semibold text-text max-md:text-[23px] xl:mt-0 xl:text-[20px]"
            >
              {t("app.heroLead")}<span class="text-gold"
                >{t("app.heroTarget")}</span
              >
            </h1>
            <p class="mt-2 max-w-[690px] text-sm leading-[1.55] text-muted max-md:hidden xl:hidden">
              {t("app.introDescription")}
            </p>
          </div>

          <div class="flex flex-col items-end gap-2.5 max-md:items-start max-md:gap-1.5 xl:flex-row xl:items-center">
            <div
              class="flex flex-wrap items-center gap-2"
              role="group"
              aria-label={t("app.hiveSizeAria")}
            >
              <span class="text-muted text-[12.5px] font-bold"
                >{t("app.sizeLabel")}</span
              >
              <div
                class="border-line-2 inline-flex gap-0.5 rounded-md border bg-bg p-1"
              >
                {#each HIVE_SIZES as s (s)}
                  <button
                    type="button"
                    class="rounded px-[11px] py-[5px] font-mono text-[12px] font-semibold tabular-nums text-muted transition-colors duration-[120ms] hover:text-text data-[active=true]:bg-gold data-[active=true]:text-gold-ink max-md:min-h-11"
                    data-active={size === s}
                    aria-pressed={size === s}
                    onclick={() => onChangeSize(s)}
                    title={s === 25
                      ? t("app.starterHive")
                      : s === 50
                        ? t("app.maxHive")
                        : t("app.hiveSizeTooltip", { size: formatCount(i18n.lang, s, PLURAL_FORMS.slots[i18n.lang]), rows: formatCount(i18n.lang, s / 5, ROWS[i18n.lang]) })}
                  >
                    {s}
                  </button>
                {/each}
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                class={(hasCurrent || hasTarget ? btnPrimary : btnGhost) + btnSm}
                onclick={onLoadDemo}
                title={t("app.loadDemoTitle")}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path
                    d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2z"
                  />
                </svg>
                {t("app.demo")}
              </button>

              <button
                type="button"
                class={btnGhost + btnSm}
                disabled={!hasCurrent}
                onclick={() => onOpenPublish()}
                title={t("app.publishCurrentTitle")}
              >
                {t("app.publishHive")}
              </button>

              {#if confirmReset}
                <div
                  class="relative inline-flex flex-wrap items-center gap-1.5 rounded-md border border-danger/60 bg-panel-2 px-2 py-1"
                >
                  <span class="text-[12px] font-semibold text-text"
                    >{t("app.resetAll")}?</span
                  >
                  <button
                    type="button"
                    class={btnDangerGhost + btnSm}
                    onclick={onConfirmReset}
                  >
                    {t("app.confirm")}
                  </button>
                  <button
                    type="button"
                    class={btnGhost + btnSm}
                    onclick={onCancelReset}
                  >
                    {t("action.cancel")}
                  </button>
                </div>
              {:else}
                <button
                  type="button"
                  class={btnDangerGhost + btnSm}
                  onclick={onArmReset}
                  title={t("app.clearBothHives")}
                >
                  {t("app.resetAll")}
                </button>
              {/if}

              <div class="inline-flex gap-1">
                <button
                  type="button"
                  class={iconBtn}
                  disabled={!canUndo}
                  onclick={onUndo}
                  title={t("app.undoTitle")}
                  aria-label={t("hive.undo")}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M9 14L4 9l5-5" /><path
                      d="M4 9h10a6 6 0 0 1 0 12h-3"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  class={iconBtn}
                  disabled={!canRedo}
                  onclick={onRedo}
                  title={t("app.redoTitle")}
                  aria-label={t("app.redo")}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M15 14l5-5-5-5" /><path
                      d="M20 9H10a6 6 0 0 0 0 12h3"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>

