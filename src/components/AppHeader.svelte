<script lang="ts">
  import { t, type Lang } from "../lib/i18n.svelte";

  type Tab = "planner" | "combos" | "help" | "explore";
  const TABS: readonly Tab[] = ["planner", "combos", "help", "explore"];

  interface Props {
    tab: Tab;
    lang: Lang;
    combosCount: number;
    onHome: () => void;
    onSelectTab: (tab: Tab) => void;
    onSetLang: (lang: Lang) => void;
    tabLabel: (tab: Tab) => string;
  }

  let { tab, lang, combosCount, onHome, onSelectTab, onSetLang, tabLabel }: Props = $props();

  let tabEls: (HTMLButtonElement | undefined)[] = [];

  function onTabKeydown(e: KeyboardEvent, idx: number): void {
    let nextIdx: number;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TABS.length - 1;
    else return;
    e.preventDefault();
    onSelectTab(TABS[nextIdx]);
    tabEls[nextIdx]?.focus();
  }
</script>

  <a
    href="#main-content"
    class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[4000] focus:rounded-md focus:bg-gold focus:px-3 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-gold-ink"
  >{t("app.skipToContent")}</a>
  <header
    class="sticky top-0 z-[300] border-b border-line bg-panel"
  >
    <div
      class="mx-auto flex min-h-[52px] w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-1 max-md:flex-nowrap max-md:gap-x-3.5 max-md:px-3 max-xs:flex-nowrap max-xs:gap-x-2"
    >
      <button
        type="button"
        class="flex items-center gap-2.5 text-left"
        onclick={() => onHome()}
        title={t("app.home")}
        aria-label={t("app.home")}
      >
        <span
          class="grid place-items-center"
          aria-hidden="true"
        >
          <svg viewBox="0 0 64 64" width="28" height="28">
            <path d="M16 6h32l14 26-14 26H16L2 32z" fill="var(--color-gold)" />
            <path d="M16 11h32l11.5 21L48 53H16L4.5 32z" fill="var(--color-bg)" />
            <path
              d="M22 25h16l-5-5m9 19H26l5 5"
              fill="none"
              stroke="var(--color-gold)"
              stroke-width="5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
        <span class="flex flex-col max-sm:hidden">
          <span
            class="text-[15px] leading-none font-semibold text-text"
          >
            Hive<span class="text-gold">Swap</span>
          </span>
          <span class="text-faint max-xs:hidden mt-[3px] text-[10px] xl:hidden">
            Bee Swarm Simulator · Hive Combos
          </span>
        </span>
      </button>

      <div
        class="inline-flex gap-1 rounded-md border border-line-2 bg-bg p-1 max-xs:min-w-0 max-xs:flex-1"
        aria-label={t("app.sections")}
        role="tablist"
      >
        {#each TABS as tb, i (tb)}
          <button
            bind:this={tabEls[i]}
            type="button"
            id={`tab-${tb}`}
            role="tab"
            aria-selected={tab === tb}
            aria-controls={`panel-${tb}`}
            tabindex={tab === tb ? 0 : -1}
            data-active={tab === tb}
            class="text-muted hover:text-text data-[active=true]:text-gold-ink inline-flex items-center gap-1.5 rounded-md border-0 bg-transparent px-[13px] py-1.5 text-[13px] font-semibold transition-colors duration-[120ms] hover:bg-panel-3 max-md:min-h-11 data-[active=true]:bg-gold max-sm:px-2 max-sm:text-[12px] max-xs:min-w-0 max-xs:flex-1 max-xs:justify-center"
            onclick={() => onSelectTab(tb)}
            onkeydown={(e) => onTabKeydown(e, i)}
          >
            {tabLabel(tb)}
            {#if tb === "combos"}
              <span
                class="rounded-md bg-text/15 px-1.5 py-px font-mono text-[10.5px] font-semibold tabular-nums max-sm:hidden"
              >
                {combosCount}
              </span>
            {/if}
          </button>
        {/each}
      </div>

      <div
        class="border-line-2 inline-flex gap-0.5 rounded-md border bg-bg p-1"
        role="group"
        aria-label={t("app.interfaceLanguage")}
      >
        <button
          type="button"
          class="rounded px-[9px] py-[5px] font-mono text-[11px] font-semibold text-muted transition-colors duration-[120ms] hover:text-text data-[active=true]:bg-gold data-[active=true]:text-gold-ink max-md:min-h-11"
          data-active={lang === "en"}
          aria-pressed={lang === "en"}
          onclick={() => onSetLang("en")}
          title="English"
        >
          EN
        </button>
        <button
          type="button"
          class="rounded px-[9px] py-[5px] font-mono text-[11px] font-semibold text-muted transition-colors duration-[120ms] hover:text-text data-[active=true]:bg-gold data-[active=true]:text-gold-ink max-md:min-h-11"
          data-active={lang === "ru"}
          aria-pressed={lang === "ru"}
          onclick={() => onSetLang("ru")}
          title="Русский"
        >
          RU
        </button>
      </div>

      <div
        class="text-muted ml-auto hidden items-center gap-[7px] text-xs whitespace-nowrap xl:flex"
        title={t("app.localStorageNote")}
      >
        <span
          class="bg-green size-[7px] rounded-full"
          aria-hidden="true"
        ></span>
        {t("app.offlineNote")}
      </div>
    </div>
  </header>

