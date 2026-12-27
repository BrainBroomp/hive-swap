/**
 * Shared button/control class kit (F36, QR-64/QR-60 adoption).
 *
 * One definition per control family, consumed by every component instead of
 * per-file duplicated `btn` strings. Each variant preserves the exact class
 * list its adopting site used before the extraction, so visuals are unchanged
 * — except coarse-pointer targets, which stay >= 44px (no `md:` shrink on
 * coarse pointers; see `appIconBtn`).
 */

export const appBtnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-transparent px-4 py-[9px] text-[13.5px] font-semibold leading-[1.2] whitespace-nowrap no-underline transition duration-[120ms] hover:not-disabled:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed";
export const appBtnPrimary = appBtnBase + " border-gold bg-gold text-gold-ink";
export const appBtnGhost =
  appBtnBase +
  " border-line-2 bg-panel-2 text-muted hover:not-disabled:border-line-strong hover:not-disabled:text-text";
export const appBtnDangerGhost =
  appBtnBase + " border-rose/40 text-rose-soft hover:not-disabled:border-rose";
export const appBtnSm =
  " px-[11px] py-1.5 text-[12.5px] rounded-md [@media(pointer:coarse)]:min-h-11";
export const appIconBtn =
  "grid place-items-center size-11 md:[@media(pointer:fine)]:size-8 rounded-md border border-line-2 bg-panel-2 text-muted transition-colors duration-[120ms] hover:not-disabled:border-line-strong hover:not-disabled:text-text disabled:opacity-35";

export const catalogBtnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-bold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] disabled:opacity-40 disabled:cursor-not-allowed [@media(pointer:coarse)]:min-h-11";
export const catalogBtnGhost =
  catalogBtnBase + " border-line-2 bg-panel-2 text-text hover:border-gold/50";
export const catalogBtnGhostSm =
  catalogBtnGhost + " px-2.5 py-1.5 text-[12px] rounded-md";
export const catalogBtnTarget =
  catalogBtnBase +
  " border-gold/40 px-2.5 py-1.5 text-[12px] rounded-md text-gold-soft hover:border-gold hover:bg-gold hover:text-gold-ink";
export const catalogInputCls =
  "rounded-control border border-line-2 bg-input px-3 py-2 text-[13px] text-text placeholder:text-placeholder outline-none focus:border-gold";
export const catalogChipCls =
  "chip [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:py-2.5 data-[active=true]:border-gold-deep data-[active=true]:bg-gold/30 data-[active=true]:text-text";
export const catalogStatusChip =
  "inline-flex items-center gap-0.375rem rounded-[6px] border px-2.5 py-1 text-[12px] font-semibold leading-[1.25] whitespace-nowrap cursor-default";

export const exploreBtn =
  "rounded-control border px-3 py-1.5 text-[12.5px] font-bold transition disabled:opacity-45 [@media(pointer:coarse)]:min-h-11";
export const exploreBtnPaper =
  exploreBtn + " border-line-2 bg-panel-2 text-muted hover:border-gold hover:text-text";
export const exploreInputCls =
  "rounded-control border-line bg-panel-2/90 text-text focus:border-gold-deep min-h-9 border px-2.5 text-[12.5px] font-semibold outline-none [@media(pointer:coarse)]:min-h-11";

export const helpBtnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-bold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] [@media(pointer:coarse)]:min-h-11";
export const helpBtnPrimary =
  helpBtnBase + " border-gold bg-gold text-gold-ink hover:brightness-105";
export const helpBtnGhost =
  helpBtnBase + " border-line-2 bg-panel-2 text-text hover:border-line-strong";

export const hivePanelBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-line-2 bg-panel-2 px-2 py-1 text-[11.5px] font-semibold leading-[1.2] whitespace-nowrap text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-text disabled:opacity-40 disabled:cursor-not-allowed min-h-11 md:[@media(pointer:fine)]:min-h-8";
export const hivePanelBtnGold =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-gold bg-gold px-2 py-1 text-[11.5px] font-semibold leading-[1.2] whitespace-nowrap text-gold-ink transition-colors duration-[120ms] hover:bg-gold-2 disabled:opacity-40 disabled:cursor-not-allowed min-h-11 md:[@media(pointer:fine)]:min-h-8";
export const hivePanelBtnNatro =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-line-2 bg-panel-2 px-2 py-1 text-[11.5px] font-semibold leading-[1.2] whitespace-nowrap text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-text min-h-11 md:[@media(pointer:fine)]:min-h-8";
export const hivePanelIconBtn =
  "grid place-items-center size-11 md:[@media(pointer:fine)]:size-8 rounded-md border border-line-2 bg-panel-2 text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-text disabled:opacity-35";

export const importBtnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-control border border-transparent px-4 py-[9px] text-[13.5px] font-extrabold leading-[1.2] whitespace-nowrap no-underline transition duration-[120ms] hover:not-disabled:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed disabled:grayscale-[0.3] [@media(pointer:coarse)]:min-h-11";
export const importBtnPrimary =
  importBtnBase + " bg-gold text-gold-ink hover:not-disabled:brightness-105";
export const importBtnGhost =
  importBtnBase +
  " border-line-2 bg-panel-2 text-text hover:not-disabled:border-line-strong hover:not-disabled:text-text-bright";
export const importBtnGhostSm = importBtnGhost + " px-[11px] py-1.5 text-[12.5px] rounded-md";
export const importCalBtnGhostSm =
  importBtnGhost + " px-[11px] py-1.5 text-[12.5px] rounded-[10px]";
export const importBtnDangerGhost =
  importBtnGhost + " text-rose-soft hover:not-disabled:border-rose/50";
export const importIconBtn =
  "grid size-11 rotate-3 place-items-center rounded-full border-2 border-line bg-gold text-gold-ink transition duration-[120ms] hover:-rotate-3 hover:not-disabled:brightness-105 disabled:opacity-35";
export const importNudgeBtn =
  "grid size-11 place-items-center rounded-[10px] border border-line-2 bg-panel-2 text-text transition duration-[120ms] hover:not-disabled:border-line-strong hover:not-disabled:text-gold-soft disabled:opacity-45 disabled:cursor-not-allowed";

export const importReviewBtnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-control border px-3.5 py-2 text-[12.5px] font-extrabold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] disabled:opacity-40 disabled:cursor-not-allowed [@media(pointer:coarse)]:min-h-11";
export const importReviewBtnPrimary =
  importReviewBtnBase + " border-gold bg-gold text-gold-ink hover:brightness-105";
export const importReviewBtnGhostSm =
  importReviewBtnBase +
  " border-line-2 bg-panel-2 px-2.5 py-1.5 rounded-md text-[12px] hover:border-gold/45 hover:bg-panel-3";
export const importReviewInputCls =
  "rounded-control border border-line-2 bg-bg px-2.5 py-1.5 text-[12.5px] text-text placeholder:text-placeholder outline-none focus:border-gold/70 focus:ring-2 focus:ring-gold/20 [@media(pointer:coarse)]:min-h-11";
export const importReviewChipCls =
  "chip [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:py-2.5 data-[active=true]:border-gold/60 data-[active=true]:bg-gold/10 data-[active=true]:text-gold-soft";

export const natroBtnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-control border px-3 py-2 text-[13px] font-bold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] disabled:opacity-45 disabled:cursor-not-allowed [@media(pointer:coarse)]:min-h-11";
export const natroBtnPrimary =
  natroBtnBase + " border-gold bg-gold text-gold-ink hover:brightness-105";
export const natroBtnGhost =
  natroBtnBase + " border-line-2 bg-panel-2 text-text hover:border-line-strong";
export const natroBtnGhostSm = natroBtnGhost + " px-2.5 py-1.5 text-[12px] rounded-md";

export const paletteBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-md border border-line-2 bg-panel-2 px-2.5 py-1.5 text-[12px] font-semibold leading-[1.2] whitespace-nowrap text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-text data-[active=true]:border-line-strong data-[active=true]:bg-panel-3 data-[active=true]:text-text disabled:opacity-40 disabled:cursor-not-allowed min-h-11 md:[@media(pointer:fine)]:min-h-8";
export const paletteChipBtn =
  "inline-flex items-center rounded-md border border-line-2 bg-panel-2 px-2 py-1 text-[11px] font-semibold text-muted transition-colors duration-[120ms] hover:border-line-strong hover:text-text data-[active=true]:border-line-strong data-[active=true]:bg-panel-3 data-[active=true]:text-text [@media(pointer:coarse)]:min-h-11";
export const paletteSelectCls =
  "min-h-11 min-w-0 flex-1 cursor-pointer rounded-md border border-line-2 bg-bg px-2 py-1.5 text-[12px] font-semibold text-text outline-none transition-colors duration-[120ms] focus:border-gold md:[@media(pointer:fine)]:min-h-8 [&>option]:bg-panel-2";
export const paletteToolBtn =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[5px] px-1 py-1.5 text-[12px] font-semibold whitespace-nowrap text-muted transition-colors duration-[120ms] hover:text-text data-[active=true]:bg-panel-3 data-[active=true]:text-text md:[@media(pointer:fine)]:min-h-9";

export const planBtnBase =
  "inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-[13px] font-semibold leading-[1.2] whitespace-nowrap transition-colors duration-[120ms] disabled:opacity-40 disabled:cursor-not-allowed [@media(pointer:coarse)]:min-h-11";
export const planBtnPrimary = planBtnBase + " border-gold bg-gold text-gold-ink hover:bg-gold-2";
export const planBtnGhost =
  planBtnBase + " border-line-2 bg-panel-2 text-muted hover:border-line-strong hover:text-text";
export const planBtnGhostSm = planBtnGhost + " px-2.5 py-1.5 text-[12px] rounded-md";
export const planBtnPrimarySm = planBtnPrimary + " px-2.5 py-1.5 text-[12px] rounded-md";

export const publishBtn =
  "inline-flex items-center justify-center gap-1.5 rounded-control border px-3.5 py-2 text-[13px] font-bold transition disabled:opacity-45 [@media(pointer:coarse)]:min-h-11";
export const publishBtnPrimary =
  publishBtn + " border-gold bg-gold text-gold-ink hover:brightness-105";
export const publishBtnGhost =
  publishBtn + " border-line-2 bg-panel-2 text-muted hover:border-gold hover:text-text";
export const publishFieldCls =
  "rounded-control border-line bg-panel-2/90 text-text focus:border-gold-deep w-full border px-3 py-2 text-[13px] font-semibold outline-none";