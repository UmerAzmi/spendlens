import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Info, CheckCircle2, AlertCircle, Sparkles, X } from 'lucide-react';
import { formatINR } from '../../lib/utils';

/**
 * Smoothly animated INR counter (Magic UI NumberTicker inspired).
 */
export const AnimatedINR: React.FC<{
  value: number;
  className?: string;
  showSign?: boolean;
}> = ({ value, className = '', showSign = false }) => {
  const [display, setDisplay] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    const start = prevRef.current;
    const end = value;
    if (Math.abs(end - start) < 0.01) {
      setDisplay(end);
      return;
    }
    const duration = 380;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      // easeOutCubic
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(start + (end - start) * eased);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevRef.current = end;
        setDisplay(end);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span className={`tabular-nums ${className}`}>{formatINR(display, showSign)}</span>;
};

/**
 * Shared-element sliding segmented control (shadcn/ui + Motion layoutId).
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  className = '',
}: {
  options: { key: T; label: string; Icon?: React.ComponentType<{ className?: string }> }[];
  value: T;
  onChange: (v: T) => void;
  layoutId: string;
  className?: string;
}) {
  return (
    <div
      className={`inline-flex items-center p-1 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] gap-0.5 ${className}`}
    >
      {options.map(({ key, label, Icon }) => {
        const active = value === key;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            className={`relative px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
              active
                ? 'text-white dark:text-slate-950'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink)]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                className="absolute inset-0 rounded-xl bg-slate-900 dark:bg-emerald-400 shadow-xs"
              />
            )}
            <span className="relative z-10 flex items-center gap-1">
              {Icon && <Icon className="w-3.5 h-3.5" />}
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Compact tap/hover tooltip explaining financial concepts cleanly.
 */
export const InfoTooltip: React.FC<{ text: string }> = ({ text }) => {
  const [open, setOpen] = useState(false);

  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onBlur={() => setOpen(false)}
        aria-label="Info"
        className="text-[var(--ink-muted)] hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors p-0.5 rounded-full"
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.96 }}
            transition={{ duration: 0.14 }}
            className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-50 w-52 px-3 py-2 rounded-xl bg-slate-900 dark:bg-zinc-800 text-slate-100 text-[11px] leading-snug shadow-xl border border-slate-700/80 pointer-events-none"
          >
            {text}
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
};

/**
 * Animated dismissible Toast notification anchored at the top so it NEVER blocks
 * bottom sheets, password fields, or the mobile keyboard.
 */
export const ToastBanner: React.FC<{
  toast: { message: string; tone: 'success' | 'error' | 'info' } | null;
  onDismiss?: () => void;
}> = ({ toast, onDismiss }) => (
  <AnimatePresence>
    {toast && (
      <motion.div
        initial={{ opacity: 0, y: -18, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -14, scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 460, damping: 32 }}
        className="fixed top-[calc(0.75rem+env(safe-area-inset-top,0px))] inset-x-4 z-[70] flex justify-center pointer-events-none"
      >
        <div
          role="status"
          onClick={onDismiss}
          className={`pointer-events-auto max-w-sm w-fit pl-3.5 pr-2 py-2 rounded-2xl border shadow-2xl flex items-center gap-2 text-xs font-semibold backdrop-blur-md cursor-pointer ${
            toast.tone === 'success'
              ? 'bg-emerald-950/94 text-emerald-100 border-emerald-500/45'
              : toast.tone === 'error'
                ? 'bg-rose-950/94 text-rose-100 border-rose-500/45'
                : 'bg-slate-900/94 text-slate-100 border-slate-700/85'
          }`}
        >
          {toast.tone === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
          {toast.tone === 'error' && <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />}
          {toast.tone === 'info' && <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />}
          <span className="leading-snug">{toast.message}</span>
          {onDismiss && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDismiss();
              }}
              aria-label="Dismiss notification"
              className="ml-1 p-1 rounded-full hover:bg-white/15 text-current opacity-80 hover:opacity-100 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </motion.div>
    )}
  </AnimatePresence>
);

let activeSheetLocks = 0;
let lockedScrollY = 0;
let savedScrollStyles: {
  htmlOverflow: string;
  htmlOverscroll: string;
  bodyOverflow: string;
  bodyOverscroll: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
  bodyPaddingRight: string;
} | null = null;

/**
 * Reference-counted scroll lock so opening any sheet/modal (even nested sheets)
 * freezes the background list at its exact pixel position on Android WebView, iOS, and desktop.
 */
function useBodyScrollLock() {
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;

    if (activeSheetLocks === 0) {
      lockedScrollY = window.scrollY || html.scrollTop || body.scrollTop || 0;
      const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth);
      savedScrollStyles = {
        htmlOverflow: html.style.overflow,
        htmlOverscroll: html.style.overscrollBehavior,
        bodyOverflow: body.style.overflow,
        bodyOverscroll: body.style.overscrollBehavior,
        bodyPosition: body.style.position,
        bodyTop: body.style.top,
        bodyLeft: body.style.left,
        bodyRight: body.style.right,
        bodyWidth: body.style.width,
        bodyPaddingRight: body.style.paddingRight,
      };
      html.style.overflow = 'hidden';
      html.style.overscrollBehavior = 'none';
      body.style.overflow = 'hidden';
      body.style.overscrollBehavior = 'none';
      body.style.position = 'fixed';
      body.style.top = `-${lockedScrollY}px`;
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
      if (scrollbarWidth > 0) {
        body.style.paddingRight = `${scrollbarWidth}px`;
      }
    }

    activeSheetLocks += 1;

    return () => {
      activeSheetLocks = Math.max(0, activeSheetLocks - 1);
      if (activeSheetLocks === 0 && savedScrollStyles) {
        const prev = savedScrollStyles;
        savedScrollStyles = null;
        html.style.overflow = prev.htmlOverflow;
        html.style.overscrollBehavior = prev.htmlOverscroll;
        body.style.overflow = prev.bodyOverflow;
        body.style.overscrollBehavior = prev.bodyOverscroll;
        body.style.position = prev.bodyPosition;
        body.style.top = prev.bodyTop;
        body.style.left = prev.bodyLeft;
        body.style.right = prev.bodyRight;
        body.style.width = prev.bodyWidth;
        body.style.paddingRight = prev.bodyPaddingRight;
        window.scrollTo(0, lockedScrollY);
      }
    };
  }, []);
}

/**
 * Reusable spring bottom sheet wrapper.
 */
export const SheetBackdrop: React.FC<{
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
  align?: 'bottom' | 'center';
}> = ({ onClose, children, maxWidth = 'max-w-xl', align = 'bottom' }) => {
  useBodyScrollLock();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
      className={`fixed inset-0 z-50 flex justify-center bg-black/60 backdrop-blur-sm overscroll-none ${
        align === 'center' ? 'items-end sm:items-center sm:p-4' : 'items-end'
      }`}
    >
      <motion.div
        initial={{ y: align === 'center' ? 36 : '100%', opacity: 0.85, scale: align === 'center' ? 0.97 : 1 }}
        animate={{ y: 0, opacity: 1, scale: 1 }}
        exit={{ y: align === 'center' ? 24 : '100%', opacity: 0.5, scale: align === 'center' ? 0.97 : 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 34 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        className={`w-full ${maxWidth} max-h-[92vh] bg-[var(--surface)] border border-[var(--border-strong)] shadow-2xl flex flex-col safe-bottom overscroll-contain ${
          align === 'center' ? 'rounded-t-3xl sm:rounded-3xl' : 'rounded-t-3xl border-b-0'
        }`}
      >
        {/* Subtle grab handle on mobile */}
        <div className={`pt-2.5 pb-1 flex justify-center ${align === 'center' ? 'sm:hidden' : ''}`}>
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>
        {children}
      </motion.div>
    </motion.div>
  );
};

/**
 * Reusable Switch component (shadcn/ui inspired).
 */
export const Switch: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
}> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative w-10 h-6 rounded-full transition-colors cursor-pointer shrink-0 border ${
      checked
        ? 'bg-emerald-600 dark:bg-emerald-500 border-emerald-600 dark:border-emerald-500'
        : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
    }`}
  >
    <motion.span
      layout
      transition={{ type: 'spring', stiffness: 520, damping: 32 }}
      className={`block w-4.5 h-4.5 rounded-full bg-white shadow-sm absolute top-[3px] ${
        checked ? 'left-[calc(100%-1.3rem)]' : 'left-[3px]'
      }`}
    />
  </button>
);
