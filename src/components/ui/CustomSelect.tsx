import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, ChevronDown, X } from 'lucide-react';
import { SheetBackdrop } from './primitives';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  Icon?: React.ComponentType<{ className?: string }>;
}

interface CustomSelectProps<T extends string = string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  title?: string;
  placeholder?: string;
  prefixIcon?: React.ComponentType<{ className?: string }>;
  className?: string;
  fullWidth?: boolean;
}

/**
 * Premium custom bottom-sheet selector replacing ugly native <select> dropdowns.
 */
export function CustomSelect<T extends string = string>({
  value,
  options,
  onChange,
  title = 'Select option',
  placeholder = 'Choose...',
  prefixIcon: PrefixIcon,
  className = '',
  fullWidth = false,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);

  return (
    <>
      <motion.button
        type="button"
        whileTap={{ scale: 0.96 }}
        onClick={() => setOpen(true)}
        className={`flex items-center justify-between gap-1.5 px-3 py-2.5 rounded-2xl surface-card hover:border-[var(--border-strong)] text-xs font-semibold text-[var(--ink)] cursor-pointer transition ${
          fullWidth ? 'w-full' : 'shrink-0'
        } ${className}`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {PrefixIcon && <PrefixIcon className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
          <span className="truncate">{selected?.label || placeholder}</span>
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
      </motion.button>

      <AnimatePresence>
        {open && (
          <SheetBackdrop onClose={() => setOpen(false)} maxWidth="max-w-md" align="bottom">
            <div className="px-5 pt-2 pb-3 border-b border-[var(--border)] flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[var(--ink)]">{title}</h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-full bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 overflow-y-auto space-y-1 max-h-[60vh]">
              {options.map((opt) => {
                const active = opt.value === value;
                const OptIcon = opt.Icon;
                return (
                  <motion.button
                    key={opt.value || '__empty'}
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full px-3.5 py-3 rounded-2xl flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-emerald-800 dark:text-emerald-200 border border-emerald-500/30'
                        : 'hover:bg-[var(--surface-muted)] text-[var(--ink)] border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {OptIcon && (
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                            active
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                              : 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                          }`}
                        >
                          <OptIcon className="w-4 h-4" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">{opt.label}</div>
                        {opt.description && (
                          <div className="text-[11px] text-[var(--ink-muted)] truncate mt-0.5">
                            {opt.description}
                          </div>
                        )}
                      </div>
                    </div>
                    {active && <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                  </motion.button>
                );
              })}
            </div>
          </SheetBackdrop>
        )}
      </AnimatePresence>
    </>
  );
}
