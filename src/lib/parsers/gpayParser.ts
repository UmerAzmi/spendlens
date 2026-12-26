import type { RawTransaction } from '../../types';
import type { PdfRow } from '../pdfReader';
import {
  cleanDisplayName,
  extractUTR,
  formatINR,
  hashId,
  normalizeAccountKey,
  parseAmount,
  parseAnyDate,
  parseTime12h,
} from '../utils';

function isGpayNoise(text: string): boolean {
  const low = text.toLowerCase();
  return (
    low.includes('transaction statement period') ||
    low.includes('google pay') ||
    low.includes('transaction statement') ||
    low.includes('note: this statement') ||
    low.includes('self transfer payments are not included') ||
    low.includes('any payments transactions and activity') ||
    low.includes('powered by') ||
    /^\+?\d{10,12},\s*\S+@\S+/i.test(low.trim()) ||
    /\S+@gmail\.com|\S+@googlemail\.com/i.test(low) && /\d{10}/.test(low) ||
    /^page\s+\d+\s+of\s+\d+/i.test(low.trim()) ||
    (low.includes('date & time') && low.includes('transaction details'))
  );
}

interface GpayBlock {
  page: number;
  date: string;
  time?: string;
  lines: string[];
  amount?: number;
}

/**
 * Returns true if a string is merely the user's own bank account label
 * (e.g. "State Bank of India 1234", "HDFC Bank XX99", "Axis Bank") rather than a real person/shop.
 */
export function isOwnBankAccountLabel(name?: string): boolean {
  const s = (name || '').trim().toLowerCase();
  if (!s) return true;
  return /^(?:state\s+bank\s+of\s+india|sbi|axis\s+bank|hdfc\s+bank|icici\s+bank|kotak(?:\s+mahindra)?\s+bank|punjab\s+national\s+bank|pnb|bank\s+of\s+baroda|bob|canara\s+bank|union\s+bank|idfc\s+first\s+bank|indusind\s+bank|yes\s+bank|federal\s+bank|bank\s+of\s+india|utkarsh\s+small\s+finance\s+bank|bank\s+account)(?:\s+(?:xx|\*+)?\d{0,6})?(?:\s*\|.*)?$/i.test(
    s
  );
}

/**
 * Extracts counterparty name, true credit/debit direction, and account text from a GPay statement row.
 * Exported so the reconciler can auto-heal older saved sessions without requiring re-import.
 *
 * CRITICAL ORDER:
 * Incoming credits in GPay read: "Received from <Sender> ... Paid to <User's Own Bank Account XXXX>".
 * Checking `receivedFrom` BEFORE `paidTo` guarantees the user's own receiving bank name never overwrites the sender!
 */
export function extractGpayPartyAndAccount(rawText: string): {
  direction: 'debit' | 'credit';
  rawName: string;
  accountRaw?: string;
  matchedPattern: boolean;
} {
  const flatText = (rawText || '').replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();

  const receivedFrom = flatText.match(
    /(?:Received|Refund|Cashback)\s+from\s+(.+?)(?=\s+UPI\s+reference\s+number|\s+Received\s+in|\s+Credited\s+to|\s+Paid\s+to|\s+Paid\s+by|\s+Sent\s+from|$)/i
  );
  const selfTx = flatText.match(
    /Self\s+transfer\s+(?:to|from)\s+(.+?)(?=\s+UPI\s+reference\s+number|\s+Paid\s+by|\s+Paid\s+to|$)/i
  );
  const paidTo = flatText.match(
    /Paid\s+to\s+(.+?)(?=\s+UPI\s+reference\s+number|\s+Paid\s+by|\s+Sent\s+from|\s+Debited\s+from|$)/i
  );

  let direction: 'debit' | 'credit' = 'debit';
  let rawName = 'Unknown';
  let matchedPattern = true;

  if (receivedFrom) {
    direction = 'credit';
    rawName = cleanDisplayName(receivedFrom[1]);
  } else if (selfTx) {
    direction = 'debit';
    rawName = cleanDisplayName(`Self transfer - ${selfTx[1]}`);
  } else if (paidTo) {
    direction = 'debit';
    rawName = cleanDisplayName(paidTo[1]);
  } else {
    matchedPattern = false;
    rawName = cleanDisplayName(flatText.split(/UPI\s+reference\s+number/i)[0] || 'GPay Transaction');
  }

  // Never allow leaked account header line ("<Bank> XXXX <phone>, <email>") as payee/sender name
  if (/\S+@\S+/.test(rawName) && /\d{8,}/.test(rawName)) {
    rawName = rawName.replace(/\s*\+?\d{8,12},?\s*\S+@\S+.*$/i, '').trim() || 'Self Transfer';
  }

  const acctMatch =
    direction === 'credit'
      ? flatText.match(/(?:Paid\s+to|Received\s+in|Credited\s+to|Deposited\s+to|Paid\s+by|Sent\s+from)\s+(.+)$/i)
      : flatText.match(/(?:Paid\s+by|Sent\s+from|Debited\s+from|Received\s+in|Credited\s+to)\s+(.+)$/i);
  const accountRaw = acctMatch ? acctMatch[1].trim() : undefined;

  return { direction, rawName, accountRaw, matchedPattern };
}

export function parseGpayPdf(rows: PdfRow[], fileName: string): {
  transactions: RawTransaction[];
  skippedFailed: number;
} {
  // Detect the X position of the "Amount" column (right side)
  let amountX = 430;
  for (const r of rows) {
    const low = r.text.toLowerCase();
    if (low.includes('date & time') && low.includes('amount')) {
      const amtItem = r.items.find((i) => i.text.toLowerCase().includes('amount'));
      if (amtItem) amountX = amtItem.x - 45;
      break;
    }
  }

  const blocks: GpayBlock[] = [];
  let current: GpayBlock | null = null;

  for (const r of rows) {
    if (isGpayNoise(r.text)) continue;

    // Split row into left (date/details) and right (amount)
    const rightText = r.items
      .filter((i) => i.x >= amountX)
      .map((i) => i.text)
      .join(' ')
      .trim();
    const leftText = r.items
      .filter((i) => i.x < amountX)
      .map((i) => i.text)
      .join(' ')
      .trim();

    // Match start of a GPay entry: "02 Jun, 2026"
    const dateStart = leftText.match(/^(\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4})\s*(.*)$/);
    if (dateStart) {
      const parsedDate = parseAnyDate(dateStart[1]);
      if (parsedDate) {
        const restLeft = dateStart[2].trim();
        const amtParsed = rightText.includes('₹') || /^[\d,]+(?:\.\d{1,2})?$/.test(rightText)
          ? parseAmount(rightText)
          : null;
        current = {
          page: r.page,
          date: parsedDate,
          lines: restLeft ? [restLeft] : [],
          amount: amtParsed && amtParsed > 0 ? amtParsed : undefined,
        };
        blocks.push(current);
        continue;
      }
    }

    if (!current) continue;

    // Capture time if present at start of left column e.g. "04:01 PM"
    const timeLead = leftText.match(/^(\d{1,2}:\d{2}\s*(?:AM|PM))\s*(.*)$/i);
    if (timeLead) {
      if (!current.time) current.time = parseTime12h(timeLead[1]);
      if (timeLead[2].trim()) current.lines.push(timeLead[2].trim());
    } else if (leftText) {
      current.lines.push(leftText);
    }

    if (current.amount === undefined && rightText) {
      const amt = parseAmount(rightText);
      if (amt && amt > 0) current.amount = amt;
    }
  }

  const transactions: RawTransaction[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (!b.amount || b.amount <= 0) continue;

    const fullText = b.lines.join('\n');
    const flatText = b.lines.join(' ').replace(/\s+/g, ' ').trim();

    // Skip summary header lines if accidentally captured
    if (!/paid\s+to|received\s+from|refund\s+from|cashback|self\s+transfer/i.test(flatText)) {
      if (!/upi\s+reference\s+number/i.test(flatText)) continue;
    }

    const parsed = extractGpayPartyAndAccount(flatText);
    const direction = parsed.direction;
    const rawName = parsed.rawName;
    const utr = extractUTR(flatText);
    const accountRaw = parsed.accountRaw;
    const accountKey = normalizeAccountKey(accountRaw, 'SBI');

    const idSeed = `gpay|${b.date}|${b.time || ''}|${direction}|${b.amount.toFixed(2)}|${utr || rawName}|${accountKey}`;
    transactions.push({
      id: `gpay_${hashId(idSeed)}`,
      source: 'gpay',
      sourceFile: fileName,
      date: b.date,
      time: b.time,
      direction,
      amount: b.amount,
      utr,
      rawName,
      rawDetails: fullText.replace(/\n+/g, ' | '),
      accountRaw,
      accountKey,
      status: 'SUCCESS',
      orderIndex: i,
      page: b.page,
      pdfSnippet: {
        fileName,
        page: b.page,
        format: 'gpay_row',
        dateText: b.time ? `${b.date} ${b.time}` : b.date,
        lines: b.lines,
        debitText: direction === 'debit' ? formatINR(b.amount) : undefined,
        creditText: direction === 'credit' ? formatINR(b.amount) : undefined,
        accountText: accountRaw,
      },
    });
  }

  return { transactions, skippedFailed: 0 };
}
