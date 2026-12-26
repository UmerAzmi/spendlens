# SpendLens

**Juggling multiple bank accounts, credit cards, and UPI apps makes it surprisingly hard to answer one simple question: where did my money actually go?**

SpendLens was built out of that exact frustration. Checking a bank statement shows cryptic codes instead of real shop or person names, so you end up bouncing between UPI apps (GPay, PhonePe, Paytm, and others), credit card bills, and bank PDFs just to figure out what you spent, what was a self-transfer, and who still owes you money.

SpendLens brings all of those statements together into one calm, searchable view, **100% locally on your device**. No account, no cloud, no servers, and no uploads.

- **Web App (Desktop, Laptop, iPhone & Android browsers):** https://umerazmi.github.io/spendlens/
- **Offline Android APK (zero `INTERNET` permission):** https://github.com/UmerAzmi/spendlens/releases

---

## Why It Is Safe

- **Zero uploads & zero backend:** Every PDF, CSV, and Excel file is parsed locally in your browser or Android app using a bundled `pdfjs-dist` worker.
- **Strict Content Security Policy (Web):** Blocks outbound network requests (`script-src 'self'`, `connect-src 'self' blob: data:`, `form-action 'none'`, `frame-src 'none'`).
- **Zero Internet Permission (Android APK):** `android.permission.INTERNET` and `android.permission.ACCESS_NETWORK_STATE` are explicitly removed via `tools:node="remove"`, `android:allowBackup="false"` is set, and CI runs `aapt2 dump permissions` on every release APK (failing the build if `INTERNET` ever appears).
- **No passwords stored:** Password-protected statement PDFs are unlocked in memory only and discarded immediately after reading.

---

## Supported Statement Formats

- **Bank Statements (PDF, CSV, Excel):** SBI (including multiline, vertically-centered ATM cash rows, wrapped branch stamps, and running-balance direction verification), Axis, HDFC, ICICI, Kotak, PNB, Bank of Baroda, Canara, IDFC First, plus a manual column mapper for any other bank.
- **Monthly Credit Card Statements (PDF / CSV / Excel):** SuperCard, Utkarsh, HDFC, ICICI, Axis, SBI Card, OneCard, and generic card layouts. Handles the credit card sign convention (positive = spend/debit, negative or `CR` = refund, reversal, or bill repayment/credit) and skips summary boxes automatically.
- **UPI Apps (PDF / CSV / Excel):** Built-in dedicated parsers for **Google Pay** (exact 12-digit UPI reference matching across linked bank accounts and credit cards) and **super.money** (multi-account parsing, skips `FAILED` payment attempts by default while letting you inspect and restore any item manually). Exports from other UPI apps (such as PhonePe or Paytm) can be imported through the generic parser or manual column mapper.

---

## Key Features

- **Unified multi-source reconciliation:** Matches cryptic bank narrations with real names from your UPI apps while preserving direct `Online` credit card spends that never appear in UPI histories.
- **Mathematical credit/debit verification:** Verifies bank statement direction against the running balance so NEFT/IMPS/UPI credits (like salary) are never misclassified as debits.
- **Safe overlapping-month stacking:** Import Oct-Dec today and Nov-Jan next month without duplicating overlapping rows or losing legitimate same-day repeats.
- **People & Shops directory:** Sort by `A-Z`, `Z-A`, transaction count, or total; merge duplicate spellings (with a **Compare** filter to inspect both cards before merging); unmerge individual aliases anytime.
- **Paid For Others:** Track payments made to a merchant on behalf of someone else while keeping the real recipient unchanged. Each `Paid For` person also appears inside **People & Shops**.
- **Explicit financial tags (never auto-cancelled):** `Expense`, `Received`, `Lent`, `Repaid`, `Self`, and `Cash Pass-Through`.
- **Reconstructed PDF row previews:** Inspect the source file name, page number, and columns right inside transaction details.
- **Focus Time Period:** Switch between `All Dates`, `3 Months`, `6 Months`, `This Month`, or a `Custom` range anytime without losing imported history.
- **Portable local exports:** Save and resume sessions as JSON, or export Excel (`.xlsx`), CSV (`.csv`), and interactive offline HTML snapshots.
- **Desktop & mobile craft:** Obsidian dark and warm gallery light themes, sidebar rail with `1-5` and `Escape` keyboard shortcuts on desktop, drag-and-drop file imports, and bottom navigation on mobile.

---

## Running Locally

```bash
npm install
npm run test:parsers   # runs all 10 synthetic parser & reconciliation suites
npm run dev            # starts local Vite dev server
npm run build          # type-checks and builds static dist/
```

For Android packaging:

```bash
npx cap sync android
```

---

## Privacy Note for Contributors

All tests inside `scripts/verify-parsers.ts` use 100% synthetic placeholder data. Please never submit real bank statements, personal names, emails, phone numbers, or account digits in issues or pull requests.

## License

[MIT](./LICENSE)
