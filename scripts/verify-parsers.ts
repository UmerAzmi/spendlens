import assert from 'node:assert/strict';
import { parseSbiPdf } from '../src/lib/parsers/sbiParser';
import { extractGpayPartyAndAccount, isOwnBankAccountLabel, parseGpayPdf } from '../src/lib/parsers/gpayParser';
import { parseSupermoneyPdf } from '../src/lib/parsers/supermoneyParser';
import { parseCreditCardPdf } from '../src/lib/parsers/creditCardParser';
import { applyGenericMapping } from '../src/lib/parsers/genericParser';
import { detectPdfSource } from '../src/lib/parsers/detectSource';
import { findSuggestedMerges, reconcileTransactions } from '../src/lib/reconciler';
import { buildCsvContent } from '../src/lib/exporter';
import { expandKnownMerchantName, extractSbiNameAndUtr, verifyDirectionsWithRunningBalance } from '../src/lib/parsers/sbiParser';
import { computeDateRangeBounds, isDateInRange, parseAmount, parseAnyDate } from '../src/lib/utils';
import type { PdfRow } from '../src/lib/pdfReader';

function row(page: number, y: number, cols: Array<[number, string]>): PdfRow {
  const items = cols.map(([x, text]) => ({ text, x, y, width: text.length * 5, height: 8 }));
  return { page, y, items, text: items.map((i) => i.text).join(' ') };
}

console.log('1) Testing SBI parser (multiline, UTR, IMPS, interest, SuperCard repayment)...');
const sbiRows: PdfRow[] = [
  row(1, 50, [[20, 'Value Date'], [85, 'Post Date'], [140, 'Details'], [290, 'Ref No/'], [360, 'Debit'], [430, 'Credit'], [500, 'Balance']]),
  // Tx 1: Paid via GPay (UTR 611111111111)
  row(1, 90, [[20, '25/09/2026'], [85, '25/09/2026'], [140, 'WDL TFR'], [290, '-'], [360, '75.00'], [430, '-'], [500, '9,925.00']]),
  row(1, 100, [[140, 'UPI/DR/611111111111/CHAI SHOP/UTIB/chai-123/Paid']]),
  row(1, 110, [[140, '0000000000001 AT 10001 BRANCH']]),
  // Tx 2: Paid via super.money (no GPay match)
  row(1, 130, [[20, '26/09/2026'], [85, '26/09/2026'], [140, 'WDL TFR'], [290, '-'], [360, '500.00'], [430, '-'], [500, '9,425.00']]),
  row(1, 140, [[140, 'UPI/DR/622222222222/ALPHA PHARMA/YESB/alpha/UPI']]),
  // Tx 3: Interest Credit
  row(1, 160, [[20, '26/09/2026'], [85, '26/09/2026'], [140, 'INTEREST CREDIT'], [290, '-'], [360, '-'], [430, '75.00'], [500, '9,500.00']]),
  // Tx 4: Credit card repayment
  row(1, 180, [[20, '27/09/2026'], [85, '27/09/2026'], [140, 'WDL TFR'], [290, '-'], [360, '2,000.00'], [430, '-'], [500, '7,500.00']]),
  row(1, 190, [[140, 'UPI/DR/633333333333/Utkarsh/UTKS/supercard@/Paid']]),
  // Tx 5: Brother repaid +2000, then sent him -2500 (must NOT auto-cancel!)
  row(1, 210, [[20, '28/09/2026'], [85, '28/09/2026'], [140, 'DEP TFR'], [290, '-'], [360, '-'], [430, '2,000.00'], [500, '9,500.00']]),
  row(1, 220, [[140, 'UPI/CR/644444444444/BROTHER/HDFC/bro@ok/UPI']]),
  row(1, 240, [[20, '28/09/2026'], [85, '28/09/2026'], [140, 'WDL TFR'], [290, '-'], [360, '2,500.00'], [430, '-'], [500, '7,000.00']]),
  row(1, 250, [[140, 'UPI/DR/655555555555/BROTHER/HDFC/bro@ok/UPI']]),
  // Tx 6: Gap jump on later date (tests balance gap detector!)
  row(1, 270, [[20, '05/10/2026'], [85, '05/10/2026'], [140, 'WDL TFR'], [290, '-'], [360, '100.00'], [430, '-'], [500, '6,400.00']]),
  row(1, 280, [[140, 'UPI/DR/666666666666/XYZ STORE/SBIN/xyz/UPI']]),
];
const sbiParsed = parseSbiPdf(sbiRows, 'sbi_sep.pdf');
assert.equal(sbiParsed.transactions.length, 7, 'Expected 7 SBI transactions');
assert.equal(sbiParsed.transactions[0].utr, '611111111111');
assert.equal(sbiParsed.transactions[2].direction, 'credit');
assert.equal(sbiParsed.transactions[3].rawName, 'Utkarsh SuperCard Repayment');
console.log('   OK:', sbiParsed.transactions.length, 'SBI rows parsed.');

console.log('2) Testing GPay parser (Paid to, Received from, SBI + RuPay CC)...');
const gpayRows: PdfRow[] = [
  row(1, 50, [[20, 'Date & time'], [140, 'Transaction details'], [490, 'Amount']]),
  row(1, 90, [[20, '25 Sep, 2026'], [140, 'Paid to Chai Corner Full Name'], [490, '₹75']]),
  row(1, 100, [[20, '08:15 PM'], [140, 'UPI reference number: 611111111111']]),
  row(1, 110, [[140, 'Paid by State Bank of India 1234']]),
  // RuPay CC entry
  row(1, 140, [[20, '26 Sep, 2026'], [140, 'Paid to Corner Bakery'], [490, '₹40']]),
  row(1, 150, [[20, '09:00 AM'], [140, 'UPI reference number: 677777777777']]),
  row(1, 160, [[140, 'Paid by Utkarsh Small Finance Bank XX25 | RuPay credit card']]),
];
const gpayParsed = parseGpayPdf(gpayRows, 'gpay.pdf');
assert.equal(gpayParsed.transactions.length, 2, 'Expected 2 GPay transactions');
assert.equal(gpayParsed.transactions[0].rawName, 'Chai Corner Full Name');
assert.equal(gpayParsed.transactions[1].accountKey, 'RUPAY_CC');
console.log('   OK:', gpayParsed.transactions.length, 'GPay rows parsed.');

console.log('3) Testing super.money parser (FAILED skip, null name, multi-account)...');
const smRows: PdfRow[] = [
  row(1, 50, [[35, 'Name'], [235, 'Bank'], [325, 'Amount'], [400, 'Date'], [495, 'Status']]),
  row(1, 80, [[35, 'Alpha Pharmacy Pvt Ltd'], [235, 'SBI 1234'], [325, '-500.00'], [400, '26 September 2026'], [495, 'SUCCESS']]),
  row(1, 100, [[35, 'AIRLINE TEST'], [235, 'SBI 1234'], [325, '50000.00'], [400, '26 September 2026'], [495, 'FAILED']]),
  row(1, 120, [[35, 'Corner Bakery'], [235, 'Utkarsh XX25'], [325, '-40.00'], [400, '26 September 2026'], [495, 'SUCCESS']]),
  row(1, 140, [[35, 'null'], [235, 'Axis 6504'], [325, '-10.00'], [400, '27 September 2026'], [495, 'SUCCESS']]),
  row(1, 160, [[35, 'Utkarsh SuperCard Repayment'], [235, 'SBI 1234'], [325, '-2000.00'], [400, '27 September 2026'], [495, 'SUCCESS']]),
];
const smParsed = parseSupermoneyPdf(smRows, 'supermoney.pdf');
assert.equal(smParsed.skippedFailed, 1, 'Expected 1 FAILED skipped');
assert.equal(smParsed.transactions.length, 4, 'Expected 4 SUCCESS super.money rows');
assert.equal(smParsed.transactions[2].rawName, '', 'Expected null name converted to empty string');
console.log('   OK:', smParsed.transactions.length, 'super.money rows parsed, 1 FAILED skipped.');

console.log('4) Testing Reconciler (UTR match, Date+Amt match, CC dedupe, balance gap, zero auto-cancel, override preservation)...');
// Add a duplicate SBI file overlap to confirm deduplication!
const combinedRaw = [
  ...sbiParsed.transactions,
  ...sbiParsed.transactions.slice(0, 2),
  ...gpayParsed.transactions,
  ...smParsed.transactions,
];
const rec = reconcileTransactions({
  rawTransactions: combinedRaw,
  existingTransactions: [],
  personGroups: [{ id: 'pg1', displayName: 'Chai Shop Merged', aliases: ['chai corner full name'] }],
  autoTagRules: [],
  accountLabels: { SBI: 'SBI', RUPAY_CC: 'RuPay CC', AXIS: 'Axis Bank' },
  myNames: [],
});

assert.equal(rec.stats.matchedByUtr, 1, 'Expected 1 exact UTR match (SBI <-> GPay)');
assert.ok(rec.stats.matchedByDateAmount >= 3, 'Expected Date+Amount matches for super.money SBI & RuPay CC dedupe');
assert.equal(rec.balanceGaps.length, 0, 'Balance gap warnings should be disabled');

const ccTx = rec.transactions.find((t) => t.accountKey === 'RUPAY_CC');
assert.ok(ccTx, 'Expected RuPay CC transaction');
assert.equal(ccTx.appSource, 'both', 'Expected RuPay CC row deduplicated across GPay + super.money');

const selfTx = rec.transactions.find((t) => t.utr === '633333333333');
assert.equal(selfTx?.tag, 'self', 'Expected SuperCard repayment auto-tagged self');

const mergedTx = rec.transactions.find((t) => t.utr === '611111111111');
assert.equal(mergedTx?.displayName, 'Chai Shop Merged', 'Expected person group merge applied');

const broCredit = rec.transactions.find((t) => t.utr === '644444444444');
const broDebit = rec.transactions.find((t) => t.utr === '655555555555');
assert.equal(broCredit?.tag, 'income', 'Credit must NOT auto-cancel debit');
assert.equal(broDebit?.tag, 'expense', 'Debit must remain separate expense');

// Verify manual edit is preserved across re-reconcile
const editedExisting = rec.transactions.map((t) =>
  t.utr === '644444444444' ? { ...t, tag: 'repaid' as const, userEdited: true, note: 'Brother paid back' } : t
);
const rec2 = reconcileTransactions({
  rawTransactions: combinedRaw,
  existingTransactions: editedExisting,
  personGroups: [],
  autoTagRules: [],
  accountLabels: { SBI: 'SBI', RUPAY_CC: 'RuPay CC', AXIS: 'Axis Bank' },
  myNames: [],
});
const broAfter = rec2.transactions.find((t) => t.utr === '644444444444');
assert.equal(broAfter?.tag, 'repaid', 'Manual tag override must survive re-import');
assert.equal(broAfter?.note, 'Brother paid back', 'Manual note must survive re-import');

// Verify CSV export works
const csv = buildCsvContent(rec2.transactions);
assert.ok(csv.includes('Brother paid back') && csv.includes('RuPay CC'));

console.log('   OK: All reconciliation, dedupe, balance-gap, merge, override, and export checks passed!');
console.log('   Stats:', rec.stats);
console.log('   Balance gap detected:', rec.balanceGaps[0]);

console.log('5) Testing v1.2 regressions (embedded money leak, phone UPI naming, JioHotstar, overlapping multiset stacking, paidFor, date range)...');
// Embedded money column leak regression (synthetic values mirroring the real bug pattern)
const leaked = extractSbiNameAndUtr('WDL TFR UPI/DR/631800000001/98765432 - 40,000.00 - 10,642.00 /UTIB/9876543210/Paid 0000000000002 AT 10001 BRANCH');
assert.ok(!leaked.name.includes('40,000'), `Name must not contain amount leak: ${leaked.name}`);
assert.ok(!leaked.name.includes('10,642'), `Name must not contain balance leak: ${leaked.name}`);
assert.ok(!leaked.cleanedDetails.includes('40,000'), `Cleaned details must strip leaked columns: ${leaked.cleanedDetails}`);
assert.equal(leaked.isRawPhoneName, true, 'Numeric counterparty should be marked isRawPhoneName');
assert.equal(leaked.name, 'UPI ****3210 (Axis Bank)', `Expected friendly phone name, got: ${leaked.name}`);
assert.equal(leaked.friendlySubline, 'Paid via UPI, Axis Bank');

const hotstar = extractSbiNameAndUtr('WDL TFR UPI/DR/631900000002/JioHotstar/YESB/hotstaronl/Co 0000000000003 AT 10001 BRANCH');
assert.equal(hotstar.name, 'JioHotstar');
assert.equal(hotstar.friendlySubline, 'Paid via UPI, Yes Bank');

// Safe overlapping multi-month stacking (two identical ₹35 coffees on same day across Dec & Jan super.money PDFs!)
const smDec = [
  { id: 'd1', source: 'supermoney' as const, sourceFile: 'sm_dec.pdf', date: '2026-11-10', direction: 'debit' as const, amount: 35, rawName: 'Cafe Corner', rawDetails: 'Cafe Corner', accountKey: 'RUPAY_CC', status: 'SUCCESS' as const, orderIndex: 1 },
  { id: 'd2', source: 'supermoney' as const, sourceFile: 'sm_dec.pdf', date: '2026-11-10', direction: 'debit' as const, amount: 35, rawName: 'Cafe Corner', rawDetails: 'Cafe Corner', accountKey: 'RUPAY_CC', status: 'SUCCESS' as const, orderIndex: 2 },
];
const smJanOverlap = [
  { id: 'j1', source: 'supermoney' as const, sourceFile: 'sm_jan.pdf', date: '2026-11-10', direction: 'debit' as const, amount: 35, rawName: 'Cafe Corner', rawDetails: 'Cafe Corner', accountKey: 'RUPAY_CC', status: 'SUCCESS' as const, orderIndex: 10 },
  { id: 'j2', source: 'supermoney' as const, sourceFile: 'sm_jan.pdf', date: '2026-11-10', direction: 'debit' as const, amount: 35, rawName: 'Cafe Corner', rawDetails: 'Cafe Corner', accountKey: 'RUPAY_CC', status: 'SUCCESS' as const, orderIndex: 11 },
  { id: 'j3', source: 'supermoney' as const, sourceFile: 'sm_jan.pdf', date: '2026-12-05', direction: 'debit' as const, amount: 120, rawName: 'Book Store', rawDetails: 'Book Store', accountKey: 'RUPAY_CC', status: 'SUCCESS' as const, orderIndex: 12 },
];
const stacked = reconcileTransactions({
  rawTransactions: [...smDec, ...smJanOverlap],
  existingTransactions: [],
  personGroups: [],
  autoTagRules: [],
  accountLabels: { RUPAY_CC: 'RuPay CC' },
  myNames: [],
});
const cafeCount = stacked.transactions.filter((t) => t.displayName === 'Cafe Corner').length;
assert.equal(cafeCount, 2, `Expected 2 Cafe Corner rows (kept same-day repeat, skipped overlap), got ${cafeCount}`);
assert.equal(stacked.stats.skippedDuplicates, 2, `Expected 2 skipped overlapping duplicates, got ${stacked.stats.skippedDuplicates}`);

// paidFor preservation across re-import
const withPaidFor = stacked.transactions.map((t) =>
  t.displayName === 'Book Store' ? { ...t, paidFor: 'Sister', userEdited: true } : t
);
const restacked = reconcileTransactions({
  rawTransactions: [...smDec, ...smJanOverlap],
  existingTransactions: withPaidFor,
  personGroups: [],
  autoTagRules: [],
  accountLabels: { RUPAY_CC: 'RuPay CC' },
  myNames: [],
});
const bookAfter = restacked.transactions.find((t) => t.displayName === 'Book Store');
assert.equal(bookAfter?.paidFor, 'Sister', 'paidFor must survive re-import');
assert.ok(buildCsvContent(restacked.transactions).includes('Paid For'), 'CSV must include Paid For column');

// Date range preset bounds
const b3m = computeDateRangeBounds('3m', undefined, undefined, '2026-12-25');
assert.equal(b3m.from, '2026-10-01');
assert.equal(b3m.to, '2026-12-31');
assert.equal(isDateInRange('2026-11-15', b3m), true);
assert.equal(isDateInRange('2026-09-30', b3m), false);
console.log('   OK: All v1.2.0 regression checks passed!');

console.log('6) Testing v1.3 improvements (truncated merchants & suggested merges)...');
assert.equal(expandKnownMerchantName('Blue Dar'), 'Blue Dart');
assert.equal(expandKnownMerchantName('Amazon P'), 'Amazon Pay');
assert.equal(expandKnownMerchantName('Swiggy I'), 'Swiggy Instamart');
const sugInput = [
  { ...rec.transactions[0], id: 's1', displayName: 'Alex Mor', canonicalRawName: 'alex mor', isRawPhoneName: false, tag: 'expense' as const },
  { ...rec.transactions[0], id: 's2', displayName: 'Alex Morgan', canonicalRawName: 'alex morgan', isRawPhoneName: false, tag: 'expense' as const },
];
const sugs = findSuggestedMerges(sugInput, [], []);
assert.equal(sugs.length, 1, 'Expected 1 suggested merge for Alex Mor -> Alex Morgan');
assert.equal(sugs[0].suggestedDisplayName, 'Alex Morgan');
console.log('   OK: All v1.3.0 checks passed!');

console.log('7) Testing v1.4 vertically-centered ATM WDL cell shifting, branch cleanup & PDF snippet...');
const centeredSbiRows: PdfRow[] = [
  row(2, 40, [[20, 'Value Date'], [85, 'Post Date'], [140, 'Details'], [290, 'Ref No/'], [360, 'Debit'], [430, 'Credit'], [500, 'Balance']]),
  // Previous tx ends with branch stamp
  row(2, 70, [[140, 'UPI/CR/610000000001/SAMUSER/S']]),
  row(2, 82, [[20, '01/09/2026'], [85, '01/09/2026'], [140, 'BIN/samuser/UPI'], [290, '-'], [360, '-'], [430, '500.00'], [500, '46,217.50']]),
  row(2, 94, [[140, '0000000000004 AT 10001']]),
  row(2, 106, [[140, 'CITY(EAST)']]),
  // ATM WDL row where "ATM WDL ATM CASH" sits ABOVE the centered date row!
  row(2, 122, [[140, 'ATM WDL ATM CASH']]),
  row(2, 134, [[20, '01/09/2026'], [85, '01/09/2026'], [140, '1000000001 SAMPLE RD. MAIN'], [290, '-'], [360, '8,000.00'], [430, '-'], [500, '38,217.50']]),
  row(2, 146, [[140, 'ROAD. SECTOR']]),
  // Next tx starts with "WDL TFR" ABOVE its centered date row!
  row(2, 162, [[140, 'WDL TFR']]),
  row(2, 174, [[20, '01/09/2026'], [85, '01/09/2026'], [140, 'UPI/DR/610000000002/SAMPLEB'], [290, '-'], [360, '24.00'], [430, '-'], [500, '38,193.50']]),
];
const centeredParsed = parseSbiPdf(centeredSbiRows, 'sbi_centered.pdf');
assert.equal(centeredParsed.transactions.length, 3, 'Expected 3 vertically-centered SBI rows');
const atmRow = centeredParsed.transactions.find((t) => t.amount === 8000);
assert.ok(atmRow, 'Expected ₹8,000 ATM row');
assert.equal(atmRow.rawName, 'ATM Cash Withdrawal', `Expected ATM Cash Withdrawal, got: ${atmRow.rawName}`);
assert.equal(atmRow.pdfSnippet?.page, 2, 'Expected pdfSnippet page = 2');
assert.ok(atmRow.pdfSnippet?.lines.some((l) => l.includes('ATM WDL')), 'Expected PDF snippet to contain ATM WDL line');
assert.ok(!atmRow.pdfSnippet?.lines.some((l) => l.includes('WDL TFR')), 'ATM row must NOT swallow next WDL TFR line');

// Legacy shifted ATM row auto-upgrade test
const legacyAtm = extractSbiNameAndUtr('1000000002 Sample Rd. Main Road. Sector W');
assert.equal(legacyAtm.name, 'ATM Cash Withdrawal', `Legacy ATM row should clean up, got: ${legacyAtm.name}`);

const legacyBranchRemnant = extractSbiNameAndUtr('0000000000005 AT 10001 CITY(EAST) Balan');
assert.equal(legacyBranchRemnant.name, 'Bank Entry (Check PDF)', `Branch remnant should clean up, got: ${legacyBranchRemnant.name}`);
console.log('   OK: All v1.4.0 ATM & PDF snippet checks passed!');

console.log('8) Testing v1.5 CRITICAL checks (NEFT salary credit math, NEFT* grouping, GPay header scrub, re-import upgrade)...');
// Synthetic NEFT*IFSC*REF*COMPANY parsing
const neft1 = extractSbiNameAndUtr('DEP TFR NEFT*BARC0INBBIR*001ONCF262 434154*ACME CORP 0000000000006 AT 10001 BRANCH');
assert.equal(neft1.name, 'Acme Corp', `Expected Acme Corp, got: ${neft1.name}`);
assert.equal(neft1.utr, '001ONCF262434154');
assert.equal(neft1.friendlySubline, 'NEFT credit, Barclays');

const neft2 = extractSbiNameAndUtr('DEP TFR NEFT*BARC0INBBIR*001ONCF262 434607*ACME CORP 0000000000006 AT 10001 BRANCH');
assert.equal(neft2.name, 'Acme Corp', 'Both NEFT salary entries MUST share identical name for grouping');

const neftUtks = extractSbiNameAndUtr('WDL TFR NEFT*UTKS0000002*UTKSN2624 6035031*UTKARSH BANK');
assert.equal(neftUtks.name, 'Utkarsh Bank');
assert.equal(neftUtks.friendlySubline, 'NEFT debit, Utkarsh Bank');

// Bare WDL TFR guard
const bareWdl = extractSbiNameAndUtr('WDL TFR');
assert.equal(bareWdl.name, 'Bank Debit (Check PDF)');

// Mathematical balance-delta verifier: deliberately pass NEFT salary credits as WRONG direction='debit'!
const wrongDirRows = [
  { id: 'r1', source: 'sbi' as const, sourceFile: 's.pdf', date: '2026-08-30', direction: 'debit' as const, amount: 20, balance: 4345.5, rawName: 'Shop A', rawDetails: 'WDL TFR', accountKey: 'SBI', status: 'SUCCESS' as const, orderIndex: 0 },
  { id: 'r2', source: 'sbi' as const, sourceFile: 's.pdf', date: '2026-08-31', direction: 'debit' as const, amount: 1500, balance: 5845.5, rawName: 'Acme Corp', rawDetails: 'NEFT*BARC0INBBIR*001*ACME CORP', accountKey: 'SBI', status: 'SUCCESS' as const, orderIndex: 1 },
  { id: 'r3', source: 'sbi' as const, sourceFile: 's.pdf', date: '2026-08-31', direction: 'debit' as const, amount: 32372, balance: 38217.5, rawName: 'Acme Corp', rawDetails: 'NEFT*BARC0INBBIR*002*ACME CORP', accountKey: 'SBI', status: 'SUCCESS' as const, orderIndex: 2 },
  { id: 'r4', source: 'sbi' as const, sourceFile: 's.pdf', date: '2026-09-01', direction: 'credit' as const, amount: 8000, balance: 30217.5, rawName: 'ATM Cash Withdrawal', rawDetails: 'ATM WDL', accountKey: 'SBI', status: 'SUCCESS' as const, orderIndex: 3 },
];
const vCheck = verifyDirectionsWithRunningBalance(wrongDirRows);
assert.equal(vCheck.correctedCount, 3, `Expected 3 mathematically flipped rows, got ${vCheck.correctedCount}`);
assert.equal(vCheck.transactions[1].direction, 'credit', '₹1,500 NEFT salary MUST be credit');
assert.equal(vCheck.transactions[2].direction, 'credit', '₹32,372 NEFT salary MUST be credit');
assert.equal(vCheck.transactions[3].direction, 'debit', '₹8,000 ATM withdrawal MUST be debit');

// Re-import replaces stale raw row without pdfSnippet while preserving manual edits
const staleRaw = [
  { id: 'old1', source: 'sbi' as const, sourceFile: 'old.pdf', date: '2026-08-31', direction: 'debit' as const, amount: 32372, balance: 38217.5, utr: '001ONCF262434607', rawName: 'Barc0inbbir 001oncf262', rawDetails: 'NEFT*BARC0INBBIR*001ONCF262 434607*ACME CORP', accountKey: 'SBI', status: 'SUCCESS' as const, orderIndex: 2 },
  { id: 'old0', source: 'sbi' as const, sourceFile: 'old.pdf', date: '2026-08-30', direction: 'debit' as const, amount: 20, balance: 5845.5, rawName: 'Shop', rawDetails: 'WDL TFR', accountKey: 'SBI', status: 'SUCCESS' as const, orderIndex: 1 },
];
const freshRaw = [
  { ...staleRaw[0], id: 'new1', sourceFile: 'fresh.pdf', direction: 'credit' as const, pdfSnippet: { fileName: 'fresh.pdf', page: 2, format: 'bank_table' as const, dateText: '31/08/2026', lines: ['NEFT*BARC0INBBIR*001ONCF262434607*ACME CORP'], creditText: '₹32,372', balanceText: '₹38,217.50' } },
];
const upgraded = reconcileTransactions({
  rawTransactions: [...staleRaw, ...freshRaw],
  existingTransactions: [],
  personGroups: [],
  autoTagRules: [],
  accountLabels: { SBI: 'SBI' },
  myNames: [],
});
const salaryTx = upgraded.transactions.find((t) => t.amount === 32372);
assert.equal(salaryTx?.direction, 'credit', 'Fresh salary credit must replace stale debit');
assert.equal(salaryTx?.displayName, 'Acme Corp', 'Salary name must clean to Acme Corp');
assert.equal(salaryTx?.tag, 'income', 'Salary credit must default to income tag');
assert.equal(salaryTx?.pdfSnippets?.[0].page, 2, 'Fresh pdfSnippet must replace stale row');

// GPay header "<phone>, <email>" leak cleanup in reconciler
const gpayDirty = [
  { id: 'gp1', source: 'gpay' as const, sourceFile: 'gp.pdf', date: '2026-11-04', direction: 'credit' as const, amount: 30, utr: '600000000099', rawName: 'State Bank of India 1234 9876543210, sample@example.com', rawDetails: 'Self', accountKey: 'SBI', status: 'SUCCESS' as const, orderIndex: 1 },
  { id: 'sb1', source: 'sbi' as const, sourceFile: 'sb.pdf', date: '2026-11-04', direction: 'credit' as const, amount: 30, utr: '600000000099', rawName: 'Self', rawDetails: 'UPI/CR/600000000099/SELF/SBIN/self/UPI', accountKey: 'SBI', status: 'SUCCESS' as const, orderIndex: 1 },
];
const gpayClean = reconcileTransactions({
  rawTransactions: gpayDirty,
  existingTransactions: [],
  personGroups: [],
  autoTagRules: [],
  accountLabels: { SBI: 'SBI' },
  myNames: [],
});
assert.ok(!gpayClean.transactions[0].displayName.includes('example.com'), 'Email must NEVER leak into displayName');
console.log('   OK: All v1.5.0 critical financial accuracy checks passed!');

console.log('9) Testing v1.6.0 (SuperCard/credit card parser, ordinal dates, CC sign toggle, Online+UPI dedupe, failedRows)...');
assert.equal(parseAnyDate('1st December 2026'), '2026-12-01');
assert.equal(parseAnyDate('2nd Nov, 2026'), '2026-11-02');
assert.equal(parseAnyDate('3rd Nov, 2026'), '2026-11-03');
assert.equal(parseAnyDate('10th Nov, 2026'), '2026-11-10');
assert.equal(parseAmount('- ₹774.00'), -774);
assert.equal(parseAmount('− ₹22,242.00'), -22242);
assert.equal(parseAmount('₹2,159.32'), 2159.32);

const ccRows: PdfRow[] = [
  // Page 1 summary (must be skipped!)
  row(1, 40, [[20, 'super.money'], [400, 'Utkarsh Small Finance Bank']]),
  row(1, 80, [[20, 'Statement Date'], [400, '1st December 2026']]),
  row(1, 100, [[20, 'Billing Cycle'], [400, '1st November 2026 - 30th November 2026']]),
  row(1, 130, [[20, 'Total Amount Due'], [400, '₹0.00'], [480, 'Minimum Amount Due']]),
  row(1, 170, [[20, 'Calculation of Total Due']]),
  row(1, 190, [[20, 'Transactions and EMIs'], [460, '₹35,334.86']]),
  row(1, 210, [[20, 'Repayments'], [460, '₹7,900.00']]),
  // Page 2 All Transactions table
  row(2, 40, [[20, 'All Transactions']]),
  row(2, 70, [[20, 'Date'], [120, 'Mode'], [200, 'Description'], [470, 'Amount (INR)']]),
  // Refund with "- ₹" (credit!)
  row(2, 95, [[20, '2nd Nov, 2026'], [120, 'Online'], [200, 'FlipkartInternetPrivate'], [465, '- ₹774.00']]),
  // Refund with split "-" token slightly left of Amount header
  row(2, 120, [[20, '10th Nov, 2026'], [120, 'Online'], [200, 'INDIGOAIRLINE'], [415, '-'], [465, '₹22,242.00']]),
  // Card UPI payment (matches super.money!)
  row(2, 145, [[20, '2nd Nov, 2026'], [120, 'UPI'], [200, 'SAMPLE VENDOR A'], [470, '₹10.00']]),
  // Online spend with exact same amount as a different UPI spend on same day (must NOT falsely merge!)
  row(2, 170, [[20, '3rd Nov, 2026'], [120, 'Online'], [200, 'ALPHA CLOUD STORE'], [470, '₹2,159.32']]),
  // Bill repayment credit (must auto-tag self!)
  row(2, 195, [[20, '15th Nov, 2026'], [120, 'Online'], [200, 'BBPS Payment Received'], [465, '- ₹7,900.00']]),
  // Repeat header on page 3 (must be ignored)
  row(3, 40, [[20, 'Date'], [120, 'Mode'], [200, 'Description'], [470, 'Amount (INR)']]),
  row(3, 65, [[20, '16th Nov, 2026'], [120, 'Online'], [200, 'EATCLUB'], [470, '₹141.00']]),
];

const ccFullText = ccRows.map((r) => r.text).join('\n');
assert.equal(detectPdfSource(ccFullText, 'Statement - SuperCard - 01-12-2026.pdf'), 'credit_card');
assert.equal(detectPdfSource(ccFullText, 'monthly_bill.pdf'), 'credit_card');

const ccParsed = parseCreditCardPdf(ccRows, 'Statement - SuperCard - 01-12-2026.pdf');
assert.equal(ccParsed.transactions.length, 6, `Expected 6 CC transactions (skipping page 1 summary), got ${ccParsed.transactions.length}`);
const fkRefund = ccParsed.transactions.find((t) => t.amount === 774);
assert.equal(fkRefund?.direction, 'credit', 'Negative CC amount must be credit (refund)');
assert.equal(fkRefund?.rawName, 'Flipkart');
assert.equal(fkRefund?.pdfSnippet?.format, 'credit_card_row');
assert.equal(fkRefund?.pdfSnippet?.modeText, 'Online');
const indigoRefund = ccParsed.transactions.find((t) => t.amount === 22242);
assert.equal(indigoRefund?.direction, 'credit', 'Split minus token must still parse as credit');
assert.equal(indigoRefund?.rawName, 'IndiGo Airlines');
const eatClub = ccParsed.transactions.find((t) => t.amount === 141);
assert.equal(eatClub?.rawName, 'EatClub');
assert.equal(eatClub?.direction, 'debit', 'Positive CC amount must be debit (spend)');

// Reconcile SuperCard PDF + overlapping super.money UPI rows (including same-day ₹2,159.32 collision test)
const smCardOverlap = [
  { id: 'sm_cc_1', source: 'supermoney' as const, sourceFile: 'sm.pdf', date: '2026-11-02', direction: 'debit' as const, amount: 10, rawName: 'Sample Vendor A', rawDetails: 'Sample Vendor A | Utkarsh XX99', accountRaw: 'Utkarsh XX99', accountKey: 'RUPAY_CC', status: 'SUCCESS' as const, orderIndex: 1 },
  { id: 'sm_cc_2', source: 'supermoney' as const, sourceFile: 'sm.pdf', date: '2026-11-03', direction: 'debit' as const, amount: 2159.32, rawName: 'Different UPI Shop', rawDetails: 'Different UPI Shop | Utkarsh XX99', accountRaw: 'Utkarsh XX99', accountKey: 'RUPAY_CC', status: 'SUCCESS' as const, orderIndex: 2 },
];
const ccRec = reconcileTransactions({
  rawTransactions: [...ccParsed.transactions, ...smCardOverlap],
  existingTransactions: [],
  personGroups: [],
  autoTagRules: [],
  accountLabels: { RUPAY_CC: 'RuPay CC' },
  myNames: [],
});
assert.equal(ccRec.transactions.filter((t) => t.amount === 10).length, 1, 'Card UPI row must deduplicate with super.money');
assert.equal(ccRec.transactions.filter((t) => t.amount === 2159.32).length, 2, 'Online card spend must NOT merge with unrelated same-amount UPI row');
assert.equal(ccRec.transactions.find((t) => t.amount === 774)?.tag, 'income', 'Merchant refund must stay income, not self');
assert.equal(ccRec.transactions.find((t) => t.amount === 7900)?.tag, 'self', 'Card bill repayment must auto-tag self');
assert.equal(ccRec.transactions.find((t) => t.amount === 141)?.tag, 'expense', 'Normal SuperCard purchase must stay expense, NOT self');

// Generic column mapper credit-card sign mode
const mappedCc = applyGenericMapping(
  [
    ['Date', 'Description', 'Amount'],
    ['02/11/2026', 'Online Shop', '499.00'],
    ['03/11/2026', 'Refund Item', '- 199.00'],
    ['04/11/2026', 'Bill Payment', '1,000.00 CR'],
  ],
  {
    dateCol: 0,
    detailsCol: 1,
    debitCol: -1,
    creditCol: -1,
    amountCol: 2,
    balanceCol: -1,
    refCol: -1,
    accountKey: 'HDFC_CC',
    accountLabel: 'HDFC Card',
    headerRowIndex: 0,
    isCreditCardSign: true,
  },
  'hdfc_cc.csv'
);
assert.equal(mappedCc.length, 3);
assert.equal(mappedCc[0].direction, 'debit');
assert.equal(mappedCc[1].direction, 'credit');
assert.equal(mappedCc[2].direction, 'credit');

// super.money failedRows check
assert.equal(smParsed.failedRows.length, 1, 'Expected 1 detailed failed row in supermoneyParser output');
assert.equal(smParsed.failedRows[0].status, 'FAILED');
assert.equal(smParsed.failedRows[0].amount, 50000);
assert.equal(smParsed.failedRows[0].page, 1);
assert.equal(smParsed.failedRows[0].pdfSnippet?.statusText, 'FAILED');
console.log('   OK: All v1.6.0 credit card, ordinal date, sign toggle, dedupe, and failedRows checks passed!');

console.log('10) Testing v1.7.0 (leading branch stamp leak, wrapped UPI names, summary footer cutoff, paidFor merge suggestion)...');
// Case A: Direct extractSbiNameAndUtr healing for existing saved sessions with leaked leading branch + footer
const healedBlueDart = extractSbiNameAndUtr(
  'CITY(EAST) WDL TFR UPI/DR/635000000001/Blue Dar/UTIB/amzn-d273e/UPI 0097000000001 AT 10001 CITY(EAST) Dr Count Cr Count Total Debits 168 49'
);
assert.equal(healedBlueDart.name, 'Blue Dart', `Expected Blue Dart, got: ${healedBlueDart.name}`);
assert.ok(!healedBlueDart.cleanedDetails.includes('Dr Count'), 'Footer summary must be stripped');
assert.ok(!healedBlueDart.cleanedDetails.startsWith('CITY'), 'Leading branch must be stripped');

const healedAmazon = extractSbiNameAndUtr(
  'CITY(EAST) WDL TFR UPI/DR/635000000002/Amazon P/UTIB/amazonpayb/You 0097000000001 AT 10001'
);
assert.equal(healedAmazon.name, 'Amazon Pay', `Expected Amazon Pay, got: ${healedAmazon.name}`);

const healedPerson = extractSbiNameAndUtr(
  'CITY(EAST) WDL TFR UPI/DR/635000000003/SAMPLEUSER /UTIB/gpay-11259/UPI 0097000000002 AT 10001 CITY(EAST)'
);
assert.equal(healedPerson.name, 'Sampleuser', `Expected Sampleuser, got: ${healedPerson.name}`);
assert.equal(healedPerson.utr, '635000000003');

const healedNeftWithBranch = extractSbiNameAndUtr(
  'CITY(EAST) DEP TFR NEFT*BARC0INBBIR*001ONCF262 434999*ACME CORP 0000000000006 AT 10001 CITY(EAST)'
);
assert.equal(healedNeftWithBranch.name, 'Acme Corp');
assert.equal(healedNeftWithBranch.friendlySubline, 'NEFT credit, Barclays');

// Case B: Full parseSbiPdf with branch continuation line right after stamp + footer table at bottom
const wrappedSbiRows: PdfRow[] = [
  row(18, 40, [[20, 'Value Date'], [85, 'Post Date'], [140, 'Details'], [290, 'Ref No/'], [360, 'Debit'], [430, 'Credit'], [500, 'Balance']]),
  row(18, 70, [[140, 'WDL TFR']]),
  row(18, 82, [[20, '24/12/2026'], [85, '24/12/2026'], [140, 'UPI/DR/635000000002/Amazon'], [290, '-'], [360, '141.00'], [430, '-'], [500, '62,271.86']]),
  row(18, 94, [[140, 'P/UTIB/amazonpayb/You']]),
  row(18, 106, [[140, '0097000000001 AT 10001']]),
  row(18, 118, [[140, 'CITY(EAST)']]),
  row(18, 134, [[140, 'WDL TFR']]),
  row(18, 146, [[20, '24/12/2026'], [85, '24/12/2026'], [140, 'UPI/DR/635000000001/Blue'], [290, '-'], [360, '500.00'], [430, '-'], [500, '61,771.86']]),
  row(18, 158, [[140, 'Dar/UTIB/amzn-d273e/UPI']]),
  row(18, 170, [[140, '0097000000001 AT 10001']]),
  row(18, 182, [[140, 'CITY(EAST)']]),
  row(18, 210, [[20, 'Dr Count Cr Count Total']]),
  row(18, 222, [[20, 'Debits']]),
  row(18, 234, [[20, '168 49']]),
];
const wrappedParsed = parseSbiPdf(wrappedSbiRows, 'sbi_wrapped.pdf');
assert.equal(wrappedParsed.transactions.length, 2, 'Expected 2 SBI transactions');
assert.equal(wrappedParsed.transactions[0].rawName, 'Amazon Pay');
assert.equal(wrappedParsed.transactions[1].rawName, 'Blue Dart');
assert.ok(
  !wrappedParsed.transactions[1].pdfSnippet?.lines.some((l) => l.includes('Dr Count') || l.includes('168 49')),
  'Footer summary must NOT leak into last transaction pdfSnippet'
);
assert.ok(
  !wrappedParsed.transactions[1].pdfSnippet?.lines[0]?.includes('CITY(EAST)'),
  'CITY(EAST) continuation line must stay on previous transaction, not leak to top of next'
);

// Case C: Reconciler auto-heals legacy broken rows while keeping user paidFor + tag untouched!
const legacyBroken = [
  {
    id: 'leg1',
    source: 'sbi' as const,
    sourceFile: 'old.pdf',
    date: '2026-12-24',
    direction: 'debit' as const,
    amount: 500,
    balance: 61771.86,
    utr: '635000000001',
    rawName: 'City(East) Wdl Tfr Upi/Dr/635000000001/',
    rawDetails: 'CITY(EAST) WDL TFR UPI/DR/635000000001/Blue Dar/UTIB/amzn-d273e/UPI 0097000000001 AT 10001',
    accountKey: 'SBI',
    status: 'SUCCESS' as const,
    orderIndex: 1,
  },
];
const existingWithPaidFor = [
  {
    id: 'tx_old',
    date: '2026-12-24',
    direction: 'debit' as const,
    amount: 500,
    utr: '635000000001',
    accountKey: 'SBI',
    accountLabel: 'SBI',
    appSource: 'bank' as const,
    canonicalRawName: 'city east wdl tfr upi dr 635000000001',
    displayName: 'City(East) Wdl Tfr Upi/Dr/635000000001/',
    bankNarration: legacyBroken[0].rawDetails,
    sourceNames: [],
    sourceFiles: ['old.pdf'],
    tag: 'lent' as const,
    category: 'Shopping',
    paidFor: 'Friend A',
    userEdited: true,
    userEditedName: false,
  },
];
const healedRec = reconcileTransactions({
  rawTransactions: legacyBroken,
  existingTransactions: existingWithPaidFor,
  personGroups: [],
  autoTagRules: [],
  accountLabels: { SBI: 'SBI' },
  myNames: [],
});
assert.equal(healedRec.transactions[0].displayName, 'Blue Dart', 'Legacy auto-name must heal to Blue Dart');
assert.equal(healedRec.transactions[0].paidFor, 'Friend A', 'paidFor must be preserved');
assert.equal(healedRec.transactions[0].tag, 'lent', 'tag must be preserved');

// Case D: Suggested merges detects paidFor short name matching full direct person name!
const pfSugList = [
  { ...healedRec.transactions[0], id: 'p1', displayName: 'Blue Dart', canonicalRawName: 'blue dart', paidFor: 'Friend A', tag: 'lent' as const },
  { ...healedRec.transactions[0], id: 'p2', displayName: 'Friend A Khan', canonicalRawName: 'friend a khan', paidFor: undefined, tag: 'expense' as const },
];
const pfSugs = findSuggestedMerges(pfSugList, [], []);
assert.ok(
  pfSugs.some((s) => s.shortKey === 'friend a' && s.fullKey === 'friend a khan'),
  'Expected suggested merge between paidFor name and fuller direct person name'
);
console.log('   OK: All v1.7.0 verification checks passed!');

console.log('11) Testing v1.9.0 CRITICAL GPay incoming credit naming (Received from vs Paid to <own bank>)...');
// Live parser test: incoming credit where GPay writes "Received from <Sender> ... Paid to <Own Bank XXXX>"
const gpayCreditRows: PdfRow[] = [
  row(4, 40, [[20, 'Date & time'], [140, 'Transaction details'], [490, 'Amount']]),
  row(4, 80, [[20, '18 Sep, 2026'], [140, 'Received from Sample Sender One'], [490, '₹100']]),
  row(4, 92, [[20, '04:40 PM'], [140, 'UPI reference number: 600000000111']]),
  row(4, 104, [[140, 'Paid to State Bank of India 1234']]),
  row(4, 130, [[20, '08 Sep, 2026'], [140, 'Received from Sample Sender Two'], [490, '₹1,200']]),
  row(4, 142, [[20, '02:02 PM'], [140, 'UPI reference number: 600000000222']]),
  row(4, 154, [[140, 'Paid to State Bank of India 1234']]),
  row(4, 180, [[20, '10 Sep, 2026'], [140, 'Refund from Example Store'], [490, '₹499']]),
  row(4, 192, [[20, '11:00 AM'], [140, 'UPI reference number: 600000000333']]),
  row(4, 204, [[140, 'Paid to HDFC Bank 5678']]),
  row(4, 230, [[20, '11 Sep, 2026'], [140, 'Paid to Corner Shop'], [490, '₹60']]),
  row(4, 242, [[20, '09:15 AM'], [140, 'UPI reference number: 600000000444']]),
  row(4, 254, [[140, 'Paid by State Bank of India 1234']]),
];
const gpayCrParsed = parseGpayPdf(gpayCreditRows, 'gpay_credits.pdf');
assert.equal(gpayCrParsed.transactions.length, 4);
assert.equal(gpayCrParsed.transactions[0].direction, 'credit');
assert.equal(gpayCrParsed.transactions[0].rawName, 'Sample Sender One', `Must extract sender, not own bank! Got: ${gpayCrParsed.transactions[0].rawName}`);
assert.equal(gpayCrParsed.transactions[0].accountKey, 'SBI');
assert.equal(gpayCrParsed.transactions[1].direction, 'credit');
assert.equal(gpayCrParsed.transactions[1].rawName, 'Sample Sender Two');
assert.equal(gpayCrParsed.transactions[2].direction, 'credit');
assert.equal(gpayCrParsed.transactions[2].rawName, 'Example Store');
assert.equal(gpayCrParsed.transactions[2].accountKey, 'HDFC');
assert.equal(gpayCrParsed.transactions[3].direction, 'debit');
assert.equal(gpayCrParsed.transactions[3].rawName, 'Corner Shop');

assert.equal(isOwnBankAccountLabel('State Bank of India 1234'), true);
assert.equal(isOwnBankAccountLabel('Utkarsh SuperCard Repayment'), false);
assert.equal(isOwnBankAccountLabel('Sample Sender One'), false);

// Legacy saved session auto-heal test: old raw row had rawName='State Bank of India 1234' & direction='debit'
const staleGpayCredit = [
  {
    id: 'old_gp_cr',
    source: 'gpay' as const,
    sourceFile: 'old_gp.pdf',
    date: '2026-09-18',
    time: '16:40',
    direction: 'debit' as const,
    amount: 100,
    utr: '600000000111',
    rawName: 'State Bank of India 1234',
    rawDetails: 'Received from Sample Sender One | UPI reference number: 600000000111 | Paid to State Bank of India 1234',
    accountRaw: 'State Bank of India 1234',
    accountKey: 'SBI',
    status: 'SUCCESS' as const,
    orderIndex: 1,
  },
  {
    id: 'bank_cr_1',
    source: 'sbi' as const,
    sourceFile: 'sbi.pdf',
    date: '2026-09-18',
    direction: 'credit' as const,
    amount: 100,
    balance: 10100,
    utr: '600000000111',
    rawName: 'Sample Sender',
    rawDetails: 'DEP TFR UPI/CR/600000000111/SAMPLE SENDER/SBIN/sample/UPI',
    accountKey: 'SBI',
    status: 'SUCCESS' as const,
    orderIndex: 1,
  },
];
const healedGpRec = reconcileTransactions({
  rawTransactions: staleGpayCredit,
  existingTransactions: [
    {
      ...healedRec.transactions[0],
      id: 'tx_prev',
      date: '2026-09-18',
      direction: 'credit',
      amount: 100,
      utr: '600000000111',
      accountKey: 'SBI',
      displayName: 'State Bank of India 1234',
      tag: 'repaid',
      note: 'Paid back cash',
      userEdited: true,
      userEditedName: false,
    },
  ],
  personGroups: [],
  autoTagRules: [],
  accountLabels: { SBI: 'SBI' },
  myNames: [],
});
assert.equal(healedGpRec.transactions.length, 1);
assert.equal(healedGpRec.transactions[0].displayName, 'Sample Sender One', 'Legacy GPay credit must auto-heal to actual sender');
assert.equal(healedGpRec.transactions[0].direction, 'credit');
assert.equal(healedGpRec.transactions[0].tag, 'repaid', 'Manual tag must survive healing');
assert.equal(healedGpRec.transactions[0].note, 'Paid back cash', 'Manual note must survive healing');
assert.equal(extractGpayPartyAndAccount('Received from Test Person UPI reference number: 600000000555 Paid to Axis Bank 9999').rawName, 'Test Person');
console.log('   OK: All v1.9.0 GPay incoming credit naming & auto-heal checks passed!');
