export interface Toast {
  id: number;
  msg: string;
  kind: 'info' | 'warn' | 'error';
}

export const toasts = $state<Toast[]>([]);

let seq = 0;

export function dismissToast(id: number): void {
  const i = toasts.findIndex((x) => x.id === id);
  if (i !== -1) toasts.splice(i, 1);
}

export function pushToast(msg: string, kind: Toast['kind'] | 'ok' = 'info', sticky = false): number {
  const normalized: Toast['kind'] = kind === 'ok' ? 'info' : kind;
  const id = ++seq;
  while (toasts.length >= 3) {
    const idx = toasts.findIndex((x) => x.kind !== 'error');
    if (idx === -1) break;
    toasts.splice(idx, 1);
  }
  if (toasts.length >= 3) toasts.splice(0, toasts.length - 2);
  toasts.push({ id, msg, kind: normalized });
  if (!sticky) {
    setTimeout(() => dismissToast(id), normalized === 'error' ? 8000 : 4600);
  }
  return id;
}
