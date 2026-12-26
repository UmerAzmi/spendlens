import React from 'react';
import { motion } from 'motion/react';
import { Link2, PenLine } from 'lucide-react';
import type { Transaction } from '../types';
import { TX_TAG_META } from '../types';
import { formatINR } from '../lib/utils';

interface TxCardProps {
  tx: Transaction;
  onClick: (tx: Transaction) => void;
  compact?: boolean;
}

const APP_LABEL: Record<Transaction['appSource'], string> = {
  gpay: 'GPay',
  supermoney: 'super.money',
  both: 'GPay & SM',
  bank: 'Bank',
  unknown: 'Other',
};

function getInitials(name: string): string {
  const clean = (name || '?').replace(/^UPI\s*•+\d*/i, 'U').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const AVATAR_TONES = [
  'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  'bg-slate-500/12 text-slate-700 dark:text-slate-300',
  'bg-amber-500/12 text-amber-700 dark:text-amber-300',
  'bg-sky-500/12 text-sky-700 dark:text-sky-300',
  'bg-rose-500/12 text-rose-700 dark:text-rose-300',
  'bg-teal-500/12 text-teal-700 dark:text-teal-300',
];

function avatarTone(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return AVATAR_TONES[sum % AVATAR_TONES.length];
}

/**
 * Calm, GPay-inspired transaction row.
 * Clean avatar, clear name, subtle single meta line, crisp amount.
 */
export const TxCard: React.FC<TxCardProps> = ({ tx, onClick, compact = false }) => {
  const isDebit = tx.direction === 'debit';
  const showTagBadge = tx.tag !== 'expense' && tx.tag !== 'income';
  const tagMeta = TX_TAG_META[tx.tag];

  const metaParts: string[] = [];
  if (tx.time) metaParts.push(tx.time);
  metaParts.push(tx.accountLabel);
  if (tx.appSource !== 'unknown') metaParts.push(APP_LABEL[tx.appSource]);

  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.985 }}
      onClick={() => onClick(tx)}
      className="w-full text-left px-3.5 py-3 flex items-center gap-3 rounded-2xl hover:bg-[var(--surface-muted)]/60 active:bg-[var(--surface-muted)] transition-colors cursor-pointer"
    >
      {/* Circular GPay-style Avatar */}
      <div className="relative shrink-0">
        <div
          className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold ${avatarTone(
            tx.displayName
          )}`}
        >
          {getInitials(tx.displayName)}
        </div>
        {tx.needsReview && (
          <span
            title="Needs quick check"
            className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-amber-500 ring-2 ring-[var(--surface)]"
          />
        )}
      </div>

      {/* Main Content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold text-[14px] text-[var(--ink)] truncate">
            {tx.displayName}
          </span>
          {tx.linkedPairId && <Link2 className="w-3 h-3 text-purple-500 shrink-0" />}
          {tx.userEdited && <PenLine className="w-3 h-3 text-emerald-600/80 dark:text-emerald-400/80 shrink-0" />}
        </div>

        <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[var(--ink-muted)] truncate">
          <span className="truncate">{metaParts.join(' • ')}</span>
          {tx.paidFor && (
            <span className="shrink-0 px-1.5 py-0 rounded-md bg-teal-500/12 text-teal-700 dark:text-teal-300 text-[10px] font-semibold">
              For {tx.paidFor}
            </span>
          )}
        </div>

        {!compact && tx.note && (
          <div className="mt-0.5 text-[11px] text-[var(--ink-muted)] truncate italic">
            {tx.note}
          </div>
        )}
      </div>

      {/* Right Amount */}
      <div className="text-right shrink-0 pl-1">
        <div
          className={`text-[14.5px] font-bold tabular-nums leading-tight ${
            isDebit
              ? 'text-[var(--ink)]'
              : 'text-emerald-600 dark:text-emerald-400'
          }`}
        >
          {isDebit ? '-' : '+'}
          {formatINR(tx.amount)}
        </div>
        {showTagBadge && (
          <span className={`inline-block mt-1 px-1.5 py-0.5 rounded-md border text-[9.5px] font-bold leading-none ${tagMeta.badgeClass}`}>
            {tagMeta.short}
          </span>
        )}
      </div>
    </motion.button>
  );
};
