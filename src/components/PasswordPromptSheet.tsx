import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Lock, X, Eye, EyeOff, FileText, CheckCircle2, Loader2 } from 'lucide-react';
import { SheetBackdrop, Switch } from './ui/primitives';

interface PasswordPromptSheetProps {
  fileName: string;
  currentIndex: number; // 1-based
  totalCount: number;
  lastUnlockedNotice?: string | null;
  isUnlocking?: boolean;
  errorMessage?: string;
  onSubmit: (password: string, reuseForRest: boolean) => void;
  onCancel: () => void;
}

export const PasswordPromptSheet: React.FC<PasswordPromptSheetProps> = ({
  fileName,
  currentIndex,
  totalCount,
  lastUnlockedNotice,
  isUnlocking = false,
  errorMessage,
  onSubmit,
  onCancel,
}) => {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [reuseForRest, setReuseForRest] = useState(totalCount > 1);

  const handleGo = () => {
    if (!password || isUnlocking) return;
    onSubmit(password, reuseForRest);
    setPassword('');
  };

  return (
    <SheetBackdrop onClose={onCancel} maxWidth="max-w-md" align="center">
      <div className="p-5 space-y-4">
        {/* Top bar with progress */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
              <Lock className="w-4.5 h-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-[var(--ink)]">Unlock PDF</h2>
                {totalCount > 1 && (
                  <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                    File {currentIndex} of {totalCount}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                Used only in memory and never saved.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-2 rounded-full bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Multi-file step dots */}
        {totalCount > 1 && (
          <div className="flex items-center gap-1.5">
            {Array.from({ length: totalCount }).map((_, idx) => {
              const done = idx + 1 < currentIndex;
              const active = idx + 1 === currentIndex;
              return (
                <div
                  key={idx}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    done
                      ? 'flex-1 bg-emerald-500'
                      : active
                        ? 'flex-[1.5] bg-emerald-500'
                        : 'flex-1 bg-[var(--border-strong)]'
                  }`}
                />
              );
            })}
          </div>
        )}

        {/* Instant feedback when previous file succeeded! */}
        <AnimatePresence>
          {lastUnlockedNotice && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-emerald-500/12 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs font-semibold"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="truncate">{lastUnlockedNotice}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Prominent File Card */}
        <div className="surface-muted rounded-2xl px-3.5 py-3 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <FileText className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Enter password for
            </div>
            <div className="text-xs font-bold text-[var(--ink)] break-all leading-snug mt-0.5">
              {fileName}
            </div>
          </div>
        </div>

        {errorMessage && (
          <div className="text-xs px-3 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-semibold">
            {errorMessage}
          </div>
        )}

        <div className="relative">
          <input
            type={show ? 'text' : 'password'}
            value={password}
            autoFocus
            disabled={isUnlocking}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleGo();
            }}
            placeholder="Type PDF password..."
            className="w-full pl-3.5 pr-11 py-3 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)] text-sm"
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] cursor-pointer"
          >
            {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>

        {totalCount > currentIndex && (
          <div className="flex items-center justify-between gap-3 px-1">
            <span className="text-xs text-[var(--ink-secondary)]">
              Try same password for remaining {totalCount - currentIndex} PDF{totalCount - currentIndex > 1 ? 's' : ''}
            </span>
            <Switch checked={reuseForRest} onChange={setReuseForRest} label="Reuse password" />
          </div>
        )}

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            disabled={isUnlocking}
            onClick={onCancel}
            className="flex-1 py-3 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink-secondary)] text-sm font-semibold cursor-pointer"
          >
            Skip
          </button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            disabled={!password || isUnlocking}
            onClick={handleGo}
            className="flex-[2] py-3 rounded-2xl bg-slate-900 dark:bg-emerald-500 disabled:opacity-40 text-white dark:text-slate-950 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            {isUnlocking ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Unlocking...
              </>
            ) : (
              'Unlock & Read'
            )}
          </motion.button>
        </div>
      </div>
    </SheetBackdrop>
  );
};
