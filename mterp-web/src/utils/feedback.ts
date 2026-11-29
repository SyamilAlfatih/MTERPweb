/**
 * In-app feedback (replaces window.alert / window.confirm).
 * alerts.md: "Avoid using an alert merely to provide information" and
 * "Always use 'Cancel' to title a button that cancels the alert's action".
 */
export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

export interface ConfirmRequest {
  id: number;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive: boolean;
  resolve: (value: boolean) => void;
}

type ToastListener = (toast: ToastItem) => void;
type ConfirmListener = (req: ConfirmRequest) => void;

const toastListeners = new Set<ToastListener>();
const confirmListeners = new Set<ConfirmListener>();
let counter = 0;

export function subscribeToasts(fn: ToastListener) {
  toastListeners.add(fn);
  return () => {
    toastListeners.delete(fn);
  };
}

export function subscribeConfirm(fn: ConfirmListener) {
  confirmListeners.add(fn);
  return () => {
    confirmListeners.delete(fn);
  };
}

const ERROR_HINT = /gagal|failed|error|wajib|required|please|mohon|tidak (dapat|bisa|valid)|invalid|salah|ditolak|denied|cannot|unable/i;
const SUCCESS_HINT = /berhasil|success|disimpan|saved|tersimpan|terkirim|dihapus|deleted|updated|created|dibuat/i;

/** Non-blocking message. Kind is inferred from wording when not given. */
export function notify(message: unknown, kind?: ToastKind) {
  const text = typeof message === 'string' ? message : String((message as Error)?.message ?? message ?? '');
  const resolved: ToastKind = kind ?? (ERROR_HINT.test(text) ? 'error' : SUCCESS_HINT.test(text) ? 'success' : 'info');
  const item: ToastItem = { id: ++counter, kind: resolved, message: text };
  if (toastListeners.size === 0) {
    console.warn('[feedback] No toast host mounted:', text);
    return;
  }
  toastListeners.forEach((fn) => fn(item));
}

export const toast = {
  success: (m: unknown) => notify(m, 'success'),
  error: (m: unknown) => notify(m, 'error'),
  info: (m: unknown) => notify(m, 'info'),
};

export interface ConfirmOptions {
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

/** Awaitable replacement for window.confirm. Resolves false if dismissed. */
export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise((resolve) => {
    if (confirmListeners.size === 0) {
      resolve(false);
      return;
    }
    const destructive =
      options.destructive ?? /hapus|delete|clear|remove|batalkan|buang/i.test(message);
    const req: ConfirmRequest = {
      id: ++counter,
      message,
      confirmLabel: options.confirmLabel ?? (destructive ? 'Hapus' : 'Lanjutkan'),
      cancelLabel: options.cancelLabel ?? 'Batal',
      destructive,
      resolve,
    };
    confirmListeners.forEach((fn) => fn(req));
  });
}
