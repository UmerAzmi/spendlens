export type SourceType = 'sbi' | 'gpay' | 'supermoney' | 'credit_card' | 'bank' | 'generic';

export type AccountKey = string;

export type AppSource = 'gpay' | 'supermoney' | 'bank' | 'both' | 'unknown';

export type Direction = 'debit' | 'credit';

export type TxTag =
  | 'expense'
  | 'income'
  | 'lent'
  | 'repaid'
  | 'self'
  | 'passthrough';

export const TX_TAG_META: Record<
  TxTag,
  { label: string; short: string; colorClass: string; badgeClass: string; description: string }
> = {
  expense: {
    label: 'Expense',
    short: 'Expense',
    colorClass: 'text-rose-600 dark:text-rose-400',
    badgeClass: 'bg-rose-500/10 text-rose-700 border-rose-500/25 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    description: 'Normal spending counted in total expenses',
  },
  income: {
    label: 'Income / Received',
    short: 'Received',
    colorClass: 'text-emerald-700 dark:text-emerald-400',
    badgeClass: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
    description: 'Salary, interest, cashback, or money received',
  },
  lent: {
    label: 'Lent Out',
    short: 'Lent',
    colorClass: 'text-amber-700 dark:text-amber-400',
    badgeClass: 'bg-amber-500/10 text-amber-800 border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    description: 'Money given to someone that they owe you',
  },
  repaid: {
    label: 'Repaid Back',
    short: 'Repaid',
    colorClass: 'text-cyan-700 dark:text-cyan-400',
    badgeClass: 'bg-cyan-500/10 text-cyan-800 border-cyan-500/25 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/30',
    description: 'Money someone paid back toward a lent balance',
  },
  self: {
    label: 'Self Transfer',
    short: 'Self',
    colorClass: 'text-slate-700 dark:text-slate-300',
    badgeClass: 'bg-slate-500/10 text-slate-700 border-slate-500/25 dark:bg-slate-500/15 dark:text-slate-200 dark:border-slate-500/30',
    description: 'Credit card bill payment or transfer between your own accounts',
  },
  passthrough: {
    label: 'Cash Pass-Through',
    short: 'Pass-Thru',
    colorClass: 'text-violet-700 dark:text-violet-400',
    badgeClass: 'bg-violet-500/10 text-violet-700 border-violet-500/25 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30',
    description: 'Cash withdrawn or deposited for someone else, excluded from spend and income',
  },
};

export const DEFAULT_CATEGORIES = [
  'Food & Dining',
  'Groceries',
  'Fuel & Transport',
  'Shopping',
  'Bills & Recharge',
  'Medical & Health',
  'Salary',
  'Personal / People',
  'Transfer / Self',
  'ATM / Cash',
  'Interest / Cashback',
  'Entertainment',
  'Education',
  'Other',
];

export interface PdfSnippet {
  fileName: string;
  page?: number;
  format: 'bank_table' | 'gpay_row' | 'supermoney_row' | 'credit_card_row' | 'generic_row';
  dateText: string;
  lines: string[];
  debitText?: string;
  creditText?: string;
  balanceText?: string;
  statusText?: string;
  accountText?: string;
  modeText?: string;
}

export interface RawTransaction {
  id: string;
  source: SourceType;
  sourceFile: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:MM (24h)
  direction: Direction;
  amount: number; // always positive
  balance?: number;
  utr?: string;
  rawName: string;
  rawDetails: string;
  accountRaw?: string;
  accountKey: AccountKey;
  status?: 'SUCCESS' | 'FAILED' | 'PENDING';
  orderIndex?: number;
  page?: number;
  pdfSnippet?: PdfSnippet;
}

export interface Transaction {
  id: string;
  date: string;
  time?: string;
  direction: Direction;
  amount: number;
  balance?: number;
  utr?: string;
  accountKey: AccountKey;
  accountLabel: string;
  appSource: AppSource;
  matchedBy?: 'utr' | 'date_amount' | 'fuzzy_name' | 'single' | 'manual';
  needsReview?: boolean;
  reviewReason?: string;

  // Names
  canonicalRawName: string;
  displayName: string;
  bankNarration: string;
  sourceNames: string[];
  sourceFiles: string[];

  // User-editable fields (protected from overwrite on re-import)
  tag: TxTag;
  category: string;
  paidFor?: string;
  note?: string;
  linkedPairId?: string;
  userEdited: boolean;
  userEditedName?: boolean;
  isRawPhoneName?: boolean;
  friendlySubline?: string;

  // Reconstructed row previews from source PDF(s)
  pdfSnippets?: PdfSnippet[];
}

export interface DateRangeFilter {
  preset: 'all' | 'current' | '3m' | '6m' | 'custom';
  from?: string;
  to?: string;
}

export interface StackReport {
  addedRaw: number;
  skippedDuplicateRaw: number;
  totalFiles: number;
  preservedEdits: number;
}

export interface PersonGroup {
  id: string;
  displayName: string;
  aliases: string[];
  isSelf?: boolean;
}

export interface AutoTagRule {
  id: string;
  matchKey: string;
  matchType: 'exact_name' | 'contains';
  tag?: TxTag;
  category?: string;
  displayName?: string;
}

export interface BalanceGapWarning {
  accountKey: AccountKey;
  fromDate: string;
  toDate: string;
  expectedBalance: number;
  actualBalance: number;
  diff: number;
}

export interface ImportedFileSummary {
  id: string;
  fileName: string;
  source: SourceType;
  importedAt: string;
  totalParsed: number;
  skippedFailed: number;
  failedRows?: RawTransaction[];
  accountKeys: string[];
  dateRange?: { from: string; to: string };
}

export type ReminderDirection = 'receive' | 'pay';

export type ReminderStatus = 'open' | 'settled';

export interface ReminderItem {
  id: string;
  personName: string;
  direction: ReminderDirection; // 'receive' = take from person, 'pay' = give to person
  amount: number; // always positive
  note?: string;
  dueDate?: string; // YYYY-MM-DD (optional)
  status: ReminderStatus;
  createdAt: string;
  settledAt?: string;
}

export interface SessionState {
  schemaVersion: number;
  updatedAt: string;
  rawTransactions: RawTransaction[];
  transactions: Transaction[];
  personGroups: PersonGroup[];
  autoTagRules: AutoTagRule[];
  importedFiles: ImportedFileSummary[];
  balanceGaps: BalanceGapWarning[];
  customCategories: string[];
  accountLabels: Record<string, string>;
  myNames: string[];
  focusRange?: DateRangeFilter;
  paidForPresets?: string[];
  reminders?: ReminderItem[]; // standalone IOU notes, never added to any totals
  parserVersion?: number; // bumped when parser fixes require suggesting a quick PDF refresh
}

export interface GenericColumnMapping {
  dateCol: number;
  detailsCol: number;
  debitCol: number;
  creditCol: number;
  amountCol: number;
  balanceCol: number;
  refCol: number;
  accountKey: string;
  accountLabel: string;
  headerRowIndex: number;
  isCreditCardSign?: boolean; // when true: positive = debit/spend, negative/CR = credit/refund/payment
}

export interface PendingGenericImport {
  fileName: string;
  rows: string[][];
  suggestedMapping: GenericColumnMapping;
}
