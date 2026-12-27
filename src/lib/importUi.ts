/**
 * Shared import-flow screenshot frame chrome (F36, QR-60 adoption).
 *
 * ImportCalibration and ImportReview both draw the user's screenshot in a
 * bordered frame with a hex overlay SVG on top; the frame/img/overlay class
 * lists live here so the two surfaces cannot drift. The only intended
 * difference between the modes is the max-height/radius/overlay cursor,
 * preserved per-mode below.
 */

export type ImportFrameMode = 'calibrate' | 'review';

export function importScreenshotFrameCls(mode: ImportFrameMode): string {
  return mode === 'calibrate'
    ? 'relative inline-block max-w-full overflow-hidden rounded-[14px] border-2 border-line bg-bg leading-none'
    : 'relative inline-block max-w-full self-start overflow-hidden rounded-control border-2 border-line bg-bg leading-none';
}

export function importScreenshotImgCls(mode: ImportFrameMode): string {
  return mode === 'calibrate'
    ? 'block h-auto w-auto max-w-full max-h-[52vh] select-none pointer-events-none lg:max-h-[66vh] [@media(max-height:720px)]:max-h-[50vh]'
    : 'pointer-events-none block h-auto max-h-[52vh] w-auto max-w-full select-none lg:max-h-[62vh] [@media(max-height:720px)]:max-h-[50vh]';
}

export function importScreenshotOverlayCls(mode: ImportFrameMode): string {
  return mode === 'calibrate'
    ? 'absolute inset-0 h-full w-full cursor-grab touch-none active:cursor-grabbing'
    : 'absolute inset-0 h-full w-full';
}