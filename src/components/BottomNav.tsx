import React from 'react';
import { motion } from 'motion/react';
import { Home, ListFilter, Users, Landmark, FileUp, ShieldCheck } from 'lucide-react';
import { ThemeToggle } from './ui/ThemeToggle';

export type TabKey = 'home' | 'ledger' | 'people' | 'accounts' | 'import';

interface NavProps {
  active: TabKey;
  onChange: (tab: TabKey) => void;
  reviewCount?: number;
}

const ITEMS: { key: TabKey; label: string; shortcut: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'home', label: 'Home', shortcut: '1', Icon: Home },
  { key: 'ledger', label: 'Activity', shortcut: '2', Icon: ListFilter },
  { key: 'people', label: 'People', shortcut: '3', Icon: Users },
  { key: 'accounts', label: 'Accounts', shortcut: '4', Icon: Landmark },
  { key: 'import', label: 'Import', shortcut: '5', Icon: FileUp },
];

export const BottomNav: React.FC<NavProps> = ({ active, onChange, reviewCount = 0 }) => {
  return (
    <nav
      aria-label="Primary navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 solid-bar-bottom safe-bottom safe-x"
    >
      <div className="max-w-3xl mx-auto grid grid-cols-5 h-[62px] px-1.5">
        {ITEMS.map(({ key, label, Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onChange(key)}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-2xl my-1 transition-colors cursor-pointer ${
                isActive
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="bottom-nav-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-x-2 inset-y-0.5 rounded-2xl bg-[var(--accent-soft)]"
                />
              )}
              <motion.div
                whileTap={{ scale: 0.88 }}
                className="relative z-10 flex items-center justify-center"
              >
                <Icon className="w-[19px] h-[19px]" />
                {key === 'ledger' && reviewCount > 0 && (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-slate-950 text-[9px] font-extrabold flex items-center justify-center tabular-nums"
                  >
                    {reviewCount > 99 ? '99+' : reviewCount}
                  </motion.span>
                )}
              </motion.div>
              <span className="relative z-10 text-[10.5px] font-semibold leading-none mt-0.5">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

export const SidebarNav: React.FC<NavProps> = ({ active, onChange, reviewCount = 0 }) => {
  return (
    <aside
      aria-label="Sidebar navigation"
      className="hidden lg:flex flex-col fixed inset-y-0 left-0 w-[236px] z-30 solid-sidebar px-4 py-5"
    >
      {/* Brand mark */}
      <div className="flex items-center gap-3 px-2 mb-7">
        <img
          src="./app-icon.png"
          alt="SpendLens"
          width={36}
          height={36}
          className="w-9 h-9 rounded-xl shadow-sm shrink-0"
        />
        <div className="min-w-0">
          <div className="text-[17px] font-extrabold tracking-display text-[var(--ink)] leading-tight">
            SpendLens
          </div>
          <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
            <ShieldCheck className="w-3 h-3 shrink-0" />
            <span>Offline Vault</span>
          </div>
        </div>
      </div>

      {/* Navigation items */}
      <nav className="flex-1 space-y-1">
        {ITEMS.map(({ key, label, shortcut, Icon }) => {
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onChange(key)}
              className={`relative w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'text-emerald-800 dark:text-emerald-300'
                  : 'text-[var(--ink-secondary)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]/60'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-nav-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  className="absolute inset-0 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)]"
                />
              )}
              <span className="relative z-10 flex items-center gap-2.5">
                <Icon className="w-[18px] h-[18px]" />
                <span>{label}</span>
              </span>
              <span className="relative z-10 flex items-center gap-1.5">
                {key === 'ledger' && reviewCount > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                    {reviewCount > 99 ? '99+' : reviewCount}
                  </span>
                )}
                <kbd className="text-[10px] font-mono text-[var(--ink-muted)] opacity-60">
                  {shortcut}
                </kbd>
              </span>
            </button>
          );
        })}
      </nav>

      {/* Bottom utility & local guarantee */}
      <div className="pt-4 mt-4 border-t border-[var(--border)] space-y-3">
        <div className="flex items-center justify-between px-1.5">
          <span className="text-xs font-semibold text-[var(--ink-muted)]">Theme</span>
          <ThemeToggle />
        </div>
        <div className="surface-muted rounded-xl p-3 space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>0 KB Uploaded</span>
          </div>
          <p className="text-[10.5px] leading-relaxed text-[var(--ink-muted)]">
            Every PDF, CSV, and Excel file is processed locally in your browser or APK.
          </p>
        </div>
      </div>
    </aside>
  );
};
