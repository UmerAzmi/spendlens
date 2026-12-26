import React, { useState } from 'react';
import { motion } from 'motion/react';
import { X, Users } from 'lucide-react';
import { SheetBackdrop } from './ui/primitives';

interface MergePeopleSheetProps {
  selectedNames: { displayName: string; aliases: string[]; count: number }[];
  onClose: () => void;
  onConfirm: (finalDisplayName: string) => void;
}

export const MergePeopleSheet: React.FC<MergePeopleSheetProps> = ({
  selectedNames,
  onClose,
  onConfirm,
}) => {
  const [finalName, setFinalName] = useState(selectedNames[0]?.displayName || '');

  return (
    <SheetBackdrop onClose={onClose} maxWidth="max-w-lg">
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-extrabold text-[var(--ink)]">
              Merge {selectedNames.length} Names
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[var(--ink-secondary)] leading-relaxed">
          All past and future transactions under these names will combine under one person. You can remove/unmerge any name anytime from their profile.
        </p>

        <div className="space-y-1.5 max-h-44 overflow-y-auto">
          {selectedNames.map((item) => (
            <button
              key={item.displayName}
              type="button"
              onClick={() => setFinalName(item.displayName)}
              className={`w-full px-3 py-2.5 rounded-xl border text-left text-xs flex items-center justify-between cursor-pointer ${
                finalName === item.displayName
                  ? 'bg-[var(--accent-soft)] border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                  : 'bg-[var(--surface-muted)] border-[var(--border)] text-[var(--ink-secondary)]'
              }`}
            >
              <span className="truncate font-semibold">{item.displayName}</span>
              <span className="text-[11px] opacity-75 shrink-0 ml-2">{item.count} tx</span>
            </button>
          ))}
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)] mb-1.5">
            Combined Display Name
          </label>
          <input
            type="text"
            value={finalName}
            onChange={(e) => setFinalName(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)] text-sm font-medium"
          />
        </div>

        <div className="flex gap-2.5 pt-1">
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
            disabled={!finalName.trim()}
            onClick={() => onConfirm(finalName.trim())}
            className="flex-[2] py-3 rounded-2xl bg-slate-900 dark:bg-emerald-500 disabled:opacity-40 text-white dark:text-slate-950 text-sm font-bold cursor-pointer"
          >
            Merge Names
          </motion.button>
        </div>
      </div>
    </SheetBackdrop>
  );
};
