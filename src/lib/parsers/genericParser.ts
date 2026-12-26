import * as XLSX from 'xlsx';
import type { GenericColumnMapping, RawTransaction } from '../../types';
import type { PdfRow } from '../pdfReader';
import {
  cleanDisplayName,
  extractUTR,
  formatINR,
  hashId,
  normalizeAccountKey,
  parseAmount,
  parseAnyDate,
} from '../utils';
import { extractSbiNameAndUtr, verifyDirectionsWithRunningBalance } from './sbiParser';

/**
 * Converts CSV / XLSX / XLS ArrayBuffer into a 2D array of trimmed strings.
 */
export function spreadsheetToRows(buffer: ArrayBuffer): string[][] {
  const wb = XLSX.read(buffer, { type: 'array', raw: false });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  return rawRows
    .map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []))
    .filter((row) => row.some((c) => c.length > 0));
}

/**
 * Attempts to convert a generic bank PDF into table-like rows by clustering X positions.
 */
export function pdfRowsToTable(rows: PdfRow[]): string[][] {
  // Collect rough header row if found
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const low = rows[i].text.toLowerCase();
    if (
      low.includes('date') &&
      (low.includes('particular') || low.includes('narration') || low.includes('description') || low.includes('detail')) &&
      (low.includes('debit') || low.includes('withdraw') || low.includes('amount'))
    ) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx === -1) {
    return rows.map((r) => r.items.map((item) => item.text));
  }

  const header = rows[headerIdx];
  // Use header item start positions as column anchors
  const colXs = header.items.map((i) => i.x);
  const result: string[][] = [];

  for (let i = headerIdx; i < rows.length; i++) {
    const row = rows[i];
    const cells = Array.from({ length: colXs.length }, () => '');
    for (const item of row.items) {
      let bestCol = 0;
      let bestDist = Infinity;
      for (let c = 0; c < colXs.length; c++) {
        const d = Math.abs(item.x - colXs[c]);
        if (d < bestDist) {
          bestDist = d;
          bestCol = c;
        }
      }
      cells[bestCol] = cells[bestCol] ? `${cells[bestCol]} ${item.text}` : item.text;
    }
    if (cells.some((c) => c.trim().length > 0)) {
      result.push(cells.map((c) => c.trim()));
    }
  }

  return result;
}

export function detectGenericMapping(rows: string[][], fileName: string, hintText = ''): GenericColumnMapping {
  const combinedHint = `${fileName} ${hintText}`.toLowerCase();
  const isAxis = combinedHint.includes('axis');
  const isHdfc = combinedHint.includes('hdfc');
  const isIcici = combinedHint.includes('icici');
  const isKotak = combinedHint.includes('kotak');
  const isPnb = combinedHint.includes('pnb') || combinedHint.includes('punjab national');
  const isBob = combinedHint.includes('bank of baroda') || /\bbob\b/.test(combinedHint);
  const isSbi = combinedHint.includes('sbi') || combinedHint.includes('state bank');
  const isRuPay = combinedHint.includes('rupay') || combinedHint.includes('utkarsh');
  const isCard = combinedHint.includes('credit card') || combinedHint.includes('card statement');

  const accountKey = isSbi
    ? 'SBI'
    : isAxis
      ? 'AXIS'
      : isHdfc
        ? 'HDFC'
        : isIcici
          ? 'ICICI'
          : isKotak
            ? 'KOTAK'
            : isPnb
              ? 'PNB'
              : isBob
                ? 'BOB'
                : isRuPay
                  ? 'RUPAY_CC'
                  : isCard
                    ? 'CREDIT_CARD'
                    : 'BANK';
  const accountLabel = isSbi
    ? 'SBI'
    : isAxis
      ? 'Axis Bank'
      : isHdfc
        ? 'HDFC Bank'
        : isIcici
          ? 'ICICI Bank'
          : isKotak
            ? 'Kotak Bank'
            : isPnb
              ? 'PNB'
              : isBob
                ? 'Bank of Baroda'
                : isRuPay
                  ? 'RuPay CC'
                  : isCard
                    ? 'Credit Card'
                    : 'Bank Account';

  let headerRowIndex = 0;
  let bestScore = -1;
  let dateCol = -1;
  let detailsCol = -1;
  let debitCol = -1;
  let creditCol = -1;
  let amountCol = -1;
  let balanceCol = -1;
  let refCol = -1;

  for (let r = 0; r < Math.min(rows.length, 30); r++) {
    const row = rows[r].map((c) => c.toLowerCase());
    let score = 0;
    const find = (kws: string[]) => row.findIndex((cell) => kws.some((k) => cell.includes(k)));
    const d = find(['tran date', 'txn date', 'value date', 'date']);
    const desc = find(['particular', 'narration', 'description', 'detail', 'remark']);
    const dr = find(['debit', 'withdraw', 'dr amt', 'dr.']);
    const cr = find(['credit', 'deposit', 'cr amt', 'cr.']);
    const amt = find(['amount']);
    const bal = find(['balance', 'closing']);
    const ref = find(['chq', 'cheque', 'ref', 'utr']);
    if (d >= 0) score += 2;
    if (desc >= 0) score += 2;
    if (dr >= 0) score += 2;
    if (cr >= 0) score += 2;
    if (amt >= 0) score += 1;
    if (bal >= 0) score += 1;
    if (score > bestScore) {
      bestScore = score;
      headerRowIndex = r;
      dateCol = d;
      detailsCol = desc;
      debitCol = dr;
      creditCol = cr;
      amountCol = dr === -1 && cr === -1 ? amt : -1;
      balanceCol = bal;
      refCol = ref;
    }
  }

  return {
    dateCol: Math.max(0, dateCol),
    detailsCol: Math.max(0, detailsCol),
    debitCol,
    creditCol,
    amountCol,
    balanceCol,
    refCol,
    accountKey,
    accountLabel,
    headerRowIndex,
    isCreditCardSign: (isCard || isRuPay) && debitCol === -1 && creditCol === -1,
  };
}

export function applyGenericMapping(
  rows: string[][],
  mapping: GenericColumnMapping,
  fileName: string
): RawTransaction[] {
  const transactions: RawTransaction[] = [];
  const accountKey = normalizeAccountKey(mapping.accountKey || mapping.accountLabel, mapping.accountKey || 'OTHER');

  for (let i = mapping.headerRowIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    const dateRaw = row[mapping.dateCol] || '';
    const parsedDate = parseAnyDate(dateRaw);
    if (!parsedDate) continue;

    const detailsRaw = (row[mapping.detailsCol] || '').trim();
    const refRaw = mapping.refCol >= 0 ? (row[mapping.refCol] || '').trim() : '';
    const balanceRaw = mapping.balanceCol >= 0 ? parseAmount(row[mapping.balanceCol] || '') : null;

    let direction: 'debit' | 'credit' = 'debit';
    let amount = 0;

    if (mapping.debitCol >= 0 || mapping.creditCol >= 0) {
      const dr = mapping.debitCol >= 0 ? (parseAmount(row[mapping.debitCol] || '') ?? 0) : 0;
      const cr = mapping.creditCol >= 0 ? (parseAmount(row[mapping.creditCol] || '') ?? 0) : 0;
      if (dr === 0 && cr === 0) continue;
      if (dr > 0) {
        direction = 'debit';
        amount = dr;
      } else {
        direction = 'credit';
        amount = cr;
      }
    } else if (mapping.amountCol >= 0) {
      const amtStr = row[mapping.amountCol] || '';
      const normAmt = amtStr.replace(/[\u2212\u2013]/g, '-').trim();
      const val = parseAmount(normAmt);
      if (!val || val === 0) continue;
      if (mapping.isCreditCardSign) {
        // Credit card sign convention: negative or CR = refund/repayment (credit), positive = spend (debit)
        direction = normAmt.includes('-') || val < 0 || /\bCR\b/i.test(normAmt) ? 'credit' : 'debit';
      } else if (val < 0 || /\bDR\b/i.test(normAmt)) {
        direction = 'debit';
      } else if (/\bCR\b/i.test(normAmt)) {
        direction = 'credit';
      } else {
        direction = 'debit';
      }
      amount = Math.abs(val);
    } else {
      continue;
    }

    const { name, utr, cleanedDetails } = extractSbiNameAndUtr(detailsRaw);
    const finalUtr = utr || extractUTR(refRaw);

    transactions.push({
      id: `gen_${hashId(`${accountKey}|${parsedDate}|${direction}|${amount.toFixed(2)}|${finalUtr || cleanedDetails}|${i}`)}`,
      source: 'bank',
      sourceFile: fileName,
      date: parsedDate,
      direction,
      amount,
      balance: balanceRaw !== null ? balanceRaw : undefined,
      utr: finalUtr,
      rawName: cleanDisplayName(name),
      rawDetails: cleanedDetails,
      accountRaw: mapping.accountLabel,
      accountKey,
      status: 'SUCCESS',
      orderIndex: i,
      pdfSnippet: {
        fileName,
        format: 'generic_row',
        dateText: dateRaw,
        lines: [detailsRaw],
        debitText: direction === 'debit' ? formatINR(amount) : undefined,
        creditText: direction === 'credit' ? formatINR(amount) : undefined,
        balanceText: balanceRaw !== null ? formatINR(balanceRaw) : undefined,
        accountText: mapping.accountLabel,
      },
    });
  }

  return verifyDirectionsWithRunningBalance(transactions).transactions;
}

/**
 * Smart regex-based fallback for Axis Bank / generic PDFs when columns aren't clean.
 */
export function parseGenericAxisPdf(rows: PdfRow[], fileName: string): RawTransaction[] {
  const table = pdfRowsToTable(rows);
  const mapping = detectGenericMapping(table, fileName, rows.slice(0, 10).map((r) => r.text).join(' '));
  if (mapping.debitCol >= 0 || mapping.creditCol >= 0 || mapping.amountCol >= 0) {
    const parsed = applyGenericMapping(table, mapping, fileName);
    if (parsed.length > 0) return parsed;
  }

  // Last-resort line-by-line regex scan for "DD-MM-YYYY ... amount ... balance"
  const results: RawTransaction[] = [];
  let idx = 0;
  for (const r of rows) {
    const m = r.text.match(/^(\d{2}[-/]\d{2}[-/]\d{2,4})\s+(.+)$/);
    if (!m) continue;
    const parsedDate = parseAnyDate(m[1]);
    if (!parsedDate) continue;
    const rest = m[2];
    const monies = [...rest.matchAll(/(\d{1,3}(?:,\d{2,3})*\.\d{2})/g)].map((x) => x[1]);
    if (monies.length < 1) continue;

    const balance = monies.length >= 2 ? parseAmount(monies[monies.length - 1]) ?? undefined : undefined;
    const amt = parseAmount(monies.length >= 2 ? monies[monies.length - 2] : monies[0]);
    if (!amt || amt <= 0) continue;

    const isCredit = /UPI\/CR|\bCR\b|CREDIT|DEPOSIT|INTEREST/i.test(rest);
    const details = rest.replace(/\d{1,3}(?:,\d{2,3})*\.\d{2}/g, '').replace(/\s+/g, ' ').trim();
    const { name, utr } = extractSbiNameAndUtr(details);

    results.push({
      id: `bank_${hashId(`${mapping.accountKey}|${parsedDate}|${isCredit ? 'c' : 'd'}|${amt.toFixed(2)}|${utr || details}|${idx}`)}`,
      source: 'bank',
      sourceFile: fileName,
      date: parsedDate,
      direction: isCredit ? 'credit' : 'debit',
      amount: amt,
      balance,
      utr,
      rawName: cleanDisplayName(name),
      rawDetails: details,
      accountRaw: mapping.accountLabel,
      accountKey: mapping.accountKey,
      status: 'SUCCESS',
      orderIndex: idx++,
      page: r.page,
      pdfSnippet: {
        fileName,
        page: r.page,
        format: 'bank_table',
        dateText: m[1],
        lines: [details],
        debitText: !isCredit ? formatINR(amt) : undefined,
        creditText: isCredit ? formatINR(amt) : undefined,
        balanceText: balance !== undefined ? formatINR(balance) : undefined,
        accountText: mapping.accountLabel,
      },
    });
  }

  return verifyDirectionsWithRunningBalance(results).transactions;
}
