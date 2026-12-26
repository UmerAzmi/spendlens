import * as XLSX from 'xlsx';
import type { SessionState, Transaction } from '../types';
import { TX_TAG_META } from '../types';
import { exportBinaryFile, exportTextFile, type ExportMode } from './nativeBridge';
import { formatINR } from './utils';

function stamp(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function exportSessionJson(state: SessionState, mode: ExportMode = 'save') {
  const fileName = `spendlens-session-${stamp()}.json`;
  const content = JSON.stringify(state, null, 2);
  return exportTextFile(fileName, content, 'application/json', mode);
}

export function buildCsvContent(transactions: Transaction[]): string {
  const header = [
    'Date',
    'Time',
    'Person / Merchant',
    'Paid For',
    'Account',
    'App Source',
    'Direction',
    'Amount',
    'Tag',
    'Category',
    'Balance',
    'UTR',
    'Note',
    'Needs Review',
    'Bank Narration',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const rows = transactions.map((t) =>
    [
      t.date,
      t.time || '',
      t.displayName,
      t.paidFor || '',
      t.accountLabel,
      t.appSource,
      t.direction,
      t.direction === 'debit' ? -t.amount : t.amount,
      TX_TAG_META[t.tag].label,
      t.category,
      t.balance ?? '',
      t.utr || '',
      t.note || '',
      t.needsReview ? 'YES' : '',
      t.bankNarration,
    ]
      .map(esc)
      .join(',')
  );
  return [header.join(','), ...rows].join('\n');
}

export async function exportTransactionsCsv(transactions: Transaction[], mode: ExportMode = 'save') {
  const fileName = `spendlens-transactions-${stamp()}.csv`;
  return exportTextFile(fileName, buildCsvContent(transactions), 'text/csv;charset=utf-8', mode);
}

export async function exportExcelWorkbook(state: SessionState, mode: ExportMode = 'save') {
  const wb = XLSX.utils.book_new();
  const txs = state.transactions;

  // Sheet 1: All Transactions
  const allRows = txs.map((t) => ({
    Date: t.date,
    Time: t.time || '',
    Person: t.displayName,
    'Paid For': t.paidFor || '',
    Account: t.accountLabel,
    App: t.appSource,
    Direction: t.direction,
    Debit: t.direction === 'debit' ? t.amount : '',
    Credit: t.direction === 'credit' ? t.amount : '',
    Tag: TX_TAG_META[t.tag].label,
    Category: t.category,
    Balance: t.balance ?? '',
    UTR: t.utr || '',
    Note: t.note || '',
    Review: t.needsReview ? t.reviewReason || 'Check' : '',
    Narration: t.bankNarration,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(allRows), 'All Transactions');

  // Sheet 2: By Account
  const acctMap = new Map<string, { label: string; count: number; expense: number; income: number; lent: number; repaid: number; selfOut: number; selfIn: number; passThru: number }>();
  for (const t of txs) {
    const entry = acctMap.get(t.accountKey) || {
      label: t.accountLabel,
      count: 0,
      expense: 0,
      income: 0,
      lent: 0,
      repaid: 0,
      selfOut: 0,
      selfIn: 0,
      passThru: 0,
    };
    entry.count++;
    if (t.tag === 'expense') entry.expense += t.amount;
    if (t.tag === 'income') entry.income += t.amount;
    if (t.tag === 'lent') entry.lent += t.amount;
    if (t.tag === 'repaid') entry.repaid += t.amount;
    if (t.tag === 'self') {
      if (t.direction === 'debit') entry.selfOut += t.amount;
      else entry.selfIn += t.amount;
    }
    if (t.tag === 'passthrough') entry.passThru += t.amount;
    acctMap.set(t.accountKey, entry);
  }
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      [...acctMap.values()].map((a) => ({
        Account: a.label,
        Transactions: a.count,
        Expense: Number(a.expense.toFixed(2)),
        Income: Number(a.income.toFixed(2)),
        Lent: Number(a.lent.toFixed(2)),
        Repaid: Number(a.repaid.toFixed(2)),
        'Self Out': Number(a.selfOut.toFixed(2)),
        'Self In': Number(a.selfIn.toFixed(2)),
        'Cash Pass-Through': Number(a.passThru.toFixed(2)),
      }))
    ),
    'By Account'
  );

  // Sheet 3: By Person / Merchant
  const pMap = new Map<string, { name: string; count: number; sent: number; received: number; lent: number; repaid: number }>();
  for (const t of txs) {
    const key = t.displayName.toLowerCase();
    const entry = pMap.get(key) || { name: t.displayName, count: 0, sent: 0, received: 0, lent: 0, repaid: 0 };
    entry.count++;
    if (t.direction === 'debit') entry.sent += t.amount;
    else entry.received += t.amount;
    if (t.tag === 'lent') entry.lent += t.amount;
    if (t.tag === 'repaid') entry.repaid += t.amount;
    pMap.set(key, entry);
  }
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      [...pMap.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((p) => ({
          'Person / Merchant': p.name,
          Transactions: p.count,
          'Total Sent': Number(p.sent.toFixed(2)),
          'Total Received': Number(p.received.toFixed(2)),
          Lent: Number(p.lent.toFixed(2)),
          Repaid: Number(p.repaid.toFixed(2)),
          'Lent Balance (Owed to Me)': Number((p.lent - p.repaid).toFixed(2)),
        }))
    ),
    'By Person'
  );

  // Sheet 4: Lent & Repaid Log
  const lentRows = txs
    .filter((t) => t.tag === 'lent' || t.tag === 'repaid')
    .map((t) => ({
      Date: t.date,
      Person: t.displayName,
      Type: TX_TAG_META[t.tag].label,
      Amount: t.amount,
      Account: t.accountLabel,
      Note: t.note || '',
    }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(lentRows.length ? lentRows : [{ Info: 'No Lent/Repaid entries tagged yet' }]),
    'Lent & Repaid'
  );

  // Sheet 5: Self Transfers
  const selfRows = txs
    .filter((t) => t.tag === 'self')
    .map((t) => ({
      Date: t.date,
      Name: t.displayName,
      Direction: t.direction,
      Amount: t.amount,
      Account: t.accountLabel,
      App: t.appSource,
      Note: t.note || '',
    }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(selfRows.length ? selfRows : [{ Info: 'No Self transfers found' }]),
    'Self Transfers'
  );

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return exportBinaryFile(
    `spendlens-report-${stamp()}.xlsx`,
    new Uint8Array(out),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    mode
  );
}

/**
 * Generates a single 100% self-contained, offline interactive HTML report snapshot
 * with built-in search, account filter, tag filter, and person sorting.
 */
export async function exportHtmlSnapshot(state: SessionState, mode: ExportMode = 'save') {
  const safeJson = JSON.stringify(state.transactions).replace(/</g, '\\u003c');
  const totalExpense = state.transactions.filter((t) => t.tag === 'expense').reduce((s, t) => s + t.amount, 0);
  const totalIncome = state.transactions.filter((t) => t.tag === 'income').reduce((s, t) => s + t.amount, 0);
  const totalLent = state.transactions.filter((t) => t.tag === 'lent').reduce((s, t) => s + t.amount, 0);
  const totalRepaid = state.transactions.filter((t) => t.tag === 'repaid').reduce((s, t) => s + t.amount, 0);
  const totalSelf = state.transactions.filter((t) => t.tag === 'self').reduce((s, t) => s + t.amount, 0);

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>SpendLens Snapshot (${stamp()})</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;padding:16px;font-family:system-ui,-apple-system,sans-serif;background:#020617;color:#f1f5f9}
  h1{font-size:20px;margin:0 0 4px}
  .sub{color:#94a3b8;font-size:12px;margin-bottom:16px}
  .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:16px}
  .card{background:#0f172a;border:1px solid #1e293b;border-radius:12px;padding:12px}
  .label{color:#94a3b8;font-size:11px;text-transform:uppercase;letter-spacing:.04em}
  .val{font-size:18px;font-weight:700;margin-top:4px}
  .controls{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
  input,select{background:#0f172a;color:#f1f5f9;border:1px solid #334155;border-radius:8px;padding:8px 10px;font-size:13px}
  input{flex:1;min-width:180px}
  table{width:100%;border-collapse:collapse;font-size:12px;background:#0f172a;border-radius:12px;overflow:hidden}
  th,td{padding:9px 10px;border-bottom:1px solid #1e293b;text-align:left}
  th{background:#1e293b;color:#cbd5e1;font-weight:600;position:sticky;top:0}
  .dr{color:#fb7185;font-weight:600}
  .cr{color:#34d399;font-weight:600}
  .wrap{overflow-x:auto;border:1px solid #1e293b;border-radius:12px}
  .pill{display:inline-block;padding:2px 7px;border-radius:999px;font-size:10px;background:#1e293b;color:#cbd5e1}
  .count{color:#94a3b8;font-size:12px;margin-bottom:8px}
</style>
</head>
<body>
  <h1>SpendLens Offline Report</h1>
  <div class="sub">Snapshot exported ${stamp()} • ${state.transactions.length} transactions • 100% offline</div>
  <div class="kpis">
    <div class="card"><div class="label">Expenses</div><div class="val dr">${formatINR(totalExpense)}</div></div>
    <div class="card"><div class="label">Income / Received</div><div class="val cr">${formatINR(totalIncome)}</div></div>
    <div class="card"><div class="label">Lent Balance</div><div class="val" style="color:#fbbf24">${formatINR(totalLent - totalRepaid)}</div></div>
    <div class="card"><div class="label">Self Transfers</div><div class="val" style="color:#818cf8">${formatINR(totalSelf)}</div></div>
  </div>
  <div class="controls">
    <input id="q" placeholder="Search person, category, note, UTR..." />
    <select id="acct"><option value="">All Accounts</option></select>
    <select id="tag">
      <option value="">All Tags</option>
      <option value="expense">Expense</option>
      <option value="income">Received</option>
      <option value="lent">Lent</option>
      <option value="repaid">Repaid</option>
      <option value="self">Self</option>
      <option value="passthrough">Cash Pass-Through</option>
    </select>
    <select id="app">
      <option value="">All Apps</option>
      <option value="gpay">GPay</option>
      <option value="supermoney">super.money</option>
      <option value="both">Both</option>
      <option value="bank">Bank Direct</option>
    </select>
  </div>
  <div id="count" class="count"></div>
  <div class="wrap">
    <table>
      <thead><tr><th>Date</th><th>Person / Merchant</th><th>Paid For</th><th>Account</th><th>App</th><th>Tag</th><th>Category</th><th>Amount</th><th>Note</th></tr></thead>
      <tbody id="rows"></tbody>
    </table>
  </div>
<script>
const TX = ${safeJson};
const accts = [...new Set(TX.map(t => t.accountLabel))].sort();
const acctSel = document.getElementById('acct');
accts.forEach(a => { const o = document.createElement('option'); o.value = a; o.textContent = a; acctSel.appendChild(o); });
const qEl = document.getElementById('q'), tEl = document.getElementById('tag'), aEl = document.getElementById('app');
const rowsEl = document.getElementById('rows'), countEl = document.getElementById('count');
const esc = s => String(s||'').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const fmt = n => '₹' + Math.abs(n).toLocaleString('en-IN',{maximumFractionDigits:2});
function render(){
  const q = qEl.value.toLowerCase().trim(), ac = acctSel.value, tg = tEl.value, ap = aEl.value;
  const f = TX.filter(t => {
    if (ac && t.accountLabel !== ac) return false;
    if (tg && t.tag !== tg) return false;
    if (ap && t.appSource !== ap) return false;
    if (q && !(t.displayName+' '+(t.paidFor||'')+' '+t.category+' '+(t.note||'')+' '+(t.utr||'')+' '+t.bankNarration).toLowerCase().includes(q)) return false;
    return true;
  });
  const dr = f.filter(x=>x.direction==='debit').reduce((s,x)=>s+x.amount,0);
  const cr = f.filter(x=>x.direction==='credit').reduce((s,x)=>s+x.amount,0);
  countEl.textContent = f.length + ' shown • Debit ' + fmt(dr) + ' • Credit ' + fmt(cr);
  rowsEl.innerHTML = f.map(t => '<tr><td>'+esc(t.date)+'</td><td><b>'+esc(t.displayName)+'</b></td><td>'+esc(t.paidFor||'')+'</td><td><span class="pill">'+esc(t.accountLabel)+'</span></td><td>'+esc(t.appSource)+'</td><td>'+esc(t.tag)+'</td><td>'+esc(t.category)+'</td><td class="'+(t.direction==='debit'?'dr':'cr')+'">'+(t.direction==='debit'?'-':'+')+fmt(t.amount)+'</td><td>'+esc(t.note||'')+'</td></tr>').join('');
}
[qEl, acctSel, tEl, aEl].forEach(el => el.addEventListener('input', render));
render();
</script>
</body>
</html>`;

  return exportTextFile(`spendlens-snapshot-${stamp()}.html`, html, 'text/html;charset=utf-8', mode);
}
