import React, { useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { motion } from 'motion/react';
import {
  FileUp,
  Lock,
  ShieldCheck,
  Download,
  Upload,
  Share2,
  FileSpreadsheet,
  FileCode2,
  FileText,
  Trash2,
  CheckCircle2,
  UserCheck,
  Plus,
  X,
  Loader2,
  CalendarRange,
  Sparkles,
  Landmark,
  FolderCheck,
  AlertTriangle,
  CreditCard,
  RotateCcw,
} from 'lucide-react';
import type { DateRangeFilter, ImportedFileSummary, RawTransaction, SessionState, SourceType } from '../types';
import {
  exportExcelWorkbook,
  exportHtmlSnapshot,
  exportSessionJson,
  exportTransactionsCsv,
} from '../lib/exporter';
import type { ExportMode } from '../lib/nativeBridge';
import { CustomSelect, type SelectOption } from '../components/ui/CustomSelect';
import { SheetBackdrop } from '../components/ui/primitives';
import { formatDateShort, formatINR } from '../lib/utils';

interface ImportPageProps {
  session: SessionState;
  focusRange: DateRangeFilter;
  onFocusRangeChange: (r: DateRangeFilter) => void;
  lastStats: {
    total: number;
    matchedByUtr: number;
    matchedByDateAmount: number;
    unmatchedBank: number;
    needsReview: number;
    autoSelfTagged: number;
    skippedDuplicates: number;
    preservedEdits: number;
  } | null;
  busyMessage: string | null;
  onImportFiles: (files: File[], optionalPassword: string, forcedSource?: SourceType) => void;
  onImportSessionJson: (file: File) => void;
  onUpdateMyNames: (names: string[]) => void;
  onRestoreFailedRow: (fileId: string, row: RawTransaction) => void;
  onClearAll: () => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const SOURCE_OPTIONS: SelectOption<'' | SourceType>[] = [
  { value: '', label: 'Auto-Detect (Recommended)', description: 'Detects banks, credit cards, and UPI app statements automatically', Icon: Sparkles },
  { value: 'credit_card', label: 'Credit Card Statement (PDF)', description: 'Monthly bills (SuperCard, Utkarsh, HDFC, ICICI, Axis, etc.)', Icon: CreditCard },
  { value: 'bank', label: 'Any Bank Statement (PDF / CSV / Excel)', description: 'SBI, HDFC, ICICI, Axis, Kotak, PNB, BoB, Canara and more', Icon: Landmark },
  { value: 'sbi', label: 'SBI Format (PDF)', description: 'Explicit override for SBI YONO PDF layout', Icon: Landmark },
  { value: 'gpay', label: 'Google Pay (PDF)', description: 'Transaction statement exported from GPay', Icon: Landmark },
  { value: 'supermoney', label: 'super.money (PDF)', description: 'Multi-account UPI receipt history from super.money', Icon: Landmark },
  { value: 'generic', label: 'Other Bank / Card / UPI (Column Mapper)', description: 'Pick columns manually for any bank, card, or UPI app export', Icon: Landmark },
];

export const ImportPage: React.FC<ImportPageProps> = ({
  session,
  focusRange,
  onFocusRangeChange,
  lastStats,
  busyMessage,
  onImportFiles,
  onImportSessionJson,
  onUpdateMyNames,
  onRestoreFailedRow,
  onClearAll,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sessionInputRef = useRef<HTMLInputElement>(null);
  const [optionalPassword, setOptionalPassword] = useState('');
  const [forcedSource, setForcedSource] = useState<'' | SourceType>('');
  const [myNameInput, setMyNameInput] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [activeFailedFileId, setActiveFailedFileId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const isNative = Capacitor.isNativePlatform();

  const handleDropFiles = (e: React.DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (busyMessage) return;
    const dropped = Array.from(e.dataTransfer.files || []).filter((f) =>
      /\.(pdf|csv|xlsx|xls)$/i.test(f.name)
    );
    if (dropped.length === 0) {
      onToast('Drop PDF, CSV, or Excel statement files.', 'error');
      return;
    }
    onImportFiles(dropped, optionalPassword, forcedSource || undefined);
  };

  const activeFailedFile = activeFailedFileId
    ? session.importedFiles.find((f) => f.id === activeFailedFileId) || null
    : null;

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    onImportFiles(files, optionalPassword, forcedSource || undefined);
    e.target.value = '';
  };

  const handleSessionSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onImportSessionJson(file);
    e.target.value = '';
  };

  const runExport = async (
    fn: (mode: ExportMode) => Promise<{ saved: boolean; message: string; path?: string }>,
    mode: ExportMode
  ) => {
    try {
      const res = await fn(mode);
      if (res.saved && mode === 'save') {
        setSavedNotice(res.message);
      }
      onToast(res.message, res.saved ? 'success' : 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Export failed', 'error');
    }
  };

  const addMyName = () => {
    const v = myNameInput.trim();
    if (!v) return;
    if (!session.myNames.includes(v)) {
      onUpdateMyNames([...session.myNames, v]);
    }
    setMyNameInput('');
  };

  const sourceBadge = (s: ImportedFileSummary['source']) => {
    const map: Record<SourceType, { label: string; cls: string }> = {
      sbi: { label: 'SBI', cls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25' },
      gpay: { label: 'GPay', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25' },
      supermoney: { label: 'super.money', cls: 'bg-lime-500/12 text-lime-800 dark:text-lime-300 border-lime-500/30' },
      credit_card: { label: 'Credit Card', cls: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/25' },
      bank: { label: 'Bank', cls: 'bg-slate-500/12 text-[var(--ink-secondary)] border-[var(--border)]' },
      generic: { label: 'Other', cls: 'bg-slate-500/12 text-[var(--ink-secondary)] border-[var(--border)]' },
    };
    return map[s] || map.generic;
  };

  return (
    <div className="px-4 lg:px-8 pb-6 space-y-4 max-w-6xl mx-auto">
      {/* Privacy banner */}
      <div className="px-3.5 py-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-2.5 text-xs text-emerald-800 dark:text-emerald-200">
        <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
        <span>
          <b>100% Local and Isolated.</b> Files stay inside your browser or Android app. Stack new months anytime and duplicates are skipped safely.
        </span>
      </div>

      {/* Desktop 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <div className="lg:col-span-7 space-y-4">

      {/* Upload & Time Focus Card */}
      <div className="surface-card rounded-2xl p-4 space-y-4">
        <div>
          <h2 className="text-base font-extrabold text-[var(--ink)]">Import Statements</h2>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
            Pick one or multiple PDF, CSV, or Excel statements together, even if they cover different date lengths.
          </p>
        </div>

        {/* Focus Time Period Picker */}
        <div className="space-y-2">
          <div className="text-[11px] font-bold text-[var(--ink-muted)] flex items-center gap-1.5">
            <CalendarRange className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Focus Time Period (switch anytime, keeps full history safe)
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: 'all', label: 'All Dates' },
              { key: '3m', label: '3 Months' },
              { key: '6m', label: '6 Months' },
              { key: 'current', label: 'This Month' },
              { key: 'custom', label: 'Custom' },
            ].map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() =>
                  onFocusRangeChange({
                    ...focusRange,
                    preset: p.key as DateRangeFilter['preset'],
                  })
                }
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer transition ${
                  focusRange.preset === p.key
                    ? 'bg-slate-900 border-slate-900 text-white dark:bg-emerald-500 dark:border-emerald-500 dark:text-slate-950'
                    : 'surface-muted text-[var(--ink-secondary)]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {focusRange.preset === 'custom' && (
            <div className="flex items-center gap-2 text-xs pt-1">
              <input
                type="date"
                value={focusRange.from || ''}
                onChange={(e) => onFocusRangeChange({ ...focusRange, from: e.target.value })}
                className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)]"
              />
              <span className="text-[var(--ink-muted)]">to</span>
              <input
                type="date"
                value={focusRange.to || ''}
                onChange={(e) => onFocusRangeChange({ ...focusRange, to: e.target.value })}
                className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-[var(--ink)]"
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-bold text-[var(--ink-muted)] mb-1">
              Statement Type
            </label>
            <CustomSelect
              value={forcedSource}
              options={SOURCE_OPTIONS}
              onChange={setForcedSource}
              title="Statement Type"
              fullWidth
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-[var(--ink-muted)] mb-1 flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Optional PDF Password
            </label>
            <input
              type="password"
              value={optionalPassword}
              onChange={(e) => setOptionalPassword(e.target.value)}
              placeholder="Leave blank to prompt per file"
              className="w-full px-3 py-2.5 rounded-2xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs text-[var(--ink)] placeholder:text-[13px]"
            />
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.csv,.xlsx,.xls,application/pdf"
          multiple
          onChange={handleFilesSelected}
          className="hidden"
        />

        <motion.button
          type="button"
          whileTap={{ scale: 0.985 }}
          disabled={Boolean(busyMessage)}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            if (!busyMessage) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDropFiles}
          className={`relative overflow-hidden w-full py-7 rounded-2xl border-2 border-dashed transition flex flex-col items-center justify-center gap-2 text-emerald-800 dark:text-emerald-200 disabled:opacity-70 cursor-pointer ${
            isDragging
              ? 'border-emerald-500 bg-emerald-500/18 scale-[1.01]'
              : 'border-emerald-500/40 bg-[var(--accent-soft)] hover:border-emerald-500/75'
          }`}
        >
          {busyMessage ? (
            <>
              <Loader2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 animate-spin" />
              <span className="text-sm font-bold">{busyMessage}</span>
              <div className="w-40 h-1 rounded-full bg-emerald-500/20 overflow-hidden mt-1">
                <div className="w-1/2 h-full bg-emerald-500 rounded-full animate-shimmer" />
              </div>
            </>
          ) : (
            <>
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                <FileUp className="w-5 h-5" />
              </div>
              <span className="text-sm font-extrabold">
                {isDragging ? 'Drop files to read locally' : 'Select or Drop PDF / CSV / Excel'}
              </span>
              <span className="text-[11px] opacity-80">
                Safe stacking • Zero duplicate repeats • Password per file
              </span>
            </>
          )}
        </motion.button>

        {/* Stacking & Match Summary */}
        {lastStats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
            {[
              { label: 'Total Unified', val: lastStats.total, cls: 'text-[var(--ink)]' },
              { label: 'Duplicates Skipped', val: lastStats.skippedDuplicates, cls: 'text-emerald-600 dark:text-emerald-400' },
              { label: 'Edits Kept Safe', val: lastStats.preservedEdits, cls: 'text-[var(--ink-secondary)]' },
              { label: 'Needs Check', val: lastStats.needsReview, cls: 'text-amber-600 dark:text-amber-400' },
            ].map((s) => (
              <div key={s.label} className="surface-muted rounded-xl p-2.5">
                <div className="text-[10px] font-semibold text-[var(--ink-muted)]">{s.label}</div>
                <div className={`text-sm font-extrabold tabular-nums mt-0.5 ${s.cls}`}>{s.val}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Save Confirmation Banner */}
      {savedNotice && (
        <div className="px-3.5 py-3 rounded-2xl bg-emerald-500/12 border border-emerald-500/30 flex items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-200">
          <div className="flex items-center gap-2 min-w-0">
            <FolderCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="font-semibold break-all">{savedNotice}</span>
          </div>
          <button type="button" onClick={() => setSavedNotice(null)} className="shrink-0 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* My Names (stays in left column under Import on desktop) */}
      <div className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--ink)]">
          <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          My Own Account Names
        </div>
        <p className="text-xs text-[var(--ink-muted)] leading-relaxed">
          Add how your name appears on bank statements so transfers between your own accounts auto-tag as <b>Self</b>.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={myNameInput}
            onChange={(e) => setMyNameInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addMyName();
            }}
            placeholder="Your name as shown in UPI..."
            className="flex-1 px-3 py-2 rounded-xl bg-[var(--surface-muted)] border border-[var(--border-strong)] text-xs text-[var(--ink)]"
          />
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={addMyName}
            className="px-3.5 py-2 rounded-xl btn-primary text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </motion.button>
        </div>
        {session.myNames.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {session.myNames.map((n) => (
              <span
                key={n}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full accent-chip text-xs font-medium"
              >
                {n}
                <button
                  type="button"
                  onClick={() => onUpdateMyNames(session.myNames.filter((x) => x !== n))}
                  className="cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      </div>
      {/* Right column: Backup, Exports, Files, Clear */}
      <div className="lg:col-span-5 space-y-4">

      {/* Session Save (Direct Download to Phone!) + Share + Load */}
      <div className="surface-card rounded-2xl p-4 space-y-3">
        <div>
          <h2 className="text-sm font-bold text-[var(--ink)]">Session Backup &amp; Resume</h2>
          <p className="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
            {isNative ? (
              <>Saves directly to <b className="text-[var(--ink)]">Documents/SpendLens/</b> on your phone with no share popup.</>
            ) : (
              <>Downloads a portable local JSON file directly to your device. Zero cloud storage.</>
            )}
          </p>
        </div>
        <input ref={sessionInputRef} type="file" accept=".json,application/json" onChange={handleSessionSelected} className="hidden" />
        <div className="flex gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            disabled={session.transactions.length === 0}
            onClick={() => runExport((m) => exportSessionJson(session, m), 'save')}
            className="flex-[2] py-3 rounded-xl btn-primary disabled:opacity-100 disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-muted)] disabled:border disabled:border-[var(--border)] disabled:cursor-not-allowed text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {isNative ? 'Save to Phone' : 'Save Session'}
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            disabled={session.transactions.length === 0}
            onClick={() => runExport((m) => exportSessionJson(session, m), 'share')}
            title="Share session file"
            aria-label="Share session file"
            className="px-3.5 py-3 rounded-xl surface-muted disabled:opacity-55 disabled:cursor-not-allowed text-[var(--ink-secondary)] cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => sessionInputRef.current?.click()}
            className="flex-[1.6] py-3 rounded-xl surface-muted text-[var(--ink)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Load
          </motion.button>
        </div>
      </div>

      {/* Export Reports: each with Save to Phone plus optional Share icon */}
      <div className="surface-card rounded-2xl p-4 space-y-2.5">
        <div className="text-sm font-bold text-[var(--ink)]">Export Reports</div>
        {[
          {
            label: 'Excel Report (.xlsx)',
            sub: 'Transactions, accounts, people & lent',
            Icon: FileSpreadsheet,
            cls: 'text-emerald-600 dark:text-emerald-400',
            run: (m: ExportMode) => exportExcelWorkbook(session, m),
          },
          {
            label: 'CSV File (.csv)',
            sub: 'Spreadsheet with Paid For column',
            Icon: FileText,
            cls: 'text-sky-600 dark:text-sky-400',
            run: (m: ExportMode) => exportTransactionsCsv(session.transactions, m),
          },
          {
            label: 'Offline HTML Report',
            sub: 'Interactive snapshot for any browser',
            Icon: FileCode2,
            cls: 'text-purple-600 dark:text-purple-400',
            run: (m: ExportMode) => exportHtmlSnapshot(session, m),
          },
        ].map(({ label, sub, Icon, cls, run }) => (
          <div
            key={label}
            className="surface-muted rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Icon className={`w-4.5 h-4.5 shrink-0 ${cls}`} />
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--ink)] leading-snug">{label}</div>
                <div className="text-[10.5px] text-[var(--ink-muted)] leading-snug">{sub}</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={session.transactions.length === 0}
                onClick={() => runExport(run, 'save')}
                className="px-2.5 py-1.5 rounded-lg btn-primary disabled:opacity-100 disabled:bg-[var(--surface)] disabled:text-[var(--ink-muted)] disabled:border disabled:border-[var(--border)] disabled:cursor-not-allowed text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                Save
              </button>
              <button
                type="button"
                disabled={session.transactions.length === 0}
                onClick={() => runExport(run, 'share')}
                title="Share"
                aria-label={`Share ${label}`}
                className="p-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] disabled:opacity-55 disabled:cursor-not-allowed text-[var(--ink-secondary)] cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Imported Files History */}
      {session.importedFiles.length > 0 && (
        <div className="surface-card rounded-2xl p-4 space-y-2.5">
          <div className="text-sm font-bold text-[var(--ink)]">
            Imported Files ({session.importedFiles.length})
          </div>
          <div className="space-y-2">
            {session.importedFiles.map((f) => {
              const badge = sourceBadge(f.source);
              const isEmpty = f.totalParsed === 0;
              return (
                <div key={f.id} className="surface-muted rounded-xl px-3 py-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {isEmpty ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      )}
                      <span className="text-xs font-bold text-[var(--ink)] truncate">{f.fileName}</span>
                    </div>
                    <div className="text-[10.5px] text-[var(--ink-muted)] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <span className={isEmpty ? 'text-amber-600 dark:text-amber-400 font-semibold' : ''}>
                        {isEmpty
                          ? '0 rows read (try selecting Credit Card or another type)'
                          : `${f.totalParsed} rows`}
                      </span>
                      {f.skippedFailed > 0 && (
                        <>
                          <span>•</span>
                          <button
                            type="button"
                            onClick={() => setActiveFailedFileId(f.id)}
                            className="px-1.5 py-0.5 rounded-md bg-rose-500/12 border border-rose-500/25 text-rose-700 dark:text-rose-300 font-bold cursor-pointer hover:bg-rose-500/20 transition"
                          >
                            {f.skippedFailed} failed attempts (tap to view)
                          </button>
                        </>
                      )}
                      {f.dateRange && (
                        <>
                          <span>•</span>
                          <span>
                            {f.dateRange.from} → {f.dateRange.to}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className={`shrink-0 px-2 py-0.5 rounded-md border text-[10px] font-bold ${badge.cls}`}>
                    {badge.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Clear All Data */}
      <div className="surface-card rounded-2xl p-4 flex items-center justify-between gap-3">
        <div className="text-xs text-[var(--ink-muted)]">Wipe all local data from this device.</div>
        {confirmClear ? (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="px-3 py-2 rounded-xl surface-muted text-xs font-semibold text-[var(--ink-secondary)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onClearAll();
                setConfirmClear(false);
              }}
              className="px-3 py-2 rounded-xl bg-rose-600 text-xs text-white font-bold cursor-pointer"
            >
              Yes, Wipe
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="shrink-0 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear All
          </button>
        )}
      </div>

      </div>
      </div>

      <div className="text-center text-[10.5px] text-[var(--ink-muted)] pb-2">
        SpendLens v1.10.0 (Isolated Local Build)
      </div>

      {activeFailedFile && (
        <SheetBackdrop onClose={() => setActiveFailedFileId(null)}>
          <div className="px-5 pt-2 pb-3 border-b border-[var(--border)] flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-[var(--ink)]">
                Failed Attempts ({activeFailedFile.skippedFailed})
              </h2>
              <p className="text-xs text-[var(--ink-muted)] truncate mt-0.5">
                {activeFailedFile.fileName}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveFailedFileId(null)}
              className="p-2 rounded-full bg-[var(--surface-muted)] text-[var(--ink-secondary)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 overflow-y-auto flex-1 space-y-3">
            <div className="px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11.5px] text-amber-800 dark:text-amber-200 leading-relaxed">
              These attempts were marked <b>FAILED</b> in the statement PDF, meaning money usually did not go through. Restore any item only if it actually succeeded (you can adjust its tag or direction afterwards).
            </div>

            {activeFailedFile.failedRows && activeFailedFile.failedRows.length > 0 ? (
              <div className="space-y-2">
                {activeFailedFile.failedRows.map((row) => (
                  <div
                    key={row.id}
                    className="surface-muted rounded-xl p-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-[var(--ink)] truncate max-w-[180px]">
                          {row.rawName || 'Unnamed'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[9.5px] font-bold text-rose-700 dark:text-rose-300">
                          FAILED
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)] mt-0.5 flex flex-wrap items-center gap-x-1.5">
                        <span className="font-mono font-bold text-[var(--ink)]">
                          {formatINR(row.amount)}
                        </span>
                        <span>•</span>
                        <span>{formatDateShort(row.date)}</span>
                        {row.accountRaw && (
                          <>
                            <span>•</span>
                            <span className="truncate max-w-[120px]">{row.accountRaw}</span>
                          </>
                        )}
                        {row.page && (
                          <>
                            <span>•</span>
                            <span>Page {row.page}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRestoreFailedRow(activeFailedFile.id, row)}
                      className="shrink-0 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-500 text-white dark:text-slate-950 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            ) : activeFailedFile.skippedFailed > 0 ? (
              <div className="surface-muted rounded-xl p-4 text-center text-xs text-[var(--ink-muted)] leading-relaxed">
                This file was imported before v1.6.0 stored individual failed attempt details. Re-import this PDF once to inspect and restore any item.
              </div>
            ) : (
              <div className="surface-muted rounded-xl p-4 text-center text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                All failed attempts from this file have been restored.
              </div>
            )}
          </div>

          <div className="p-4 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={() => setActiveFailedFileId(null)}
              className="w-full py-2.5 rounded-xl bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-bold text-[var(--ink)] cursor-pointer"
            >
              Done
            </button>
          </div>
        </SheetBackdrop>
      )}
    </div>
  );
};
