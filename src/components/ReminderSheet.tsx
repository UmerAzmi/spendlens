import React, { useMemo, useState } from 'react';
import { X, ArrowDownLeft, ArrowUpRight, Trash2, Check, StickyNote } from 'lucide-react';
import type { ReminderDirection, ReminderItem } from '../types';
import { SheetBackdrop } from './ui/primitives';

interface ReminderSheetProps {
  existing?: ReminderItem | null;
  initialPersonName?: string;
  suggestedNames: string[];
  onClose: () => void;
  onSave: (data: {
    id?: string;
    personName: string;
    direction: ReminderDirection;
    amount: number;
    note?: string;
    dueDate?: string;
  }) => void;
  onDelete?: (id: string) => void;
}

export const ReminderSheet: React.FC<ReminderSheetProps> = ({
  existing,
  initialPersonName = '',
  suggestedNames,
  onClose,
  onSave,
  onDelete,
}) => {
  const [direction, setDirection] = useState<ReminderDirection>(existing?.direction || 'receive');
  const [personName, setPersonName] = useState(existing?.personName || initialPersonName);
  const [amountStr, setAmountStr] = useState(existing ? String(existing.amount) : '');
  const [note, setNote] = useState(existing?.note || '');
  const [dueDate, setDueDate] = useState(existing?.dueDate || '');
  const [error, setError] = useState('');

  const filteredSuggestions = useMemo(() => {
    const q = personName.trim().toLowerCase();
    const unique = Array.from(new Set(suggestedNames.map((n) => n.trim()).filter(Boolean)));
    if (!q) return unique.slice(0, 6);
    return unique
      .filter((n) => n.toLowerCase().includes(q) && n.toLowerCase() !== q)
      .slice(0, 6);
  }, [personName, suggestedNames]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = personName.trim();
    const parsedAmount = Number(amountStr.replace(/,/g, '').trim());
    if (!cleanName) {
      setError('Enter a person name.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter a valid amount greater than 0.');
      return;
    }
    setError('');
    onSave({
      id: existing?.id,
      personName: cleanName,
      direction,
      amount: Math.round(parsedAmount * 100) / 100,
      note: note.trim() || undefined,
      dueDate: dueDate.trim() || undefined,
    });
  };

  return (
    <SheetBackdrop onClose={onClose} maxWidth="max-w-md" align="center">
      <div className="px-5 pt-4 sm:pt-5 pb-3.5 border-b border-[var(--border)] flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <StickyNote className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[var(--ink)] leading-tight">
              {existing ? 'Edit Note' : 'Add Reminder'}
            </h2>
            <p className="text-[11px] text-[var(--ink-muted)] mt-0.5">
              Personal note only, not added to any totals.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="p-2 rounded-full bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
        <div className="px-5 py-4 overflow-y-auto space-y-4 flex-1">
          {/* Direction toggle */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection('receive')}
              className={`px-3 py-2.5 rounded-2xl border text-left transition cursor-pointer ${
                direction === 'receive'
                  ? 'bg-emerald-500/12 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                  : 'surface-muted text-[var(--ink-secondary)]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-extrabold">
                <ArrowDownLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>To Receive</span>
              </div>
              <div className="text-[10.5px] opacity-75 mt-0.5">Take from person</div>
            </button>
            <button
              type="button"
              onClick={() => setDirection('pay')}
              className={`px-3 py-2.5 rounded-2xl border text-left transition cursor-pointer ${
                direction === 'pay'
                  ? 'bg-amber-500/12 border-amber-500 text-amber-800 dark:text-amber-200'
                  : 'surface-muted text-[var(--ink-secondary)]'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-extrabold">
                <ArrowUpRight className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>To Pay</span>
              </div>
              <div className="text-[10.5px] opacity-75 mt-0.5">Give to person</div>
            </button>
          </div>

          {/* Person name */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Person Name
            </label>
            <input
              type="text"
              value={personName}
              onChange={(e) => {
                setPersonName(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g., Friend, Brother, Shop..."
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
            />
            {filteredSuggestions.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                {filteredSuggestions.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setPersonName(name)}
                    className="shrink-0 px-2.5 py-1 rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[11px] font-semibold text-[var(--ink-secondary)] hover:border-emerald-500/40 cursor-pointer"
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Amount */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Amount (INR)
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-[var(--ink-muted)]">
                ₹
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => {
                  const cleaned = e.target.value.replace(/[^0-9.,]/g, '');
                  setAmountStr(cleaned);
                  if (error) setError('');
                }}
                placeholder="2000"
                className="w-full pl-8 pr-3.5 py-2.5 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm font-bold text-[var(--ink)] tabular-nums placeholder:text-[var(--ink-muted)] placeholder:font-normal"
              />
            </div>
          </div>

          {/* Note */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Note (Optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Split dinner, cash given..."
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
            />
          </div>

          {/* Due date */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Remind By Date (Optional)
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] text-sm text-[var(--ink)]"
            />
          </div>

          {error && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border)] flex items-center gap-2">
          {existing && onDelete ? (
            <button
              type="button"
              onClick={() => onDelete(existing.id)}
              aria-label="Delete reminder"
              className="p-2.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer shrink-0"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-2xl surface-muted text-sm font-bold text-[var(--ink-secondary)] cursor-pointer"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            className="flex-1 py-2.5 px-4 rounded-2xl btn-primary text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>{existing ? 'Save Note' : 'Add Note'}</span>
          </button>
        </div>
      </form>
    </SheetBackdrop>
  );
};
