import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  Landmark,
  Handshake,
  Link2,
  ArrowRight,
  Repeat2,
  UserPlus,
} from 'lucide-react';
import type { Transaction } from '../types';
import { formatDateShort, formatINR, getAccountColor } from '../lib/utils';

interface AccountsPageProps {
  transactions: Transaction[];
  onFilterAccount: (accountKey: string) => void;
  onFilterTag: (tag: string) => void;
  onFilterPaidFor: (person: string) => void;
  onEditTx: (tx: Transaction) => void;
}

interface AccountBucket {
  key: string;
  label: string;
  color: string;
  count: number;
  expense: number;
  income: number;
  lent: number;
  repaid: number;
  selfOut: number;
  selfIn: number;
  passThruOut: number;
  passThruIn: number;
  latestBalance?: number;
  latestBalanceDate?: string;
}

export const AccountsPage: React.FC<AccountsPageProps> = ({
  transactions,
  onFilterAccount,
  onFilterTag,
  onFilterPaidFor,
  onEditTx,
}) => {
  const accounts = useMemo<AccountBucket[]>(() => {
    const map = new Map<string, AccountBucket>();
    for (const t of transactions) {
      let b = map.get(t.accountKey);
      if (!b) {
        b = {
          key: t.accountKey,
          label: t.accountLabel,
          color: getAccountColor(t.accountKey),
          count: 0,
          expense: 0,
          income: 0,
          lent: 0,
          repaid: 0,
          selfOut: 0,
          selfIn: 0,
          passThruOut: 0,
          passThruIn: 0,
        };
        map.set(t.accountKey, b);
      }
      b.count++;
      if (t.tag === 'expense') b.expense += t.amount;
      if (t.tag === 'income') b.income += t.amount;
      if (t.tag === 'lent') b.lent += t.amount;
      if (t.tag === 'repaid') b.repaid += t.amount;
      if (t.tag === 'self') {
        if (t.direction === 'debit') b.selfOut += t.amount;
        else b.selfIn += t.amount;
      }
      if (t.tag === 'passthrough') {
        if (t.direction === 'debit') b.passThruOut += t.amount;
        else b.passThruIn += t.amount;
      }
      if (t.balance !== undefined) {
        if (!b.latestBalanceDate || t.date >= b.latestBalanceDate) {
          b.latestBalance = t.balance;
          b.latestBalanceDate = t.date;
        }
      }
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [transactions]);

  const lentPeople = useMemo(() => {
    const map = new Map<string, { name: string; lent: number; repaid: number; txs: Transaction[] }>();
    for (const t of transactions) {
      if (t.tag !== 'lent' && t.tag !== 'repaid') continue;
      const k = t.displayName.toLowerCase();
      const curr = map.get(k) || { name: t.displayName, lent: 0, repaid: 0, txs: [] };
      if (t.tag === 'lent') curr.lent += t.amount;
      else curr.repaid += t.amount;
      curr.txs.push(t);
      map.set(k, curr);
    }
    return [...map.values()].sort((a, b) => (b.lent - b.repaid) - (a.lent - a.repaid));
  }, [transactions]);

  const passThruTxs = useMemo(() => transactions.filter((t) => t.tag === 'passthrough'), [transactions]);
  const selfTxs = useMemo(() => transactions.filter((t) => t.tag === 'self'), [transactions]);

  const paidForGroups = useMemo(() => {
    const map = new Map<string, { name: string; count: number; total: number }>();
    for (const t of transactions) {
      if (!t.paidFor) continue;
      const k = t.paidFor.toLowerCase();
      const curr = map.get(k) || { name: t.paidFor, count: 0, total: 0 };
      curr.count++;
      curr.total += t.amount;
      map.set(k, curr);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [transactions]);

  if (transactions.length === 0) {
    return (
      <div className="px-4 py-12 max-w-xl mx-auto">
        <div className="surface-card rounded-2xl p-8 text-center text-sm text-[var(--ink-muted)]">
          Import statements first to view separate bank account calculations.
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 lg:px-8 pb-6 space-y-4 max-w-6xl mx-auto">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {accounts.map((a) => (
            <div key={a.key} className="surface-card rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: a.color }} />
                    <h2 className="text-base font-extrabold text-[var(--ink)]">{a.label}</h2>
                    <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[10px] font-bold text-[var(--ink-secondary)]">
                      {a.count} tx
                    </span>
                  </div>
                  {a.latestBalance !== undefined && (
                    <div className="text-xs text-[var(--ink-muted)] mt-1">
                      Latest balance:{' '}
                      <b className="text-[var(--ink)] tabular-nums">{formatINR(a.latestBalance)}</b>{' '}
                      ({formatDateShort(a.latestBalanceDate || '')})
                    </div>
                  )}
                </div>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => onFilterAccount(a.key)}
                  className="px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1 cursor-pointer"
                >
                  View
                  <ArrowRight className="w-3.5 h-3.5" />
                </motion.button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="surface-muted rounded-xl p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">Expenses</div>
                  <div className="text-sm font-extrabold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                    {formatINR(a.expense)}
                  </div>
                </div>
                <div className="surface-muted rounded-xl p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">Received</div>
                  <div className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                    {formatINR(a.income)}
                  </div>
                </div>
                <div className="surface-muted rounded-xl p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">Self Out / In</div>
                  <div className="text-xs font-extrabold text-[var(--ink-secondary)] tabular-nums mt-0.5">
                    {formatINR(a.selfOut)} / {formatINR(a.selfIn)}
                  </div>
                </div>
                <div className="surface-muted rounded-xl p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">Lent / Pass</div>
                  <div className="text-xs font-extrabold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
                    {formatINR(a.lent)} / {formatINR(a.passThruOut + a.passThruIn)}
                  </div>
                </div>
              </div>

            </div>
        ))}
      </div>

      {/* Lent & Repaid */}
      <div className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
            <Handshake className="w-4 h-4 text-amber-500" />
            Lent &amp; Repaid Tracker
          </div>
          <button type="button" onClick={() => onFilterTag('lent')} className="text-xs font-bold text-amber-600 dark:text-amber-400 cursor-pointer">
            Open Ledger
          </button>
        </div>

        {lentPeople.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            No transactions tagged as <b>Lent</b> or <b>Repaid</b> yet. Tap any transaction to tag it. Credits and debits are never auto-cancelled.
          </p>
        ) : (
          <div className="space-y-2">
            {lentPeople.map((p) => {
              const net = p.lent - p.repaid;
              return (
                <div key={p.name} className="surface-muted rounded-xl p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-[var(--ink)]">{p.name}</div>
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      Lent {formatINR(p.lent)} • Repaid {formatINR(p.repaid)}
                    </div>
                  </div>
                  <div className={`text-sm font-extrabold tabular-nums ${net > 0 ? 'text-amber-600 dark:text-amber-400' : net < 0 ? 'text-cyan-600 dark:text-cyan-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                    {net > 0 ? `Owes ${formatINR(net)}` : net < 0 ? `Extra ${formatINR(Math.abs(net))}` : 'Settled'}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Paid For Others */}
      <div className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
          <UserPlus className="w-4 h-4 text-teal-500" />
          Paid For Others ({paidForGroups.reduce((s, g) => s + g.count, 0)})
        </div>
        {paidForGroups.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            Sent money to a shop or person on behalf of family or a friend? Tap any transaction and set <b>Paid For</b>. It keeps the real recipient intact while tracking it here.
          </p>
        ) : (
          <div className="space-y-2">
            {paidForGroups.map((g) => (
              <button
                key={g.name}
                type="button"
                onClick={() => onFilterPaidFor(g.name)}
                className="w-full text-left surface-muted rounded-xl p-3 flex items-center justify-between gap-2 cursor-pointer"
              >
                <div>
                  <div className="text-sm font-bold text-[var(--ink)]">For {g.name}</div>
                  <div className="text-[11px] text-[var(--ink-muted)]">{g.count} {g.count === 1 ? 'transaction' : 'transactions'}</div>
                </div>
                <div className="text-sm font-extrabold text-teal-600 dark:text-teal-400 tabular-nums flex items-center gap-1">
                  {formatINR(g.total)}
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Self Transfers */}
      <div className="surface-card rounded-2xl p-4 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
            <Repeat2 className="w-4 h-4 text-[var(--ink-secondary)]" />
            Self Transfers ({selfTxs.length})
          </div>
          <button type="button" onClick={() => onFilterTag('self')} className="text-xs font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer">
            View All
          </button>
        </div>
        <p className="text-xs text-[var(--ink-muted)]">
          Credit card repayments and transfers between your own accounts (excluded from spending totals).
        </p>
      </div>

      {/* Cash Pass-Through */}
      <div className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
            <Link2 className="w-4 h-4 text-purple-500" />
            Cash Pass-Through ({passThruTxs.length})
          </div>
          <button type="button" onClick={() => onFilterTag('passthrough')} className="text-xs font-bold text-purple-600 dark:text-purple-400 cursor-pointer">
            View All
          </button>
        </div>
        {passThruTxs.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
            For cases like cash withdrawn for family or others, tag both entries as <b>Cash Pass-Through</b> so neither inflates your income or spending.
          </p>
        ) : (
          <div className="space-y-1.5">
            {passThruTxs.slice(0, 6).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onEditTx(t)}
                className="w-full text-left surface-muted rounded-xl px-3 py-2 flex items-center justify-between text-xs cursor-pointer"
              >
                <span className="text-[var(--ink)] font-medium truncate">
                  {t.displayName} • {formatDateShort(t.date)}
                </span>
                <span className={`font-extrabold tabular-nums ${t.direction === 'debit' ? 'text-purple-600 dark:text-purple-300' : 'text-emerald-600 dark:text-emerald-300'}`}>
                  {t.direction === 'debit' ? '-' : '+'}
                  {formatINR(t.amount)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-center gap-1.5 text-[10.5px] text-[var(--ink-muted)]">
        <Landmark className="w-3.5 h-3.5" />
        <span>Each bank account calculates independently without double-counting.</span>
      </div>
    </div>
  );
};
