import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search,
  X,
  SlidersHorizontal,
  ArrowUpDown,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ArrowUp,
  Clock,
  History,
  RotateCcw,
} from 'lucide-react';
import type { DateRangeFilter, Transaction, TxTag } from '../types';
import { TX_TAG_META } from '../types';
import {
  computeDateRangeBounds,
  formatFriendlyDateHeading,
  formatMonthLabel,
  getMonthKey,
  isDateInRange,
} from '../lib/utils';
import { TxCard } from '../components/TxCard';
import { CustomSelect, type SelectOption } from '../components/ui/CustomSelect';
import { SheetBackdrop, Switch } from '../components/ui/primitives';

interface LedgerPageProps {
  transactions: Transaction[];
  accountFilter: string;
  onAccountFilterChange: (v: string) => void;
  tagFilter: string;
  onTagFilterChange: (v: string) => void;
  categoryFilter: string;
  onCategoryFilterChange: (v: string) => void;
  reviewOnly: boolean;
  onReviewOnlyChange: (v: boolean) => void;
  paidForFilter: string;
  onPaidForFilterChange: (v: string) => void;
  focusRange: DateRangeFilter;
  onFocusRangeChange: (r: DateRangeFilter) => void;
  onEditTx: (tx: Transaction) => void;
}

const SORT_OPTIONS: SelectOption<'newest' | 'oldest' | 'highest' | 'lowest'>[] = [
  { value: 'newest', label: 'Newest', description: 'Most recent transactions first', Icon: Clock },
  { value: 'oldest', label: 'Oldest', description: 'Earliest transactions first', Icon: History },
  { value: 'highest', label: 'High ₹', description: 'Largest amount first', Icon: ArrowDownWideNarrow },
  { value: 'lowest', label: 'Low ₹', description: 'Smallest amount first', Icon: ArrowUpNarrowWide },
];

const APP_FILTERS = [
  { key: '', label: 'All' },
  { key: 'gpay', label: 'GPay' },
  { key: 'supermoney', label: 'super.money' },
  { key: 'both', label: 'Both' },
  { key: 'bank', label: 'Bank Only' },
];

const TAG_FILTERS: TxTag[] = ['expense', 'income', 'lent', 'repaid', 'self', 'passthrough'];

function compactINR(amount: number): string {
  const abs = Math.abs(amount);
  const rounded = abs >= 1000 ? Math.round(abs) : abs;
  return `₹${rounded.toLocaleString('en-IN', {
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export const LedgerPage: React.FC<LedgerPageProps> = ({
  transactions,
  accountFilter,
  onAccountFilterChange,
  tagFilter,
  onTagFilterChange,
  categoryFilter,
  onCategoryFilterChange,
  reviewOnly,
  onReviewOnlyChange,
  paidForFilter,
  onPaidForFilterChange,
  focusRange,
  onFocusRangeChange,
  onEditTx,
}) => {
  const [search, setSearch] = useState('');
  const [appFilter, setAppFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'highest' | 'lowest'>('newest');
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const [limit, setLimit] = useState(100);
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 560);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const accounts = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of transactions) map.set(t.accountKey, t.accountLabel);
    return [...map.entries()];
  }, [transactions]);

  const months = useMemo(() => {
    const set = new Set<string>();
    for (const t of transactions) set.add(getMonthKey(t.date));
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [transactions]);

  const categories = useMemo(
    () => Array.from(new Set(transactions.map((t) => t.category).filter(Boolean))).sort(),
    [transactions]
  );

  const paidForPeople = useMemo(
    () => Array.from(new Set(transactions.map((t) => t.paidFor || '').filter(Boolean))).sort(),
    [transactions]
  );

  const latestDate = transactions[0]?.date;
  const activeBounds = useMemo(
    () => computeDateRangeBounds(focusRange.preset, focusRange.from, focusRange.to, latestDate),
    [focusRange, latestDate]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const res = transactions.filter((t) => {
      if (!isDateInRange(t.date, activeBounds)) return false;
      if (accountFilter && t.accountKey !== accountFilter) return false;
      if (tagFilter && t.tag !== tagFilter) return false;
      if (categoryFilter && t.category !== categoryFilter) return false;
      if (appFilter && t.appSource !== appFilter) return false;
      if (monthFilter && getMonthKey(t.date) !== monthFilter) return false;
      if (paidForFilter && (t.paidFor || '').toLowerCase() !== paidForFilter.toLowerCase()) return false;
      if (reviewOnly && !t.needsReview) return false;
      if (q) {
        const hay = `${t.displayName} ${t.paidFor || ''} ${t.category} ${t.note || ''} ${t.utr || ''} ${t.accountLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...res].sort((a, b) => {
      if (sortBy === 'oldest') return a.date.localeCompare(b.date);
      if (sortBy === 'highest') return b.amount - a.amount;
      if (sortBy === 'lowest') return a.amount - b.amount;
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.time || '').localeCompare(a.time || '');
    });
  }, [transactions, activeBounds, search, accountFilter, tagFilter, categoryFilter, appFilter, monthFilter, paidForFilter, reviewOnly, sortBy]);

  const grouped = useMemo(() => {
    const slice = filtered.slice(0, limit);
    if (sortBy === 'highest' || sortBy === 'lowest') {
      return [{ label: sortBy === 'highest' ? 'Highest to Lowest' : 'Lowest to Highest', items: slice }];
    }
    const groups: { label: string; items: Transaction[] }[] = [];
    for (const tx of slice) {
      const heading = formatFriendlyDateHeading(tx.date);
      const last = groups[groups.length - 1];
      if (last && last.label === heading) {
        last.items.push(tx);
      } else {
        groups.push({ label: heading, items: [tx] });
      }
    }
    return groups;
  }, [filtered, limit, sortBy]);

  const summary = useMemo(() => {
    let debit = 0;
    let credit = 0;
    for (const t of filtered) {
      if (t.direction === 'debit') debit += t.amount;
      else credit += t.amount;
    }
    return { debit, credit };
  }, [filtered]);

  const activeSheetFilterCount =
    (tagFilter ? 1 : 0) +
    (categoryFilter ? 1 : 0) +
    (appFilter ? 1 : 0) +
    (monthFilter ? 1 : 0) +
    (paidForFilter ? 1 : 0) +
    (reviewOnly ? 1 : 0) +
    (focusRange.preset !== 'all' ? 1 : 0);

  const resetAll = () => {
    setSearch('');
    setAppFilter('');
    setMonthFilter('');
    onAccountFilterChange('');
    onTagFilterChange('');
    onCategoryFilterChange('');
    onPaidForFilterChange('');
    onReviewOnlyChange(false);
    onFocusRangeChange({ preset: 'all' });
  };

  return (
    <div className="px-4 lg:px-8 pb-6 space-y-3 max-w-5xl mx-auto">
      {/* Row 1: FULL-WIDTH Search Bar (plenty of breathing room!) */}
      <div className="relative w-full">
        <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search person, shop, paid for, UTR..."
          className="w-full pl-10 pr-9 py-3 rounded-2xl surface-card text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full bg-[var(--surface-muted)] text-[var(--ink-muted)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Row 2: Compact Filter + Sort on left, smooth scrollable Accounts right beside them */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          onClick={() => setShowFilterSheet(true)}
            className={`shrink-0 px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
            activeSheetFilterCount > 0
              ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-slate-950'
              : 'surface-card text-[var(--ink)]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Filter</span>
          {activeSheetFilterCount > 0 && (
            <span className="px-1.5 py-0 rounded-full bg-white/25 text-[10px] font-extrabold">
              {activeSheetFilterCount}
            </span>
          )}
        </motion.button>

        <CustomSelect
          value={sortBy}
          options={SORT_OPTIONS}
          onChange={setSortBy}
          title="Sort Transactions"
          prefixIcon={ArrowUpDown}
          className="py-2 rounded-xl"
        />

        <span className="w-px h-5 bg-[var(--border-strong)] shrink-0 mx-0.5" />

        <button
          type="button"
          onClick={() => onAccountFilterChange('')}
          className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
            !accountFilter
              ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
              : 'surface-card text-[var(--ink-secondary)]'
          }`}
        >
          All
        </button>
        {accounts.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => onAccountFilterChange(accountFilter === key ? '' : key)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
              accountFilter === key
                ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                : 'surface-card text-[var(--ink-secondary)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Active filter pills (only shown when a sheet filter is actually set) */}
      {(tagFilter || categoryFilter || paidForFilter || reviewOnly) && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {tagFilter && (
            <button
              type="button"
              onClick={() => onTagFilterChange('')}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border flex items-center gap-1 cursor-pointer ${TX_TAG_META[tagFilter as TxTag]?.badgeClass || ''}`}
            >
              {TX_TAG_META[tagFilter as TxTag]?.short || tagFilter}
              <X className="w-3 h-3" />
            </button>
          )}
          {categoryFilter && (
            <button
              type="button"
              onClick={() => onCategoryFilterChange('')}
              className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold accent-chip flex items-center gap-1 cursor-pointer"
            >
              {categoryFilter}
              <X className="w-3 h-3" />
            </button>
          )}
          {paidForFilter && (
            <button
              type="button"
              onClick={() => onPaidForFilterChange('')}
              className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold bg-teal-500/15 border border-teal-500/30 text-teal-700 dark:text-teal-300 flex items-center gap-1 cursor-pointer"
            >
              For {paidForFilter}
              <X className="w-3 h-3" />
            </button>
          )}
          {reviewOnly && (
            <button
              type="button"
              onClick={() => onReviewOnlyChange(false)}
              className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-200 flex items-center gap-1 cursor-pointer"
            >
              Needs Check
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {/* Compact Non-Colliding Summary Strip */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl surface-muted text-xs">
        <span className="text-[var(--ink-muted)] whitespace-nowrap">
          <b className="text-[var(--ink)]">{filtered.length}</b> shown
        </span>
        <div className="flex items-center gap-2.5 tabular-nums whitespace-nowrap text-[11.5px]">
          <span className="text-[var(--ink)] font-bold">-{compactINR(summary.debit)}</span>
          <span className="text-emerald-600 dark:text-emerald-400 font-bold">+{compactINR(summary.credit)}</span>
        </div>
      </div>

      {/* Clean Date-Grouped List */}
      {filtered.length === 0 ? (
        <div className="surface-card rounded-3xl py-12 px-6 text-center space-y-2">
          <div className="text-sm font-bold text-[var(--ink)]">No matching transactions</div>
          <p className="text-xs text-[var(--ink-muted)]">Try clearing filters or changing your search.</p>
          {(activeSheetFilterCount > 0 || search || accountFilter) && (
            <button
              type="button"
              onClick={resetAll}
              className="mt-2 px-4 py-2 rounded-xl btn-primary text-xs font-bold cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map((g) => (
            <div key={g.label} className="space-y-1.5">
              <div className="px-1.5 text-[11.5px] font-bold text-[var(--ink-muted)]">
                {g.label}
              </div>
              <div className="surface-card rounded-3xl p-1.5">
                {g.items.map((tx, idx) => (
                  <div key={tx.id}>
                    {idx > 0 && <div className="h-px bg-[var(--border)] mx-3.5" />}
                    <TxCard tx={tx} onClick={onEditTx} />
                  </div>
                ))}
              </div>
            </div>
          ))}
          {filtered.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((n) => n + 100)}
              className="w-full py-3 rounded-2xl surface-card text-xs font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer"
            >
              Show More ({filtered.length - limit} remaining)
            </button>
          )}
        </div>
      )}

      {/* Floating Scroll-to-Top Pill */}
      <AnimatePresence>
        {showScrollTop && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="fixed bottom-[calc(4.9rem+env(safe-area-inset-bottom,0px))] right-4 z-30 px-3 py-2 rounded-full bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-xs font-bold shadow-lg flex items-center gap-1 cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" />
            Top
          </motion.button>
        )}
      </AnimatePresence>

      {/* Filter Bottom Sheet */}
      <AnimatePresence>
        {showFilterSheet && (
          <SheetBackdrop onClose={() => setShowFilterSheet(false)} maxWidth="max-w-lg">
            <div className="px-5 pt-2 pb-3 border-b border-[var(--border)] flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[var(--ink)]">Filters</h2>
              <button
                type="button"
                onClick={resetAll}
                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset all
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {/* Time Period */}
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
                  Time Period
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {[
                    { key: 'all', label: 'All Dates' },
                    { key: 'current', label: 'This Month' },
                    { key: '3m', label: 'Last 3M' },
                    { key: '6m', label: 'Last 6M' },
                    { key: 'custom', label: 'Custom' },
                  ].map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => onFocusRangeChange({ ...focusRange, preset: p.key as DateRangeFilter['preset'] })}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                        focusRange.preset === p.key
                          ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-slate-950'
                          : 'surface-muted text-[var(--ink-secondary)]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                {focusRange.preset === 'custom' && (
                  <div className="mt-2.5 flex items-center gap-2 text-xs">
                    <input
                      type="date"
                      value={focusRange.from || ''}
                      onChange={(e) => onFocusRangeChange({ ...focusRange, from: e.target.value })}
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink)]"
                    />
                    <span className="text-[var(--ink-muted)]">to</span>
                    <input
                      type="date"
                      value={focusRange.to || ''}
                      onChange={(e) => onFocusRangeChange({ ...focusRange, to: e.target.value })}
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink)]"
                    />
                  </div>
                )}
              </div>

              {/* Month */}
              {months.length > 0 && (
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
                    Month
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <button
                      type="button"
                      onClick={() => setMonthFilter('')}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                        !monthFilter ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]' : 'surface-muted text-[var(--ink-secondary)]'
                      }`}
                    >
                      Any
                    </button>
                    {months.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMonthFilter(monthFilter === m ? '' : m)}
                        className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                          monthFilter === m ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]' : 'surface-muted text-[var(--ink-secondary)]'
                        }`}
                      >
                        {formatMonthLabel(m)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Category (scrollable!) */}
              {categories.length > 0 && (
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
                    Category
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <button
                      type="button"
                      onClick={() => onCategoryFilterChange('')}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                        !categoryFilter ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-slate-950' : 'surface-muted text-[var(--ink-secondary)]'
                      }`}
                    >
                      All
                    </button>
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => onCategoryFilterChange(categoryFilter === cat ? '' : cat)}
                        className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                          categoryFilter === cat ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-slate-950' : 'surface-muted text-[var(--ink-secondary)]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Tag */}
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
                  Tag
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => onTagFilterChange('')}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                      !tagFilter ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]' : 'surface-muted text-[var(--ink-secondary)]'
                    }`}
                  >
                    All
                  </button>
                  {TAG_FILTERS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => onTagFilterChange(tagFilter === t ? '' : t)}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                        tagFilter === t
                          ? `${TX_TAG_META[t].badgeClass} ring-1 ring-current`
                          : 'surface-muted text-[var(--ink-secondary)]'
                      }`}
                    >
                      {TX_TAG_META[t].short}
                    </button>
                  ))}
                </div>
              </div>

              {/* Payment App */}
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
                  App Source
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {APP_FILTERS.map((a) => (
                    <button
                      key={a.key || 'all'}
                      type="button"
                      onClick={() => setAppFilter(a.key)}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                        appFilter === a.key
                          ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-slate-950'
                          : 'surface-muted text-[var(--ink-secondary)]'
                      }`}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Paid For Others */}
              {paidForPeople.length > 0 && (
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-2">
                    Paid For Someone Else
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    <button
                      type="button"
                      onClick={() => onPaidForFilterChange('')}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                        !paidForFilter ? 'bg-teal-600 border-teal-600 text-white' : 'surface-muted text-[var(--ink-secondary)]'
                      }`}
                    >
                      Anyone
                    </button>
                    {paidForPeople.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => onPaidForFilterChange(paidForFilter === p ? '' : p)}
                        className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                          paidForFilter === p ? 'bg-teal-600 border-teal-600 text-white' : 'surface-muted text-[var(--ink-secondary)]'
                        }`}
                      >
                        For {p}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Needs Check Toggle */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl surface-muted">
                <div>
                  <div className="text-xs font-bold text-[var(--ink)]">Needs quick check only</div>
                  <div className="text-[11px] text-[var(--ink-muted)]">Show unnamed or ambiguous matches</div>
                </div>
                <Switch checked={reviewOnly} onChange={onReviewOnlyChange} label="Review only" />
              </div>
            </div>

            <div className="p-4 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setShowFilterSheet(false)}
                className="w-full py-3 rounded-2xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-sm font-bold cursor-pointer"
              >
                Show {filtered.length} Transactions
              </button>
            </div>
          </SheetBackdrop>
        )}
      </AnimatePresence>
    </div>
  );
};
