import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../lib/theme';

export const ThemeToggle: React.FC = () => {
  const { isDark, toggleTheme } = useTheme();

  return (
    <motion.button
      type="button"
      onClick={toggleTheme}
      whileTap={{ scale: 0.92 }}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className="relative w-14 h-8 rounded-full p-1 flex items-center cursor-pointer transition-colors duration-200 border border-[var(--border-strong)] bg-[var(--surface-muted)]"
    >
      <Sun className="w-3.5 h-3.5 text-amber-500/75 ml-1 shrink-0" />
      <Moon className="w-3.5 h-3.5 text-emerald-400/75 ml-auto mr-1 shrink-0" />

      {/* Optically centered sliding knob in both light and dark modes */}
      <motion.div
        layout
        transition={{ type: 'spring', stiffness: 520, damping: 32 }}
        className={`absolute top-1/2 -translate-y-1/2 w-6 h-6 rounded-full flex items-center justify-center shadow-sm ${
          isDark
            ? 'right-1 bg-emerald-500 text-slate-950'
            : 'left-1 bg-slate-900 text-amber-300'
        }`}
      >
        <AnimatePresence mode="wait" initial={false}>
          {isDark ? (
            <motion.span
              key="moon"
              initial={{ rotate: -65, scale: 0.5, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              exit={{ rotate: 65, scale: 0.5, opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="flex items-center justify-center"
            >
              <Moon className="w-3.5 h-3.5 fill-current" />
            </motion.span>
          ) : (
            <motion.span
              key="sun"
              initial={{ rotate: 65, scale: 0.5, opacity: 0 }}
              animate={{ rotate: 0, scale: 1, opacity: 1 }}
              exit={{ rotate: -65, scale: 0.5, opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="flex items-center justify-center"
            >
              <Sun className="w-3.5 h-3.5" />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.button>
  );
};
