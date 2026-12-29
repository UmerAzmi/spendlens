import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search,
  X,
  ArrowDownAZ,
  ArrowUpZA,
  Hash,
  IndianRupee,
  GitMerge,
  CheckSquare,
  Square,
  UserCheck,
  Sparkles,
  Eye,
  Plus,
  StickyNote,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  RotateCcw,
  Trash2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { PersonGroup, ReminderItem, Transaction } from '../types';
import { findSuggestedMerges, resolvePersonDisplayName, type SuggestedMerge } from '../lib/reconciler';
import { formatINR, normalizeNameKey } from '../lib/utils';
import { PersonDetailSheet } from '../components/PersonDetailSheet';
import { MergePeopleSheet } from '../components/MergePeopleSheet';
import { SegmentedControl } from '../components/ui/primitives';

interface PeoplePageProps {
  transactions: Transaction[];
  personGroups: PersonGroup[];
  reminders: ReminderItem[];
  initialPersonName?: string | null;
  onClearInitialPerson?: () => void;
  initialPendingOnly?: boolean;
  onClearInitialPending?: () => void;
  onEditTx: (tx: Transaction) => void;
  onMergePeople: (displayName: string, aliases: string[]) => void;
  onUnmergeAlias: (groupId: string, alias: string) => void;
  onSplitGroup: (groupId: string) => void;
  onToggleSelf: (displayName: string, aliases: string[], currentlySelf: boolean) => void;
  onAddReminder: (personName?: string) => void;
  onEditReminder: (item: ReminderItem) => void;
  onToggleReminderSettled: (id: string) => void;
  onDeleteReminder: (id: string) => void;
}

interface PersonRow {
  key: string;
  displayName: string;
  aliases: string[];
  group?: PersonGroup;
  transactions: Transaction[];
  count: number;
  paidForCount: number;
  sent: number;
  received: number;
  lent: number;
  repaid: number;
  isSelf: boolean;
}

export const PeoplePage: React.FC<PeoplePageProps> = ({
  transactions,
  personGroups,
  reminders,
  initialPersonName,
  onClearInitialPerson,
  initialPendingOnly,
  onClearInitialPending,
  onEditTx,
  onMergePeople,
  onUnmergeAlias,
  onSplitGroup,
  onToggleSelf,
  onAddReminder,
  onEditReminder,
  onToggleReminderSettled,
  onDeleteReminder,
}) => {
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState<'az' | 'za' | 'count' | 'amount'>('az');
  const [selfOnly, setSelfOnly] = useState(false);
  const [lentOnly, setLentOnly] = useState(false);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [showSettled, setShowSettled] = useState(false);
  const [mergeMode, setMergeMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [showMergeSheet, setShowMergeSheet] = useState(false);
  const [activePersonKey, setActivePersonKey] = useState<string | null>(null);
  const [dismissedSuggestions, setDismissedSuggestions] = useState<string[]>([]);
  const [comparePair, setComparePair] = useState<SuggestedMerge | null>(null);

  useEffect(() => {
    if (initialPersonName) {
      setActivePersonKey(initialPersonName.toLowerCase());
      onClearInitialPerson?.();
    }
  }, [initialPersonName, onClearInitialPerson]);

  useEffect(() => {
    if (initialPendingOnly) {
      setPendingOnly(true);
      setSelfOnly(false);
      setLentOnly(false);
      onClearInitialPending?.();
    }
  }, [initialPendingOnly, onClearInitialPending]);

  const openReminders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reminders
      .filter((r) => r.status === 'open')
      .filter((r) => (!q ? true : `${r.personName} ${r.note || ''}`.toLowerCase().includes(q)))
      .sort((a, b) => (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99') || b.createdAt.localeCompare(a.createdAt));
  }, [reminders, search]);

  const settledReminders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reminders
      .filter((r) => r.status === 'settled')
      .filter((r) => (!q ? true : `${r.personName} ${r.note || ''}`.toLowerCase().includes(q)))
      .sort((a, b) => (b.settledAt || b.createdAt).localeCompare(a.settledAt || a.createdAt));
  }, [reminders, search]);

  const totalOpenReminderCount = useMemo(
    () => reminders.filter((r) => r.status === 'open').length,
    [reminders]
  );

  const suggestedMerges = useMemo(
    () => findSuggestedMerges(transactions, personGroups, dismissedSuggestions),
    [transactions, personGroups, dismissedSuggestions]
  );

  const people = useMemo<PersonRow[]>(() => {
    const map = new Map<string, PersonRow>();
    const ensureRow = (rowKey: string, display: string, aliasKey: string): PersonRow => {
      let row = map.get(rowKey);
      if (!row) {
        const group = personGroups.find(
          (g) => g.displayName.toLowerCase() === rowKey || g.aliases.includes(aliasKey)
        );
        row = {
          key: rowKey,
          displayName: group?.displayName || display,
          aliases: [],
          group,
          transactions: [],
          count: 0,
          paidForCount: 0,
          sent: 0,
          received: 0,
          lent: 0,
          repaid: 0,
          isSelf: Boolean(group?.isSelf),
        };
        map.set(rowKey, row);
      }
      if (aliasKey && !row.aliases.includes(aliasKey)) row.aliases.push(aliasKey);
      return row;
    };

    for (const tx of transactions) {
      const k = tx.displayName.toLowerCase();
      const row = ensureRow(k, tx.displayName, tx.canonicalRawName);
      row.transactions.push(tx);
      row.count++;
      if (tx.direction === 'debit') row.sent += tx.amount;
      else row.received += tx.amount;
      if (tx.tag === 'lent') row.lent += tx.amount;
      if (tx.tag === 'repaid') row.repaid += tx.amount;
      if (tx.tag === 'self') row.isSelf = true;

      // Also show transactions under the "Paid For" person so everything is in one place!
      const pfRaw = (tx.paidFor || '').trim();
      if (pfRaw) {
        const pfAlias = normalizeNameKey(pfRaw);
        if (pfAlias) {
          const resolved = resolvePersonDisplayName(pfAlias, pfRaw, personGroups);
          const pfKey = resolved.displayName.toLowerCase();
          if (pfKey !== k) {
            const pfRow = ensureRow(pfKey, resolved.displayName, pfAlias);
            pfRow.transactions.push(tx);
            pfRow.count++;
            pfRow.paidForCount++;
            if (tx.direction === 'debit') pfRow.sent += tx.amount;
            else pfRow.received += tx.amount;
            if (tx.tag === 'lent') pfRow.lent += tx.amount;
            if (tx.tag === 'repaid') pfRow.repaid += tx.amount;
          }
        }
      }
    }

    for (const row of map.values()) {
      if (row.group) {
        row.aliases = Array.from(new Set([...row.group.aliases, ...row.aliases]));
      }
      row.transactions.sort((a, b) => b.date.localeCompare(a.date));
    }
    return [...map.values()];
  }, [transactions, personGroups]);

  const filtered = useMemo(() => {
    if (comparePair) {
      const keySet = new Set([comparePair.shortKey, comparePair.fullKey]);
      const nameSet = new Set([comparePair.shortName.toLowerCase(), comparePair.fullName.toLowerCase()]);
      return people
        .filter((p) => nameSet.has(p.key) || p.aliases.some((a) => keySet.has(a)))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    }

    const q = search.trim().toLowerCase();
    const list = people.filter((p) => {
      if (selfOnly && !p.isSelf) return false;
      if (lentOnly && p.lent === 0 && p.repaid === 0) return false;
      if (q) {
        const hay = `${p.displayName} ${p.aliases.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'az') return a.displayName.localeCompare(b.displayName);
      if (sortMode === 'za') return b.displayName.localeCompare(a.displayName);
      if (sortMode === 'count') return b.count - a.count || a.displayName.localeCompare(b.displayName);
      return (b.sent + b.received) - (a.sent + a.received);
    });
  }, [people, comparePair, search, sortMode, selfOnly, lentOnly]);

  const activePerson = useMemo(
    () => people.find((p) => p.key === activePersonKey) || null,
    [people, activePersonKey]
  );

  const selectedRows = useMemo(
    () => people.filter((p) => selectedKeys.includes(p.key)),
    [people, selectedKeys]
  );

  const toggleSelect = (k: string) => {
    setSelectedKeys((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  };

  return (
    <div className="px-4 lg:px-8 pb-6 space-y-3.5 max-w-6xl mx-auto">
      {/* Search + Merge Mode toggle */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[var(--ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Find person or shop..."
            className="w-full pl-10 pr-9 py-2.5 rounded-2xl surface-card text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          onClick={() => onAddReminder()}
          className="shrink-0 px-3 py-2.5 rounded-2xl btn-primary text-xs font-bold flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add</span>
        </motion.button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.94 }}
          onClick={() => {
            setMergeMode((m) => !m);
            setSelectedKeys([]);
          }}
          className={`shrink-0 px-3.5 py-2.5 rounded-2xl border text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
            mergeMode
              ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-slate-950'
              : 'surface-card text-[var(--ink-secondary)]'
          }`}
        >
          <GitMerge className="w-4 h-4" />
          {mergeMode ? 'Done' : 'Merge'}
        </motion.button>
      </div>

      {/* Sliding Segmented Sort Control */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        <SegmentedControl
          layoutId="people-sort-pill"
          value={sortMode}
          onChange={setSortMode}
          options={[
            { key: 'az', label: 'A–Z', Icon: ArrowDownAZ },
            { key: 'za', label: 'Z–A', Icon: ArrowUpZA },
            { key: 'count', label: 'Count', Icon: Hash },
            { key: 'amount', label: 'Total', Icon: IndianRupee },
          ]}
        />
        <button
          type="button"
          onClick={() => setPendingOnly((v) => !v)}
          className={`shrink-0 px-3 py-2 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition ${
            pendingOnly
              ? 'accent-chip'
              : 'surface-card text-[var(--ink-secondary)]'
          }`}
        >
          <StickyNote className="w-3.5 h-3.5" />
          <span>Pending</span>
          {totalOpenReminderCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 text-[10px] font-bold leading-none tabular-nums">
              {totalOpenReminderCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setPendingOnly(false);
            setSelfOnly((v) => !v);
          }}
          className={`shrink-0 px-3 py-2 rounded-2xl border text-xs font-semibold flex items-center gap-1 cursor-pointer transition ${
            selfOnly && !pendingOnly
              ? 'accent-chip'
              : 'surface-card text-[var(--ink-secondary)]'
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          Self
        </button>
        <button
          type="button"
          onClick={() => {
            setPendingOnly(false);
            setLentOnly((v) => !v);
          }}
          className={`shrink-0 px-3 py-2 rounded-2xl border text-xs font-semibold cursor-pointer transition ${
            lentOnly && !pendingOnly
              ? 'bg-amber-500/15 border-amber-500 text-amber-800 dark:text-amber-200'
              : 'surface-card text-[var(--ink-secondary)]'
          }`}
        >
          Lent
        </button>
      </div>

      {/* Standalone To Settle Reminders (never added to any totals) */}
      {!mergeMode && !comparePair && (openReminders.length > 0 || pendingOnly || settledReminders.length > 0) && (
        <div className="surface-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <StickyNote className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-xs font-extrabold text-[var(--ink)]">
                To Settle ({openReminders.length})
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[9.5px] font-semibold text-[var(--ink-muted)] shrink-0">
                Not in totals
              </span>
            </div>
            <button
              type="button"
              onClick={() => onAddReminder()}
              className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-0.5 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>

          {openReminders.length === 0 ? (
            <div className="surface-muted rounded-xl py-5 px-3 text-center text-xs text-[var(--ink-muted)]">
              No pending notes yet. Tap <b className="text-[var(--ink)]">Add</b> to jot down who to receive from or pay.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {openReminders.map((r) => (
                <div
                  key={r.id}
                  className="surface-muted rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5"
                >
                  <button
                    type="button"
                    onClick={() => onEditReminder(r)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                          r.direction === 'receive'
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/12 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {r.direction === 'receive' ? (
                          <ArrowDownLeft className="w-3 h-3" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3" />
                        )}
                        {r.direction === 'receive' ? 'Take' : 'Give'}
                      </span>
                      <span className="text-[13px] font-bold text-[var(--ink)] truncate">
                        {r.personName}
                      </span>
                    </div>
                    {(r.note || r.dueDate) && (
                      <div className="text-[10.5px] text-[var(--ink-muted)] truncate mt-1">
                        {[r.note, r.dueDate ? `By ${r.dueDate}` : ''].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[13px] font-extrabold tabular-nums ${
                        r.direction === 'receive'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {formatINR(r.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleReminderSettled(r.id)}
                      aria-label="Mark settled"
                      className="p-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-emerald-600 dark:text-emerald-400 hover:border-emerald-500/50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {settledReminders.length > 0 && (
            <div className="pt-1 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setShowSettled((v) => !v)}
                className="w-full flex items-center justify-between text-[11px] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] py-1 cursor-pointer"
              >
                <span>Settled ({settledReminders.length})</span>
                {showSettled ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              {showSettled && (
                <div className="space-y-1.5 pt-1.5">
                  {settledReminders.map((r) => (
                    <div
                      key={r.id}
                      className="px-3 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-between gap-2 opacity-80"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[var(--ink-secondary)] line-through truncate">
                          {r.direction === 'receive' ? 'Take' : 'Give'} {formatINR(r.amount)} · {r.personName}
                        </div>
                        {r.note && (
                          <div className="text-[10.5px] text-[var(--ink-muted)] truncate">{r.note}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleReminderSettled(r.id)}
                          aria-label="Reopen note"
                          className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteReminder(r.id)}
                          aria-label="Delete note"
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Merge Action Banner */}
      <AnimatePresence>
        {mergeMode && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="p-3 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex items-center justify-between gap-3">
              <div className="text-xs text-emerald-900 dark:text-emerald-100 leading-snug">
                Tap 2 or more name variations of the same person to combine them.
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                disabled={selectedKeys.length < 2}
                onClick={() => setShowMergeSheet(true)}
                className="shrink-0 px-3.5 py-2 rounded-xl btn-primary disabled:opacity-40 text-xs font-bold cursor-pointer"
              >
                Merge ({selectedKeys.length})
              </motion.button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Smart Suggested Merges Banner (tap to compare both names before merging!) */}
      {!pendingOnly && !mergeMode && !comparePair && suggestedMerges.length > 0 && (
        <div className="surface-card rounded-2xl p-3.5 space-y-2.5 border-emerald-500/25">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Possible same person ({suggestedMerges.length})</span>
            </div>
            <span className="text-[10.5px] text-[var(--ink-muted)]">Tap name to compare</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
            {suggestedMerges.slice(0, 3).map((sug) => (
              <div key={sug.id} className="surface-muted rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setComparePair(sug)}
                  className="min-w-0 flex-1 text-left text-xs cursor-pointer group"
                >
                  <div className="font-semibold text-[var(--ink)] truncate group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition">
                    {sug.shortName} <span className="text-[var(--ink-muted)]">→</span> {sug.fullName}
                  </div>
                  <div className="text-[10.5px] text-[var(--ink-muted)] flex items-center gap-1 mt-0.5">
                    <Eye className="w-3 h-3 shrink-0" />
                    <span>{sug.shortCount} + {sug.fullCount} tx • tap to filter both</span>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDismissedSuggestions((prev) => [...prev, sug.id])}
                    className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                    aria-label="Ignore suggestion"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onMergePeople(sug.suggestedDisplayName, [sug.shortKey, sug.fullKey]);
                      setComparePair(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-[11px] font-bold cursor-pointer"
                  >
                    Merge
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Compare Pair Banner */}
      {!pendingOnly && comparePair && (
        <div className="p-3 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1 text-xs">
            <div className="font-bold text-emerald-900 dark:text-emerald-100 truncate">
              Comparing: {comparePair.shortName} &amp; {comparePair.fullName}
            </div>
            <div className="text-[11px] text-emerald-800/80 dark:text-emerald-200/75 mt-0.5">
              Tap either card below to inspect transactions before merging.
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setComparePair(null)}
              className="px-2.5 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--ink-secondary)] text-[11px] font-bold cursor-pointer"
            >
              Show all
            </button>
            <button
              type="button"
              onClick={() => {
                onMergePeople(comparePair.suggestedDisplayName, [comparePair.shortKey, comparePair.fullKey]);
                setComparePair(null);
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-[11px] font-bold cursor-pointer"
            >
              Merge both
            </button>
          </div>
        </div>
      )}

      {!pendingOnly && (
        <>
      <div className="text-[11px] font-medium text-[var(--ink-muted)] px-1">
        {filtered.length} {filtered.length === 1 ? 'person / shop' : 'people & shops'}
        {sortMode === 'az' ? ' • Alphabetical order puts similar names next to each other' : ''}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {filtered.length === 0 ? (
          <div className="md:col-span-2 surface-card rounded-2xl py-12 text-center text-sm text-[var(--ink-muted)]">
            No matching people or shops yet.
          </div>
        ) : (
          filtered.map((p) => {
            const selected = selectedKeys.includes(p.key);
            const lentNet = p.lent - p.repaid;
            return (
              <motion.button
                key={p.key}
                type="button"
                whileTap={{ scale: 0.985 }}
                onClick={() => {
                  if (mergeMode) toggleSelect(p.key);
                  else setActivePersonKey(p.key);
                }}
                className={`w-full text-left surface-card surface-card-interactive rounded-2xl px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer ${
                  selected ? 'border-emerald-500 ring-1 ring-emerald-500/40 bg-[var(--accent-soft)]' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {mergeMode && (
                    <span className={selected ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--ink-muted)]'}>
                      {selected ? <CheckSquare className="w-5 h-5" /> : <Square className="w-5 h-5" />}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-[14px] text-[var(--ink)] leading-snug truncate">
                      {p.displayName}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                      <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink-secondary)] text-[10px] font-bold">
                        {p.count} tx
                      </span>
                      {p.paidForCount > 0 && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-teal-500/12 text-teal-700 dark:text-teal-300 border border-teal-500/25 text-[10px] font-bold">
                          {p.paidForCount} paid for
                        </span>
                      )}
                      {p.isSelf && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-slate-500/12 text-slate-700 dark:text-slate-200 border border-slate-500/25 text-[10px] font-bold">
                          Self
                        </span>
                      )}
                      {p.group && p.group.aliases.length > 1 && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                          {p.group.aliases.length} merged
                        </span>
                      )}
                      {lentNet !== 0 && (
                        <span className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                          {lentNet > 0 ? `Owes ${formatINR(lentNet)}` : `Extra ${formatINR(Math.abs(lentNet))}`}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0 tabular-nums">
                  {p.sent > 0 && (
                    <div className="text-[13.5px] font-extrabold text-rose-600 dark:text-rose-400">
                      -{formatINR(p.sent)}
                    </div>
                  )}
                  {p.received > 0 && (
                    <div className="text-[12px] font-bold text-emerald-600 dark:text-emerald-400">
                      +{formatINR(p.received)}
                    </div>
                  )}
                </div>
              </motion.button>
            );
          })
        )}
      </div>
        </>
      )}

      <AnimatePresence>
        {activePerson && (
          <PersonDetailSheet
            displayName={activePerson.displayName}
            transactions={activePerson.transactions}
            paidForCount={activePerson.paidForCount}
            personGroup={activePerson.group}
            reminders={reminders}
            onClose={() => setActivePersonKey(null)}
            onEditTx={(tx) => onEditTx(tx)}
            onUnmergeAlias={onUnmergeAlias}
            onSplitGroup={(gid) => {
              onSplitGroup(gid);
              setActivePersonKey(null);
            }}
            onToggleSelf={onToggleSelf}
            onAddReminder={(name) => onAddReminder(name)}
            onEditReminder={onEditReminder}
            onToggleReminderSettled={onToggleReminderSettled}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showMergeSheet && selectedRows.length >= 2 && (
          <MergePeopleSheet
            selectedNames={selectedRows.map((r) => ({
              displayName: r.displayName,
              aliases: r.aliases,
              count: r.count,
            }))}
            onClose={() => setShowMergeSheet(false)}
            onConfirm={(finalName) => {
              const allAliases = Array.from(new Set(selectedRows.flatMap((r) => r.aliases)));
              onMergePeople(finalName, allAliases);
              setShowMergeSheet(false);
              setMergeMode(false);
              setSelectedKeys([]);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
