<script lang="ts">
  import { t, type MessageKey } from "../lib/i18n.svelte";

  interface Props {
    onGoPlanner: () => void;
    onGoCatalog: () => void;
  }

  let { onGoPlanner, onGoCatalog }: Props = $props();

  const SHOTS: { src: string; key: MessageKey }[] = [
    { src: "docs/screenshots/en/import-guide.jpg", key: "help.shotGuide" },
    { src: "docs/screenshots/en/import-review.jpg", key: "help.shotReview" },
    { src: "docs/screenshots/en/natro.jpg", key: "help.shotNatro" },
    { src: "docs/screenshots/en/natro-export.jpg", key: "help.shotNatroExport" },
  ];

  const btnBase =
    "inline-flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-bold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] [@media(pointer:coarse)]:min-h-11";
  const btnPrimary =
    btnBase + " border-gold bg-gold text-gold-ink hover:brightness-105";
  const btnGhost =
    btnBase + " border-line-2 bg-panel-2 text-text hover:border-line-strong";
</script>

<div class="flex flex-col gap-3">
  <div class="flex flex-wrap items-start justify-between gap-4">
    <div class="min-w-0 flex-1">
      <div class="eyebrow">{t("help.eyebrow")}</div>
      <h2 class="text-[26px] leading-tight font-semibold text-text">
        {t("help.title")}
      </h2>
      <p class="text-muted mt-2 max-w-[800px] text-sm leading-[1.55]">
        {t("help.intro")}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button type="button" class={btnPrimary} onclick={onGoPlanner}
        >{t("help.openPlanner")}</button
      >
      <button type="button" class={btnGhost} onclick={onGoCatalog}
        >{t("tab.combos")}</button
      >
    </div>
  </div>

  <div
    class="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(360px,1fr))]"
  >
    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-whatSlotSwapper">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M7 7h11l-3-3M17 17H6l3 3" />
        </svg>
      </div>
      <h3 id="help-whatSlotSwapper" class="text-[15px] font-semibold text-text">{t("help.whatSlotSwapper")}</h3>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {t("help.swapperIntro")}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {t("help.swapperInfeasible")}
      </p>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-whyMinimal">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 19h14M7 16V9m5 7V5m5 11v-5" />
        </svg>
      </div>
      <h3 id="help-whyMinimal" class="text-[15px] font-semibold text-text">{t("help.whyMinimal")}</h3>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {t("help.cyclesIntro")}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {t("help.cyclesProof")}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {t("help.exactAndMotion")}
      </p>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-comboRules">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M12 2 20 6.5v11L12 22 4 17.5v-11L12 2Z" />
        </svg>
      </div>
      <h3 id="help-comboRules" class="text-[15px] font-semibold text-text">{t("help.comboRules")}</h3>
      <ul
        class="flex list-disc flex-col gap-[5px] pl-[18px] text-[13.5px] leading-[1.55] text-muted marker:text-danger"
      >
        <li>
          {t("help.comboCount")}
        </li>
        <li>
          {t("help.comboMoveOnly")}
        </li>
        <li>
          {t("help.comboRequirements")}
        </li>
        <li>
          {t("help.mutationReroll")}
        </li>
        <li>
          {t("help.giftedTreat")}
        </li>
        <li>
          {t("help.oneComboPerBee")}
        </li>
        <li>
          {t("help.overlapRule")}
        </li>
      </ul>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4 md:col-span-full" aria-labelledby="help-screenshotHowTo">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 7h3l2-2h6l2 2h3v12H4V7Z" /><circle
            cx="12"
            cy="13"
            r="3.5"
          />
        </svg>
      </div>
      <h3 id="help-screenshotHowTo" class="text-[15px] font-semibold text-text">{t("help.screenshotHowTo")}</h3>
      <ol role="list" class="grid list-none grid-cols-1 gap-2 lg:grid-cols-3">
        <li
          class="rounded-control border-line-2 bg-panel-2 flex items-start gap-[9px] border px-2.5 py-[9px] text-[12.5px] leading-[1.4]"
        >
          <span
            class="grid size-[26px] flex-none place-items-center rounded-full border border-gold/50 font-mono text-[13px] font-semibold text-gold tabular-nums"
            >1</span
          >
          <span>
            <b class="text-text-bright block text-[13px] font-extrabold"
              >{t("importModal.guideStep1Title")}</b
            >
            <span class="text-muted mt-0.5 block text-[11.5px]"
              >{t("help.guideStep1Detail")}</span
            >
          </span>
        </li>
        <li
          class="rounded-control border-line-2 bg-panel-2 flex items-start gap-[9px] border px-2.5 py-[9px] text-[12.5px] leading-[1.4]"
        >
          <span
            class="grid size-[26px] flex-none place-items-center rounded-full border border-gold/50 font-mono text-[13px] font-semibold text-gold tabular-nums"
            >2</span
          >
          <span>
            <b class="text-text-bright block text-[13px] font-extrabold"
              >{t("help.guideStep2Title")}</b
            >
            <span class="text-muted mt-0.5 block text-[11.5px]"
              >{t("help.guideStep2Detail")}</span
            >
          </span>
        </li>
        <li
          class="rounded-control border-line-2 bg-panel-2 flex items-start gap-[9px] border px-2.5 py-[9px] text-[12.5px] leading-[1.4]"
        >
          <span
            class="grid size-[26px] flex-none place-items-center rounded-full border border-gold/50 font-mono text-[13px] font-semibold text-gold tabular-nums"
            >3</span
          >
          <span>
            <b class="text-text-bright block text-[13px] font-extrabold"
              >{t("help.guideStep3Title")}</b
            >
            <span class="text-muted mt-0.5 block text-[11.5px]"
              >{t("help.guideStep3Detail")}</span
            >
          </span>
        </li>
      </ol>
      <ul
        class="flex list-disc flex-col gap-[5px] pl-[18px] text-[13.5px] leading-[1.55] text-muted marker:text-danger"
      >
        <li>
          {t("help.calibrationHint")}
        </li>
        <li>
          {t("help.reviewHint")}
        </li>
        <li>
          {t("help.colorCheckHint")}
        </li>
        <li>{t("help.giftedDetection")}</li>
      </ul>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-builder">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m15 5 4 4-9 9-5 1 1-5 9-9Z" /><path d="M13 7l4 4" />
        </svg>
      </div>
      <h3 id="help-builder" class="text-[15px] font-semibold text-text">{t("help.builder")}</h3>
      <ul
        class="flex list-disc flex-col gap-[5px] pl-[18px] text-[13.5px] leading-[1.55] text-muted marker:text-danger"
      >
        <li>{t("help.touchKeyboard")}</li>
        <li>
          {t("help.builderBrush")}
        </li>
        <li>
          {t("help.builderDrag")}
        </li>
        <li>{t("help.unifiedUndo")}</li>
        <li>
          {t("help.builderGiftAll")}
        </li>
        <li>
          {t("help.builderNatro")}
        </li>
      </ul>
    </section>

    <section class="panel-card relative flex flex-col gap-2 p-4" aria-labelledby="help-targetAndCombos">
      
      <div
        class="grid size-[38px] -rotate-3 place-items-center rounded-control border border-gold-deep/60 bg-panel-2 text-gold"
      >
        <svg
          class="size-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /><path
            d="M12 2v3m0 14v3M2 12h3m14 0h3"
          />
        </svg>
      </div>
      <h3 id="help-targetAndCombos" class="text-[15px] font-semibold text-text">{t("help.targetAndCombos")}</h3>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {t("help.targetSources")}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {t("help.catalogFilter")}
      </p>
      <p class="text-[13.5px] leading-[1.55] text-muted">
        {t("help.planStepHover")}
      </p>
    </section>
  </div>

  <section
    class="panel-card flex flex-col gap-2 p-4"
    aria-labelledby="help-visual-guides"
  >
    <h3 id="help-visual-guides" class="text-[15px] font-semibold text-text">
      {t("help.screenshotsTitle")}
    </h3>
    <ul role="list" class="grid grid-cols-2 gap-2.5 md:grid-cols-4">
      {#each SHOTS as shot (shot.src)}
        <li>
          <a
            class="group flex flex-col gap-1.5 rounded-control border border-line-2 bg-panel-2 p-1.5 transition-colors hover:border-gold"
            href={shot.src}
            target="_blank"
            rel="noopener noreferrer"
          >
            <img
              class="aspect-[16/10] w-full rounded-[6px] object-cover object-top"
              src={shot.src}
              alt=""
              loading="lazy"
            />
            <span
              class="text-[12px] font-semibold text-muted group-hover:text-text"
              >{t(shot.key)}</span
            >
          </a>
        </li>
      {/each}
    </ul>
  </section>

  <section
    class="flex flex-col gap-1.5 rounded-[255px_14px_225px_14px/14px_225px_14px_255px] border-2 border-dashed border-line bg-panel-2 p-4 text-muted shadow-[3px_4px_0_rgba(0,0,0,0.3)]"
    aria-labelledby="help-details"
  >
    <h2 id="help-details" class="sr-only">
      {t("help.detailsHeading")}
    </h2>
    <h3
      id="help-slotNumbering"
      class=" text-[22px] leading-none font-semibold text-text"
    >
      {t("help.slotNumbering")}
    </h3>
    <p class="max-w-[1050px] text-[13px] leading-[1.55] text-muted">
      {t("help.slotNumberingDetail")}
    </p>
    <h3
      id="help-dataAndCredits"
      class=" mt-2 text-[22px] leading-none font-semibold text-text"
    >
      {t("help.dataAndCredits")}
    </h3>
    <p class="max-w-[1050px] text-[13px] leading-[1.55] text-muted">
      {t("help.credits")}
    </p>
    <ul role="list" class="flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="https://hiveutils.github.io/"
          target="_blank"
          rel="noopener noreferrer">HiveUtils</a
        >
      </li>
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="https://bee-swarm-simulator.fandom.com/wiki/Bee_Swarm_Simulator_Wiki"
          target="_blank"
          rel="noopener noreferrer">Bee Swarm Simulator Wiki (CC BY-SA)</a
        >
      </li>
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="https://www.fuzzymacro.com/docs/guides/bee-swarm-guides"
          target="_blank"
          rel="noopener noreferrer">FuzzyMacro guides</a
        >
      </li>
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="src/data/templates.NOTICE.txt"
          target="_blank"
          rel="noopener noreferrer">templates.NOTICE.txt</a
        >
      </li>
      <li>
        <a
          class="underline decoration-line-strong underline-offset-2 hover:text-text"
          href="README.md"
          target="_blank"
          rel="noopener noreferrer">README.md</a
        >
      </li>
    </ul>
  </section>
</div>
