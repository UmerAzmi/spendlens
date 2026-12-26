import type { PendingGenericImport, RawTransaction, SourceType } from '../../types';
import { extractPdfData } from '../pdfReader';
import { parseCreditCardPdf } from './creditCardParser';
import { detectPdfSource } from './detectSource';
import { parseGpayPdf } from './gpayParser';
import {
  detectGenericMapping,
  parseGenericAxisPdf,
  pdfRowsToTable,
  spreadsheetToRows,
} from './genericParser';
import { parseSbiPdf } from './sbiParser';
import { parseSupermoneyPdf } from './supermoneyParser';

export { detectPdfSource };

export interface ParseFileResult {
  source: SourceType;
  fileName: string;
  transactions: RawTransaction[];
  skippedFailed: number;
  failedRows?: RawTransaction[];
  needsColumnMapping?: PendingGenericImport;
}

export async function parseStatementFile(
  file: File,
  password?: string,
  forcedSource?: SourceType
): Promise<ParseFileResult> {
  const lowerName = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();

  // CSV / Excel path -> generic column mapper for Axis / other banks
  if (lowerName.endsWith('.csv') || lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    const rows = spreadsheetToRows(buffer);
    if (rows.length === 0) {
      return { source: 'generic', fileName: file.name, transactions: [], skippedFailed: 0 };
    }
    const suggestedMapping = detectGenericMapping(rows, file.name);
    return {
      source: 'bank',
      fileName: file.name,
      transactions: [],
      skippedFailed: 0,
      needsColumnMapping: {
        fileName: file.name,
        rows,
        suggestedMapping,
      },
    };
  }

  // PDF path (password protected PDFs throw PdfPasswordError cleanly)
  const pdfData = await extractPdfData(buffer, password);
  const detected = forcedSource || detectPdfSource(pdfData.fullText, file.name);

  if (detected === 'sbi') {
    const res = parseSbiPdf(pdfData.rows, file.name);
    return { source: 'sbi', fileName: file.name, ...res };
  }

  if (detected === 'gpay') {
    const res = parseGpayPdf(pdfData.rows, file.name);
    return { source: 'gpay', fileName: file.name, ...res };
  }

  if (detected === 'credit_card') {
    const res = parseCreditCardPdf(pdfData.rows, file.name);
    return { source: 'credit_card', fileName: file.name, ...res };
  }

  if (detected === 'supermoney') {
    const res = parseSupermoneyPdf(pdfData.rows, file.name);
    return { source: 'supermoney', fileName: file.name, ...res };
  }

  // Generic / Axis PDF
  const axisTx = parseGenericAxisPdf(pdfData.rows, file.name);
  if (axisTx.length > 0) {
    return {
      source: detected,
      fileName: file.name,
      transactions: axisTx,
      skippedFailed: 0,
    };
  }

  // Fall back to manual column mapper if PDF has a table we couldn't auto-parse
  const tableRows = pdfRowsToTable(pdfData.rows);
  return {
    source: detected,
    fileName: file.name,
    transactions: [],
    skippedFailed: 0,
    needsColumnMapping: {
      fileName: file.name,
      rows: tableRows,
      suggestedMapping: detectGenericMapping(tableRows, file.name, pdfData.fullText.slice(0, 1500)),
    },
  };
}
