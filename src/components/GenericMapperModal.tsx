import React, { useState } from 'react';
import { motion } from 'motion/react';
import { X, Table2 } from 'lucide-react';
import type { GenericColumnMapping, PendingGenericImport } from '../types';
import { SheetBackdrop } from './ui/primitives';

interface GenericMapperModalProps {
  pending: PendingGenericImport;
  onConfirm: (mapping: GenericColumnMapping) => void;
  onCancel: () => void;
}

export const GenericMapperModal: React.FC<GenericMapperModalProps> = ({
  pending,
  onConfirm,
  onCancel,
}) => {
  const [mapping, setMapping] = useState<GenericColumnMapping>(pending.suggestedMapping);
  const sampleHeader = pending.rows[mapping.headerRowIndex] || [];
  const colOptions = sampleHeader.map((label, idx) => ({
    idx,
    label: label ? `Col ${idx + 1}: ${label.slice(0, 20)}` : `Col ${idx + 1}`,
  }));

  return (
    <SheetBackdrop onClose={onCancel}>
      <div className="px-5 pt-2 pb-3 border-b border-[var(--border)] flex items-start justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
            <Table2 className="w-4.5 h-4.5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[var(--ink)]">Map Statement Columns</h2>
            <p className="text-xs text-[var(--ink-muted)] truncate max-w-[230px]">{pending.fileName}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="p-2 rounded-full bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[var(--ink-muted)] font-semibold mb-1">Bank Account Name</label>
            <input
              type="text"
              value={mapping.accountLabel}
              onChange={(e) =>
                setMapping({
                  ...mapping,
                  accountLabel: e.target.value,
                  accountKey: e.target.value.toUpperCase().replace(/\s+/g, '_'),
                })
              }
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)]"
            />
          </div>
          <div>
            <label className="block text-[var(--ink-muted)] font-semibold mb-1">Header Row #</label>
            <input
              type="number"
              min={1}
              max={Math.max(1, pending.rows.length)}
              value={mapping.headerRowIndex + 1}
              onChange={(e) => setMapping({ ...mapping, headerRowIndex: Math.max(0, Number(e.target.value) - 1) })}
              className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {[
            { key: 'dateCol', label: 'Date Column', allowNone: false },
            { key: 'detailsCol', label: 'Details / Narration', allowNone: false },
            { key: 'debitCol', label: 'Debit / Withdrawal', allowNone: true },
            { key: 'creditCol', label: 'Credit / Deposit', allowNone: true },
            { key: 'amountCol', label: 'Single Amount (if no Dr/Cr)', allowNone: true },
            { key: 'balanceCol', label: 'Balance (optional)', allowNone: true },
            { key: 'refCol', label: 'Ref / UTR (optional)', allowNone: true },
          ].map(({ key, label, allowNone }) => (
            <div key={key}>
              <label className="block text-[var(--ink-muted)] font-semibold mb-1">{label}</label>
              <select
                value={(mapping as unknown as Record<string, number>)[key]}
                onChange={(e) => setMapping({ ...mapping, [key]: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)]"
              >
                {allowNone && <option value={-1}>None</option>}
                {colOptions.map((c) => (
                  <option key={c.idx} value={c.idx}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <label
          className={`flex items-start gap-3 p-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] cursor-pointer transition ${
            mapping.debitCol < 0 && mapping.creditCol < 0 && mapping.amountCol >= 0
              ? 'opacity-100'
              : 'opacity-65'
          }`}
        >
          <input
            type="checkbox"
            checked={Boolean(mapping.isCreditCardSign)}
            onChange={(e) => setMapping({ ...mapping, isCreditCardSign: e.target.checked })}
            className="mt-0.5 w-4 h-4 accent-emerald-500 rounded cursor-pointer"
          />
          <span className="leading-snug">
            <span className="block font-bold text-[var(--ink)]">Credit card sign format</span>
            <span className="block text-[11px] text-[var(--ink-muted)] mt-0.5">
              Positive amount = spend (debit), minus or CR = refund or bill payment (credit). Applies when using Single Amount column.
            </span>
          </span>
        </label>

        <div>
          <div className="text-[var(--ink-muted)] mb-1.5 font-bold">Preview (first 4 rows)</div>
          <div className="overflow-x-auto border border-[var(--border)] rounded-xl bg-[var(--surface-muted)]">
            <table className="w-full text-[11px]">
              <tbody>
                {pending.rows.slice(mapping.headerRowIndex + 1, mapping.headerRowIndex + 5).map((row, rIdx) => (
                  <tr key={rIdx} className="border-b border-[var(--border)] last:border-0">
                    {row.slice(0, 8).map((cell, cIdx) => (
                      <td key={cIdx} className="px-2.5 py-2 text-[var(--ink-secondary)] whitespace-nowrap max-w-[140px] truncate">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="p-4 border-t border-[var(--border)] flex gap-2.5">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 py-3 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--ink-secondary)] text-sm font-semibold cursor-pointer"
        >
          Cancel
        </button>
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => onConfirm(mapping)}
          className="flex-[2] py-3 rounded-2xl bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-sm font-bold cursor-pointer"
        >
          Import Transactions
        </motion.button>
      </div>
    </SheetBackdrop>
  );
};
