import type { PdfSnippet, RawTransaction } from '../../types';
import type { PdfRow } from '../pdfReader';
import { expandKnownMerchantName } from './sbiParser';
import {
  cleanDisplayName,
  extractUTR,
  formatINR,
  hashId,
  normalizeAccountKey,
  parseAmount,
  parseAnyDate,
} from '../utils';

interface CcCols {
  dateX: number;
  modeX: number; // -1 if no Mode column
  descX: number;
  amountX: number;
}

function detectCcAccount(fullText: string, fileName: string): { accountKey: string; accountRaw: string } {
  const hint = `${fileName}\n${fullText.slice(0, 2500)}`.toLowerCase();
  if (hint.includes('supercard') || (hint.includes('utkarsh') && hint.includes('super.money'))) {
    return { accountKey: 'RUPAY_CC', accountRaw: 'RuPay CC (SuperCard)' };
  }
  if (hint.includes('rupay')) {
    return { accountKey: 'RUPAY_CC', accountRaw: 'RuPay CC' };
  }
  if (hint.includes('hdfc') && hint.includes('card')) return { accountKey: 'HDFC_CC', accountRaw: 'HDFC Card' };
  if (hint.includes('icici') && hint.includes('card')) return { accountKey: 'ICICI_CC', accountRaw: 'ICICI Card' };
  if (hint.includes('axis') && hint.includes('card')) return { accountKey: 'AXIS_CC', accountRaw: 'Axis Card' };
  if (hint.includes('sbi card')) return { accountKey: 'SBI_CC', accountRaw: 'SBI Card' };
  if (hint.includes('onecard')) return { accountKey: 'ONE_CARD', accountRaw: 'OneCard' };
  return { accountKey: normalizeAccountKey(hint, 'CREDIT_CARD'), accountRaw: 'Credit Card' };
}

function isCcFooterNoise(text: string): boolean {
  const low = text.toLowerCase().trim();
  return (
    !low ||
    /^\d+\s*\/\s*\d+$/.test(low) ||
    low.startsWith('page ') ||
    low.includes('utkarsh small finance bank') ||
    low.includes('super.money') ||
    low.includes('important information') ||
    low.includes('end of statement') ||
    low.includes('rewards summary') ||
    low.includes('gst summary') ||
    low.includes('total amount due') ||
    low.includes('minimum amount due') ||
    low.includes('all transactions') ||
    (low.includes('date') && low.includes('description') && low.includes('amount'))
  );
}

/**
 * Parses monthly Credit Card statements (SuperCard / Utkarsh / HDFC / ICICI / Axis / generic).
 *
 * CRITICAL CREDIT CARD SIGN CONVENTION:
 * - Negative amount (e.g. "- ₹774.00", "-22,242.00") or trailing "CR" => CREDIT (refund, reversal, or bill repayment reducing the bill!)
 * - Positive amount (e.g. "₹10.00", "₹2,159.32") without "-" => DEBIT (purchase / spend adding to the bill!)
 */
export function parseCreditCardPdf(rows: PdfRow[], fileName: string): {
  transactions: RawTransaction[];
  skippedFailed: number;
  failedRows: RawTransaction[];
} {
  const fullText = rows.slice(0, 60).map((r) => r.text).join('\n');
  const { accountKey, accountRaw } = detectCcAccount(fullText, fileName);

  // Locate the "All Transactions" table header (skips Page 1 summary boxes!)
  let headerIdx = -1;
  let cols: CcCols | null = null;
  for (let i = 0; i < rows.length; i++) {
    const low = rows[i].text.toLowerCase();
    if (
      low.includes('date') &&
      (low.includes('description') || low.includes('transaction details') || low.includes('merchant') || low.includes('particular')) &&
      low.includes('amount')
    ) {
      headerIdx = i;
      const findX = (kws: string[]) => {
        const item = rows[i].items.find((it) => {
          const t = it.text.toLowerCase();
          return kws.some((k) => t.includes(k));
        });
        return item ? item.x : -1;
      };
      const dateX = findX(['date']);
      const modeX = findX(['mode', 'type']);
      const descX = findX(['description', 'transaction', 'merchant', 'particular']);
      const amountX = findX(['amount']);
      if (dateX >= 0 && descX >= 0 && amountX >= 0) {
        cols = { dateX, modeX, descX, amountX };
      }
      break;
    }
  }

  const startIdx = headerIdx >= 0 ? headerIdx + 1 : 0;
  const transactions: RawTransaction[] = [];

  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i];
    if (isCcFooterNoise(r.text)) continue;

    let dateStr = '';
    let modeStr = '';
    let descStr = '';
    let amountStr = '';

    if (cols) {
      const mDateMode = cols.modeX > cols.dateX ? (cols.dateX + cols.modeX) / 2 : (cols.dateX + cols.descX) / 2;
      const mModeDesc = cols.modeX > cols.dateX ? (cols.modeX + cols.descX) / 2 : mDateMode;
      const mDescAmt = cols.amountX - 35;

      const dParts: string[] = [];
      const mParts: string[] = [];
      const descParts: string[] = [];
      const amtParts: string[] = [];

      for (const it of r.items) {
        const trimmed = it.text.trim();
        const isLoneSignOrCurrency = it.x >= cols.amountX - 80 && /^[-−–₹]+$/.test(trimmed);
        if (it.x >= mDescAmt || isLoneSignOrCurrency) amtParts.push(it.text);
        else if (cols.modeX > cols.dateX && it.x >= mDateMode && it.x < mModeDesc) mParts.push(it.text);
        else if (it.x < mDateMode) dParts.push(it.text);
        else descParts.push(it.text);
      }

      dateStr = dParts.join(' ').trim();
      modeStr = mParts.join(' ').trim();
      descStr = descParts.join(' ').trim();
      amountStr = amtParts.join(' ').trim();
    } else {
      // Regex fallback: "2nd Nov, 2026 [Online|UPI] Description... [- ₹774.00]"
      const m = r.text.match(
        /^(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+\d{2,4}|\d{2}[-/]\d{2}[-/]\d{2,4})\s+(?:(Online|UPI|POS|EMI|ATM|Reversal|Repayment)\s+)?(.+?)\s+([-−–]?\s*₹?\s*[\d,]+\.\d{2}(?:\s*(?:CR|DR))?)$/i
      );
      if (!m) continue;
      dateStr = m[1];
      modeStr = m[2] || '';
      descStr = m[3];
      amountStr = m[4];
    }

    const parsedDate = parseAnyDate(dateStr);
    if (!parsedDate) continue;

    const rawAmtNorm = amountStr.replace(/[\u2212\u2013]/g, '-').trim();
    const numVal = parseAmount(rawAmtNorm);
    if (numVal === null || numVal === 0) continue;

    // Credit card sign rule: negative OR CR => credit (refund / reversal / repayment)
    const isCredit =
      rawAmtNorm.includes('-') ||
      numVal < 0 ||
      /\bCR\b/i.test(rawAmtNorm);
    const direction: 'debit' | 'credit' = isCredit ? 'credit' : 'debit';
    const amount = Math.abs(numVal);

    const cleanedDesc = expandKnownMerchantName(cleanDisplayName(descStr || 'Card Transaction'));
    const utr = extractUTR(descStr);

    const pdfSnippet: PdfSnippet = {
      fileName,
      page: r.page,
      format: 'credit_card_row',
      dateText: dateStr,
      lines: [descStr || cleanedDesc],
      debitText: direction === 'debit' ? formatINR(amount) : undefined,
      creditText: direction === 'credit' ? formatINR(amount) : undefined,
      accountText: accountRaw,
      modeText: modeStr || undefined,
    };

    const idSeed = `cc|${accountKey}|${parsedDate}|${direction}|${amount.toFixed(2)}|${modeStr}|${cleanedDesc}|${i}`;
    transactions.push({
      id: `cc_${hashId(idSeed)}`,
      source: 'credit_card',
      sourceFile: fileName,
      date: parsedDate,
      direction,
      amount,
      utr,
      rawName: cleanedDesc,
      rawDetails: modeStr ? `${modeStr}: ${descStr}` : descStr,
      accountRaw: modeStr ? `${accountRaw} (${modeStr})` : accountRaw,
      accountKey,
      status: 'SUCCESS',
      orderIndex: i,
      page: r.page,
      pdfSnippet,
    });
  }

  // If header-based detection yielded 0 rows, retry once using the pure regex fallback across ALL rows
  if (transactions.length === 0 && cols) {
    const lineRe =
      /^(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+\d{2,4}|\d{2}[-/]\d{2}[-/]\d{2,4})\s+(?:(Online|UPI|POS|EMI|ATM|Reversal|Repayment)\s+)?(.+?)\s+([-−–]?\s*₹?\s*[\d,]+\.\d{2}(?:\s*(?:CR|DR))?)$/i;
    for (let i = startIdx; i < rows.length; i++) {
      const r = rows[i];
      if (isCcFooterNoise(r.text)) continue;
      const m = r.text.match(lineRe);
      if (!m) continue;
      const [, dStr, modeStr = '', descStr, amtStr] = m;
      const parsedDate = parseAnyDate(dStr);
      const rawAmtNorm = amtStr.replace(/[\u2212\u2013]/g, '-').trim();
      const numVal = parseAmount(rawAmtNorm);
      if (!parsedDate || numVal === null || numVal === 0) continue;

      const isCredit = rawAmtNorm.includes('-') || numVal < 0 || /\bCR\b/i.test(rawAmtNorm);
      const direction: 'debit' | 'credit' = isCredit ? 'credit' : 'debit';
      const amount = Math.abs(numVal);
      const cleanedDesc = expandKnownMerchantName(cleanDisplayName(descStr));

      transactions.push({
        id: `cc_${hashId(`cc|${accountKey}|${parsedDate}|${direction}|${amount.toFixed(2)}|${modeStr}|${cleanedDesc}|${i}`)}`,
        source: 'credit_card',
        sourceFile: fileName,
        date: parsedDate,
        direction,
        amount,
        utr: extractUTR(descStr),
        rawName: cleanedDesc,
        rawDetails: modeStr ? `${modeStr}: ${descStr}` : descStr,
        accountRaw: modeStr ? `${accountRaw} (${modeStr})` : accountRaw,
        accountKey,
        status: 'SUCCESS',
        orderIndex: i,
        page: r.page,
        pdfSnippet: {
          fileName,
          page: r.page,
          format: 'credit_card_row',
          dateText: dStr,
          lines: [descStr],
          debitText: direction === 'debit' ? formatINR(amount) : undefined,
          creditText: direction === 'credit' ? formatINR(amount) : undefined,
          accountText: accountRaw,
          modeText: modeStr || undefined,
        },
      });
    }
  }

  return { transactions, skippedFailed: 0, failedRows: [] };
}
