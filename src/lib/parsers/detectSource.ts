import type { SourceType } from '../../types';

/**
 * Classifies a PDF statement by filename and extracted header text.
 * Pure helper kept separate from pdfReader so Node unit tests can import it directly.
 */
export function detectPdfSource(fullText: string, fileName: string): SourceType {
  const low = `${fileName}\n${fullText.slice(0, 5000)}`.toLowerCase();

  // Credit card monthly statement (SuperCard, Utkarsh, or standard billing-cycle card statement)
  // Check BEFORE super.money so SuperCard statements never hit the super.money UPI receipt parser!
  if (
    low.includes('statement - supercard') ||
    low.includes('calculation of total due') ||
    (low.includes('supercard') &&
      (low.includes('billing cycle') || low.includes('minimum amount due') || low.includes('all transactions') || low.includes('amount (inr)'))) ||
    (low.includes('minimum amount due') && low.includes('total amount due') && low.includes('amount (inr)')) ||
    (low.includes('billing cycle') && low.includes('all transactions') && low.includes('mode'))
  ) {
    return 'credit_card';
  }

  // GPay signature
  if (
    low.includes('google pay') ||
    low.includes('upi reference number:') ||
    low.includes('gpay_statement') ||
    (low.includes('date & time') && low.includes('transaction details') && low.includes('paid by'))
  ) {
    return 'gpay';
  }

  // super.money UPI receipt history signature
  if (
    low.includes('sm_receipt') ||
    (low.includes('transaction history') && low.includes('status') && low.includes('bank'))
  ) {
    return 'supermoney';
  }

  // SBI signature
  if (
    low.includes('state bank of india') ||
    (low.includes('value date') && low.includes('post date') && low.includes('details')) ||
    (low.includes('wdl tfr') || low.includes('dep tfr'))
  ) {
    return 'sbi';
  }

  // Any recognized bank PDF (Axis, HDFC, ICICI, Kotak, PNB, BoB, Canara, etc.)
  if (
    low.includes('axis bank') ||
    low.includes('hdfc bank') ||
    low.includes('icici bank') ||
    low.includes('kotak mahindra') ||
    low.includes('punjab national') ||
    low.includes('bank of baroda') ||
    low.includes('canara bank') ||
    low.includes('idfc first') ||
    (low.includes('utib') && low.includes('tran date'))
  ) {
    return 'bank';
  }

  return 'generic';
}
