import type {
  AccountKey,
  AutoTagRule,
  BalanceGapWarning,
  PdfSnippet,
  PersonGroup,
  RawTransaction,
  Transaction,
} from '../types';
import { extractSbiNameAndUtr, isAtmWithdrawalText, verifyDirectionsWithRunningBalance } from './parsers/sbiParser';
import { extractGpayPartyAndAccount, isOwnBankAccountLabel } from './parsers/gpayParser';
import {
  cleanDisplayName,
  dayDiff,
  getDefaultAccountLabel,
  guessCategory,
  hashId,
  isCreditCardRepayment,
  nameSimilarity,
  normalizeNameKey,
} from './utils';

/**
 * Bulletproof deduplication for stacking overlapping multi-month statements
 * (e.g., importing Oct–Dec today and Nov–Jan next month):
 *
 * - Bank rows (SBI/Axis/generic): dedupe by account + UTR + direction + amount (or date+dir+amt+balance).
 * - GPay rows: dedupe by UTR when present; otherwise multiset-per-file so identical same-day
 *   purchases inside one file are kept while overlapping files never double-count!
 * - super.money rows (no UTR, no time): multiset max-per-file.
 *   If file A has two identical coffees on 03 Jun and overlapping file B also has those same two
 *   entries on 03 Jun, merged count = max(2, 2) = 2 (NOT 4).
 */
export function deduplicateRaw(rawList: RawTransaction[]): {
  deduped: RawTransaction[];
  skippedDuplicates: number;
} {
  // Store preferred row per key so a newly re-imported row WITH pdfSnippet always replaces an older stale row!
  const bankAndUtrMap = new Map<string, RawTransaction>();
  const out: RawTransaction[] = [];
  let skippedDuplicates = 0;

  const multiGroups = new Map<string, Map<string, RawTransaction[]>>();

  for (const r of rawList) {
    if (r.source === 'sbi' || r.source === 'bank' || r.source === 'generic') {
      // Match bank rows by UTR (ignoring stale direction so fixed credits replace old debits),
      // falling back to account+date+amount+balance for non-UTR rows (ATM/interest/cash).
      const key = r.utr
        ? ['bank_utr', r.accountKey, r.amount.toFixed(2), r.utr].join('|')
        : r.balance !== undefined
          ? ['bank_bal', r.accountKey, r.date, r.amount.toFixed(2), r.balance.toFixed(2)].join('|')
          : [
              'bank_no_utr',
              r.accountKey,
              r.date,
              r.direction,
              r.amount.toFixed(2),
              normalizeNameKey(r.rawDetails).slice(0, 36),
            ].join('|');

      const existing = bankAndUtrMap.get(key);
      if (existing) {
        skippedDuplicates++;
        // Prefer the newer/richer row (has pdfSnippet) so re-importing upgrades old sessions!
        if (!existing.pdfSnippet && r.pdfSnippet) {
          bankAndUtrMap.set(key, r);
        } else if (Boolean(existing.pdfSnippet) === Boolean(r.pdfSnippet) && r.pdfSnippet) {
          bankAndUtrMap.set(key, r);
        }
        continue;
      }
      bankAndUtrMap.set(key, r);
      continue;
    }

    if (r.source === 'gpay' && r.utr) {
      const key = ['gpay_utr', r.accountKey, r.direction, r.amount.toFixed(2), r.utr].join('|');
      const existing = bankAndUtrMap.get(key);
      if (existing) {
        skippedDuplicates++;
        if (!existing.pdfSnippet && r.pdfSnippet) {
          bankAndUtrMap.set(key, r);
        }
        continue;
      }
      bankAndUtrMap.set(key, r);
      continue;
    }

    const sig = [
      r.source,
      r.accountKey,
      r.date,
      r.direction,
      r.amount.toFixed(2),
      normalizeNameKey(r.rawName),
    ].join('|');
    let byFile = multiGroups.get(sig);
    if (!byFile) {
      byFile = new Map<string, RawTransaction[]>();
      multiGroups.set(sig, byFile);
    }
    const arr = byFile.get(r.sourceFile) || [];
    arr.push(r);
    byFile.set(r.sourceFile, arr);
  }

  out.push(...bankAndUtrMap.values());

  for (const byFile of multiGroups.values()) {
    let bestItems: RawTransaction[] = [];
    let totalInGroup = 0;
    for (const arr of byFile.values()) {
      totalInGroup += arr.length;
      const betterLength = arr.length > bestItems.length;
      const sameLenBetterMeta =
        arr.length === bestItems.length &&
        (Boolean(arr[0]?.pdfSnippet) && !bestItems[0]?.pdfSnippet ||
          Boolean(arr[0]?.pdfSnippet) === Boolean(bestItems[0]?.pdfSnippet));
      if (betterLength || sameLenBetterMeta) {
        bestItems = arr;
      }
    }
    out.push(...bestItems);
    skippedDuplicates += Math.max(0, totalInGroup - bestItems.length);
  }

  return { deduped: out, skippedDuplicates };
}

export function detectBalanceGaps(rawList: RawTransaction[]): BalanceGapWarning[] {
  const warnings: BalanceGapWarning[] = [];
  const byAccount = new Map<AccountKey, RawTransaction[]>();

  for (const r of rawList) {
    if ((r.source === 'sbi' || r.source === 'bank' || r.source === 'generic') && r.balance !== undefined) {
      const arr = byAccount.get(r.accountKey) || [];
      arr.push(r);
      byAccount.set(r.accountKey, arr);
    }
  }

  for (const [accountKey, list] of byAccount.entries()) {
    if (list.length < 2) continue;

    const fileOrder = new Map<string, boolean>();
    const byFile = new Map<string, RawTransaction[]>();
    for (const r of list) {
      const arr = byFile.get(r.sourceFile) || [];
      arr.push(r);
      byFile.set(r.sourceFile, arr);
    }
    for (const [fn, items] of byFile.entries()) {
      const sorted = [...items].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
      if (sorted.length >= 2) {
        fileOrder.set(fn, sorted[0].date <= sorted[sorted.length - 1].date);
      } else {
        fileOrder.set(fn, true);
      }
    }

    const chrono = [...list].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.sourceFile === b.sourceFile) {
        const asc = fileOrder.get(a.sourceFile) ?? true;
        return asc ? (a.orderIndex ?? 0) - (b.orderIndex ?? 0) : (b.orderIndex ?? 0) - (a.orderIndex ?? 0);
      }
      return 0;
    });

    for (let i = 1; i < chrono.length; i++) {
      const prev = chrono[i - 1];
      const curr = chrono[i];
      if (prev.balance === undefined || curr.balance === undefined) continue;

      const delta = curr.direction === 'credit' ? curr.amount : -curr.amount;
      const expected = Number((prev.balance + delta).toFixed(2));
      const actual = Number(curr.balance.toFixed(2));
      const diff = Number((actual - expected).toFixed(2));

      if (Math.abs(diff) > 0.05 && prev.date !== curr.date) {
        warnings.push({
          accountKey,
          fromDate: prev.date,
          toDate: curr.date,
          expectedBalance: expected,
          actualBalance: actual,
          diff,
        });
      }
    }
  }

  return warnings;
}

export function resolvePersonDisplayName(
  rawNameKey: string,
  fallbackDisplay: string,
  personGroups: PersonGroup[]
): { displayName: string; isSelf: boolean } {
  for (const g of personGroups) {
    if (g.aliases.includes(rawNameKey)) {
      return { displayName: g.displayName, isSelf: Boolean(g.isSelf) };
    }
  }
  return { displayName: fallbackDisplay, isSelf: false };
}

function makeStableTxId(
  accountKey: AccountKey,
  date: string,
  direction: string,
  amount: number,
  utr: string | undefined,
  canonicalNameKey: string,
  balance?: number
): string {
  const seed = [
    accountKey,
    date,
    direction,
    amount.toFixed(2),
    utr || canonicalNameKey,
    balance !== undefined ? balance.toFixed(2) : '',
  ].join('|');
  return `tx_${hashId(seed)}`;
}

export interface ReconcileInput {
  rawTransactions: RawTransaction[];
  existingTransactions: Transaction[];
  personGroups: PersonGroup[];
  autoTagRules: AutoTagRule[];
  accountLabels: Record<string, string>;
  myNames: string[];
}

export interface ReconcileOutput {
  rawTransactions: RawTransaction[];
  transactions: Transaction[];
  balanceGaps: BalanceGapWarning[];
  stats: {
    total: number;
    matchedByUtr: number;
    matchedByDateAmount: number;
    unmatchedBank: number;
    needsReview: number;
    autoSelfTagged: number;
    skippedDuplicates: number;
    preservedEdits: number;
  };
}

export interface SuggestedMerge {
  id: string;
  suggestedDisplayName: string;
  shortName: string;
  fullName: string;
  shortKey: string;
  fullKey: string;
  shortCount: number;
  fullCount: number;
}

/**
 * Finds likely truncated bank-only names matching a fuller name seen in GPay / super.money
 * (e.g. "Alex M" -> "Alex Morgan", or "Sam Taylor" -> "Sam K Taylor").
 */
export function findSuggestedMerges(
  transactions: Transaction[],
  personGroups: PersonGroup[],
  dismissedIds: string[] = []
): SuggestedMerge[] {
  const byName = new Map<string, { displayName: string; canonicalKey: string; count: number }>();
  const recordName = (display: string, canonical: string) => {
    const key = display.toLowerCase();
    const curr = byName.get(key);
    if (curr) curr.count++;
    else byName.set(key, { displayName: display, canonicalKey: canonical, count: 1 });
  };
  for (const t of transactions) {
    if (!t.isRawPhoneName && t.tag !== 'self') {
      recordName(t.displayName, t.canonicalRawName);
    }
    if (t.paidFor && t.paidFor.trim()) {
      const pf = t.paidFor.trim();
      const pfKey = normalizeNameKey(pf);
      if (pfKey) {
        const resolved = resolvePersonDisplayName(pfKey, pf, personGroups);
        recordName(resolved.displayName, pfKey);
      }
    }
  }

  const alreadyMerged = new Set<string>();
  for (const g of personGroups) {
    if (g.aliases.length > 1) {
      g.aliases.forEach((a) => alreadyMerged.add(a));
    }
  }

  const entries = [...byName.values()].filter((e) => !alreadyMerged.has(e.canonicalKey) && e.canonicalKey.length >= 4);
  const suggestions: SuggestedMerge[] = [];
  const usedPairs = new Set<string>();

  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i];
      const b = entries[j];
      const [short, full] = a.canonicalKey.length <= b.canonicalKey.length ? [a, b] : [b, a];
      if (short.canonicalKey === full.canonicalKey) continue;

      const pairId = `${short.canonicalKey}::${full.canonicalKey}`;
      if (usedPairs.has(pairId) || dismissedIds.includes(pairId)) continue;

      const isPrefixMatch =
        full.canonicalKey.startsWith(short.canonicalKey) &&
        short.canonicalKey.length >= 5 &&
        full.canonicalKey.length - short.canonicalKey.length >= 2;

      const shortTokens = short.canonicalKey.split(' ').filter((t) => t.length >= 2);
      const fullTokens = full.canonicalKey.split(' ').filter((t) => t.length >= 2);
      const isTokenSubset =
        shortTokens.length >= 2 &&
        fullTokens.length > shortTokens.length &&
        shortTokens.every((st) => fullTokens.some((ft) => ft === st || (st.length >= 4 && ft.startsWith(st))));

      if (isPrefixMatch || isTokenSubset) {
        usedPairs.add(pairId);
        suggestions.push({
          id: pairId,
          suggestedDisplayName: full.displayName,
          shortName: short.displayName,
          fullName: full.displayName,
          shortKey: short.canonicalKey,
          fullKey: full.canonicalKey,
          shortCount: short.count,
          fullCount: full.count,
        });
      }
    }
  }

  return suggestions.sort((a, b) => (b.shortCount + b.fullCount) - (a.shortCount + a.fullCount)).slice(0, 8);
}

export function reconcileTransactions(input: ReconcileInput): ReconcileOutput {
  const { deduped: dedupedRaw, skippedDuplicates } = deduplicateRaw(input.rawTransactions);
  // Balance gap warnings removed per user preference (too noisy / confusing for everyday tracking).
  const balanceGaps: BalanceGapWarning[] = [];

  const rawBankRows = dedupedRaw.filter(
    (r) => r.source === 'sbi' || r.source === 'bank' || r.source === 'generic'
  );
  // ALWAYS verify bank credit/debit direction mathematically against running balance per account!
  const bankByAcct = new Map<AccountKey, RawTransaction[]>();
  for (const br of rawBankRows) {
    const list = bankByAcct.get(br.accountKey) || [];
    list.push(br);
    bankByAcct.set(br.accountKey, list);
  }
  const bankRows: RawTransaction[] = [];
  for (const list of bankByAcct.values()) {
    const sorted = [...list].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
    });
    const checked = verifyDirectionsWithRunningBalance(sorted);
    bankRows.push(...checked.transactions);
  }
  const creditCardRows = dedupedRaw.filter((r) => r.source === 'credit_card');
  // Auto-heal older saved GPay rows (where "Paid to <own bank>" shadowed "Received from <sender>")
  const gpayRows = dedupedRaw
    .filter((r) => r.source === 'gpay')
    .map((g) => {
      if (!g.rawDetails) return g;
      const reparsed = extractGpayPartyAndAccount(g.rawDetails);
      if (!reparsed.matchedPattern) return g;
      return {
        ...g,
        direction: reparsed.direction,
        rawName: reparsed.rawName,
        accountRaw: reparsed.accountRaw || g.accountRaw,
      };
    });
  const smRows = dedupedRaw.filter((r) => r.source === 'supermoney');

  const usedGpay = new Set<string>();
  const usedSm = new Set<string>();

  // Index existing user-edited transactions for bulletproof preservation across stacked imports
  const editedById = new Map<string, Transaction>();
  const editedByUtr = new Map<string, Transaction>();
  const editedByFallback = new Map<string, Transaction>();
  const editedByDateAmtDir = new Map<string, Transaction>();

  for (const tx of input.existingTransactions) {
    if (tx.userEdited || tx.userEditedName || tx.note || tx.paidFor || tx.linkedPairId) {
      editedById.set(tx.id, tx);
      if (tx.utr) editedByUtr.set(`${tx.accountKey}|${tx.utr}`, tx);
      editedByFallback.set(
        `${tx.accountKey}|${tx.date}|${tx.direction}|${tx.amount.toFixed(2)}|${tx.canonicalRawName}`,
        tx
      );
      const roughKey = `${tx.accountKey}|${tx.date}|${tx.direction}|${tx.amount.toFixed(2)}`;
      if (!editedByDateAmtDir.has(roughKey)) editedByDateAmtDir.set(roughKey, tx);
    }
  }

  const gpayByUtr = new Map<string, RawTransaction[]>();
  for (const g of gpayRows) {
    if (!g.utr) continue;
    const arr = gpayByUtr.get(g.utr) || [];
    arr.push(g);
    gpayByUtr.set(g.utr, arr);
  }

  const finalList: Transaction[] = [];
  let matchedByUtr = 0;
  let matchedByDateAmount = 0;
  let unmatchedBank = 0;
  let preservedEdits = 0;

  const accountLabelFor = (key: AccountKey): string =>
    input.accountLabels[key] || getDefaultAccountLabel(key);

  const buildTx = (params: {
    accountKey: AccountKey;
    date: string;
    time?: string;
    direction: 'debit' | 'credit';
    amount: number;
    balance?: number;
    utr?: string;
    bestRawName: string;
    bankNarration: string;
    sourceNames: string[];
    sourceFiles: string[];
    appSource: Transaction['appSource'];
    matchedBy: Transaction['matchedBy'];
    needsReview?: boolean;
    reviewReason?: string;
    isRawPhoneName?: boolean;
    friendlySubline?: string;
    pdfSnippets?: PdfSnippet[];
    forceSelf?: boolean;
    skipCcRepayCheck?: boolean;
  }): Transaction => {
    const cleanBest = cleanDisplayName(params.bestRawName || 'Unknown');
    const canonicalRawName = normalizeNameKey(cleanBest) || 'unknown';
    const id = makeStableTxId(
      params.accountKey,
      params.date,
      params.direction,
      params.amount,
      params.utr,
      canonicalRawName,
      params.balance
    );

    const prior =
      editedById.get(id) ||
      (params.utr ? editedByUtr.get(`${params.accountKey}|${params.utr}`) : undefined) ||
      editedByFallback.get(
        `${params.accountKey}|${params.date}|${params.direction}|${params.amount.toFixed(2)}|${canonicalRawName}`
      ) ||
      (params.utr ? undefined : editedByDateAmtDir.get(`${params.accountKey}|${params.date}|${params.direction}|${params.amount.toFixed(2)}`));

    const groupMatch = resolvePersonDisplayName(canonicalRawName, cleanBest, input.personGroups);
    const isMyName =
      groupMatch.isSelf ||
      input.myNames.some((mn) => mn && canonicalRawName.includes(normalizeNameKey(mn)));

    const combinedText = `${cleanBest} ${params.bankNarration} ${params.sourceNames.join(' ')}`;
    const isCcRepay = params.forceSelf || (!params.skipCcRepayCheck && isCreditCardRepayment(combinedText));
    const isSelfTx = isCcRepay || isMyName || combinedText.toLowerCase().includes('self transfer');

    let tag: Transaction['tag'] = isSelfTx
      ? 'self'
      : params.direction === 'credit'
        ? 'income'
        : 'expense';
    let category = isSelfTx
      ? 'Transfer / Self'
      : guessCategory(cleanBest, params.bankNarration, params.direction);

    let displayName = groupMatch.displayName;
    let paidFor: string | undefined;
    let note: string | undefined;
    let linkedPairId: string | undefined;
    let userEdited = false;
    let userEditedName = false;

    // Auto-tag rules
    for (const rule of input.autoTagRules) {
      const mk = normalizeNameKey(rule.matchKey);
      if (!mk) continue;
      const matches =
        rule.matchType === 'exact_name'
          ? canonicalRawName === mk || params.sourceNames.some((sn) => normalizeNameKey(sn) === mk)
          : combinedText.toLowerCase().includes(rule.matchKey.toLowerCase());
      if (matches) {
        if (rule.tag) tag = rule.tag;
        if (rule.category) category = rule.category;
        if (rule.displayName && !groupMatch.displayName) displayName = rule.displayName;
      }
    }

    // Preserve user manual edits (highest priority, except never force stale 'expense' onto a newly-fixed credit!)
    if (prior) {
      const sameDir = prior.direction === params.direction;
      if (sameDir) {
        tag = prior.tag;
        category = prior.category;
      } else {
        // Direction was mathematically corrected (e.g. debit -> credit salary)! Reset only wrong-polarity auto tags.
        if (prior.tag === 'expense' && params.direction === 'credit') tag = isSelfTx ? 'self' : 'income';
        else if (prior.tag === 'income' && params.direction === 'debit') tag = isSelfTx ? 'self' : 'expense';
        else tag = prior.tag;
        category = sameDir ? prior.category : category;
      }
      paidFor = prior.paidFor;
      note = prior.note;
      linkedPairId = prior.linkedPairId;
      userEdited = prior.userEdited;
      preservedEdits++;
      if (prior.userEditedName) {
        displayName = prior.displayName;
        userEditedName = true;
      }
    }

    if (!userEditedName && input.personGroups.some((g) => g.aliases.includes(canonicalRawName))) {
      displayName = groupMatch.displayName;
    }

    return {
      id,
      date: params.date,
      time: params.time,
      direction: params.direction,
      amount: params.amount,
      balance: params.balance,
      utr: params.utr,
      accountKey: params.accountKey,
      accountLabel: accountLabelFor(params.accountKey),
      appSource: params.appSource,
      matchedBy: params.matchedBy,
      needsReview: prior ? false : params.needsReview,
      reviewReason: prior ? undefined : params.reviewReason,
      canonicalRawName,
      displayName,
      bankNarration: params.bankNarration,
      sourceNames: Array.from(new Set(params.sourceNames.filter(Boolean))),
      sourceFiles: Array.from(new Set(params.sourceFiles.filter(Boolean))),
      tag,
      category,
      paidFor,
      note,
      linkedPairId,
      userEdited,
      userEditedName,
      isRawPhoneName: params.isRawPhoneName,
      friendlySubline: params.friendlySubline,
      pdfSnippets: params.pdfSnippets,
    };
  };

  // Phase A & B: Bank statement rows (SBI / Axis / generic)
  for (const bank of bankRows) {
    const cleanBank = extractSbiNameAndUtr(bank.rawDetails);
    const bankDisplayName =
      isAtmWithdrawalText(bank.rawName) || isAtmWithdrawalText(bank.rawDetails)
        ? 'ATM Cash Withdrawal'
        : cleanBank.name || bank.rawName;
    const bankCleanDetails = cleanBank.cleanedDetails || bank.rawDetails;
    const bankSnippets: PdfSnippet[] = bank.pdfSnippet ? [bank.pdfSnippet] : [];

    let matchedGpay: RawTransaction | undefined;
    let matchedSm: RawTransaction | undefined;
    let matchedBy: Transaction['matchedBy'] = 'single';
    let needsReview = false;
    let reviewReason: string | undefined;

    if (bank.utr) {
      const candidates = (gpayByUtr.get(bank.utr) || []).filter((g) => !usedGpay.has(g.id));
      if (candidates.length > 0) {
        matchedGpay = candidates.find((g) => g.accountKey === bank.accountKey) || candidates[0];
        usedGpay.add(matchedGpay.id);
        matchedBy = 'utr';
        matchedByUtr++;
      }
    }

    if (!matchedGpay) {
      const exactDay = smRows.filter(
        (s) =>
          !usedSm.has(s.id) &&
          s.accountKey === bank.accountKey &&
          s.direction === bank.direction &&
          Math.abs(s.amount - bank.amount) < 0.01 &&
          dayDiff(s.date, bank.date) === 0
      );
      const candidates =
        exactDay.length > 0
          ? exactDay
          : smRows.filter(
              (s) =>
                !usedSm.has(s.id) &&
                s.accountKey === bank.accountKey &&
                s.direction === bank.direction &&
                Math.abs(s.amount - bank.amount) < 0.01 &&
                (dayDiff(s.date, bank.date) <= 1 ||
                  (dayDiff(s.date, bank.date) <= 2 &&
                    Math.max(nameSimilarity(s.rawName, bankDisplayName), nameSimilarity(s.rawName, bankCleanDetails)) >= 0.45))
            );

      if (candidates.length === 1) {
        matchedSm = candidates[0];
        usedSm.add(matchedSm.id);
        matchedBy = 'date_amount';
        matchedByDateAmount++;
        if (!matchedSm.rawName) {
          needsReview = true;
          reviewReason = "App did not include a name. Tap above to name this person or shop.";
        } else if (dayDiff(matchedSm.date, bank.date) === 1) {
          needsReview = true;
          reviewReason = 'Matched across a 1-day difference. Tap to confirm.';
        }
      } else if (candidates.length > 1) {
        const scored = candidates
          .map((s) => ({
            s,
            score: Math.max(
              nameSimilarity(s.rawName, bankDisplayName),
              nameSimilarity(s.rawName, bankCleanDetails)
            ),
          }))
          .sort((a, b) => b.score - a.score);
        matchedSm = scored[0].s;
        usedSm.add(matchedSm.id);
        matchedBy = 'fuzzy_name';
        matchedByDateAmount++;
        if (scored[0].score < 0.35 || Math.abs(scored[0].score - scored[1].score) < 0.1) {
          needsReview = true;
          reviewReason = `${candidates.length} entries had the same date and amount. Tap to confirm.`;
        }
      }
    }

    let bestName = bankDisplayName;
    let appSource: Transaction['appSource'] = 'bank';
    const sourceNames = [bankDisplayName];
    const sourceFiles = [bank.sourceFile];
    let time: string | undefined;
    let isRawPhoneName = cleanBank.isRawPhoneName;
    let friendlySubline = cleanBank.friendlySubline;
    const collectedSnippets: PdfSnippet[] = [...bankSnippets];

    if (matchedGpay) {
      let cleanGpayName = matchedGpay.rawName || bankDisplayName;
      // Strip leaked GPay header "<phone>, <email>" if present in older sessions
      if (/\S+@\S+/.test(cleanGpayName) && /\d{8,}/.test(cleanGpayName)) {
        cleanGpayName = cleanGpayName.replace(/\s*\+?\d{8,12},?\s*\S+@\S+.*$/i, '').trim() || 'Self Transfer';
      }
      // Never let a user's own bank account label overwrite a real bank narration counterparty name
      if (isOwnBankAccountLabel(cleanGpayName) && !isOwnBankAccountLabel(bankDisplayName)) {
        cleanGpayName = bankDisplayName;
      }
      bestName = cleanGpayName;
      appSource = 'gpay';
      time = matchedGpay.time;
      isRawPhoneName = false;
      friendlySubline = `Paid via GPay (${accountLabelFor(bank.accountKey)})`;
      if (bank.direction === 'credit') {
        friendlySubline = `Received via GPay (${accountLabelFor(bank.accountKey)})`;
      }
      sourceNames.push(cleanGpayName);
      sourceFiles.push(matchedGpay.sourceFile);
      if (matchedGpay.pdfSnippet) collectedSnippets.push(matchedGpay.pdfSnippet);
    } else if (matchedSm) {
      if (matchedSm.rawName) {
        bestName = matchedSm.rawName;
        isRawPhoneName = false;
      }
      appSource = 'supermoney';
      friendlySubline =
        bank.direction === 'credit'
          ? `Received via super.money (${accountLabelFor(bank.accountKey)})`
          : `Paid via super.money (${accountLabelFor(bank.accountKey)})`;
      if (matchedSm.rawName) sourceNames.push(matchedSm.rawName);
      sourceFiles.push(matchedSm.sourceFile);
      if (matchedSm.pdfSnippet) collectedSnippets.push(matchedSm.pdfSnippet);
    } else {
      unmatchedBank++;
    }

    finalList.push(
      buildTx({
        accountKey: bank.accountKey,
        date: bank.date,
        time,
        direction: bank.direction,
        amount: bank.amount,
        balance: bank.balance,
        utr: bank.utr || matchedGpay?.utr,
        bestRawName: bestName,
        bankNarration: bankCleanDetails,
        sourceNames,
        sourceFiles,
        appSource,
        matchedBy,
        needsReview,
        reviewReason,
        isRawPhoneName,
        friendlySubline,
        pdfSnippets: collectedSnippets.length > 0 ? collectedSnippets : undefined,
      })
    );
  }

  // Phase B.5: Authoritative Monthly Credit Card Statement rows (SuperCard / HDFC / ICICI / Axis / generic)
  // Deduplicates card UPI payments against super.money & GPay while preserving Online direct-card entries!
  const isCardBillCreditText = (txt: string): boolean => {
    const low = txt.toLowerCase();
    return (
      /\b(payment\s+received|repayment|bbps|billdesk|cred|cheq|autopay|nach|neft\s+payment|imps\s+payment|bill\s+payment|thank\s+you\s+for\s+payment)\b/.test(
        low
      )
    );
  };

  for (const cc of creditCardRows) {
    const modeText = (cc.pdfSnippet?.modeText || '').trim();
    const isOnlineCardOnly = /\bonline\b/i.test(modeText);
    const snippets: PdfSnippet[] = cc.pdfSnippet ? [cc.pdfSnippet] : [];
    const sourceNames: string[] = [cc.rawName];
    const sourceFiles: string[] = [cc.sourceFile];

    let matchedGpay: RawTransaction | undefined;
    let matchedSm: RawTransaction | undefined;
    let matchedBy: Transaction['matchedBy'] = 'single';

    const matchCandidate = (cand: RawTransaction): number => {
      if (cand.accountKey !== cc.accountKey) return -1;
      if (cand.direction !== cc.direction) return -1;
      if (Math.abs(cand.amount - cc.amount) >= 0.01) return -1;
      const diff = dayDiff(cand.date, cc.date);
      if (diff > 2) return -1;
      const sim = nameSimilarity(cand.rawName, cc.rawName);
      if (isOnlineCardOnly) {
        // Never blindly merge direct Online card spends with same-amount UPI payments!
        return diff <= 1 && sim >= 0.55 ? sim + (diff === 0 ? 0.2 : 0) : -1;
      }
      if (diff === 0 && (!cand.rawName || sim >= 0.2)) return sim + 0.5;
      if (diff === 0) return 0.35; // same card, same day, same amount UPI
      if (sim >= 0.35) return sim + (diff === 1 ? 0.2 : 0);
      return -1;
    };

    const gpayCandidates = gpayRows
      .filter((g) => !usedGpay.has(g.id))
      .map((g) => ({ g, score: matchCandidate(g) }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score);
    if (gpayCandidates.length > 0) {
      matchedGpay = gpayCandidates[0].g;
      usedGpay.add(matchedGpay.id);
      matchedBy = 'date_amount';
      matchedByDateAmount++;
      if (matchedGpay.rawName) sourceNames.push(matchedGpay.rawName);
      sourceFiles.push(matchedGpay.sourceFile);
      if (matchedGpay.pdfSnippet) snippets.push(matchedGpay.pdfSnippet);
    }

    const smCandidates = smRows
      .filter((s) => !usedSm.has(s.id))
      .map((s) => ({ s, score: matchCandidate(s) }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score);
    if (smCandidates.length > 0) {
      matchedSm = smCandidates[0].s;
      usedSm.add(matchedSm.id);
      if (!matchedGpay) {
        matchedBy = 'date_amount';
        matchedByDateAmount++;
      }
      if (matchedSm.rawName) sourceNames.push(matchedSm.rawName);
      sourceFiles.push(matchedSm.sourceFile);
      if (matchedSm.pdfSnippet) snippets.push(matchedSm.pdfSnippet);
    }

    const isBillRepayment = cc.direction === 'credit' && isCardBillCreditText(`${cc.rawName} ${cc.rawDetails}`);
    const appSource: Transaction['appSource'] =
      matchedGpay && matchedSm ? 'both' : matchedGpay ? 'gpay' : matchedSm ? 'supermoney' : 'bank';

    let bestName = cc.rawName;
    if (
      matchedGpay?.rawName &&
      matchedGpay.rawName.length > bestName.length &&
      !/\S+@\S+/.test(matchedGpay.rawName) &&
      !isOwnBankAccountLabel(matchedGpay.rawName)
    ) {
      bestName = matchedGpay.rawName;
    } else if (matchedSm?.rawName && matchedSm.rawName.length > bestName.length) {
      bestName = matchedSm.rawName;
    }

    let friendlySubline = modeText ? `Card payment (${modeText})` : 'Card statement entry';
    if (cc.direction === 'credit') {
      friendlySubline = isBillRepayment
        ? 'Card bill repayment'
        : modeText
          ? `Refund / reversal (${modeText})`
          : 'Refund / reversal on card';
    } else if (matchedGpay && matchedSm) {
      friendlySubline = `Card UPI via GPay & super.money`;
    } else if (matchedGpay) {
      friendlySubline = `Card UPI via GPay`;
    } else if (matchedSm) {
      friendlySubline = `Card UPI via super.money`;
    }

    finalList.push(
      buildTx({
        accountKey: cc.accountKey,
        date: cc.date,
        time: matchedGpay?.time,
        direction: cc.direction,
        amount: cc.amount,
        utr: cc.utr || matchedGpay?.utr,
        bestRawName: bestName,
        bankNarration: cc.rawDetails,
        sourceNames,
        sourceFiles,
        appSource,
        matchedBy,
        friendlySubline,
        pdfSnippets: snippets.length > 0 ? snippets : undefined,
        forceSelf: isBillRepayment,
        skipCcRepayCheck: true,
      })
    );
  }

  // Phase C: Remaining GPay rows (e.g. RuPay CC)
  const remainingGpay = gpayRows.filter((g) => !usedGpay.has(g.id));
  const bankAccountsImported = new Set(bankRows.map((b) => b.accountKey));

  for (const g of remainingGpay) {
    const smMatch = smRows.find(
      (s) =>
        !usedSm.has(s.id) &&
        s.accountKey === g.accountKey &&
        s.direction === g.direction &&
        Math.abs(s.amount - g.amount) < 0.01 &&
        dayDiff(s.date, g.date) <= 1 &&
        (!s.rawName || nameSimilarity(s.rawName, g.rawName) >= 0.25 || dayDiff(s.date, g.date) === 0)
    );

    if (smMatch) {
      usedSm.add(smMatch.id);
      matchedByDateAmount++;
      finalList.push(
        buildTx({
          accountKey: g.accountKey,
          date: g.date,
          time: g.time,
          direction: g.direction,
          amount: g.amount,
          utr: g.utr,
          bestRawName: g.rawName || smMatch.rawName,
          bankNarration: g.accountRaw || '',
          sourceNames: [g.rawName, smMatch.rawName],
          sourceFiles: [g.sourceFile, smMatch.sourceFile],
          appSource: 'both',
          matchedBy: 'date_amount',
          friendlySubline: `GPay & super.money (${accountLabelFor(g.accountKey)})`,
          pdfSnippets: [g.pdfSnippet, smMatch.pdfSnippet].filter(Boolean) as PdfSnippet[],
        })
      );
    } else {
      finalList.push(
        buildTx({
          accountKey: g.accountKey,
          date: g.date,
          time: g.time,
          direction: g.direction,
          amount: g.amount,
          utr: g.utr,
          bestRawName: g.rawName,
          bankNarration: g.accountRaw || '',
          sourceNames: [g.rawName],
          sourceFiles: [g.sourceFile],
          appSource: 'gpay',
          matchedBy: 'single',
          needsReview: bankAccountsImported.has(g.accountKey),
          reviewReason: bankAccountsImported.has(g.accountKey)
            ? 'In GPay but outside your imported bank statement dates.'
            : undefined,
          friendlySubline:
            g.direction === 'credit'
              ? `Received via GPay (${accountLabelFor(g.accountKey)})`
              : `Paid via GPay (${accountLabelFor(g.accountKey)})`,
          pdfSnippets: g.pdfSnippet ? [g.pdfSnippet] : undefined,
        })
      );
    }
  }

  for (const s of smRows) {
    if (usedSm.has(s.id)) continue;
    finalList.push(
      buildTx({
        accountKey: s.accountKey,
        date: s.date,
        direction: s.direction,
        amount: s.amount,
        bestRawName: s.rawName || `Unnamed (${accountLabelFor(s.accountKey)})`,
        bankNarration: s.accountRaw || '',
        sourceNames: s.rawName ? [s.rawName] : [],
        sourceFiles: [s.sourceFile],
        appSource: 'supermoney',
        matchedBy: 'single',
        needsReview: !s.rawName || bankAccountsImported.has(s.accountKey),
        reviewReason: !s.rawName
          ? 'App did not include a name. Tap above to name this person or shop.'
          : bankAccountsImported.has(s.accountKey)
            ? 'In super.money but outside your imported bank statement dates.'
            : undefined,
        friendlySubline:
          s.direction === 'credit'
            ? `Received via super.money (${accountLabelFor(s.accountKey)})`
            : `Paid via super.money (${accountLabelFor(s.accountKey)})`,
        pdfSnippets: s.pdfSnippet ? [s.pdfSnippet] : undefined,
      })
    );
  }

  finalList.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    if ((a.time || '') !== (b.time || '')) return (b.time || '').localeCompare(a.time || '');
    return b.amount - a.amount;
  });

  return {
    rawTransactions: dedupedRaw,
    transactions: finalList,
    balanceGaps,
    stats: {
      total: finalList.length,
      matchedByUtr,
      matchedByDateAmount,
      unmatchedBank,
      needsReview: finalList.filter((t) => t.needsReview).length,
      autoSelfTagged: finalList.filter((t) => t.tag === 'self').length,
      skippedDuplicates,
      preservedEdits,
    },
  };
}
