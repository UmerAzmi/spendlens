import type { PdfSnippet, RawTransaction } from '../../types';
import type { PdfRow } from '../pdfReader';
import {
  cleanDisplayName,
  extractUTR,
  formatINR,
  getBankNameFromCode,
  hashId,
  parseAmount,
  parseAnyDate,
} from '../utils';

interface SbiCols {
  valueDateX: number;
  postDateX: number;
  detailsX: number;
  refX: number;
  debitX: number;
  creditX: number;
  balanceX: number;
}

function detectSbiColumns(rows: PdfRow[]): SbiCols | null {
  for (let idx = 0; idx < Math.min(rows.length, 60); idx++) {
    const windowRows = rows.slice(idx, Math.min(idx + 3, rows.length));
    const combinedText = windowRows.map((wr) => wr.text.toLowerCase()).join(' ');

    const hasDate =
      combinedText.includes('value date') ||
      combinedText.includes('txn date') ||
      combinedText.includes('date');
    const hasDetails =
      combinedText.includes('details') ||
      combinedText.includes('description') ||
      combinedText.includes('particulars');
    const hasMoney =
      combinedText.includes('debit') &&
      combinedText.includes('credit') &&
      combinedText.includes('balance');

    if (hasDate && hasDetails && hasMoney) {
      const allItems = windowRows.flatMap((wr) => wr.items);
      const findX = (patterns: string[]): number | undefined => {
        for (const item of allItems) {
          const t = item.text.toLowerCase().trim();
          if (t.length > 26) continue;
          if (patterns.some((p) => t === p || t.includes(p))) return item.x;
        }
        return undefined;
      };

      const valueDateX = findX(['value date', 'value', 'txn date']);
      const postDateX = findX(['post date', 'post']);
      const detailsX = findX(['details', 'description', 'particulars']);
      const refX = findX(['ref no', 'ref', 'cheque', 'chq']);
      // Match ₹ Debit / Debit and ₹ Credit / Credit carefully by using the rightmost token if symbol splits
      const debitX = findX(['debit', 'withdraw']);
      const creditX = findX(['credit', 'deposit']);
      const balanceX = findX(['balance']);

      if (detailsX !== undefined && debitX !== undefined && creditX !== undefined && balanceX !== undefined) {
        return {
          valueDateX: valueDateX ?? 20,
          postDateX: postDateX ?? (valueDateX ?? 20) + 55,
          detailsX,
          refX: refX ?? debitX - 65,
          debitX,
          creditX,
          balanceX,
        };
      }
    }
  }

  // Fallback: infer column X positions straight from actual data rows
  const dateXs: number[] = [];
  const balanceXs: number[] = [];
  const dashXs: number[] = [];
  for (const r of rows) {
    const first = r.items[0];
    if (first && /^\d{2}\/\d{2}\/\d{4}$/.test(first.text.trim())) {
      dateXs.push(first.x);
      const last = r.items[r.items.length - 1];
      if (last && /^[\d,]+\.\d{2}$/.test(last.text.trim())) {
        balanceXs.push(last.x);
      }
    }
    for (const item of r.items) {
      if (item.text.trim() === '-') dashXs.push(item.x);
    }
  }
  if (dateXs.length >= 2 && balanceXs.length >= 2) {
    const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
    const vdX = avg(dateXs);
    const balX = avg(balanceXs);
    const minDash = dashXs.length ? Math.min(...dashXs) : balX - 190;
    return {
      valueDateX: vdX,
      postDateX: vdX + 60,
      detailsX: vdX + 120,
      refX: minDash,
      debitX: minDash + 65,
      creditX: minDash + 130,
      balanceX: balX,
    };
  }

  return null;
}

function bucketX(
  x: number,
  cols: SbiCols
): 'date' | 'postDate' | 'details' | 'ref' | 'debit' | 'credit' | 'balance' {
  const m1 = (cols.valueDateX + cols.postDateX) / 2;
  const m2 = (cols.postDateX + cols.detailsX) / 2;
  const m3 = cols.refX - 18;
  const m4 = (cols.refX + cols.debitX) / 2;
  const m5 = (cols.debitX + cols.creditX) / 2;
  const m6 = (cols.creditX + cols.balanceX) / 2;

  if (x < m1) return 'date';
  if (x < m2) return 'postDate';
  if (x < m3) return 'details';
  if (x < m4) return 'ref';
  if (x < m5) return 'debit';
  if (x < m6) return 'credit';
  return 'balance';
}

function isSbiBoilerplate(text: string): boolean {
  const low = text.toLowerCase().trim();
  return (
    !low ||
    low.includes('statement summary') ||
    low.includes('page no') ||
    low.includes('this is a computer generated') ||
    low.includes('please do not share your atm') ||
    (low.includes('state bank of india') && low.includes('branch')) ||
    low.includes('account statement') ||
    (low.includes('value date') && low.includes('debit') && low.includes('balance')) ||
    (low.includes('cheque no') && low.includes('debit')) ||
    (low.includes('ref no/') && low.includes('cheque')) ||
    low === 'balance' ||
    low === 'balan' ||
    low === 'no' ||
    low === 'cheque no' ||
    low === 'value date' ||
    low === 'post date' ||
    low === 'details'
  );
}

/**
 * Semantic boundary helpers for vertically-centered PDF cells!
 * When a bank PDF centers the Date/Debit/Credit/Balance vertically inside a 3-line cell,
 * Line 1 (e.g. "ATM WDL ATM CASH" or "WDL TFR") sits ABOVE the anchor row.
 */
function isTopRowPrefixLine(text: string): boolean {
  return /^(?:WDL\s+TFR|DEP\s+TFR|ATM\s+WDL|ATM\s+CASH|CASH\s+WDL|CASH\s+DEP|BY\s+TRANSFER|TO\s+TRANSFER|INTEREST\s+CREDIT|SMS\s+CHRG|DEBIT\s+CARD\s+AMC|ANNUAL\s+FEE)\b/i.test(
    text.trim()
  );
}

function isDetailBodyStartLine(text: string): boolean {
  return /^(?:UPI\/(?:DR|CR)|IMPS\/|NEFT[*:/\s]|RTGS[*:/\s]|ACH|ECS|NACH|CHQ\s+)/i.test(
    text.trim()
  );
}

function isBranchStampLine(text: string): boolean {
  return /^\d{9,16}\s+AT\s+\d+\b/i.test(text.trim());
}

function isSummaryFooterLine(text: string): boolean {
  const low = text.toLowerCase().trim();
  return (
    /^(?:dr\.?\s*count\b|cr\.?\s*count\b|total\s+debits?\b|total\s+credits?\b|statement\s+summary\b|generated\s+on\b|\*+\s*end\s+of\s+statement|unless\s+a\s+constituent|computer\s+generated\s+statement|transaction\s+summary\b)/i.test(
      low
    ) ||
    (low.includes('dr count') && low.includes('cr count'))
  );
}

/**
 * Anchors a bank narration at its real transfer token, stripping any leading
 * orphan branch name / stamp leaked from a previous row (e.g. "CITY(EAST) WDL TFR UPI/DR/...").
 */
function stripLeadingOrphanPrefix(text: string): string {
  const t = text.trim();
  const noFooter = t
    .replace(/\s+(?:Dr\.?\s*Count|Cr\.?\s*Count|Total\s+Debits?|Total\s+Credits?|Statement\s+Summary|\*+\s*End\s+of\s+Statement)\b.*$/i, '')
    .trim();
  let s = noFooter
    .replace(/^\d{9,16}\s+AT\s+\d+\s+[A-Z0-9().\-\s]{2,32}?\s+(?=(?:WDL|DEP|UPI|IMPS|ATM|CASH|NEFT|RTGS|INTEREST|BY\s+TRANSFER|TO\s+TRANSFER)\b)/i, '')
    .trim();
  const tfrIdx = s.search(/\b(?:WDL|DEP)\s+TFR\b/i);
  if (tfrIdx > 0 && tfrIdx <= 48 && !s.slice(0, tfrIdx).includes('/')) {
    s = s.slice(tfrIdx).trim();
  } else if (tfrIdx === -1) {
    const tokenIdx = s.search(
      /\b(?:UPI\/(?:DR|CR)\/\d{6,12}|IMPS\/\d{6,12}|(?:NEFT|RTGS)\*|ATM\s+(?:WDL|CASH)|CASH\s+(?:WDL|DEP)|INTEREST\s+CREDIT)\b/i
    );
    if (tokenIdx > 0 && tokenIdx <= 60 && !s.slice(0, tokenIdx).includes('/')) {
      s = s.slice(tokenIdx).trim();
    }
  }
  s = s.replace(/\b(UPI\/(?:DR|CR)\/)(\d{5,7})\s+(\d{5,7})\//i, '$1$2$3/');
  return s;
}

function stripEmbeddedMoneyColumns(text: string): string {
  return text
    .replace(/\s*(?:-\s+)+[\d,]+\.\d{2}(?:\s+(?:-\s+)?[\d,]+\.\d{2})+/g, '')
    .replace(/\s+-\s+[\d,]+\.\d{2}\s+-/g, '')
    .replace(/\s+[\d,]+\.\d{2}\s+[\d,]+\.\d{2}\s*$/g, '')
    .replace(/\s+(?:WDL|DEP)\s*$/i, '')
    .replace(/\s+(?:Balan(?:ce)?|Ref\s*No)\s*$/i, '')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

const TRUNCATED_MERCHANT_MAP: Array<[RegExp, string]> = [
  [/^blue\s*dar(?:t)?$/i, 'Blue Dart'],
  [/^amazon\s*p(?:ay)?$/i, 'Amazon Pay'],
  [/^amazon\s*s(?:eller|hopping)?$/i, 'Amazon'],
  [/^amazon$/i, 'Amazon'],
  [/^swiggy\s*i(?:nstamart)?$/i, 'Swiggy Instamart'],
  [/^swiggy$/i, 'Swiggy'],
  [/^zomato$/i, 'Zomato'],
  [/^zepto\s*(?:ma|market)?$/i, 'Zepto'],
  [/^blinkit$/i, 'Blinkit'],
  [/^big\s*baske(?:t)?$/i, 'BigBasket'],
  [/^flipkart/i, 'Flipkart'],
  [/^indigo\s*air/i, 'IndiGo Airlines'],
  [/^eatclub/i, 'EatClub'],
  [/^myntra/i, 'Myntra'],
  [/^ajio$/i, 'Ajio'],
  [/^meesho/i, 'Meesho'],
  [/^nykaa/i, 'Nykaa'],
  [/^dmart|^d\s*mart/i, 'DMart'],
  [/^phone\s*pe/i, 'PhonePe'],
  [/^paytm$/i, 'Paytm'],
  [/^google\s*(?:p|pay|play|indi)/i, 'Google'],
  [/^jio\s*hot(?:st|star)?/i, 'JioHotstar'],
  [/^hotstar/i, 'JioHotstar'],
  [/^netflix/i, 'Netflix'],
  [/^spotify/i, 'Spotify'],
  [/^youtube/i, 'YouTube'],
  [/^uber\s*(?:ind|india)?$/i, 'Uber'],
  [/^ola\s*(?:cabs|elec)?$/i, 'Ola'],
  [/^rapido/i, 'Rapido'],
  [/^irctc/i, 'IRCTC'],
  [/^book\s*my\s*sh/i, 'BookMyShow'],
  [/^xpress\s*be/i, 'XpressBees'],
  [/^delhiver/i, 'Delhivery'],
  [/^airtel/i, 'Airtel'],
  [/^apollo\s*p/i, 'Apollo Pharmacy'],
  [/^medplus/i, 'MedPlus'],
  [/^domino/i, "Domino's"],
  [/^mcdonald/i, "McDonald's"],
  [/^starbuck/i, 'Starbucks'],
  [/^ms\s+hsd\s+a/i, 'HSD Auto Care (Fuel)'],
  [/^reliance\s*r/i, 'Reliance Retail'],
  [/^jio\s*(?:fib|mart|pre|pos)/i, 'Jio'],
];

export function expandKnownMerchantName(name: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return trimmed;
  for (const [pattern, expanded] of TRUNCATED_MERCHANT_MAP) {
    if (pattern.test(trimmed)) return expanded;
  }
  return trimmed;
}

function formatNumericUpiName(
  raw: string,
  bankName?: string,
  handle?: string
): { name: string; isRawPhoneName: boolean } {
  const digitsOnly = raw.replace(/\D/g, '');
  const handleDigits = (handle || '').replace(/\D/g, '');
  const bestDigits = handleDigits.length >= 10 ? handleDigits : digitsOnly;
  if (bestDigits.length >= 6 && /^\d+$/.test(raw.replace(/\s/g, ''))) {
    const last4 = bestDigits.slice(-4);
    const suffix = bankName ? ` (${bankName})` : '';
    return {
      name: `UPI ****${last4}${suffix}`,
      isRawPhoneName: true,
    };
  }
  return { name: expandKnownMerchantName(cleanDisplayName(raw)), isRawPhoneName: false };
}

/**
 * Cleans ATM location strings like "1234567890 SAMPLE RD. MAIN CITY W" -> "Sample Rd. Main City"
 */
function cleanAtmLocation(raw: string): string | undefined {
  const cleaned = raw
    .replace(/\b(?:ATM\s+WDL|ATM\s+CASH|CASH\s+WDL|WDL\s+TFR|DEP\s+TFR|WDL|TFR)\b/gi, '')
    .replace(/\b\d{8,16}\b/g, '')
    .replace(/\s+AT\s+\d+.*$/i, '')
    .replace(/\s+Balan(?:ce)?$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 3) return undefined;
  return cleanDisplayName(cleaned.slice(0, 42));
}

/**
 * Detects ATM cash withdrawals even when vertically shifted rows stripped "ATM WDL"
 * (for example legacy sessions showing "<10-digit ATM ref> SAMPLE RD. MAIN CITY...").
 */
export function isAtmWithdrawalText(text: string): boolean {
  const low = (text || '').toLowerCase();
  if (/atm\s*(?:wdl|cash|withdr)|cash\s*wdl|wdl\s*atm/.test(low)) return true;
  // Classic SBI ATM narration remnant: 9-12 digit ATM txn id followed by road/branch words (no UPI/IMPS)
  if (!low.includes('upi/') && !low.includes('imps/') && !low.includes('neft') && /^\d{9,12}\s+[a-z].*(?:\brd\.?|\broad|\bstation|\bsector|\bstreet|\bavenue|\bwest|\beast|\bnagar|\bplaza|\bmarket|\bmall|\bbranch|\bwd\b|\bwdl\b)/i.test(text.trim())) {
    return true;
  }
  return false;
}

/**
 * Extracts a clean, human-readable counterparty name & friendly subline from bank narrations.
 */
export function extractSbiNameAndUtr(detailsRaw: string): {
  name: string;
  utr?: string;
  cleanedDetails: string;
  isRawPhoneName?: boolean;
  friendlySubline?: string;
} {
  let cleaned = stripLeadingOrphanPrefix(stripEmbeddedMoneyColumns(detailsRaw));
  const stripped = cleaned.replace(/^(?:WDL|DEP)\s+TFR\s+/i, '').trim();
  // Remove trailing branch stamp and any leaked summary footer
  const withoutBranch = stripEmbeddedMoneyColumns(
    stripped
      .replace(/\s+\d{9,16}\s+AT\s+\d+.*$/i, '')
      .replace(/\s+(?:Dr\.?\s*Count|Cr\.?\s*Count|Total\s+Debits?|Total\s+Credits?)\b.*$/i, '')
      .trim()
  );
  // Remove trailing leaked fragments like " Wd", " Wdl", " Wdl Tfr", " Dep", " Balan"
  const tidy = withoutBranch
    .replace(/\s+(?:Wd|Wdl|Wdl\s+Tfr|Dep\s+Tfr|Balan(?:ce)?)\s*$/i, '')
    .trim();

  const utr = extractUTR(tidy) || extractUTR(cleaned);

  // ATM Cash Withdrawal (check BEFORE generic UPI/fallback!)
  if (isAtmWithdrawalText(tidy) || isAtmWithdrawalText(cleaned)) {
    const loc = cleanAtmLocation(tidy);
    return {
      name: 'ATM Cash Withdrawal',
      utr,
      cleanedDetails: tidy,
      friendlySubline: loc ? `ATM cash withdrawal, ${loc}` : 'ATM cash withdrawal',
    };
  }

  // UPI/DR/600000000001/NAME/BANK/handle/note
  const upiParts = tidy.match(
    /^UPI\/(DR|CR)\/\d{12}\/([^/]+)(?:\/([^/]*))?(?:\/([^/]*))?(?:\/([^/]*))?/i
  );
  if (upiParts) {
    const rawDir = upiParts[1].toUpperCase();
    const rawCounterparty = (upiParts[2] || '').trim();
    const bankCode = (upiParts[3] || '').trim();
    const handle = (upiParts[4] || '').trim();
    const bankName = getBankNameFromCode(bankCode);

    if (
      handle.toLowerCase().includes('supercard') ||
      (rawCounterparty.toLowerCase() === 'utkarsh' && bankCode.toUpperCase() === 'UTKS')
    ) {
      return {
        name: 'Utkarsh SuperCard Repayment',
        utr,
        cleanedDetails: tidy,
        friendlySubline: 'Credit card bill payment via UPI',
      };
    }

    const fmt = formatNumericUpiName(rawCounterparty || handle || 'UPI Transfer', bankName, handle);
    const subParts = [rawDir === 'CR' ? 'Received via UPI' : 'Paid via UPI'];
    if (bankName) subParts.push(bankName);
    else if (bankCode && /^[A-Z]{4}$/i.test(bankCode)) subParts.push(bankCode.toUpperCase());

    return {
      name: fmt.name,
      utr,
      cleanedDetails: tidy,
      isRawPhoneName: fmt.isRawPhoneName,
      friendlySubline: subParts.join(', '),
    };
  }

  // IMPS/626900639975/ICI-XX543-NAME/IMPS Tran
  const impsMatch = tidy.match(/^IMPS\/\d{12}\/([^/]+)/i);
  if (impsMatch) {
    const seg = impsMatch[1].trim();
    const parts = seg.split('-').map((p) => p.trim()).filter(Boolean);
    const bankName = getBankNameFromCode(parts[0]);
    const candidate = parts.length >= 3 ? parts.slice(2).join(' ') : parts[parts.length - 1] || seg;
    return {
      name: cleanDisplayName(candidate),
      utr,
      cleanedDetails: tidy,
      friendlySubline: bankName ? `IMPS transfer, ${bankName}` : 'IMPS transfer',
    };
  }

  // NEFT / RTGS: "NEFT*BARC0INBBIR*001ONCF262434607*COMPANY NAME" (handles spaces inside ref and wrapped lines)
  const neftStar = tidy.match(/^(NEFT|RTGS)\s*\*\s*([A-Z0-9]{4}[A-Z0-9]*)\s*\*\s*([^*]+?)\s*\*\s*(.+)$/i);
  if (neftStar) {
    const method = neftStar[1].toUpperCase();
    const ifsc = neftStar[2].trim().toUpperCase();
    const refClean = neftStar[3].replace(/\s+/g, '').trim();
    const rawParty = neftStar[4].replace(/\s+/g, ' ').trim();
    const bankName = getBankNameFromCode(ifsc.slice(0, 4));
    const isDep = /^DEP\s+TFR/i.test(cleaned);
    const isWdl = /^WDL\s+TFR/i.test(cleaned);
    const dirWord = isDep ? 'credit' : isWdl ? 'debit' : 'transfer';
    return {
      name: expandKnownMerchantName(cleanDisplayName(rawParty)),
      utr: utr || refClean,
      cleanedDetails: tidy,
      friendlySubline: bankName ? `${method} ${dirWord}, ${bankName}` : `${method} ${dirWord}`,
    };
  }

  // Fallback slash-separated NEFT / RTGS
  const neftMatch = tidy.match(/^(NEFT|RTGS)[*:/\s]+(?:[^/]*\/){0,2}([^/]+)/i);
  if (neftMatch) {
    const segs = neftMatch[2].split('*').map((s) => s.trim()).filter(Boolean);
    const lastSeg = segs.length >= 2 ? segs[segs.length - 1] : neftMatch[2].replace(/\*/g, ' ');
    return {
      name: cleanDisplayName(lastSeg),
      utr,
      cleanedDetails: tidy,
      friendlySubline: `${neftMatch[1].toUpperCase()} transfer`,
    };
  }

  // Guard against bare WDL TFR / DEP TFR leftovers
  if (/^(?:WDL|DEP)\s+TFR$/i.test(tidy) || !tidy) {
    return {
      name: /^DEP/i.test(cleaned) ? 'Bank Credit (Check PDF)' : 'Bank Debit (Check PDF)',
      utr,
      cleanedDetails: cleaned,
      friendlySubline: 'Description missing in bank statement',
    };
  }

  if (/interest\s*credit/i.test(tidy)) {
    return {
      name: 'Interest Credit',
      utr,
      cleanedDetails: tidy,
      friendlySubline: 'Bank savings interest',
    };
  }
  if (/cash\s*dep/i.test(tidy)) {
    return {
      name: 'Cash Deposit',
      utr,
      cleanedDetails: tidy,
      friendlySubline: 'Cash deposited to account',
    };
  }
  if (/sms\s*chrg|charges|annual\s*fee|maintenance/i.test(tidy)) {
    return {
      name: cleanDisplayName(tidy.slice(0, 38)),
      utr,
      cleanedDetails: tidy,
      friendlySubline: 'Bank charge or fee',
    };
  }

  // Pure branch stamp remnant (e.g. old broken row containing only "0000000000001 AT 10001 CITY(EAST) Balan")
  if (/^\d{9,16}\s+AT\s+\d+/i.test(tidy)) {
    return {
      name: 'Bank Entry (Check PDF)',
      utr,
      cleanedDetails: tidy,
      friendlySubline: 'Missing description in bank statement',
    };
  }

  return {
    name: expandKnownMerchantName(cleanDisplayName(tidy.slice(0, 44))),
    utr,
    cleanedDetails: tidy,
    friendlySubline: 'Bank transaction',
  };
}

interface ParsedRowBuckets {
  page: number;
  y: number;
  dateText: string;
  parsedDate: string | null;
  detailText: string;
  refText: string;
  debit?: number;
  credit?: number;
  balance?: number;
}

/**
 * MATHEMATICAL BALANCE-DELTA DIRECTION VERIFIER!
 * Runs across consecutive bank rows in chronological order (oldest -> newest).
 * If prevBalance + amount == currBalance (within 0.05), row is 100% mathematically a CREDIT.
 * If prevBalance - amount == currBalance (within 0.05), row is 100% mathematically a DEBIT.
 * Guarantees NEFT/IMPS/UPI salary credits can NEVER be misclassified as debits!
 */
export function verifyDirectionsWithRunningBalance(txs: RawTransaction[]): {
  transactions: RawTransaction[];
  verifiedCount: number;
  correctedCount: number;
} {
  if (txs.length < 2) return { transactions: txs, verifiedCount: 0, correctedCount: 0 };

  // Infer whether this file is listed oldest-first or newest-first
  const isAscending = txs[0].date <= txs[txs.length - 1].date;
  const chrono = isAscending ? [...txs] : [...txs].reverse();

  let verifiedCount = 0;
  let correctedCount = 0;

  for (let i = 1; i < chrono.length; i++) {
    const prev = chrono[i - 1];
    const curr = chrono[i];
    if (prev.balance === undefined || curr.balance === undefined) continue;

    const delta = Number((curr.balance - prev.balance).toFixed(2));
    if (Math.abs(Math.abs(delta) - curr.amount) <= 0.05) {
      const trueDir: 'debit' | 'credit' = delta > 0 ? 'credit' : 'debit';
      verifiedCount++;
      if (curr.direction !== trueDir) {
        curr.direction = trueDir;
        correctedCount++;
        if (curr.pdfSnippet) {
          curr.pdfSnippet = {
            ...curr.pdfSnippet,
            debitText: trueDir === 'debit' ? formatINR(curr.amount) : undefined,
            creditText: trueDir === 'credit' ? formatINR(curr.amount) : undefined,
          };
        }
        // Regenerate stable ID consistent with true direction
        const idSeed = `sbi|${curr.date}|${trueDir}|${curr.amount.toFixed(2)}|${curr.utr || curr.rawDetails}|${curr.balance}`;
        curr.id = `sbi_${hashId(idSeed)}`;
      }
    }
  }

  return {
    transactions: isAscending ? chrono : chrono.reverse(),
    verifiedCount,
    correctedCount,
  };
}

/**
 * Parses SBI PDF statements with vertically-centered cell support!
 * Correctly handles lines that sit ABOVE the date anchor (like "ATM WDL ATM CASH" or "WDL TFR")
 * AND lines that sit BELOW the anchor (like location lines or branch stamps).
 */
export function parseSbiPdf(rows: PdfRow[], fileName: string): {
  transactions: RawTransaction[];
  skippedFailed: number;
} {
  const cols = detectSbiColumns(rows);
  const transactions: RawTransaction[] = [];

  if (cols) {
    // Group rows by page so Y coordinates are always comparable
    const byPage = new Map<number, ParsedRowBuckets[]>();
    let currentPage = -1;
    let inSummaryFooter = false;
    for (const r of rows) {
      if (r.page !== currentPage) {
        currentPage = r.page;
        inSummaryFooter = false;
      }
      if (isSummaryFooterLine(r.text)) {
        inSummaryFooter = true;
        continue;
      }
      if (inSummaryFooter) {
        const lowCheck = r.text.toLowerCase();
        if (lowCheck.includes('value date') && lowCheck.includes('debit') && lowCheck.includes('balance')) {
          inSummaryFooter = false;
        } else {
          continue;
        }
      }
      if (isSbiBoilerplate(r.text)) continue;

      const buckets: Record<string, string[]> = {
        date: [],
        postDate: [],
        details: [],
        ref: [],
        debit: [],
        credit: [],
        balance: [],
      };

      for (const item of r.items) {
        const txt = item.text.trim();
        const b = bucketX(item.x, cols);
        if (b === 'details' && (txt === '-' || /^[\d,]+\.\d{2}$/.test(txt)) && item.x > cols.detailsX + 30) {
          if (txt !== '-') {
            if (item.x >= cols.balanceX - 45) buckets.balance.push(txt);
            else if (item.x >= cols.creditX - 35) buckets.credit.push(txt);
            else buckets.debit.push(txt);
          }
          continue;
        }
        buckets[b].push(txt);
      }

      const dateText = buckets.date.join(' ').trim();
      const parsedDate = parseAnyDate(dateText);
      const debitVal = parseAmount(buckets.debit.join(''));
      const creditVal = parseAmount(buckets.credit.join(''));
      const balanceVal = parseAmount(buckets.balance.join(''));
      const detailText = buckets.details.join(' ').trim();
      const refText = buckets.ref.join(' ').trim();

      if (!parsedDate && !detailText && !debitVal && !creditVal && balanceVal === null) continue;

      const pageList = byPage.get(r.page) || [];
      pageList.push({
        page: r.page,
        y: r.y,
        dateText,
        parsedDate,
        detailText,
        refText: refText === '-' ? '' : refText,
        debit: debitVal && debitVal > 0 ? debitVal : undefined,
        credit: creditVal && creditVal > 0 ? creditVal : undefined,
        balance: balanceVal !== null ? balanceVal : undefined,
      });
      byPage.set(r.page, pageList);
    }

    let order = 0;
    const sortedPages = [...byPage.keys()].sort((a, b) => a - b);

    for (const pageNum of sortedPages) {
      const pageRows = byPage.get(pageNum) || [];
      // Identify anchor row indices (rows containing a valid date in Value Date column)
      const anchorIndices: number[] = [];
      pageRows.forEach((pr, idx) => {
        if (pr.parsedDate) anchorIndices.push(idx);
      });
      if (anchorIndices.length === 0) continue;

      // Prepare detail buckets per anchor on this page
      const anchorBlocks = anchorIndices.map((aIdx) => {
        const a = pageRows[aIdx];
        return {
          page: pageNum,
          date: a.parsedDate!,
          dateText: a.dateText,
          lines: a.detailText ? [a.detailText] : [],
          refs: a.refText ? [a.refText] : [],
          debit: a.debit,
          credit: a.credit,
          balance: a.balance,
          anchorIdx: aIdx,
          anchorY: a.y,
        };
      });

      // Helper to push a line before/after inside a block in visual top-to-bottom order
      const lineRecords: Array<{ blockPos: number; rowIdx: number; text: string; ref: string; debit?: number; credit?: number; balance?: number }> = [];

      for (let rIdx = 0; rIdx < pageRows.length; rIdx++) {
        const pr = pageRows[rIdx];
        const exactAnchorPos = anchorIndices.indexOf(rIdx);
        if (exactAnchorPos >= 0) continue; // already seeded

        // Find immediate previous and next anchor on this page
        let prevPos = -1;
        let nextPos = -1;
        for (let p = 0; p < anchorIndices.length; p++) {
          if (anchorIndices[p] < rIdx) prevPos = p;
          else if (anchorIndices[p] > rIdx && nextPos === -1) nextPos = p;
        }

        let targetPos = -1;
        if (prevPos === -1) targetPos = nextPos;
        else if (nextPos === -1) targetPos = prevPos;
        else {
          const prevAnchorText = pageRows[anchorIndices[prevPos]].detailText || '';
          const nextAnchorText = pageRows[anchorIndices[nextPos]].detailText || '';
          const prevAlreadyComplete = lineRecords.some(
            (rec) => rec.blockPos === prevPos && isBranchStampLine(rec.text)
          );
          const prevAlreadyHasBody =
            isDetailBodyStartLine(prevAnchorText) ||
            lineRecords.some((rec) => rec.blockPos === prevPos && isDetailBodyStartLine(rec.text));

          const prevRowText = rIdx > 0 ? (pageRows[rIdx - 1].detailText || '') : '';
          const prevWasBranchStamp = isBranchStampLine(prevRowText);

          if (pr.detailText && isBranchStampLine(pr.detailText)) {
            targetPos = prevPos;
          } else if (
            pr.detailText &&
            prevWasBranchStamp &&
            !isTopRowPrefixLine(pr.detailText) &&
            !isDetailBodyStartLine(pr.detailText)
          ) {
            // Keep wrapped branch city line attached to the stamp above it
            targetPos = prevPos;
          } else if (
            pr.detailText &&
            isTopRowPrefixLine(pr.detailText) &&
            !isTopRowPrefixLine(nextAnchorText)
          ) {
            targetPos = nextPos;
          } else if (
            pr.detailText &&
            isDetailBodyStartLine(pr.detailText) &&
            !prevAlreadyComplete &&
            !prevAlreadyHasBody &&
            /^(?:WDL|DEP)\s+TFR\s*$/i.test(prevAnchorText.trim())
          ) {
            // Top-aligned SBI: "WDL TFR" on anchor row, "UPI/DR/..." directly below it!
            targetPos = prevPos;
          } else if (
            pr.detailText &&
            isDetailBodyStartLine(pr.detailText) &&
            (prevAlreadyComplete || prevAlreadyHasBody)
          ) {
            // Vertically-centered SBI: "UPI/DR/..." starts the NEXT anchor below!
            targetPos = nextPos;
          } else {
            const distPrev = Math.abs(pr.y - anchorBlocks[prevPos].anchorY);
            const distNext = Math.abs(anchorBlocks[nextPos].anchorY - pr.y);
            targetPos = distPrev <= distNext ? prevPos : nextPos;
          }
        }

        if (targetPos >= 0) {
          lineRecords.push({
            blockPos: targetPos,
            rowIdx: rIdx,
            text: pr.detailText,
            ref: pr.refText,
            debit: pr.debit,
            credit: pr.credit,
            balance: pr.balance,
          });
        }
      }

      // Merge lines in exact top-to-bottom rowIdx order!
      for (let bp = 0; bp < anchorBlocks.length; bp++) {
        const blk = anchorBlocks[bp];
        const items: Array<{ rowIdx: number; text: string }> = [];
        if (pageRows[blk.anchorIdx].detailText) {
          items.push({ rowIdx: blk.anchorIdx, text: pageRows[blk.anchorIdx].detailText });
        }
        for (const rec of lineRecords) {
          if (rec.blockPos !== bp) continue;
          if (rec.text) items.push({ rowIdx: rec.rowIdx, text: rec.text });
          if (rec.ref) blk.refs.push(rec.ref);
          if (blk.debit === undefined && rec.debit) blk.debit = rec.debit;
          if (blk.credit === undefined && rec.credit) blk.credit = rec.credit;
          if (blk.balance === undefined && rec.balance !== undefined) blk.balance = rec.balance;
        }
        items.sort((a, b) => a.rowIdx - b.rowIdx);
        const orderedLines = items.map((i) => stripEmbeddedMoneyColumns(i.text)).filter(Boolean);

        let debit = blk.debit ?? 0;
        let credit = blk.credit ?? 0;
        if (debit === 0 && credit === 0) continue;

        const joinedDetails = orderedLines.join(' ');
        const normalizedDetails = stripLeadingOrphanPrefix(joinedDetails);
        // Strong narration guard if column X midpoint ever slipped on an edge row
        if (debit > 0 && credit === 0 && /^(?:DEP\s+TFR|UPI\/CR|INTEREST\s+CREDIT|CASH\s+DEP)\b/i.test(normalizedDetails)) {
          credit = debit;
          debit = 0;
        } else if (credit > 0 && debit === 0 && /^(?:WDL\s+TFR|UPI\/DR|ATM\s+WDL|ATM\s+CASH|CASH\s+WDL)\b/i.test(normalizedDetails)) {
          debit = credit;
          credit = 0;
        }

        const direction = debit > 0 ? 'debit' : 'credit';
        const amount = debit > 0 ? debit : credit;
        const { name, utr, cleanedDetails } = extractSbiNameAndUtr(normalizedDetails);
        const finalUtr = utr || extractUTR(blk.refs.join(' '));

        const pdfSnippet: PdfSnippet = {
          fileName,
          page: blk.page,
          format: 'bank_table',
          dateText: blk.dateText || blk.date,
          lines: orderedLines.length > 0 ? orderedLines : [cleanedDetails],
          debitText: debit > 0 ? formatINR(debit) : undefined,
          creditText: credit > 0 ? formatINR(credit) : undefined,
          balanceText: blk.balance !== undefined ? formatINR(blk.balance) : undefined,
          accountText: 'SBI',
        };

        const idSeed = `sbi|${blk.date}|${direction}|${amount.toFixed(2)}|${finalUtr || cleanedDetails}|${blk.balance ?? ''}`;
        transactions.push({
          id: `sbi_${hashId(idSeed)}`,
          source: 'sbi',
          sourceFile: fileName,
          date: blk.date,
          direction,
          amount,
          balance: blk.balance,
          utr: finalUtr,
          rawName: name,
          rawDetails: cleanedDetails,
          accountRaw: 'SBI',
          accountKey: 'SBI',
          status: 'SUCCESS',
          orderIndex: order++,
          page: blk.page,
          pdfSnippet,
        });
      }
    }
  } else {
    // Pure text fallback
    interface FallbackBlock {
      page: number;
      date: string;
      dateText: string;
      lines: string[];
      debit?: number;
      credit?: number;
      balance?: number;
      orderIndex: number;
    }
    let current: FallbackBlock | null = null;
    const blocks: FallbackBlock[] = [];
    let order = 0;

    for (const r of rows) {
      if (isSummaryFooterLine(r.text)) {
        current = null;
        continue;
      }
      if (isSbiBoilerplate(r.text)) continue;
      const dateLead = r.text.match(/^(\d{2}\/\d{2}\/\d{4})\s+(?:\d{2}\/\d{2}\/\d{4}\s+)?(.+)$/);
      if (dateLead) {
        const parsedDate = parseAnyDate(dateLead[1]);
        if (!parsedDate) continue;
        const rest = dateLead[2];
        const moneyMatches = [...rest.matchAll(/(\d{1,3}(?:,\d{2,3})*\.\d{2})/g)].map((m) => m[1]);
        let debit: number | undefined;
        let credit: number | undefined;
        let balance: number | undefined;
        if (moneyMatches.length >= 2) {
          balance = parseAmount(moneyMatches[moneyMatches.length - 1]) ?? undefined;
          const amt = parseAmount(moneyMatches[moneyMatches.length - 2]) ?? undefined;
          if (/DEP\s+TFR|UPI\/CR|INTEREST\s+CREDIT|CASH\s+DEP/i.test(rest)) {
            credit = amt;
          } else {
            debit = amt;
          }
        }
        current = {
          page: r.page,
          date: parsedDate,
          dateText: dateLead[1],
          lines: [stripEmbeddedMoneyColumns(rest)].filter(Boolean),
          debit,
          credit,
          balance,
          orderIndex: order++,
        };
        blocks.push(current);
      } else if (current) {
        const moneyMatches = [...r.text.matchAll(/(\d{1,3}(?:,\d{2,3})*\.\d{2})/g)].map((m) => m[1]);
        if (moneyMatches.length >= 2 && current.balance === undefined) {
          current.balance = parseAmount(moneyMatches[moneyMatches.length - 1]) ?? undefined;
          const amt = parseAmount(moneyMatches[moneyMatches.length - 2]) ?? undefined;
          if (/DEP\s+TFR|UPI\/CR|INTEREST\s+CREDIT|CASH\s+DEP/i.test(current.lines.join(' '))) {
            current.credit = amt;
          } else {
            current.debit = amt;
          }
        }
        const cleanedLine = stripEmbeddedMoneyColumns(r.text);
        if (cleanedLine) current.lines.push(cleanedLine);
      }
    }

    for (const b of blocks) {
      const debit = b.debit ?? 0;
      const credit = b.credit ?? 0;
      if (debit === 0 && credit === 0) continue;
      const direction = debit > 0 ? 'debit' : 'credit';
      const amount = debit > 0 ? debit : credit;
      const { name, utr, cleanedDetails } = extractSbiNameAndUtr(b.lines.join(' '));
      const pdfSnippet: PdfSnippet = {
        fileName,
        page: b.page,
        format: 'bank_table',
        dateText: b.dateText,
        lines: b.lines,
        debitText: debit > 0 ? formatINR(debit) : undefined,
        creditText: credit > 0 ? formatINR(credit) : undefined,
        balanceText: b.balance !== undefined ? formatINR(b.balance) : undefined,
        accountText: 'SBI',
      };
      transactions.push({
        id: `sbi_${hashId(`sbi|${b.date}|${direction}|${amount.toFixed(2)}|${utr || cleanedDetails}|${b.balance ?? ''}`)}`,
        source: 'sbi',
        sourceFile: fileName,
        date: b.date,
        direction,
        amount,
        balance: b.balance,
        utr,
        rawName: name,
        rawDetails: cleanedDetails,
        accountRaw: 'SBI',
        accountKey: 'SBI',
        status: 'SUCCESS',
        orderIndex: b.orderIndex,
        page: b.page,
        pdfSnippet,
      });
    }
  }

  const verified = verifyDirectionsWithRunningBalance(transactions);
  return { transactions: verified.transactions, skippedFailed: 0 };
}
