export type ToastLevel = 'info' | 'warn' | 'error';

export interface Toast {
  id: number;
  msg: string;
  kind: ToastLevel;
}

export const toasts = $state<Toast[]>([]);

let seq = 0;

export function dismissToast(id: number): void {
  const i = toasts.findIndex((x) => x.id === id);
  if (i !== -1) toasts.splice(i, 1);
}

/** Keep at most 3 toasts, evicting non-error entries first. */
function evict(): void {
  while (toasts.length >= 3) {
    const idx = toasts.findIndex((x) => x.kind !== 'error');
    if (idx === -1) break;
    toasts.splice(idx, 1);
  }
  if (toasts.length >= 3) toasts.splice(0, toasts.length - 2);
}

export function pushToast(
  msg: string,
  kind: ToastLevel | 'ok' = 'info',
  sticky = false,
): number {
  const level: ToastLevel = kind === 'ok' ? 'info' : kind;
  const id = ++seq;
  evict();
  toasts.push({ id, msg, kind: level });
  if (!sticky) {
    setTimeout(() => dismissToast(id), level === 'error' ? 8000 : 4600);
  }
  return id;
}
