import React, { useMemo, useRef } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Landmark,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Handshake,
  Repeat2,
  FileUp,
  CalendarRange,
  Upload,
  CheckCircle2,
  CreditCard,
  Smartphone,
  StickyNote,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DateRangeFilter, ReminderItem, Transaction } from '../types';
import {
  computeDateRangeBounds,
  formatINR,
  formatMonthLabel,
  getAccountColor,
  getMonthKey,
  isDateInRange,
} from '../lib/utils';
import { TxCard } from '../components/TxCard';
import { AnimatedINR, InfoTooltip } from '../components/ui/primitives';
import { useTheme } from '../lib/theme';

interface DashboardPageProps {
  transactions: Transaction[];
  reminders: ReminderItem[];
  focusRange: DateRangeFilter;
  onChangeFocusRange: (r: DateRangeFilter) => void;
  onJumpToLedger: (filter: { account?: string; tag?: string; category?: string; review?: boolean; paidFor?: string }) => void;
  onJumpToPeople: (personName?: string, pendingOnly?: boolean) => void;
  onJumpToImport: () => void;
  onLoadSessionJson: (file: File) => void;
  onEditTx: (tx: Transaction) => void;
}

function getInitials(name: string): string {
  const parts = (name || '?').replace(/^UPI\s*•+\d*/i, 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const QUICK_AVATAR_BG = [
  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  'bg-teal-500/15 text-teal-700 dark:text-teal-300',
];

export const DashboardPage: React.FC<DashboardPageProps> = ({
  transactions,
  reminders,
  focusRange,
  onChangeFocusRange,
  onJumpToLedger,
  onJumpToPeople,
  onJumpToImport,
  onLoadSessionJson,
  onEditTx,
}) => {
  const { isDark } = useTheme();
  const quickSessionInputRef = useRef<HTMLInputElement>(null);

  const openReminders = useMemo(
    () =>
      reminders
        .filter((r) => r.status === 'open')
        .sort((a, b) => (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99') || b.createdAt.localeCompare(a.createdAt)),
    [reminders]
  );

  // Anchor relative presets (3m/6m/current) on latest imported transaction date if older
  const latestDate = useMemo(() => {
    if (transactions.length === 0) return undefined;
    return transactions[0].date;
  }, [transactions]);

  const activeBounds = useMemo(
    () => computeDateRangeBounds(focusRange.preset, focusRange.from, focusRange.to, latestDate),
    [focusRange, latestDate]
  );

  const scoped = useMemo(
    () => transactions.filter((t) => isDateInRange(t.date, activeBounds)),
    [transactions, activeBounds]
  );

  const totals = useMemo(() => {
    let expense = 0;
    let income = 0;
    let lent = 0;
    let repaid = 0;
    let selfOut = 0;
    let review = 0;
    for (const t of scoped) {
      if (t.tag === 'expense') expense += t.amount;
      if (t.tag === 'income') income += t.amount;
      if (t.tag === 'lent') lent += t.amount;
      if (t.tag === 'repaid') repaid += t.amount;
      if (t.tag === 'self' && t.direction === 'debit') selfOut += t.amount;
      if (t.needsReview) review++;
    }
    return { expense, income, lent, repaid, selfOut, review };
  }, [scoped]);

  // Quick top people row
  const topPeople = useMemo(() => {
    const map = new Map<string, { name: string; count: number; total: number }>();
    for (const t of scoped) {
      if (t.tag === 'self') continue;
      const k = t.displayName.toLowerCase();
      const curr = map.get(k) || { name: t.displayName, count: 0, total: 0 };
      curr.count++;
      curr.total += t.amount;
      map.set(k, curr);
    }
    return [...map.values()].sort((a, b) => b.count - a.count || b.total - a.total).slice(0, 8);
  }, [scoped]);

  const accountSummary = useMemo(() => {
    const map = new Map<string, { key: string; label: string; expense: number; count: number; color: string }>();
    for (const t of scoped) {
      const curr = map.get(t.accountKey) || {
        key: t.accountKey,
        label: t.accountLabel,
        expense: 0,
        count: 0,
        color: getAccountColor(t.accountKey),
      };
      curr.count++;
      if (t.tag === 'expense') curr.expense += t.amount;
      map.set(t.accountKey, curr);
    }
    return [...map.values()].sort((a, b) => b.expense - a.expense);
  }, [scoped]);

  const monthlyChartData = useMemo(() => {
    const map = new Map<string, { month: string; label: string; expense: number; income: number }>();
    for (const t of scoped) {
      const mk = getMonthKey(t.date);
      const curr = map.get(mk) || {
        month: mk,
        label: formatMonthLabel(mk).split(' ')[0],
        expense: 0,
        income: 0,
      };
      if (t.tag === 'expense') curr.expense += t.amount;
      if (t.tag === 'income') curr.income += t.amount;
      map.set(mk, curr);
    }
    return [...map.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-6);
  }, [scoped]);

  const topCategories = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of scoped) {
      if (t.tag !== 'expense') continue;
      map.set(t.category, (map.get(t.category) || 0) + t.amount);
    }
    const sorted = [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const total = sorted.reduce((s, [, v]) => s + v, 0) || 1;
    const max = sorted[0]?.[1] || 1;
    return sorted.map(([name, amount]) => ({
      name,
      amount,
      pct: (amount / max) * 100,
      share: Math.round((amount / total) * 100),
    }));
  }, [scoped]);

  if (transactions.length === 0) {
    const previewRows = [
      { name: 'Corner Bakery', meta: 'RuPay CC • UPI App + Card PDF', amt: '-₹180', cls: 'text-[var(--ink)]', badge: 'Matched', bCls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' },
      { name: 'Online Store', meta: 'Credit Card • Direct Online', amt: '-₹1,299', cls: 'text-[var(--ink)]', badge: 'For Friend', bCls: 'bg-teal-500/12 text-teal-700 dark:text-teal-300' },
      { name: 'Acme Corp', meta: 'SBI PDF • NEFT Credit', amt: '+₹42,000', cls: 'text-emerald-600 dark:text-emerald-400', badge: 'Income', bCls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' },
      { name: 'Card Bill Payment', meta: 'SBI PDF -> Credit Card', amt: '-₹6,450', cls: 'text-[var(--ink-secondary)]', badge: 'Self', bCls: 'bg-slate-500/12 text-slate-700 dark:text-slate-300' },
    ];
    return (
      <div className="relative px-4 lg:px-10 py-6 lg:py-12 max-w-6xl mx-auto overflow-hidden">
        {/* Giant subtle editorial background watermark */}
        <div
          aria-hidden="true"
          className="hidden md:block hero-watermark absolute top-2 right-6 lg:right-10 font-black text-[120px] lg:text-[170px] leading-none"
        >
          LOCAL
        </div>

        <input
          ref={quickSessionInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onLoadSessionJson(f);
            e.target.value = '';
          }}
        />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Asymmetric Editorial Copy */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="lg:col-span-7 space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full accent-chip text-[10.5px] font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>100% Local · Web &amp; Android</span>
            </div>

            <div className="space-y-3">
              <h1 className="text-[36px] sm:text-[46px] lg:text-[54px] font-extrabold tracking-display text-[var(--ink)] leading-[1.04]">
                Every bank, card, and UPI.{' '}
                <span className="text-emerald-600 dark:text-emerald-400">One calm view.</span>
              </h1>
              <p className="text-[15px] sm:text-base text-[var(--ink-secondary)] max-w-xl leading-relaxed">
                Built for anyone tired of jumping between bank PDFs, monthly credit card bills, and UPI apps just to see where money went, who they paid, or who owes them back.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={onJumpToImport}
                className="btn-primary px-6 py-3.5 rounded-2xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileUp className="w-4 h-4" />
                <span>Import Statements</span>
                <ArrowRight className="w-4 h-4" />
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => quickSessionInputRef.current?.click()}
                className="px-6 py-3.5 rounded-2xl surface-card surface-card-interactive text-[var(--ink)] font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Load Saved Session</span>
              </motion.button>
            </div>

            {/* Industrial Micro-Specs Row */}
            <div className="grid grid-cols-3 gap-4 pt-5 border-t border-[var(--border)] max-w-lg">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">Network</div>
                <div className="text-sm font-extrabold text-[var(--ink)] tabular-nums mt-0.5">0 KB Sent</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">Formats</div>
                <div className="text-sm font-extrabold text-[var(--ink)] mt-0.5">PDF · CSV · XLSX</div>
              </div>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">Account</div>
                <div className="text-sm font-extrabold text-[var(--ink)] mt-0.5">None Required</div>
              </div>
            </div>
          </motion.div>

          {/* Interactive Sample Preview Card (100% synthetic example data) */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.08 }}
            className="lg:col-span-5"
          >
            <div className="surface-card rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border)]">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                    Sample Unified Ledger
                  </div>
                  <div className="text-2xl font-extrabold tracking-display text-[var(--ink)] tabular-nums mt-0.5">
                    ₹1,479
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[10px] font-bold text-[var(--ink-secondary)]">
                  3 sources merged
                </span>
              </div>

              <div className="space-y-2">
                {previewRows.map((row) => (
                  <div
                    key={row.name}
                    className="surface-muted rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-[var(--ink)] truncate">{row.name}</span>
                        <span className={`shrink-0 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold ${row.bCls}`}>
                          {row.badge}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-[var(--ink-muted)] truncate mt-0.5">
                        {row.meta}
                      </div>
                    </div>
                    <span className={`text-xs font-extrabold tabular-nums shrink-0 ${row.cls}`}>
                      {row.amt}
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-2 flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  Self transfers excluded
                </span>
                <span className="inline-flex items-center gap-1">
                  <CreditCard className="w-3.5 h-3.5" />
                  <Smartphone className="w-3.5 h-3.5" />
                  Cards &amp; UPI
                </span>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Standalone Pending Notes (shown even before importing statements; never added to totals) */}
        {openReminders.length > 0 && (
          <div className="relative z-10 surface-card rounded-2xl p-4 mt-8 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <StickyNote className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-sm font-bold text-[var(--ink)]">Pending Notes ({openReminders.length})</span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[9.5px] font-semibold text-[var(--ink-muted)] shrink-0">
                  Not in totals
                </span>
              </div>
              <button
                type="button"
                onClick={() => onJumpToPeople(undefined, true)}
                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer shrink-0"
              >
                Manage
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {openReminders.slice(0, 3).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onJumpToPeople(undefined, true)}
                  className="text-left surface-muted rounded-xl px-3 py-2 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--ink)] truncate">{r.personName}</div>
                    <div className="text-[10.5px] text-[var(--ink-muted)] truncate">
                      {r.direction === 'receive' ? 'To receive' : 'To pay'}
                      {r.dueDate ? ` · By ${r.dueDate}` : ''}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-extrabold tabular-nums shrink-0 ${
                      r.direction === 'receive' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {formatINR(r.amount)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Crisp 3-Column Feature Strip */}
        <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-3 mt-10 pt-8 border-t border-[var(--border)]">
          {[
            { title: 'Smart Multi-Source Matching', body: 'Matches cryptic bank lines to real names from your UPI apps, and keeps direct online card spends intact.' },
            { title: 'People, Lent & Paid For', body: 'Merge duplicate name spellings, compare suggested pairs before combining, and track payments made for others.' },
            { title: 'Portable Encrypted Privacy', body: 'Save and resume sessions as local JSON files, or export clean Excel, CSV, and offline HTML snapshots.' },
          ].map((feat) => (
            <div key={feat.title} className="surface-card rounded-2xl p-4 space-y-1.5">
              <div className="text-sm font-bold text-[var(--ink)]">{feat.title}</div>
              <p className="text-xs text-[var(--ink-muted)] leading-relaxed">{feat.body}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 lg:px-8 pb-6 space-y-4 lg:space-y-5 max-w-6xl mx-auto">
      {/* Calm Period Focus Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {[
          { key: 'all', label: 'All' },
          { key: 'current', label: 'This Month' },
          { key: '3m', label: '3 Months' },
          { key: '6m', label: '6 Months' },
          { key: 'custom', label: 'Custom' },
        ].map((p) => {
          const active = focusRange.preset === p.key;
          return (
            <button
              key={p.key}
              type="button"
              onClick={() =>
                onChangeFocusRange({
                  ...focusRange,
                  preset: p.key as DateRangeFilter['preset'],
                })
              }
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                active
                  ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-slate-950'
                  : 'surface-card text-[var(--ink-secondary)]'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Custom Date Inputs (shown only when Custom selected) */}
      {focusRange.preset === 'custom' && (
        <div className="surface-card rounded-2xl p-3 flex items-center gap-2 text-xs">
          <CalendarRange className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <input
            type="date"
            value={focusRange.from || ''}
            onChange={(e) => onChangeFocusRange({ ...focusRange, from: e.target.value })}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink)]"
          />
          <span className="text-[var(--ink-muted)]">to</span>
          <input
            type="date"
            value={focusRange.to || ''}
            onChange={(e) => onChangeFocusRange({ ...focusRange, to: e.target.value })}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink)]"
          />
        </div>
      )}

      {/* Upgrade hint for sessions imported before v1.4/v1.5 PDF snippets */}
      {transactions.length > 0 && transactions.every((t) => !t.pdfSnippets?.length) && (
        <button
          type="button"
          onClick={onJumpToImport}
          className="w-full px-3.5 py-2.5 rounded-2xl surface-card flex items-center justify-between gap-2 text-left text-xs cursor-pointer"
        >
          <span className="text-[var(--ink-secondary)]">
            <b className="text-[var(--ink)]">PDF previews ready:</b> re-import your PDFs once to load exact page previews (your edits stay safe).
          </span>
          <ArrowRight className="w-4 h-4 text-emerald-500 shrink-0" />
        </button>
      )}

      {/* Review alert (only when unnamed / ambiguous entries exist) */}
      {totals.review > 0 && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.99 }}
          onClick={() => onJumpToLedger({ review: true })}
          className="w-full px-3.5 py-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span>
              <b>{totals.review}</b> {totals.review === 1 ? 'item needs' : 'items need'} a quick name/check
            </span>
          </div>
          <ArrowRight className="w-4 h-4 text-amber-500 shrink-0" />
        </motion.button>
      )}

      {/* Row 1 Desktop Bento: Hero Spending Card + Monthly Chart side by side */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* Hero Spending Card */}
      <div className={`surface-card rounded-3xl p-5 lg:p-6 flex flex-col justify-between gap-5 ${monthlyChartData.length > 1 ? 'lg:col-span-5' : 'lg:col-span-12'}`}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1 text-xs font-semibold text-[var(--ink-muted)]">
              <span>Total Spent</span>
              <InfoTooltip text="Excludes Self Transfers (CC bills / own accounts) and Cash Pass-Through entries." />
            </div>
            <div className="text-[34px] lg:text-[40px] font-extrabold tracking-display text-[var(--ink)] mt-1.5 leading-none">
              <AnimatedINR value={totals.expense} />
            </div>
            {activeBounds.from && (
              <div className="text-[11px] text-[var(--ink-muted)] mt-2">
                {activeBounds.from} → {activeBounds.to || 'Latest'} • {scoped.length} transactions
              </div>
            )}
          </div>
          <span className="w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <TrendingDown className="w-5 h-5" />
          </span>
        </div>

        {/* Clean 3-column mini metrics */}
        <div className="grid grid-cols-3 gap-2 pt-3.5 border-t border-[var(--border)]">
          <button
            type="button"
            onClick={() => onJumpToLedger({ tag: 'income' })}
            className="text-left cursor-pointer"
          >
            <div className="text-[10.5px] font-semibold text-[var(--ink-muted)] flex items-center gap-1">
              <TrendingUp className="w-3 h-3 text-emerald-500" />
              Received
            </div>
            <div className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
              {formatINR(totals.income)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onJumpToLedger({ tag: 'lent' })}
            className="text-left cursor-pointer"
          >
            <div className="text-[10.5px] font-semibold text-[var(--ink-muted)] flex items-center gap-1">
              <Handshake className="w-3 h-3 text-amber-500" />
              Lent Net
            </div>
            <div className="text-sm font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
              {formatINR(totals.lent - totals.repaid)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onJumpToLedger({ tag: 'self' })}
            className="text-left cursor-pointer"
          >
            <div className="text-[10.5px] font-semibold text-[var(--ink-muted)] flex items-center gap-1">
              <Repeat2 className="w-3 h-3 text-slate-500" />
              Self
            </div>
            <div className="text-sm font-extrabold text-[var(--ink-secondary)] tabular-nums mt-0.5">
              {formatINR(totals.selfOut)}
            </div>
          </button>
        </div>
      </div>

      {/* Monthly Bar Chart */}
      {monthlyChartData.length > 1 && (
        <div className="surface-card rounded-3xl p-5 space-y-3 lg:col-span-7 flex flex-col">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-[var(--ink)]">Monthly Overview</div>
            <div className="flex items-center gap-3 text-[10.5px] font-semibold text-[var(--ink-muted)]">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-rose-500" />Spent</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" />Received</span>
            </div>
          </div>
          <div className="h-44 lg:h-full lg:min-h-[188px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData} margin={{ top: 6, right: 6, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDark ? 'rgba(255,255,255,0.06)' : 'rgba(11,15,23,0.06)'} />
                <XAxis dataKey="label" stroke={isDark ? '#8b98ae' : '#5d677a'} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke={isDark ? '#8b98ae' : '#5d677a'} fontSize={10} tickLine={false} axisLine={false} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(11,15,23,0.04)' }}
                  contentStyle={{
                    backgroundColor: isDark ? '#161c2b' : '#ffffff',
                    border: isDark ? '1px solid rgba(255,255,255,0.12)' : '1px solid #e3e6ec',
                    borderRadius: 14,
                    fontSize: 12,
                    color: isDark ? '#f8fafc' : '#0b0f17',
                  }}
                  formatter={(value: number) => formatINR(value)}
                />
                <Bar dataKey="expense" name="Spent" fill="#f43f5e" radius={[6, 6, 0, 0]} maxBarSize={32} />
                <Bar dataKey="income" name="Received" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      </div>

      {/* Standalone Pending Notes Card (never added to any totals) */}
      {openReminders.length > 0 && (
        <div className="surface-card rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <StickyNote className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-sm font-bold text-[var(--ink)]">Pending Notes ({openReminders.length})</span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[9.5px] font-semibold text-[var(--ink-muted)] shrink-0">
                Not in totals
              </span>
            </div>
            <button
              type="button"
              onClick={() => onJumpToPeople(undefined, true)}
              className="text-xs font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer shrink-0"
            >
              View all
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {openReminders.slice(0, 3).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onJumpToPeople(undefined, true)}
                className="text-left surface-muted rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:border-[var(--border-strong)] transition"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold ${
                        r.direction === 'receive'
                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/12 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {r.direction === 'receive' ? (
                        <ArrowDownLeft className="w-2.5 h-2.5" />
                      ) : (
                        <ArrowUpRight className="w-2.5 h-2.5" />
                      )}
                      {r.direction === 'receive' ? 'Take' : 'Give'}
                    </span>
                    <span className="text-xs font-bold text-[var(--ink)] truncate">{r.personName}</span>
                  </div>
                  {(r.note || r.dueDate) && (
                    <div className="text-[10.5px] text-[var(--ink-muted)] truncate mt-0.5">
                      {[r.note, r.dueDate ? `By ${r.dueDate}` : ''].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>
                <span
                  className={`text-xs font-extrabold tabular-nums shrink-0 ${
                    r.direction === 'receive' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {formatINR(r.amount)}
                </span>
              </button>
            ))}
          </div>
          {openReminders.length > 3 && (
            <div className="text-[11px] text-[var(--ink-muted)] px-0.5">
              +{openReminders.length - 3} more in People
            </div>
          )}
        </div>
      )}

      {/* Quick People Row */}
      {topPeople.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-sm font-bold text-[var(--ink)]">People &amp; Shops</span>
            <button
              type="button"
              onClick={() => onJumpToPeople()}
              className="text-xs font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer"
            >
              See all
            </button>
          </div>
          <div className="flex items-start gap-3 overflow-x-auto no-scrollbar pb-1 px-0.5">
            {topPeople.map((p, i) => (
              <button
                key={p.name}
                type="button"
                onClick={() => onJumpToPeople(p.name)}
                className="flex flex-col items-center gap-1.5 w-16 shrink-0 cursor-pointer group"
              >
                <div
                  className={`w-12 h-12 rounded-full flex items-center justify-center text-sm font-bold transition-transform group-active:scale-95 ${
                    QUICK_AVATAR_BG[i % QUICK_AVATAR_BG.length]
                  }`}
                >
                  {getInitials(p.name)}
                </div>
                <span className="text-[11px] text-[var(--ink-secondary)] font-medium text-center leading-tight line-clamp-2 w-full">
                  {p.name.split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Row 2 Desktop Bento: Accounts + Top Categories side by side */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className={`surface-card rounded-2xl p-4 space-y-3 ${topCategories.length > 0 ? 'lg:col-span-6' : 'lg:col-span-12'}`}>
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
          <Landmark className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          By Account
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {accountSummary.map((a) => (
            <button
              key={a.key}
              type="button"
              onClick={() => onJumpToLedger({ account: a.key })}
              className="text-left surface-muted rounded-xl p-3 flex items-center justify-between gap-2 cursor-pointer hover:border-[var(--border-strong)] transition"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: a.color }} />
                  <span className="text-xs font-bold text-[var(--ink)] truncate">{a.label}</span>
                </div>
                <div className="text-[10.5px] text-[var(--ink-muted)] mt-0.5">{a.count} tx</div>
              </div>
              <div className="text-sm font-extrabold text-[var(--ink)] tabular-nums">
                {formatINR(a.expense)}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Top Categories (tap any category to filter Activity!) */}
      {topCategories.length > 0 && (
        <div className="surface-card rounded-2xl p-4 space-y-3 lg:col-span-6">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-[var(--ink)]">Where Money Went</div>
            <span className="text-[11px] text-[var(--ink-muted)]">Tap to view</span>
          </div>
          <div className="space-y-2.5">
            {topCategories.map((c, idx) => (
              <button
                key={c.name}
                type="button"
                onClick={() => onJumpToLedger({ tag: 'expense', category: c.name })}
                className="w-full text-left space-y-1.5 rounded-xl p-1 -mx-1 hover:bg-[var(--surface-muted)]/60 transition cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--ink)] font-semibold truncate">{c.name}</span>
                  <div className="flex items-center gap-2 shrink-0 ml-2">
                    <span className="text-[10.5px] text-[var(--ink-muted)] tabular-nums">{c.share}%</span>
                    <span className="text-[var(--ink)] font-bold tabular-nums">{formatINR(c.amount)}</span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(4, c.pct)}%` }}
                    transition={{ duration: 0.5, delay: idx * 0.04 }}
                    className="h-full rounded-full bg-slate-900 dark:bg-emerald-500"
                  />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
      </div>

      {/* Recent Activity Card */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <div className="text-sm font-bold text-[var(--ink)]">Recent Activity</div>
          <button
            type="button"
            onClick={() => onJumpToLedger({})}
            className="text-xs font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer"
          >
            View all
          </button>
        </div>
        <div className="surface-card rounded-3xl p-1.5 divide-y divide-[var(--border)]">
          {scoped.slice(0, 6).map((tx) => (
            <TxCard key={tx.id} tx={tx} onClick={onEditTx} compact />
          ))}
        </div>
      </div>

      <div className="flex items-center justify-center gap-1.5 text-[10.5px] text-[var(--ink-muted)] pt-1">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
        <span>Offline Vault • Zero internet permission</span>
      </div>
    </div>
  );
};
