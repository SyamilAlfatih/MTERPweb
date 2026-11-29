import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import {
  subscribeToasts,
  subscribeConfirm,
  type ToastItem,
  type ConfirmRequest,
} from '../../utils/feedback';
import { useFocusTrap } from '../../hooks/useFocusTrap';

const TOAST_MS = 4500;

const STYLE = {
  success: { icon: CheckCircle2, cls: 'bg-emerald-700 text-white' },
  error: { icon: AlertCircle, cls: 'bg-red-700 text-white' },
  info: { icon: Info, cls: 'bg-slate-800 text-white' },
} as const;

function ConfirmSheet({ req, onDone }: { req: ConfirmRequest; onDone: (v: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { isActive: true, onEscape: () => onDone(false) });
  return (
    <div className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center p-3">
      <div className="absolute inset-0 bg-slate-900/60 animate-sheet-fade" onClick={() => onDone(false)} />
      <div
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-label={req.message}
        className="relative w-full sm:max-w-[400px] bg-bg-white rounded-2xl shadow-2xl p-5 animate-sheet-up safe-pb"
      >
        <p className="text-[15px] leading-relaxed text-text-primary m-0 mb-5 whitespace-pre-line">{req.message}</p>
        <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
          <button
            type="button"
            onClick={() => onDone(false)}
            className="min-h-11 px-4 rounded-xl bg-bg-secondary text-text-primary text-sm font-semibold cursor-pointer"
          >
            {req.cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => onDone(true)}
            className={`min-h-11 px-4 rounded-xl text-white text-sm font-semibold cursor-pointer ${
              req.destructive ? 'bg-red-700' : 'bg-primary'
            }`}
          >
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Mount once near the app root. Hosts toasts and the confirm sheet. */
export default function FeedbackHost() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirms, setConfirms] = useState<ConfirmRequest[]>([]);

  useEffect(() => {
    const offToast = subscribeToasts((t) => {
      setToasts((prev) => [...prev.slice(-2), t]);
      window.setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== t.id)), TOAST_MS);
    });
    const offConfirm = subscribeConfirm((r) => setConfirms((prev) => [...prev, r]));
    return () => {
      offToast();
      offConfirm();
    };
  }, []);

  const current = confirms[0];
  const finish = (value: boolean) => {
    if (!current) return;
    current.resolve(value);
    setConfirms((prev) => prev.slice(1));
  };

  return (
    <>
      <div
        className="fixed left-1/2 -translate-x-1/2 bottom-24 lg:bottom-6 z-[1200] flex flex-col gap-2 w-[min(92vw,420px)] pointer-events-none"
        aria-live="polite"
        role="status"
      >
        {toasts.map((t) => {
          const { icon: Icon, cls } = STYLE[t.kind];
          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-3 rounded-2xl px-4 py-3 shadow-lg animate-toast-in ${cls}`}
            >
              <Icon size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
              <p className="flex-1 text-sm leading-snug m-0 break-words">{t.message}</p>
              <button
                type="button"
                aria-label="Tutup pesan"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="shrink-0 opacity-80 hover:opacity-100 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          );
        })}
      </div>
      {current && <ConfirmSheet req={current} onDone={finish} />}
    </>
  );
}
