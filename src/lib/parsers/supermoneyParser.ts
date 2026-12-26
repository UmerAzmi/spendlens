import type { RawTransaction } from '../../types';
import type { PdfRow } from '../pdfReader';
import {
  cleanDisplayName,
  formatINR,
  hashId,
  normalizeAccountKey,
  parseAmount,
  parseAnyDate,
} from '../utils';

interface SmCols {
  nameX: number;
  bankX: number;
  amountX: number;
  dateX: number;
  statusX: number;
}

function detectSmColumns(rows: PdfRow[]): SmCols | null {
  for (const r of rows) {
    const low = r.text.toLowerCase();
    if (
      low.includes('name') &&
      low.includes('bank') &&
      low.includes('amount') &&
      low.includes('date') &&
      low.includes('status')
    ) {
      const findX = (label: string, fallback: number) => {
        const found = r.items.find((i) => i.text.toLowerCase() === label || i.text.toLowerCase().includes(label));
        return found ? found.x : fallback;
      };
      return {
        nameX: findX('name', 35),
        bankX: findX('bank', 235),
        amountX: findX('amount', 325),
        dateX: findX('date', 400),
        statusX: findX('status', 495),
      };
    }
  }
  return null;
}

function bucketSm(x: number, cols: SmCols): 'name' | 'bank' | 'amount' | 'date' | 'status' {
  const m1 = (cols.nameX + cols.bankX) / 2;
  const m2 = (cols.bankX + cols.amountX) / 2;
  const m3 = (cols.amountX + cols.dateX) / 2;
  const m4 = (cols.dateX + cols.statusX) / 2;
  if (x < m1) return 'name';
  if (x < m2) return 'bank';
  if (x < m3) return 'amount';
  if (x < m4) return 'date';
  return 'status';
}

function isSmNoise(text: string): boolean {
  const low = text.toLowerCase().trim();
  return (
    !low ||
    low === 'transaction history' ||
    low.includes('powered by') ||
    low.includes('yes bank') ||
    /^\d+\s*\/\s*\d+$/.test(low) ||
    /^\d{1,2}\s+[a-z]+\s+\d{4}\s+to\s+\d{1,2}\s+[a-z]+\s+\d{4}$/i.test(low) ||
    (low.includes('name') && low.includes('bank') && low.includes('amount') && low.includes('status'))
  );
}

/**
 * Parses super.money PDF statements.
 * Handles:
 * - No UTR column (matched downstream via Date + Amount + Direction + fuzzy name)
 * - FAILED rows (counted in skippedFailed and excluded from active list)
 * - Literal "null" names
 * - Rows split across page breaks
 */
export function parseSupermoneyPdf(rows: PdfRow[], fileName: string): {
  transactions: RawTransaction[];
  skippedFailed: number;
  failedRows: RawTransaction[];
} {
  const cols = detectSmColumns(rows);
  const transactions: RawTransaction[] = [];
  const failedRows: RawTransaction[] = [];
  let skippedFailed = 0;

  if (cols) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (isSmNoise(r.text)) continue;

      const buckets: Record<string, string[]> = {
        name: [],
        bank: [],
        amount: [],
        date: [],
        status: [],
      };
      for (const item of r.items) {
        buckets[bucketSm(item.x, cols)].push(item.text);
      }

      const rawNameStr = buckets.name.join(' ').trim();
      const bankStr = buckets.bank.join(' ').trim();
      const amountStr = buckets.amount.join('').trim();
      const dateStr = buckets.date.join(' ').trim();
      const statusStr = buckets.status.join(' ').trim().toUpperCase();

      const parsedDate = parseAnyDate(dateStr);
      const signedAmount = parseAmount(amountStr);

      if (!parsedDate || signedAmount === null || signedAmount === 0) {
        // Sometimes super.money wraps a long name onto the next line with empty date/amount
        if (rawNameStr && !bankStr && !amountStr && !dateStr && transactions.length > 0) {
          const prev = transactions[transactions.length - 1];
          if (prev.page === r.page && !prev.rawName.includes(rawNameStr)) {
            prev.rawName = cleanDisplayName(`${prev.rawName} ${rawNameStr}`);
            prev.rawDetails = prev.rawName;
          }
        }
        continue;
      }

      const direction = signedAmount < 0 ? 'debit' : 'credit';
      const amount = Math.abs(signedAmount);
      const isNullName = !rawNameStr || rawNameStr.toLowerCase() === 'null';
      const cleanName = isNullName ? '' : cleanDisplayName(rawNameStr);
      const accountKey = normalizeAccountKey(bankStr, 'BANK');
      const snippet = {
        fileName,
        page: r.page,
        format: 'supermoney_row' as const,
        dateText: dateStr,
        lines: [isNullName ? 'null' : rawNameStr],
        debitText: direction === 'debit' ? formatINR(amount) : undefined,
        creditText: direction === 'credit' ? formatINR(amount) : undefined,
        accountText: bankStr,
        statusText: statusStr || 'SUCCESS',
      };

      if (statusStr.includes('FAIL')) {
        skippedFailed++;
        failedRows.push({
          id: `sm_fail_${hashId(`${parsedDate}|${amount.toFixed(2)}|${accountKey}|${cleanName}|${i}`)}`,
          source: 'supermoney',
          sourceFile: fileName,
          date: parsedDate,
          direction: 'debit',
          amount,
          rawName: cleanName || 'Unnamed',
          rawDetails: `${isNullName ? '(blank name)' : cleanName} | ${bankStr} | FAILED`,
          accountRaw: bankStr,
          accountKey,
          status: 'FAILED',
          orderIndex: i,
          page: r.page,
          pdfSnippet: snippet,
        });
        continue;
      }

      const idSeed = `sm|${parsedDate}|${direction}|${amount.toFixed(2)}|${accountKey}|${cleanName}|${i}`;
      transactions.push({
        id: `sm_${hashId(idSeed)}`,
        source: 'supermoney',
        sourceFile: fileName,
        date: parsedDate,
        direction,
        amount,
        rawName: cleanName,
        rawDetails: `${isNullName ? '(blank name)' : cleanName} | ${bankStr}`,
        accountRaw: bankStr,
        accountKey,
        status: statusStr.includes('PEND') ? 'PENDING' : 'SUCCESS',
        orderIndex: i,
        page: r.page,
        pdfSnippet: snippet,
      });
    }
  } else {
    // Regex fallback for super.money if column headers are slightly shifted
    const lineRe = /^(.+?)\s+((?:SBI|Utkarsh|Axis|HDFC|ICICI|Kotak)[^-\d]*\w*)\s+(-?[\d,]+\.\d{2})\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})\s+(SUCCESS|FAILED|PENDING)$/i;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (isSmNoise(r.text)) continue;
      const m = r.text.match(lineRe);
      if (!m) continue;
      const [, rawNameStr, bankStr, amountStr, dateStr, statusStr] = m;
      const parsedDate = parseAnyDate(dateStr);
      const signedAmount = parseAmount(amountStr);
      if (!parsedDate || signedAmount === null || signedAmount === 0) continue;

      const direction = signedAmount < 0 ? 'debit' : 'credit';
      const amount = Math.abs(signedAmount);
      const isNullName = !rawNameStr.trim() || rawNameStr.trim().toLowerCase() === 'null';
      const cleanName = isNullName ? '' : cleanDisplayName(rawNameStr);
      const accountKey = normalizeAccountKey(bankStr, 'BANK');

      const snippet = {
        fileName,
        page: r.page,
        format: 'supermoney_row' as const,
        dateText: dateStr,
        lines: [isNullName ? 'null' : rawNameStr.trim()],
        debitText: direction === 'debit' ? formatINR(amount) : undefined,
        creditText: direction === 'credit' ? formatINR(amount) : undefined,
        accountText: bankStr.trim(),
        statusText: statusStr.toUpperCase(),
      };

      if (statusStr.toUpperCase() === 'FAILED') {
        skippedFailed++;
        failedRows.push({
          id: `sm_fail_${hashId(`${parsedDate}|${amount.toFixed(2)}|${accountKey}|${cleanName}|${i}`)}`,
          source: 'supermoney',
          sourceFile: fileName,
          date: parsedDate,
          direction: 'debit',
          amount,
          rawName: cleanName || 'Unnamed',
          rawDetails: `${isNullName ? '(blank name)' : cleanName} | ${bankStr} | FAILED`,
          accountRaw: bankStr.trim(),
          accountKey,
          status: 'FAILED',
          orderIndex: i,
          page: r.page,
          pdfSnippet: snippet,
        });
        continue;
      }

      transactions.push({
        id: `sm_${hashId(`sm|${parsedDate}|${direction}|${amount.toFixed(2)}|${accountKey}|${cleanName}|${i}`)}`,
        source: 'supermoney',
        sourceFile: fileName,
        date: parsedDate,
        direction,
        amount,
        rawName: cleanName,
        rawDetails: `${isNullName ? '(blank name)' : cleanName} | ${bankStr}`,
        accountRaw: bankStr.trim(),
        accountKey,
        status: statusStr.toUpperCase() === 'PENDING' ? 'PENDING' : 'SUCCESS',
        orderIndex: i,
        page: r.page,
        pdfSnippet: snippet,
      });
    }
  }

  return { transactions, skippedFailed, failedRows };
}
