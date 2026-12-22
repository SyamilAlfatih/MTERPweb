import React, { useEffect, useRef } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import AnimatedIcon from './AnimatedIcon';

interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
}

const WIDTH = { sm: 'sm:max-w-[420px]', md: 'sm:max-w-[560px]', lg: 'sm:max-w-[760px]' };

export default function Sheet({ open, title, onClose, children, footer, size = 'md' }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { isActive: open, onEscape: onClose });

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center">
      <div
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-xs animate-sheet-fade"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative w-full ${WIDTH[size]} max-h-[92dvh] flex flex-col bg-bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl border border-border-light overflow-hidden animate-sheet-up`}
      >
        <div className="sm:hidden pt-2 pb-1 flex justify-center liquid-glass-bar border-b-0" aria-hidden="true">
          <span className="w-9 h-1 rounded-full bg-border-medium/50" />
        </div>
        <div className="flex items-center justify-between gap-3 px-5 pt-2 sm:pt-4 pb-3 liquid-glass-bar">
          <h2 className="text-[17px] font-semibold text-text-primary m-0">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="w-11 h-11 -mr-2 rounded-full bg-bg-secondary/80 text-text-secondary flex items-center justify-center cursor-pointer transition-[transform,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.94] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-bg-secondary"
          >
            <AnimatedIcon name="close" size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="px-5 pt-3 pb-4 liquid-glass-bar border-b-0 border-t border-border-light flex gap-3 justify-end safe-pb">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
