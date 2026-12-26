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
  ArrowUpRight,
  ArrowDownLeft,
  HandCoins,
  RotateCcw,
  Repeat2,
  FileText,
  StickyNote,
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

const ALL_TAGS: { key: TxTag; Icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'expense', Icon: ArrowUpRight },
  { key: 'income', Icon: ArrowDownLeft },
  { key: 'lent', Icon: HandCoins },
  { key: 'repaid', Icon: RotateCcw },
  { key: 'self', Icon: Repeat2 },
  { key: 'passthrough', Icon: Link2 },
];

function getInitials(name: string): string {
  const clean = (name || '?').replace(/^UPI\s*\*+\d*/i, 'U').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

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
          ? 'GPay & SM'
          : 'Bank';

  const snippetCount = tx.pdfSnippets?.length || 0;
  const firstPage = tx.pdfSnippets?.[0]?.page;

  return (
    <SheetBackdrop onClose={onClose} maxWidth="max-w-lg" align="center">
      {/* Cohesive Hero Receipt Header */}
      <div className="px-5 pt-4 sm:pt-6 pb-4 border-b border-[var(--border)] space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-4 min-w-0">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center text-sm font-extrabold shrink-0 border ${
                isDebit
                  ? 'bg-[var(--surface-muted)] border-[var(--border-strong)] text-[var(--ink)]'
                  : 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {getInitials(displayName)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`text-[28px] font-extrabold tracking-display tabular-nums leading-none ${
                    isDebit ? 'text-[var(--ink)]' : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {isDebit ? '-' : '+'}
                  {formatINR(tx.amount)}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    isDebit
                      ? 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink-secondary)]'
                      : 'bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {isDebit ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownLeft className="w-3 h-3" />}
                  {isDebit ? 'Sent' : 'Received'}
                </span>
              </div>
              <div className="text-xs text-[var(--ink-muted)] mt-1 truncate">
                {formatDateShort(tx.date)}
                {tx.time ? ` • ${tx.time}` : ''} • {tx.accountLabel}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction details"
            className="p-2 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink-secondary)] hover:text-[var(--ink)] transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Compact inline source & balance strip */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--ink-muted)]">
          <span className="px-2 py-0.5 rounded-md bg-[var(--surface-muted)] border border-[var(--border)] font-semibold text-[var(--ink-secondary)]">
            {appText}
          </span>
          {tx.utr && <span className="font-mono tabular-nums">Ref {tx.utr}</span>}
          {tx.balance !== undefined && (
            <>
              <span>•</span>
              <span className="tabular-nums">Bal {formatINR(tx.balance)}</span>
            </>
          )}
        </div>
      </div>

      {/* Scrollable body */}
      <div className="px-5 py-4 overflow-y-auto space-y-5 flex-1">
        {/* Friendly Review Banner */}
        {tx.needsReview && tx.reviewReason && (
          <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <span className="leading-relaxed">{tx.reviewReason}</span>
          </div>
        )}

        {/* Grouped Counterparty & Paid For Card */}
        <div className="surface-muted rounded-2xl divide-y divide-[var(--border)] overflow-hidden">
          <div className="px-3.5 py-3 space-y-1">
            <label
              htmlFor="tx-display-name"
              className="block text-[10px] font-bold text-[var(--ink-muted)] uppercase tracking-wider"
            >
              {isDebit ? 'Paid To' : 'Received From'}
            </label>
            <input
              id="tx-display-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Name this person or shop..."
              className="w-full bg-transparent text-[var(--ink)] text-[15px] font-bold placeholder:text-[var(--ink-muted)] focus:outline-none"
            />
            {tx.isRawPhoneName && !tx.userEditedName && (
              <p className="text-[11px] text-[var(--ink-muted)] pt-0.5">
                Bank only provided a numeric ID. Type the real name above anytime.
              </p>
            )}
          </div>

          <div className="px-3.5 py-3 space-y-2">
            <label
              htmlFor="tx-paid-for"
              className="flex items-center gap-1.5 text-[10px] font-bold text-[var(--ink-muted)] uppercase tracking-wider"
            >
              <UserPlus className="w-3 h-3 text-teal-600 dark:text-teal-400" />
              Paid For (Optional, keeps {isDebit ? 'recipient' : 'sender'} intact)
            </label>
            <input
              id="tx-paid-for"
              type="text"
              value={paidFor}
              onChange={(e) => setPaidFor(e.target.value)}
              placeholder="e.g., Family, Friend, Colleague..."
              className="w-full bg-transparent text-[var(--ink)] text-sm font-medium placeholder:text-[var(--ink-muted)] focus:outline-none"
            />
            {knownPaidFor.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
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
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                      }`}
                    >
                      For {p}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Icon-backed Tag Selector Grid */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold text-[var(--ink-muted)] uppercase tracking-wider">
              Tag
            </span>
            <span className="text-[11px] text-[var(--ink-muted)] truncate ml-3">
              {TX_TAG_META[tag].description}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {ALL_TAGS.map(({ key: tKey, Icon }) => {
              const meta = TX_TAG_META[tKey];
              const selected = tag === tKey;
              return (
                <motion.button
                  key={tKey}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setTag(tKey)}
                  className={`relative px-2.5 py-2.5 rounded-2xl border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    selected
                      ? `${meta.badgeClass} ring-1 ring-current`
                      : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-xs font-bold leading-tight">{meta.short}</span>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Pass-through pair linker */}
        {tag === 'passthrough' && (
          <div className="p-3.5 rounded-2xl bg-violet-500/10 border border-violet-500/25 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-violet-700 dark:text-violet-200">
              <Link2 className="w-3.5 h-3.5" />
              <span>Link Matching Cash Entry (Optional)</span>
            </div>
            {pairCandidates.length === 0 ? (
              <p className="text-[11px] text-violet-700/80 dark:text-violet-200/75">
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
                          ? 'bg-violet-500/20 border-violet-500 text-violet-900 dark:text-violet-100'
                          : 'bg-[var(--surface)] border-[var(--border)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      <span className="truncate">
                        {cand.displayName} • {formatDateShort(cand.date)}
                      </span>
                      <span className="font-bold shrink-0 ml-2">{isLinked ? 'Linked' : 'Link'}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Scrollable Category Strip with subtle right-edge fade */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold text-[var(--ink-muted)] uppercase tracking-wider">
              Category
            </span>
            <button
              type="button"
              onClick={() => setShowCustomCat((v) => !v)}
              className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-0.5 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Custom
            </button>
          </div>
          <div className="relative">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 pr-6">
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
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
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
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--surface)] to-transparent"
            />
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
                className="w-full mt-1 px-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)] text-xs"
              />
            )}
          </AnimatePresence>
        </div>

        {/* Clean Note Input */}
        <div className="surface-muted rounded-2xl px-3.5 py-3 space-y-1">
          <label
            htmlFor="tx-note"
            className="flex items-center gap-1.5 text-[10px] font-bold text-[var(--ink-muted)] uppercase tracking-wider"
          >
            <StickyNote className="w-3 h-3" />
            Note (Optional)
          </label>
          <input
            id="tx-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a short reminder..."
            className="w-full bg-transparent text-[var(--ink)] text-sm placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
        </div>

        {/* Apply to all matching */}
        {matchingCount > 0 && (
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)]">
            <div className="text-xs min-w-0">
              <div className="font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Apply to {matchingCount} other matching{' '}
                  {matchingCount === 1 ? 'entry' : 'entries'}
                </span>
              </div>
              <div className="text-emerald-800/75 dark:text-emerald-200/70 mt-0.5 text-[11px]">
                Saves a rule for future imports too.
              </div>
            </div>
            <Switch checked={applyToMatching} onChange={setApplyToMatching} label="Apply to matching" />
          </div>
        )}

        {/* Source PDF Row Preview Card */}
        {(snippetCount > 0 || tx.bankNarration) && (
          <div className="rounded-2xl border border-[var(--border)] overflow-hidden bg-[var(--surface-muted)]/40">
            <button
              type="button"
              onClick={() => setShowRawNarration((v) => !v)}
              className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer transition"
            >
              <span className="flex items-center gap-2 min-w-0">
                <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">
                  {snippetCount > 0
                    ? `Source PDF ${snippetCount > 1 ? 'previews' : 'preview'}`
                    : 'Bank statement line'}
                </span>
                {snippetCount > 0 && (
                  <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[10px] font-bold text-[var(--ink-muted)]">
                    {snippetCount > 1 ? `${snippetCount} files` : firstPage ? `Page ${firstPage}` : 'Row'}
                  </span>
                )}
              </span>
              {showRawNarration ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
            </button>
            <AnimatePresence>
              {showRawNarration && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="p-3 bg-[var(--surface-muted)]/70 border-t border-[var(--border)] space-y-2.5 overflow-hidden"
                >
                  {tx.pdfSnippets && tx.pdfSnippets.length > 0 ? (
                    <>
                      <PdfPreviewCard snippets={tx.pdfSnippets} />
                      {tx.pdfSnippets.some((s) => (s.format === 'bank_table' || s.format === 'generic_row') && s.balanceText) && (
                        <p className="text-[10px] text-[var(--ink-muted)] text-center sm:hidden">
                          Tip: swipe table left or right to view all columns.
                        </p>
                      )}
                    </>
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

      {/* Solid Footer Action Bar */}
      <div className="px-5 py-3.5 border-t border-[var(--border)] bg-[var(--surface)] flex gap-2.5 rounded-b-none sm:rounded-b-3xl">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 py-3 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink-secondary)] hover:text-[var(--ink)] text-sm font-semibold cursor-pointer transition"
        >
          Cancel
        </button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={handleSave}
          className="flex-[2] py-3 rounded-2xl btn-primary text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Check className="w-4 h-4" />
          Save Changes
        </motion.button>
      </div>
    </SheetBackdrop>
  );
};
