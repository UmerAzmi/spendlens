import React, { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ShieldCheck } from 'lucide-react';
import type {
  AutoTagRule,
  DateRangeFilter,
  GenericColumnMapping,
  ImportedFileSummary,
  PendingGenericImport,
  PersonGroup,
  RawTransaction,
  ReminderDirection,
  ReminderItem,
  SessionState,
  SourceType,
  Transaction,
} from './types';
import { clearSessionDb, createEmptySession, loadSessionFromDb, saveSessionToDb } from './lib/storage';
import { reconcileTransactions } from './lib/reconciler';
import { parseStatementFile } from './lib/parsers';
import { applyGenericMapping } from './lib/parsers/genericParser';
import { PdfPasswordError } from './lib/pdfReader';
import { hashId, normalizeNameKey } from './lib/utils';
import { BottomNav, SidebarNav, type TabKey } from './components/BottomNav';
import { TxEditSheet } from './components/TxEditSheet';
import { ReminderSheet } from './components/ReminderSheet';
import { PasswordPromptSheet } from './components/PasswordPromptSheet';
import { GenericMapperModal } from './components/GenericMapperModal';
import { ThemeToggle } from './components/ui/ThemeToggle';
import { ToastBanner } from './components/ui/primitives';
import { DashboardPage } from './pages/DashboardPage';
import { LedgerPage } from './pages/LedgerPage';
import { PeoplePage } from './pages/PeoplePage';
import { AccountsPage } from './pages/AccountsPage';
import { ImportPage } from './pages/ImportPage';

const TAB_TITLE: Record<TabKey, string> = {
  home: 'SpendLens',
  ledger: 'Activity',
  people: 'People & Shops',
  accounts: 'Accounts',
  import: 'Import & Export',
};

interface PasswordQueueState {
  items: { file: File; forcedSource?: SourceType; errorMessage?: string }[];
  totalCount: number;
  completedCount: number;
  lastUnlockedNotice: string | null;
  isUnlocking: boolean;
}

export function App() {
  const [session, setSession] = useState<SessionState>(createEmptySession());
  const [hydrated, setHydrated] = useState(false);
  const [tab, setTab] = useState<TabKey>('home');
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  // Shared filters
  const [accountFilter, setAccountFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [paidForFilter, setPaidForFilter] = useState('');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [initialPersonName, setInitialPersonName] = useState<string | null>(null);
  const [initialPendingOnly, setInitialPendingOnly] = useState(false);
  const [reminderModal, setReminderModal] = useState<{
    existing?: ReminderItem | null;
    initialPersonName?: string;
  } | null>(null);

  // Multi-file password queue with clear per-file progress & feedback
  const [pwdQueue, setPwdQueue] = useState<PasswordQueueState>({
    items: [],
    totalCount: 0,
    completedCount: 0,
    lastUnlockedNotice: null,
    isUnlocking: false,
  });

  const [pendingGeneric, setPendingGeneric] = useState<PendingGenericImport | null>(null);
  const [lastStats, setLastStats] = useState<{
    total: number;
    matchedByUtr: number;
    matchedByDateAmount: number;
    unmatchedBank: number;
    needsReview: number;
    autoSelfTagged: number;
    skippedDuplicates: number;
    preservedEdits: number;
  } | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = (message: string, tone: 'success' | 'error' | 'info' = 'info') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
      toastTimerRef.current = null;
    }, tone === 'error' ? 4500 : 3000);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Load persisted session (auto-reconciles older v1.1 sessions to clean SBI narrations!)
  useEffect(() => {
    loadSessionFromDb().then((loaded) => {
      if (loaded.rawTransactions.length > 0) {
        const rec = reconcileTransactions({
          rawTransactions: loaded.rawTransactions,
          existingTransactions: loaded.transactions,
          personGroups: loaded.personGroups,
          autoTagRules: loaded.autoTagRules,
          accountLabels: loaded.accountLabels,
          myNames: loaded.myNames,
        });
        setSession({
          ...loaded,
          rawTransactions: rec.rawTransactions,
          transactions: rec.transactions,
          balanceGaps: rec.balanceGaps,
        });
        setLastStats(rec.stats);
      } else {
        setSession(loaded);
      }
      setHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveSessionToDb(session).catch(() => {});
  }, [session, hydrated]);

  // Android hardware back button support
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const subPromise = CapApp.addListener('backButton', ({ canGoBack }) => {
      if (reminderModal) setReminderModal(null);
      else if (editingTx) setEditingTx(null);
      else if (pwdQueue.items.length > 0) skipCurrentPasswordFile();
      else if (pendingGeneric) setPendingGeneric(null);
      else if (tab !== 'home') setTab('home');
      else if (!canGoBack) CapApp.exitApp();
    });
    return () => {
      subPromise.then((sub) => sub.remove()).catch(() => {});
    };
  }, [reminderModal, editingTx, pwdQueue.items.length, pendingGeneric, tab]);

  // Desktop keyboard shortcuts: 1-5 jump tabs, Escape closes active sheet/modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (reminderModal) setReminderModal(null);
        else if (editingTx) setEditingTx(null);
        else if (pwdQueue.items.length > 0) skipCurrentPasswordFile();
        else if (pendingGeneric) setPendingGeneric(null);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      const map: Record<string, TabKey> = { '1': 'home', '2': 'ledger', '3': 'people', '4': 'accounts', '5': 'import' };
      if (map[e.key]) {
        setTab(map[e.key]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reminderModal, editingTx, pwdQueue.items.length, pendingGeneric]);

  const focusRange: DateRangeFilter = session.focusRange || { preset: 'all' };

  const setFocusRange = (next: DateRangeFilter) => {
    setSession((prev) => ({ ...prev, focusRange: next }));
  };

  const commitReconcile = (
    nextRaw: RawTransaction[],
    nextFiles: ImportedFileSummary[],
    overrides?: Partial<Pick<SessionState, 'personGroups' | 'autoTagRules' | 'myNames' | 'accountLabels'>>
  ) => {
    setSession((prev) => {
      const personGroups = overrides?.personGroups ?? prev.personGroups;
      const autoTagRules = overrides?.autoTagRules ?? prev.autoTagRules;
      const myNames = overrides?.myNames ?? prev.myNames;
      const accountLabels = overrides?.accountLabels ?? prev.accountLabels;
      const rec = reconcileTransactions({
        rawTransactions: nextRaw,
        existingTransactions: prev.transactions,
        personGroups,
        autoTagRules,
        accountLabels,
        myNames,
      });
      setLastStats(rec.stats);
      return {
        ...prev,
        parserVersion: 2,
        updatedAt: new Date().toISOString(),
        rawTransactions: rec.rawTransactions,
        transactions: rec.transactions,
        balanceGaps: rec.balanceGaps,
        importedFiles: nextFiles,
        personGroups,
        autoTagRules,
        myNames,
        accountLabels,
      };
    });
  };

  const makeFileSummary = (
    fileName: string,
    source: SourceType,
    txs: RawTransaction[],
    skippedFailed: number,
    failedRows?: RawTransaction[]
  ): ImportedFileSummary => {
    const dates = txs.map((t) => t.date).sort();
    return {
      id: `f_${hashId(fileName + Date.now())}`,
      fileName,
      source,
      importedAt: new Date().toISOString(),
      totalParsed: txs.length,
      skippedFailed,
      failedRows: failedRows && failedRows.length > 0 ? failedRows : undefined,
      accountKeys: Array.from(new Set(txs.map((t) => t.accountKey))),
      dateRange: dates.length ? { from: dates[0], to: dates[dates.length - 1] } : undefined,
    };
  };

  const handleImportFiles = async (
    files: File[],
    optionalPassword: string,
    forcedSource?: SourceType
  ) => {
    setBusyMessage(`Reading ${files.length} file${files.length > 1 ? 's' : ''}...`);
    const collectedRaw: RawTransaction[] = [];
    const collectedSummaries: ImportedFileSummary[] = [];
    const needPwd: { file: File; forcedSource?: SourceType; errorMessage?: string }[] = [];
    let genericPrompt: PendingGenericImport | null = null;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setBusyMessage(`Reading (${i + 1}/${files.length}): ${f.name}`);
      try {
        const res = await parseStatementFile(f, optionalPassword || undefined, forcedSource);
        if (res.needsColumnMapping) {
          genericPrompt = res.needsColumnMapping;
          continue;
        }
        collectedRaw.push(...res.transactions);
        collectedSummaries.push(
          makeFileSummary(res.fileName, res.source, res.transactions, res.skippedFailed, res.failedRows)
        );
      } catch (err) {
        if (err instanceof PdfPasswordError) {
          needPwd.push({
            file: f,
            forcedSource,
            errorMessage: err.code === 'INCORRECT_PASSWORD' ? 'Incorrect password, please retry.' : undefined,
          });
        } else {
          showToast(`Failed to read ${f.name}`, 'error');
        }
      }
    }

    setBusyMessage(null);

    if (collectedRaw.length > 0) {
      commitReconcile(
        [...session.rawTransactions, ...collectedRaw],
        [...session.importedFiles, ...collectedSummaries]
      );
      showToast(`Added ${collectedSummaries.length} file(s) • Duplicates auto-skipped`, 'success');
    }

    if (needPwd.length > 0) {
      setPwdQueue({
        items: needPwd,
        totalCount: needPwd.length,
        completedCount: 0,
        lastUnlockedNotice: null,
        isUnlocking: false,
      });
    }
    if (genericPrompt) setPendingGeneric(genericPrompt);
  };

  const skipCurrentPasswordFile = () => {
    setPwdQueue((prev) => {
      const rest = prev.items.slice(1);
      return rest.length === 0
        ? { items: [], totalCount: 0, completedCount: 0, lastUnlockedNotice: null, isUnlocking: false }
        : { ...prev, items: rest, completedCount: prev.completedCount + 1, lastUnlockedNotice: null, isUnlocking: false };
    });
  };

  const handlePasswordSubmit = async (password: string, reuseForRest: boolean) => {
    const [head, ...rest] = pwdQueue.items;
    if (!head) return;

    setPwdQueue((prev) => ({ ...prev, isUnlocking: true }));

    const newRaw: RawTransaction[] = [];
    const newSummaries: ImportedFileSummary[] = [];
    const remaining: typeof pwdQueue.items = [];
    let completedDelta = 0;
    let lastNotice: string | null = null;
    let genericPrompt: PendingGenericImport | null = null;

    // Unlock the current file first
    try {
      const res = await parseStatementFile(head.file, password, head.forcedSource);
      completedDelta++;
      if (res.needsColumnMapping) {
        genericPrompt = res.needsColumnMapping;
        lastNotice = `Unlocked ${head.file.name} (map columns next)`;
      } else {
        newRaw.push(...res.transactions);
        newSummaries.push(
          makeFileSummary(res.fileName, res.source, res.transactions, res.skippedFailed, res.failedRows)
        );
        lastNotice = `Unlocked ${head.file.name} (${res.transactions.length} rows)`;
      }
    } catch (err) {
      if (err instanceof PdfPasswordError) {
        setPwdQueue((prev) => ({
          ...prev,
          isUnlocking: false,
          items: [{ ...head, errorMessage: 'Incorrect password, please try again.' }, ...rest],
        }));
        return;
      }
      showToast(`Could not parse ${head.file.name}`, 'error');
      completedDelta++;
    }

    // If user enabled "Try same password for remaining PDFs", automatically attempt them in memory!
    if (reuseForRest && rest.length > 0) {
      for (let i = 0; i < rest.length; i++) {
        const nextItem = rest[i];
        try {
          const res = await parseStatementFile(nextItem.file, password, nextItem.forcedSource);
          completedDelta++;
          if (res.needsColumnMapping) {
            genericPrompt = res.needsColumnMapping;
          } else {
            newRaw.push(...res.transactions);
            newSummaries.push(
              makeFileSummary(res.fileName, res.source, res.transactions, res.skippedFailed, res.failedRows)
            );
            lastNotice = `Unlocked ${nextItem.file.name} (${res.transactions.length} rows)`;
          }
        } catch (err) {
          if (err instanceof PdfPasswordError) {
            // Stop auto-reusing and ask specifically for this remaining file!
            remaining.push({
              ...nextItem,
              errorMessage: 'Previous password did not unlock this file. Enter its password.',
            });
            remaining.push(...rest.slice(i + 1));
            break;
          }
          completedDelta++;
          showToast(`Could not parse ${nextItem.file.name}`, 'error');
        }
      }
    } else {
      remaining.push(...rest);
    }

    if (newRaw.length > 0) {
      setSession((prev) => {
        const nextRaw = [...prev.rawTransactions, ...newRaw];
        const nextFiles = [...prev.importedFiles, ...newSummaries];
        const rec = reconcileTransactions({
          rawTransactions: nextRaw,
          existingTransactions: prev.transactions,
          personGroups: prev.personGroups,
          autoTagRules: prev.autoTagRules,
          accountLabels: prev.accountLabels,
          myNames: prev.myNames,
        });
        setLastStats(rec.stats);
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          rawTransactions: rec.rawTransactions,
          transactions: rec.transactions,
          balanceGaps: rec.balanceGaps,
          importedFiles: nextFiles,
        };
      });
    }

    if (remaining.length === 0) {
      setPwdQueue({ items: [], totalCount: 0, completedCount: 0, lastUnlockedNotice: null, isUnlocking: false });
      showToast(
        newSummaries.length > 1
          ? `Unlocked all ${newSummaries.length} PDFs (${newRaw.length} rows)!`
          : lastNotice || 'Done!',
        'success'
      );
    } else {
      setPwdQueue((prev) => ({
        ...prev,
        items: remaining,
        completedCount: prev.completedCount + completedDelta,
        lastUnlockedNotice: lastNotice,
        isUnlocking: false,
      }));
      if (lastNotice) showToast(lastNotice, 'success');
    }

    if (genericPrompt) setPendingGeneric(genericPrompt);
  };

  const handleGenericConfirm = (mapping: GenericColumnMapping) => {
    if (!pendingGeneric) return;
    const txs = applyGenericMapping(pendingGeneric.rows, mapping, pendingGeneric.fileName);
    const summary = makeFileSummary(
      pendingGeneric.fileName,
      'bank',
      txs,
      0
    );
    const nextLabels = {
      ...session.accountLabels,
      [txs[0]?.accountKey || mapping.accountKey]: mapping.accountLabel,
    };
    commitReconcile(
      [...session.rawTransactions, ...txs],
      [...session.importedFiles, summary],
      { accountLabels: nextLabels }
    );
    setPendingGeneric(null);
    showToast(`Imported ${txs.length} rows from ${pendingGeneric.fileName}`, 'success');
  };

  const handleSaveTxEdit = (
    updated: Transaction,
    options: {
      applyToMatching: boolean;
      addCustomCategory?: string;
      addPaidForPreset?: string;
      linkPairId?: string | null;
    }
  ) => {
    setSession((prev) => {
      const nextCustomCats =
        options.addCustomCategory && !prev.customCategories.includes(options.addCustomCategory)
          ? [...prev.customCategories, options.addCustomCategory]
          : prev.customCategories;

      const prevPresets = prev.paidForPresets || [];
      const nextPaidForPresets =
        options.addPaidForPreset &&
        !prevPresets.some((p) => p.toLowerCase() === options.addPaidForPreset!.toLowerCase())
          ? [...prevPresets, options.addPaidForPreset]
          : prevPresets;

      const nextRules = [...prev.autoTagRules];
      if (options.applyToMatching) {
        const idx = nextRules.findIndex(
          (r) => r.matchType === 'exact_name' && normalizeNameKey(r.matchKey) === updated.canonicalRawName
        );
        const newRule: AutoTagRule = {
          id: `r_${hashId(updated.canonicalRawName)}`,
          matchKey: updated.canonicalRawName,
          matchType: 'exact_name',
          tag: updated.tag,
          category: updated.category,
          displayName: updated.displayName,
        };
        if (idx >= 0) nextRules[idx] = newRule;
        else nextRules.push(newRule);
      }

      const nextTxs = prev.transactions.map((t) => {
        if (t.id === updated.id) return updated;
        if (options.linkPairId && t.id === options.linkPairId) {
          return { ...t, tag: 'passthrough' as const, linkedPairId: updated.id, userEdited: true };
        }
        if (options.linkPairId === null && t.linkedPairId === updated.id) {
          return { ...t, linkedPairId: undefined };
        }
        if (options.applyToMatching && t.canonicalRawName === updated.canonicalRawName) {
          return {
            ...t,
            tag: updated.tag,
            category: updated.category,
            displayName: updated.displayName,
            userEdited: true,
            needsReview: false,
          };
        }
        return t;
      });

      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        transactions: nextTxs,
        customCategories: nextCustomCats,
        paidForPresets: nextPaidForPresets,
        autoTagRules: nextRules,
      };
    });
    setEditingTx(null);
    showToast(options.applyToMatching ? 'Saved & applied to matching!' : 'Changes saved', 'success');
  };

  const handleMergePeople = (finalDisplayName: string, aliases: string[]) => {
    const cleanAliases = Array.from(new Set(aliases.map(normalizeNameKey).filter(Boolean)));
    const preserveSelf = session.personGroups.some(
      (g) => g.isSelf && g.aliases.some((a) => cleanAliases.includes(a))
    );
    const nextGroups = session.personGroups.filter(
      (g) => !g.aliases.some((a) => cleanAliases.includes(a))
    );
    nextGroups.push({
      id: `pg_${hashId(finalDisplayName + cleanAliases.join('|'))}`,
      displayName: finalDisplayName,
      aliases: cleanAliases,
      ...(preserveSelf ? { isSelf: true } : {}),
    });
    setSession((prev) => ({
      ...prev,
      personGroups: nextGroups,
      transactions: prev.transactions.map((t) =>
        cleanAliases.includes(t.canonicalRawName)
          ? { ...t, displayName: finalDisplayName, userEditedName: false }
          : t
      ),
    }));
    showToast(`Merged ${cleanAliases.length} names into "${finalDisplayName}"`, 'success');
  };

  const handleUnmergeAlias = (groupId: string, alias: string) => {
    const nextGroups: PersonGroup[] = [];
    for (const g of session.personGroups) {
      if (g.id !== groupId) {
        nextGroups.push(g);
        continue;
      }
      const remaining = g.aliases.filter((a) => a !== alias);
      if (remaining.length >= 1) nextGroups.push({ ...g, aliases: remaining });
    }
    commitReconcile(session.rawTransactions, session.importedFiles, { personGroups: nextGroups });
    showToast(`Removed "${alias}" from group`, 'info');
  };

  const handleSplitGroup = (groupId: string) => {
    const nextGroups = session.personGroups.filter((g) => g.id !== groupId);
    commitReconcile(session.rawTransactions, session.importedFiles, { personGroups: nextGroups });
    showToast('Split merged names back apart', 'info');
  };

  const handleToggleSelf = (displayName: string, aliases: string[], currentlySelf: boolean) => {
    const normAliases = aliases.map(normalizeNameKey).filter(Boolean);
    const nextGroups = [...session.personGroups];
    const existingIdx = nextGroups.findIndex((g) => g.aliases.some((a) => normAliases.includes(a)));
    if (existingIdx >= 0) {
      nextGroups[existingIdx] = { ...nextGroups[existingIdx], isSelf: !currentlySelf };
    } else {
      nextGroups.push({
        id: `pg_${hashId(displayName)}`,
        displayName,
        aliases: normAliases,
        isSelf: !currentlySelf,
      });
    }
    const nextMyNames = currentlySelf
      ? session.myNames.filter((m) => !normAliases.includes(normalizeNameKey(m)))
      : Array.from(new Set([...session.myNames, displayName]));

    setSession((prev) => ({
      ...prev,
      personGroups: nextGroups,
      myNames: nextMyNames,
      transactions: prev.transactions.map((t) =>
        normAliases.includes(t.canonicalRawName)
          ? {
              ...t,
              tag: !currentlySelf ? 'self' : t.direction === 'credit' ? 'income' : 'expense',
              category: !currentlySelf ? 'Transfer / Self' : t.category,
            }
          : t
      ),
    }));
    showToast(!currentlySelf ? `Marked "${displayName}" as Self` : `Unmarked "${displayName}"`, 'success');
  };

  const handleImportSessionJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as SessionState;
      if (!parsed || !Array.isArray(parsed.transactions)) {
        showToast('Invalid session file.', 'error');
        return;
      }
      // Run reconciliation on loaded rawTransactions so older v1.1 sessions get cleaned SBI names automatically!
      const merged: SessionState = {
        ...createEmptySession(),
        ...parsed,
        reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      };
      let loadedCount = merged.transactions.length;
      if (merged.rawTransactions.length > 0) {
        const rec = reconcileTransactions({
          rawTransactions: merged.rawTransactions,
          existingTransactions: merged.transactions,
          personGroups: merged.personGroups,
          autoTagRules: merged.autoTagRules,
          accountLabels: merged.accountLabels,
          myNames: merged.myNames,
        });
        loadedCount = rec.transactions.length;
        setSession({
          ...merged,
          rawTransactions: rec.rawTransactions,
          transactions: rec.transactions,
          balanceGaps: rec.balanceGaps,
        });
        setLastStats(rec.stats);
      } else {
        setSession(merged);
      }
      setTab('home');
      showToast(`Loaded session (${loadedCount} tx)`, 'success');
    } catch {
      showToast('Could not read session file.', 'error');
    }
  };

  const handleUpdateMyNames = (names: string[]) => {
    commitReconcile(session.rawTransactions, session.importedFiles, { myNames: names });
  };

  const handleRestoreFailedRow = (fileId: string, row: RawTransaction) => {
    const restored: RawTransaction = {
      ...row,
      id: row.id.replace(/^sm_fail_/, 'sm_restored_'),
      source: row.source || 'supermoney',
      status: 'SUCCESS',
      pdfSnippet: row.pdfSnippet ? { ...row.pdfSnippet, statusText: 'RESTORED' } : undefined,
    };
    const nextFiles = session.importedFiles.map((f) => {
      if (f.id !== fileId) return f;
      const remaining = (f.failedRows || []).filter((r) => r.id !== row.id);
      return {
        ...f,
        totalParsed: f.totalParsed + 1,
        skippedFailed: Math.max(0, f.skippedFailed - 1),
        failedRows: remaining.length > 0 ? remaining : undefined,
      };
    });
    commitReconcile([...session.rawTransactions, restored], nextFiles);
    showToast(`Restored "${row.rawName || 'Unnamed'}"`, 'success');
  };

  const handleSaveReminder = (data: {
    id?: string;
    personName: string;
    direction: ReminderDirection;
    amount: number;
    note?: string;
    dueDate?: string;
  }) => {
    setSession((prev) => {
      const list = prev.reminders || [];
      if (data.id) {
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          reminders: list.map((r) =>
            r.id === data.id
              ? {
                  ...r,
                  personName: data.personName,
                  direction: data.direction,
                  amount: data.amount,
                  note: data.note,
                  dueDate: data.dueDate,
                }
              : r
          ),
        };
      }
      const nextItem: ReminderItem = {
        id: `rem_${hashId(data.personName + data.amount + Date.now())}`,
        personName: data.personName,
        direction: data.direction,
        amount: data.amount,
        note: data.note,
        dueDate: data.dueDate,
        status: 'open',
        createdAt: new Date().toISOString(),
      };
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        reminders: [nextItem, ...list],
      };
    });
    setReminderModal(null);
    showToast(data.id ? 'Note updated' : 'Reminder added (not in totals)', 'success');
  };

  const handleToggleReminderSettled = (id: string) => {
    let becameSettled = false;
    setSession((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      reminders: (prev.reminders || []).map((r) => {
        if (r.id !== id) return r;
        becameSettled = r.status === 'open';
        return {
          ...r,
          status: becameSettled ? 'settled' : 'open',
          settledAt: becameSettled ? new Date().toISOString() : undefined,
        };
      }),
    }));
    showToast(becameSettled ? 'Marked as settled' : 'Moved back to pending', 'info');
  };

  const handleDeleteReminder = (id: string) => {
    setSession((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      reminders: (prev.reminders || []).filter((r) => r.id !== id),
    }));
    setReminderModal(null);
    showToast('Reminder deleted', 'info');
  };

  const handleClearAll = async () => {
    await clearSessionDb();
    setSession(createEmptySession());
    setLastStats(null);
    setAccountFilter('');
    setTagFilter('');
    setCategoryFilter('');
    setPaidForFilter('');
    setReviewOnly(false);
    setReminderModal(null);
    showToast('All local data cleared.', 'info');
  };

  const reminderSuggestedNames = Array.from(
    new Set([
      ...session.transactions.map((t) => t.displayName),
      ...session.transactions.map((t) => t.paidFor || ''),
      ...(session.reminders || []).map((r) => r.personName),
    ])
  )
    .map((s) => s.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));

  const reviewCount = session.transactions.filter((t) => t.needsReview).length;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen ambient-canvas text-[var(--ink)] flex flex-col lg:pl-[236px]">
      {/* Desktop Left Sidebar Rail */}
      <SidebarNav active={tab} onChange={setTab} reviewCount={reviewCount} />

      {/* Mobile / Tablet SOLID Opaque Header */}
      <header className="lg:hidden sticky top-0 z-30 solid-bar-top safe-top safe-x">
        <div className="max-w-5xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="./app-icon.png" alt="SpendLens" width={28} height={28} className="w-7 h-7 rounded-lg shadow-xs shrink-0" />
            <div className="min-w-0">
              <h1 className="text-[16px] font-extrabold tracking-display text-[var(--ink)] leading-tight truncate">
                {TAB_TITLE[tab]}
              </h1>
              <div className="flex items-center gap-1 text-[9.5px] font-semibold text-emerald-600 dark:text-emerald-400 leading-none mt-0.5">
                <ShieldCheck className="w-2.5 h-2.5" />
                <span>Offline Vault</span>
              </div>
            </div>
          </div>
          <ThemeToggle />
        </div>
      </header>

      {/* Desktop Top Context Bar (hidden on Home empty hero for pure editorial breathing room) */}
      {!(tab === 'home' && session.transactions.length === 0) && (
        <header className="hidden lg:flex sticky top-0 z-20 items-center justify-between px-8 py-4 bg-[var(--bg)]/95 backdrop-blur-sm border-b border-[var(--border)]">
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-display text-[var(--ink)] leading-tight">
              {TAB_TITLE[tab]}
            </h1>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              {session.transactions.length > 0
                ? `${session.transactions.length} local transactions · press 1-5 to switch views`
                : 'Local-only workspace · files stay on this device'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full accent-chip text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5" />
              100% Local
            </span>
          </div>
        </header>
      )}

      <main className="flex-1 pt-3.5 lg:pt-6 pb-24 lg:pb-10 safe-x overflow-x-hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
          >
            {tab === 'home' && (
              <DashboardPage
                transactions={session.transactions}
                reminders={session.reminders || []}
                focusRange={focusRange}
                onChangeFocusRange={setFocusRange}
                onJumpToLedger={(f) => {
                  setAccountFilter(f.account || '');
                  setTagFilter(f.tag || '');
                  setCategoryFilter(f.category || '');
                  setPaidForFilter(f.paidFor || '');
                  setReviewOnly(Boolean(f.review));
                  setTab('ledger');
                }}
                onJumpToPeople={(personName, pendingOnly) => {
                  setInitialPersonName(personName || null);
                  setInitialPendingOnly(Boolean(pendingOnly));
                  setTab('people');
                }}
                onJumpToImport={() => setTab('import')}
                onLoadSessionJson={handleImportSessionJson}
                onEditTx={setEditingTx}
              />
            )}

            {tab === 'ledger' && (
              <LedgerPage
                transactions={session.transactions}
                accountFilter={accountFilter}
                onAccountFilterChange={setAccountFilter}
                tagFilter={tagFilter}
                onTagFilterChange={setTagFilter}
                categoryFilter={categoryFilter}
                onCategoryFilterChange={setCategoryFilter}
                reviewOnly={reviewOnly}
                onReviewOnlyChange={setReviewOnly}
                paidForFilter={paidForFilter}
                onPaidForFilterChange={setPaidForFilter}
                focusRange={focusRange}
                onFocusRangeChange={setFocusRange}
                onEditTx={setEditingTx}
              />
            )}

            {tab === 'people' && (
              <PeoplePage
                transactions={session.transactions}
                personGroups={session.personGroups}
                reminders={session.reminders || []}
                initialPersonName={initialPersonName}
                onClearInitialPerson={() => setInitialPersonName(null)}
                initialPendingOnly={initialPendingOnly}
                onClearInitialPending={() => setInitialPendingOnly(false)}
                onEditTx={setEditingTx}
                onMergePeople={handleMergePeople}
                onUnmergeAlias={handleUnmergeAlias}
                onSplitGroup={handleSplitGroup}
                onToggleSelf={handleToggleSelf}
                onAddReminder={(personName) => setReminderModal({ existing: null, initialPersonName: personName })}
                onEditReminder={(item) => setReminderModal({ existing: item })}
                onToggleReminderSettled={handleToggleReminderSettled}
                onDeleteReminder={handleDeleteReminder}
              />
            )}

            {tab === 'accounts' && (
              <AccountsPage
                transactions={session.transactions}
                onFilterAccount={(key) => {
                  setAccountFilter(key);
                  setTagFilter('');
                  setCategoryFilter('');
                  setPaidForFilter('');
                  setReviewOnly(false);
                  setTab('ledger');
                }}
                onFilterTag={(tg) => {
                  setTagFilter(tg);
                  setAccountFilter('');
                  setCategoryFilter('');
                  setPaidForFilter('');
                  setReviewOnly(false);
                  setTab('ledger');
                }}
                onFilterPaidFor={(person) => {
                  setPaidForFilter(person);
                  setAccountFilter('');
                  setTagFilter('');
                  setCategoryFilter('');
                  setReviewOnly(false);
                  setTab('ledger');
                }}
                onEditTx={setEditingTx}
              />
            )}

            {tab === 'import' && (
              <ImportPage
                session={session}
                focusRange={focusRange}
                onFocusRangeChange={setFocusRange}
                lastStats={lastStats}
                busyMessage={busyMessage}
                onImportFiles={handleImportFiles}
                onImportSessionJson={handleImportSessionJson}
                onUpdateMyNames={handleUpdateMyNames}
                onRestoreFailedRow={handleRestoreFailedRow}
                onClearAll={handleClearAll}
                onToast={showToast}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <BottomNav active={tab} onChange={setTab} reviewCount={reviewCount} />

      <AnimatePresence>
        {editingTx && (
          <TxEditSheet
            tx={editingTx}
            allTransactions={session.transactions}
            customCategories={session.customCategories}
            paidForPresets={session.paidForPresets || []}
            onClose={() => setEditingTx(null)}
            onSave={handleSaveTxEdit}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {reminderModal && (
          <ReminderSheet
            existing={reminderModal.existing}
            initialPersonName={reminderModal.initialPersonName}
            suggestedNames={reminderSuggestedNames}
            onClose={() => setReminderModal(null)}
            onSave={handleSaveReminder}
            onDelete={handleDeleteReminder}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pwdQueue.items.length > 0 && (
          <PasswordPromptSheet
            fileName={pwdQueue.items[0].file.name}
            currentIndex={pwdQueue.completedCount + 1}
            totalCount={pwdQueue.totalCount}
            lastUnlockedNotice={pwdQueue.lastUnlockedNotice}
            isUnlocking={pwdQueue.isUnlocking}
            errorMessage={pwdQueue.items[0].errorMessage}
            onSubmit={handlePasswordSubmit}
            onCancel={skipCurrentPasswordFile}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pendingGeneric && (
          <GenericMapperModal
            pending={pendingGeneric}
            onConfirm={handleGenericConfirm}
            onCancel={() => setPendingGeneric(null)}
          />
        )}
      </AnimatePresence>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </MotionConfig>
  );
}

export default App;
