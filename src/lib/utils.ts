import type { AccountKey } from '../types';

export function formatINR(amount: number, showSign = false): string {
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  if (showSign && amount > 0) return `+₹${formatted}`;
  if (amount < 0) return `-₹${formatted}`;
  return `₹${formatted}`;
}

export function formatDateShort(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${d} ${months[(m || 1) - 1]} ${String(y).slice(2)}`;
}

export function formatMonthLabel(ym: string): string {
  if (!ym || ym.length < 7) return ym;
  const [y, m] = ym.split('-').map(Number);
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${months[(m || 1) - 1]} ${y}`;
}

export function getMonthKey(isoDate: string): string {
  return isoDate.slice(0, 7);
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/**
 * Parses common Indian bank/app date formats into YYYY-MM-DD:
 * - "25/09/2026" or "25-09-2026" or "25/09/26"
 * - "02 Jun, 2026" or "02 Jun 2026"
 * - "23 December 2026"
 * - "2026-09-25"
 */
export function parseAnyDate(input: string): string | null {
  if (!input) return null;
  // Strip commas and ordinal suffixes ("2nd Nov, 2026" -> "2 Nov 2026")
  const s = input
    .trim()
    .replace(/,/g, ' ')
    .replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/gi, '$1')
    .replace(/\s+/g, ' ');

  // YYYY-MM-DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const [, y, mo, d] = m;
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD/MM/YY
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    let [, d, mo, y] = m;
    if (y.length === 2) y = `20${y}`;
    const moNum = Number(mo);
    const dNum = Number(d);
    if (moNum >= 1 && moNum <= 12 && dNum >= 1 && dNum <= 31) {
      return `${y}-${String(moNum).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
    }
  }

  // DD Mon YYYY or DD Month YYYY
  m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{2,4})/);
  if (m) {
    let [, d, mon, y] = m;
    const moNum = MONTH_MAP[mon.toLowerCase()];
    if (moNum) {
      if (y.length === 2) y = `20${y}`;
      return `${y}-${String(moNum).padStart(2, '0')}-${String(Number(d)).padStart(2, '0')}`;
    }
  }

  // Mon DD YYYY
  m = s.match(/^([A-Za-z]+)\s+(\d{1,2})\s+(\d{2,4})/);
  if (m) {
    let [, mon, d, y] = m;
    const moNum = MONTH_MAP[mon.toLowerCase()];
    if (moNum) {
      if (y.length === 2) y = `20${y}`;
      return `${y}-${String(moNum).padStart(2, '0')}-${String(Number(d)).padStart(2, '0')}`;
    }
  }

  return null;
}

export function parseTime12h(input: string): string | undefined {
  const m = input.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (!m) return undefined;
  let hh = Number(m[1]);
  const mm = m[2];
  const mer = m[3]?.toUpperCase();
  if (mer === 'PM' && hh < 12) hh += 12;
  if (mer === 'AM' && hh === 12) hh = 0;
  return `${String(hh).padStart(2, '0')}:${mm}`;
}

export function parseAmount(raw: string): number | null {
  if (!raw) return null;
  // Handle unicode minus sign and spaces like "- ₹774.00"
  const cleaned = raw
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/[₹$€£,\s]/g, '')
    .replace(/CR|DR/gi, '')
    .replace(/^\+/, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function extractUTR(text: string): string | undefined {
  if (!text) return undefined;
  // UPI/DR/626856733304/... or IMPS/626900639975/...
  const upiMatch = text.match(/(?:UPI|IMPS)[/\s:-]+(?:DR|CR)?[/\s:-]*(\d{12})\b/i);
  if (upiMatch) return upiMatch[1];
  // "UPI reference number: 615304753238"
  const refMatch = text.match(/(?:ref(?:erence)?\s*(?:no|number)?|utr|rrn)[:\s#-]*(\d{12})\b/i);
  if (refMatch) return refMatch[1];
  // Any standalone 12-digit number (avoid 16-digit branch codes by checking word boundary)
  const standalone = text.match(/\b(\d{12})\b/);
  if (standalone) return standalone[1];
  return undefined;
}

export function normalizeNameKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanDisplayName(name: string): string {
  const trimmed = (name || '').trim().replace(/\s+/g, ' ');
  if (!trimmed || trimmed.toLowerCase() === 'null') return 'Unknown';
  // If ALL CAPS and longer than 4 chars, title-case nicely for readability
  if (trimmed === trimmed.toUpperCase() && /[A-Z]{4,}/.test(trimmed)) {
    return trimmed
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return trimmed;
}

export function normalizeAccountKey(raw?: string, fallback: AccountKey = 'BANK'): AccountKey {
  if (!raw) return fallback;
  const low = raw.toLowerCase();
  if (
    low.includes('rupay') ||
    low.includes('credit card') ||
    low.includes('utkarsh') ||
    low.includes('supercard') ||
    low.includes('onecard') ||
    low.includes('cc ') ||
    /\bcard\b/.test(low)
  ) {
    return low.includes('rupay') || low.includes('utkarsh') || low.includes('supercard')
      ? 'RUPAY_CC'
      : 'CREDIT_CARD';
  }
  if (low.includes('state bank') || /\bsbi\b/.test(low)) return 'SBI';
  if (low.includes('axis')) return 'AXIS';
  if (low.includes('hdfc')) return 'HDFC';
  if (low.includes('icici')) return 'ICICI';
  if (low.includes('kotak')) return 'KOTAK';
  if (low.includes('punjab national') || /\bpnb\b/.test(low)) return 'PNB';
  if (low.includes('bank of baroda') || /\bbob\b/.test(low)) return 'BOB';
  if (low.includes('canara')) return 'CANARA';
  if (low.includes('union bank')) return 'UNION';
  if (low.includes('idfc')) return 'IDFC';
  if (low.includes('indusind')) return 'INDUSIND';
  if (low.includes('yes bank') || /\byesb\b/.test(low)) return 'YES_BANK';
  if (low.includes('federal')) return 'FEDERAL';
  if (low.includes('bank of india') || /\bboi\b/.test(low)) return 'BOI';
  return fallback;
}

export function getDefaultAccountLabel(key: AccountKey): string {
  switch (key) {
    case 'SBI':
      return 'SBI';
    case 'RUPAY_CC':
      return 'RuPay CC';
    case 'CREDIT_CARD':
      return 'Credit Card';
    case 'AXIS':
      return 'Axis Bank';
    case 'HDFC':
      return 'HDFC Bank';
    case 'ICICI':
      return 'ICICI Bank';
    case 'KOTAK':
      return 'Kotak Bank';
    case 'PNB':
      return 'PNB';
    case 'BOB':
      return 'Bank of Baroda';
    case 'CANARA':
      return 'Canara Bank';
    case 'UNION':
      return 'Union Bank';
    case 'IDFC':
      return 'IDFC First';
    case 'INDUSIND':
      return 'IndusInd';
    case 'YES_BANK':
      return 'Yes Bank';
    case 'FEDERAL':
      return 'Federal Bank';
    case 'BOI':
      return 'Bank of India';
    case 'BANK':
      return 'Bank Account';
    default:
      return key;
  }
}

export function getAccountColor(key: AccountKey): string {
  switch (key) {
    case 'SBI':
      return '#0ea5e9';
    case 'RUPAY_CC':
    case 'CREDIT_CARD':
      return '#10b981';
    case 'AXIS':
      return '#ec4899';
    case 'HDFC':
      return '#3b82f6';
    case 'ICICI':
      return '#f97316';
    case 'KOTAK':
      return '#ef4444';
    case 'PNB':
      return '#eab308';
    case 'BOB':
      return '#f59e0b';
    case 'CANARA':
      return '#14b8a6';
    case 'IDFC':
      return '#a855f7';
    default:
      return '#64748b';
  }
}

export function isCreditCardRepayment(text: string): boolean {
  const low = (text || '').toLowerCase();
  return (
    low.includes('supercard') ||
    low.includes('credit card bill') ||
    low.includes('cc bill') ||
    low.includes('card repayment') ||
    low.includes('card payment') ||
    low.includes('cred club') ||
    low.includes('cheq') ||
    low.includes('billdesk cc') ||
    low.includes('sbi card') ||
    low.includes('onecard bill') ||
    (low.includes('utkarsh') && low.includes('repayment')) ||
    (low.includes('utks') && low.includes('supercard'))
  );
}

/**
 * Simple fuzzy token overlap score (0 to 1) used when two transactions share the same date+amount.
 */
export function nameSimilarity(a: string, b: string): number {
  const na = normalizeNameKey(a);
  const nb = normalizeNameKey(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.9;

  const ta = na.split(' ').filter((t) => t.length >= 2);
  const tb = nb.split(' ').filter((t) => t.length >= 2);
  if (ta.length === 0 || tb.length === 0) return 0;

  let matches = 0;
  for (const wA of ta) {
    if (tb.some((wB) => wB === wA || (wA.length >= 3 && wB.startsWith(wA)) || (wB.length >= 3 && wA.startsWith(wB)))) {
      matches++;
    }
  }
  return matches / Math.max(ta.length, tb.length);
}

/**
 * Fast deterministic FNV-1a string hash for stable transaction IDs.
 */
export function hashId(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function guessCategory(name: string, details: string, direction: 'debit' | 'credit'): string {
  const text = `${name} ${details}`.toLowerCase();
  if (isCreditCardRepayment(text)) return 'Transfer / Self';
  if (direction === 'credit' && (text.includes('interest') || text.includes('cashback') || text.includes('reward'))) {
    return 'Interest / Cashback';
  }
  if (/atm|cash\s*wdl|withdrawal/.test(text)) return 'ATM / Cash';
  if (/zomato|swiggy(?!\s*instamart)|bakery|caterer|shawarma|jalebi|cafe|chai|chaha|hotel|restaurant|food|biryani|pizza|burger|dairy|sweet|juice/.test(text)) {
    return 'Food & Dining';
  }
  if (/instamart|zepto|blinkit|bigbasket|dmart|mart|store|kirana|grocery|supermarket|vegetable|frozen\s*food|fruit/.test(text)) {
    return 'Groceries';
  }
  if (/fuel|petrol|filling|auto\s*care|motors|hpcl|bpcl|iocl|shell|uber|ola|rapido|metro|irctc|air\s*india|indigo|train|bus|toll|fastag|parking/.test(text)) {
    return 'Fuel & Transport';
  }
  if (/pharmacy|medical|hospital|clinic|doctor|skin|dental|lab|apollo|medplus|health/.test(text)) {
    return 'Medical & Health';
  }
  if (/amazon|flipkart|myntra|ajio|meesho|collection|jeweller|apparel|fashion|electronics|xpressbees|delhivery|store/.test(text)) {
    return 'Shopping';
  }
  if (/airtel|jio|vi\b|vodafone|electricity|bescom|adani|tata\s*power|msedcl|broadband|wifi|recharge|bill|rent|gas|insurance/.test(text)) {
    return 'Bills & Recharge';
  }
  if (/netflix|spotify|hotstar|prime\s*video|bookmyshow|pvr|inox|cinema|movie|game/.test(text)) {
    return 'Entertainment';
  }
  if (/school|college|tuition|course|udemy|exam|fee|books/.test(text)) {
    return 'Education';
  }
  return direction === 'credit' ? 'Personal / People' : 'Other';
}

export function dayDiff(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T00:00:00Z`).getTime();
  const b = new Date(`${dateB}T00:00:00Z`).getTime();
  return Math.round(Math.abs(a - b) / 86400000);
}

const IFSC_BANK_NAMES: Record<string, string> = {
  SBIN: 'SBI',
  UTIB: 'Axis Bank',
  HDFC: 'HDFC Bank',
  ICIC: 'ICICI Bank',
  KKBK: 'Kotak Bank',
  YESB: 'Yes Bank',
  UTKS: 'Utkarsh Bank',
  BARB: 'Bank of Baroda',
  BARC: 'Barclays',
  CNRB: 'Canara Bank',
  PUNB: 'PNB',
  UBIN: 'Union Bank',
  IDFB: 'IDFC First Bank',
  INDB: 'IndusInd Bank',
  BKID: 'Bank of India',
  CBIN: 'Central Bank',
  IOBA: 'Indian Overseas Bank',
  MAHB: 'Bank of Maharashtra',
  PYTM: 'Paytm Payments',
  AIRP: 'Airtel Payments',
  JIOP: 'Jio Payments',
  IPOS: 'India Post',
  FDRL: 'Federal Bank',
  SCBL: 'Standard Chartered',
  HSBC: 'HSBC',
  CITI: 'Citibank',
  DEUT: 'Deutsche Bank',
  CHAS: 'JP Morgan',
  NESF: 'North East SFB',
  ESFB: 'Equitas SFB',
  AUBL: 'AU Small Finance',
  USFB: 'Ujjivan SFB',
};

export function getBankNameFromCode(code?: string): string | undefined {
  if (!code) return undefined;
  const clean = code.trim().toUpperCase().slice(0, 4);
  return IFSC_BANK_NAMES[clean] || undefined;
}

export function formatFriendlyDateHeading(iso: string): string {
  if (!iso || iso.length < 10) return iso;
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const yest = new Date(now.getTime() - 86400000);
  const yestIso = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`;
  if (iso === todayIso) return 'Today';
  if (iso === yestIso) return 'Yesterday';
  const [y, m, d] = iso.split('-').map(Number);
  const months = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  return `${d} ${months[(m || 1) - 1]} ${y}`;
}

export function computeDateRangeBounds(
  preset: 'all' | 'current' | '3m' | '6m' | 'custom',
  customFrom?: string,
  customTo?: string,
  referenceIsoDate?: string
): { from?: string; to?: string } {
  if (preset === 'all') return {};
  if (preset === 'custom') return { from: customFrom || undefined, to: customTo || undefined };
  const ref = referenceIsoDate ? new Date(`${referenceIsoDate}T00:00:00Z`) : new Date();
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth(); // 0-indexed
  const lastDayOfRef = new Date(Date.UTC(y, m + 1, 0));
  const to = lastDayOfRef.toISOString().slice(0, 10);
  if (preset === 'current') {
    const from = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    return { from, to };
  }
  const backMonths = preset === '3m' ? 2 : 5; // inclusive of current month = 3 / 6 months
  const from = new Date(Date.UTC(y, m - backMonths, 1)).toISOString().slice(0, 10);
  return { from, to };
}

export function isDateInRange(iso: string, bounds: { from?: string; to?: string }): boolean {
  if (bounds.from && iso < bounds.from) return false;
  if (bounds.to && iso > bounds.to) return false;
  return true;
}
