import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Check,
  Link2,
  AlertTriangle,
  Sparkles,
  ChevronDown,
  ChevronUp,
  UserPlus,
  Plus,
  Landmark,
} from 'lucide-react';
import type { Transaction, TxTag } from '../types';
import { DEFAULT_CATEGORIES, TX_TAG_META } from '../types';
import { formatDateShort, formatINR } from '../lib/utils';
import { SheetBackdrop, Switch } from './ui/primitives';
import { PdfPreviewCard } from './ui/PdfPreviewCard';

interface TxEditSheetProps {
  tx: Transaction;
  allTransactions: Transaction[];
  customCategories: string[];
  paidForPresets: string[];
  onClose: () => void;
  onSave: (
    updated: Transaction,
    options: {
      applyToMatching: boolean;
      addCustomCategory?: string;
      addPaidForPreset?: string;
      linkPairId?: string | null;
    }
  ) => void;
}

const ALL_TAGS: TxTag[] = ['expense', 'income', 'lent', 'repaid', 'self', 'passthrough'];

export const TxEditSheet: React.FC<TxEditSheetProps> = ({
  tx,
  allTransactions,
  customCategories,
  paidForPresets,
  onClose,
  onSave,
}) => {
  const [displayName, setDisplayName] = useState(tx.displayName);
  const [tag, setTag] = useState<TxTag>(tx.tag);
  const [category, setCategory] = useState(tx.category);
  const [showCustomCat, setShowCustomCat] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [paidFor, setPaidFor] = useState(tx.paidFor || '');
  const [note, setNote] = useState(tx.note || '');
  const [applyToMatching, setApplyToMatching] = useState(false);
  const [linkedPairId, setLinkedPairId] = useState<string | null>(tx.linkedPairId || null);
  const [showRawNarration, setShowRawNarration] = useState(false);

  const categories = useMemo(
    () => Array.from(new Set([...DEFAULT_CATEGORIES, ...customCategories, tx.category])),
    [customCategories, tx.category]
  );

  const knownPaidFor = useMemo(() => {
    const fromTx = allTransactions.map((t) => t.paidFor || '').filter(Boolean);
    return Array.from(new Set([...paidForPresets, ...fromTx])).slice(0, 12);
  }, [allTransactions, paidForPresets]);

  const pairCandidates = useMemo(() => {
    if (tag !== 'passthrough' && !linkedPairId) return [];
    return allTransactions
      .filter(
        (other) =>
          other.id !== tx.id &&
          other.direction !== tx.direction &&
          Math.abs(other.amount - tx.amount) < 0.01
      )
      .slice(0, 8);
  }, [allTransactions, tx, tag, linkedPairId]);

  const matchingCount = useMemo(
    () => allTransactions.filter((t) => t.id !== tx.id && t.canonicalRawName === tx.canonicalRawName).length,
    [allTransactions, tx]
  );

  const handleSave = () => {
    const trimmedNewCat = newCategory.trim();
    const finalCat = trimmedNewCat || category;
    const trimmedPaidFor = paidFor.trim();
    const updated: Transaction = {
      ...tx,
      displayName: displayName.trim() || tx.displayName,
      tag,
      category: finalCat,
      paidFor: trimmedPaidFor || undefined,
      note: note.trim() || undefined,
      needsReview: false,
      reviewReason: undefined,
      linkedPairId: tag === 'passthrough' ? linkedPairId || undefined : undefined,
      userEdited: true,
      userEditedName: displayName.trim() !== tx.displayName ? true : tx.userEditedName,
    };
    onSave(updated, {
      applyToMatching,
      addCustomCategory: trimmedNewCat || undefined,
      addPaidForPreset: trimmedPaidFor || undefined,
      linkPairId: tag === 'passthrough' ? linkedPairId : null,
    });
  };

  const isDebit = tx.direction === 'debit';
  const appText =
    tx.appSource === 'gpay'
      ? 'GPay'
      : tx.appSource === 'supermoney'
        ? 'super.money'
        : tx.appSource === 'both'
          ? 'GPay & super.money'
          : 'Bank statement';

  return (
    <SheetBackdrop onClose={onClose}>
      {/* Calm GPay-style Top Receipt Header */}
      <div className="px-5 pt-1 pb-3.5 border-b border-[var(--border)] flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div
            className={`text-[26px] font-extrabold tabular-nums leading-tight ${
              isDebit ? 'text-[var(--ink)]' : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {isDebit ? '-' : '+'}
            {formatINR(tx.amount)}
          </div>
          <div className="text-xs text-[var(--ink-secondary)] mt-0.5 truncate">
            {formatDateShort(tx.date)}
            {tx.time ? ` • ${tx.time}` : ''} • {tx.accountLabel}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-2 rounded-full bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="p-5 overflow-y-auto space-y-5 flex-1">
        {/* Clean Friendly Summary Card (NO confusing balance leaked into name!) */}
        <div className="surface-muted rounded-2xl p-3.5 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Landmark className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0 flex-1 text-xs space-y-0.5">
            <div className="font-bold text-[var(--ink)]">
              {tx.friendlySubline || `${isDebit ? 'Paid' : 'Received'} via ${appText}`}
            </div>
            <div className="text-[11px] text-[var(--ink-muted)] flex flex-wrap gap-x-2.5 gap-y-0.5">
              <span>Source: {appText}</span>
              {tx.utr && <span className="tabular-nums">Ref: {tx.utr}</span>}
              {tx.balance !== undefined && (
                <span className="tabular-nums">Balance after: {formatINR(tx.balance)}</span>
              )}
            </div>
          </div>
        </div>

        {/* Friendly Review Banner */}
        {tx.needsReview && tx.reviewReason && (
          <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <span>{tx.reviewReason}</span>
          </div>
        )}

        {/* Recipient / Person Name */}
        <div>
          <label className="block text-[11px] font-bold text-[var(--ink-muted)] uppercase tracking-wider mb-1.5">
            Paid To / Received From
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Name this person or shop..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)] text-sm font-semibold"
          />
          {tx.isRawPhoneName && !tx.userEditedName && (
            <p className="text-[11px] text-[var(--ink-muted)] mt-1">
              Bank only gave a numeric ID. Type the real name above to make it easy to remember.
            </p>
          )}
        </div>

        {/* Paid For Someone Else (NEW!) */}
        <div>
          <label className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--ink-muted)] uppercase tracking-wider mb-1.5">
            <UserPlus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Paid For (Optional, keeps recipient unchanged)
          </label>
          <input
            type="text"
            value={paidFor}
            onChange={(e) => setPaidFor(e.target.value)}
            placeholder="e.g., Family, Friend, Colleague..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)] text-sm"
          />
          {knownPaidFor.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar mt-2">
              {knownPaidFor.map((p) => {
                const active = paidFor.trim().toLowerCase() === p.toLowerCase();
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPaidFor(active ? '' : p)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition ${
                      active
                        ? 'bg-teal-600 border-teal-600 text-white'
                        : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink-secondary)]'
                    }`}
                  >
                    For {p}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Tag Grid */}
        <div>
          <label className="block text-[11px] font-bold text-[var(--ink-muted)] uppercase tracking-wider mb-2">
            Tag As
          </label>
          <div className="grid grid-cols-3 gap-2">
            {ALL_TAGS.map((tKey) => {
              const meta = TX_TAG_META[tKey];
              const selected = tag === tKey;
              return (
                <motion.button
                  key={tKey}
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setTag(tKey)}
                  className={`px-2.5 py-2.5 rounded-xl border text-center transition cursor-pointer ${
                    selected
                      ? `${meta.badgeClass} ring-1 ring-current`
                      : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink-secondary)]'
                  }`}
                >
                  <div className="text-xs font-bold leading-tight">{meta.short}</div>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Pass-through pair linker */}
        {tag === 'passthrough' && (
          <div className="p-3.5 rounded-2xl bg-purple-500/10 border border-purple-500/25 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-purple-700 dark:text-purple-200">
              <Link2 className="w-3.5 h-3.5" />
              <span>Link Matching Cash Entry (Optional)</span>
            </div>
            {pairCandidates.length === 0 ? (
              <p className="text-[11px] text-purple-700/80 dark:text-purple-200/75">
                No opposite-direction entry of {formatINR(tx.amount)} found yet.
              </p>
            ) : (
              <div className="space-y-1.5">
                {pairCandidates.map((cand) => {
                  const isLinked = linkedPairId === cand.id;
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => setLinkedPairId(isLinked ? null : cand.id)}
                      className={`w-full px-3 py-2 rounded-xl border text-left text-xs flex items-center justify-between cursor-pointer ${
                        isLinked
                          ? 'bg-purple-500/20 border-purple-500 text-purple-900 dark:text-purple-100'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      <span className="truncate">
                        {cand.displayName} • {formatDateShort(cand.date)}
                      </span>
                      <span className="font-bold shrink-0 ml-2">{isLinked ? 'Linked ✓' : 'Link'}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* HORIZONTALLY SCROLLABLE Category Strip! */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-[11px] font-bold text-[var(--ink-muted)] uppercase tracking-wider">
              Category
            </label>
            <button
              type="button"
              onClick={() => setShowCustomCat((v) => !v)}
              className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-0.5 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Custom
            </button>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
            {categories.map((cat) => {
              const active = !newCategory && category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategory(cat);
                    setNewCategory('');
                  }}
                  className={`shrink-0 px-3 py-2 rounded-full text-xs font-semibold border transition cursor-pointer ${
                    active
                      ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-slate-950 shadow-xs'
                      : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
          <AnimatePresence>
            {showCustomCat && (
              <motion.input
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                type="text"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Type a new category name..."
                className="w-full mt-2 px-3.5 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)] text-xs"
              />
            )}
          </AnimatePresence>
        </div>

        {/* Note */}
        <div>
          <label className="block text-[11px] font-bold text-[var(--ink-muted)] uppercase tracking-wider mb-1.5">
            Note (Optional)
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a short reminder..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)] text-sm"
          />
        </div>

        {/* Apply to all matching */}
        {matchingCount > 0 && (
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)]">
            <div className="text-xs">
              <div className="font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" />
                Apply to {matchingCount} other matching{' '}
                {matchingCount === 1 ? 'entry' : 'entries'}
              </div>
              <div className="text-emerald-800/75 dark:text-emerald-200/70 mt-0.5 text-[11px]">
                Also saves a rule for future imports.
              </div>
            </div>
            <Switch checked={applyToMatching} onChange={setApplyToMatching} label="Apply to matching" />
          </div>
        )}

        {/* PDF Row Preview Card (shows exact row & page as seen in the PDF!) */}
        {(tx.pdfSnippets?.length || tx.bankNarration) && (
          <div className="rounded-2xl border border-[var(--border)] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowRawNarration((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-[11.5px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
            >
              <span>
                {tx.pdfSnippets && tx.pdfSnippets.length > 0
                  ? `View PDF row preview${tx.pdfSnippets[0].page ? ` (Page ${tx.pdfSnippets[0].page})` : ''}`
                  : 'View bank statement line'}
              </span>
              {showRawNarration ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            <AnimatePresence>
              {showRawNarration && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="p-3 bg-[var(--surface-muted)]/60 border-t border-[var(--border)] space-y-2.5"
                >
                  {tx.pdfSnippets && tx.pdfSnippets.length > 0 ? (
                    <PdfPreviewCard snippets={tx.pdfSnippets} />
                  ) : (
                    <div className="text-[11px] text-[var(--ink-secondary)] font-mono break-words">
                      {tx.bankNarration}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="p-4 border-t border-[var(--border)] flex gap-2.5">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 py-3 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink-secondary)] text-sm font-semibold cursor-pointer"
        >
          Cancel
        </button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={handleSave}
          className="flex-[2] py-3 rounded-2xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-4 h-4" />
          Save Changes
        </motion.button>
      </div>
    </SheetBackdrop>
  );
};
