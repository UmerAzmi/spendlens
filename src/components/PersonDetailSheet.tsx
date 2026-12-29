import React from 'react';
import { X, Unlink, UserCheck, Plus, CheckCircle2, ArrowDownLeft, ArrowUpRight, StickyNote } from 'lucide-react';
import type { PersonGroup, ReminderItem, Transaction } from '../types';
import { formatINR, normalizeNameKey } from '../lib/utils';
import { TxCard } from './TxCard';
import { SheetBackdrop } from './ui/primitives';

interface PersonDetailSheetProps {
  displayName: string;
  transactions: Transaction[];
  paidForCount?: number;
  personGroup?: PersonGroup;
  reminders?: ReminderItem[];
  onClose: () => void;
  onEditTx: (tx: Transaction) => void;
  onUnmergeAlias: (groupId: string, alias: string) => void;
  onSplitGroup: (groupId: string) => void;
  onToggleSelf: (displayName: string, aliases: string[], currentlySelf: boolean) => void;
  onAddReminder?: (personName: string) => void;
  onEditReminder?: (item: ReminderItem) => void;
  onToggleReminderSettled?: (id: string) => void;
}

export const PersonDetailSheet: React.FC<PersonDetailSheetProps> = ({
  displayName,
  transactions,
  paidForCount = 0,
  personGroup,
  reminders = [],
  onClose,
  onEditTx,
  onUnmergeAlias,
  onSplitGroup,
  onToggleSelf,
  onAddReminder,
  onEditReminder,
  onToggleReminderSettled,
}) => {
  const sent = transactions.filter((t) => t.direction === 'debit').reduce((s, t) => s + t.amount, 0);
  const received = transactions.filter((t) => t.direction === 'credit').reduce((s, t) => s + t.amount, 0);
  const lent = transactions.filter((t) => t.tag === 'lent').reduce((s, t) => s + t.amount, 0);
  const repaid = transactions.filter((t) => t.tag === 'repaid').reduce((s, t) => s + t.amount, 0);
  const selfCount = transactions.filter((t) => t.tag === 'self').length;
  const isSelf = Boolean(personGroup?.isSelf) || (transactions.length > 0 && selfCount === transactions.length);

  const uniqueAliases = personGroup
    ? personGroup.aliases
    : Array.from(new Set(transactions.map((t) => t.canonicalRawName)));

  const matchKeys = new Set(
    [displayName, ...uniqueAliases].map((n) => normalizeNameKey(n)).filter(Boolean)
  );
  const personReminders = reminders.filter(
    (r) => r.status === 'open' && matchKeys.has(normalizeNameKey(r.personName))
  );

  return (
    <SheetBackdrop onClose={onClose}>
      <div className="px-5 pt-2 pb-3 border-b border-[var(--border)] flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-extrabold text-[var(--ink)] truncate">{displayName}</h2>
            {isSelf && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-500/15 text-slate-700 dark:text-slate-200 border border-slate-500/30">
                Self
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5">
            {transactions.length} {transactions.length === 1 ? 'transaction' : 'transactions'}
            {paidForCount > 0 ? ` • includes ${paidForCount} paid for` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-full bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 overflow-y-auto space-y-4 flex-1">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <div className="surface-muted rounded-2xl p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">Total Sent</div>
            <div className="text-base font-extrabold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
              {formatINR(sent)}
            </div>
          </div>
          <div className="surface-muted rounded-2xl p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">Total Received</div>
            <div className="text-base font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
              {formatINR(received)}
            </div>
          </div>
          {(lent > 0 || repaid > 0) && (
            <div className="rounded-2xl p-3 col-span-2 sm:col-span-1 bg-amber-500/10 border border-amber-500/30">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">Lent Balance</div>
              <div className="text-base font-extrabold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
                {formatINR(lent - repaid)}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => onToggleSelf(displayName, uniqueAliases, isSelf)}
          className={`w-full py-2.5 px-3 rounded-2xl border text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
            isSelf
              ? 'bg-[var(--accent-soft)] border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
              : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink-secondary)] hover:border-emerald-500/40'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          {isSelf
            ? 'Marked as My Own Account (Self), tap to undo'
            : 'Mark as My Own Name (Auto-tag Self Transfers)'}
        </button>

        {personGroup && personGroup.aliases.length > 0 && (
          <div className="surface-muted rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-[var(--ink)]">
                Merged Names ({personGroup.aliases.length})
              </div>
              {personGroup.aliases.length > 1 && (
                <button
                  type="button"
                  onClick={() => onSplitGroup(personGroup.id)}
                  className="text-[11px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1 cursor-pointer"
                >
                  <Unlink className="w-3 h-3" />
                  Split All
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              {personGroup.aliases.map((alias) => (
                <div
                  key={alias}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)]"
                >
                  <span className="text-xs text-[var(--ink-secondary)] truncate">{alias}</span>
                  <button
                    type="button"
                    onClick={() => onUnmergeAlias(personGroup.id, alias)}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25 hover:bg-rose-500/20 shrink-0 cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {onAddReminder && (
          <div className="surface-muted rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <StickyNote className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-bold text-[var(--ink)] truncate">
                  Pending Notes
                </span>
                <span className="px-1.5 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-[9.5px] font-semibold text-[var(--ink-muted)] shrink-0">
                  Not in totals
                </span>
              </div>
              <button
                type="button"
                onClick={() => onAddReminder(displayName)}
                className="shrink-0 px-2.5 py-1 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1 cursor-pointer hover:border-emerald-500/40"
              >
                <Plus className="w-3 h-3" />
                <span>Add note</span>
              </button>
            </div>
            {personReminders.length > 0 && (
              <div className="space-y-1.5">
                {personReminders.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)]"
                  >
                    <button
                      type="button"
                      onClick={() => onEditReminder?.(r)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ink)]">
                        {r.direction === 'receive' ? (
                          <span className="inline-flex items-center gap-0.5 text-emerald-700 dark:text-emerald-400">
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                            Take {formatINR(r.amount)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-amber-700 dark:text-amber-400">
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            Give {formatINR(r.amount)}
                          </span>
                        )}
                      </div>
                      {(r.note || r.dueDate) && (
                        <div className="text-[10.5px] text-[var(--ink-muted)] truncate mt-0.5">
                          {[r.note, r.dueDate ? `By ${r.dueDate}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleReminderSettled?.(r.id)}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 text-[10.5px] font-bold flex items-center gap-1 cursor-pointer hover:bg-emerald-500/20"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Done</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          <div className="text-[11px] font-bold text-[var(--ink-muted)] uppercase tracking-wider px-0.5">
            Transactions
          </div>
          {transactions.map((tx) => (
            <TxCard key={tx.id} tx={tx} onClick={onEditTx} compact />
          ))}
        </div>
      </div>
    </SheetBackdrop>
  );
};
