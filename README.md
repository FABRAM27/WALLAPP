# Wallapp · Personal finance

**[Open Wallapp on GitHub Pages](https://fabram27.github.io/WALLAPP/)** · [Deployment status](https://github.com/FABRAM27/WALLAPP/actions/workflows/pages.yml) · [Web operations and recovery](docs/Pages.md)

Use a current browser and bookmark the address above. Open it online once and wait for **Offline ready** at the bottom of the sidebar (on mobile, open **Menu**). The app can then reopen offline in the same profile. You can also use your browser’s **Install app** or **Add to Home Screen** option where available.

- **First use** · Choose **Add first account**. Enter COP amounts with Colombian separators, for example **1.000.000,50**.
- **Moving from Windows or another device** · The web address starts with a separate ledger. In the old app, use **Data & Settings → Export full backup**. Keep the JSON private. At the new address, use **Data & Settings → Restore backup**, inspect the totals and confirm replacement. Export any existing destination ledger first. Restore replaces it, with no merge or automatic sync.
- **Updates** · Open the version at the bottom of the sidebar for the build, UTC date and update check. When **Update ready** appears, finish your work, close every Wallapp tab and installed window, then reopen your bookmark.
- **Privacy** · Financial information stays in this browser profile. Anyone able to use that profile or publish scripts on the same GitHub Pages origin could access it. Protect the profile, keep regular backups outside this public repository and never clear site data as a troubleshooting step.

## Optional Windows package 0.3.1

The separate Windows preview uses its own local address. The web release does not rebuild or replace the ZIP.

1. **Existing users:** export a full backup in **Data & Settings**, close all Wallapp tabs, and choose **Exit Wallapp launcher** from its Windows notification-area icon.
2. Download [Wallapp-Windows.zip](https://github.com/FABRAM27/WALLAPP/raw/refs/heads/main/downloads/Wallapp-Windows.zip). Choose **Extract All** in File Explorer. Keep the extracted **app** directory beside **Start Wallapp.exe**.
3. Double-click **Start Wallapp.exe**. Use the same regular browser and profile as before at **http://127.0.0.1:48721/**. This unsigned Windows preview uses the built-in .NET Framework. No installer, terminal, account or paid service is required.
4. For a fresh ledger, choose **Add first account**. Enter COP amounts with Colombian separators, for example **1.000.000,50**. Close and reopen the same way after each session.

If Wallapp's browser tab says **127.0.0.1 refused to connect**, extract the current ZIP to a new folder and start the executable inside that folder. If the launcher stays in the Windows notification area, right-click its icon and choose **Show browser address**, then use that address in your regular browser. If the launcher exits with a message, the launcher log is at `%LOCALAPPDATA%\Wallapp\launcher.log`.

## Home and payment planning

Use **Upcoming Payments → Upcoming timeframe** to change the payment list and subtotal. **Forecast settings** on the Real Balance card controls a separate date range and switches for expected income and future charges. Both start at 30 Days. A 30-day view beginning January 3 includes February 1. A one-month view includes February 3. Overdue expenses are shown separately and always enter Real Balance.

**Safe to Spend today** starts with money you already hold, deducts overdue and next-30-day commitments, then deducts additional money you choose to protect. Open the card for an account-specific figure, budgets, earmarks, and purchase simulation. You can use an account warning to draft a funding transfer and confirm that transfer when it occurs.

In **Obligations → Recurring Payments**, enter an interval in Days, Months, or Years and review the next charges. Open an occurrence to make a one-off change or skip a charge. Open the series to change future terms, pause, resume, end the schedule, or view the cash required for a calendar month.

## Work, calendar, and reports

Use **Occupations** to add income sources and optional profile information. Each occupation has its own work and payout terms. **Add Activity** records work by the date earned. Record or match a deposit to confirm receipt. You can open pending, partial, and posted activities from **Movements** and follow a payout to its actual deposit. Work and payout dates also appear in **Calendar**.

Use **Reports** to compare spending periods, review earnings and direct costs, and save a month-end snapshot. From an expense's movement details, split the transaction by purpose or link a refund. Use **Verify balance** on an account to save a dated comparison and revisit the difference after a historical correction.

## Loans

Under **Obligations**, select **Add loan** or **Add obligation**. Pick a subcategory, type a concept name and choose the paying account and lender. Use **Calculate from terms** for equal end-of-monthly-period payments. Supply original principal, first installment date, count, EA or EM, and any flat monthly insurance or fee. The preview shows both effective rates, the installment and any difference from the lender's stated amount. Use **Enter lender’s schedule** for explicitly supplied installment amounts. Enter one amount per line, or one amount to repeat. These are monthly schedules in COP.

When some installments are already paid, expand their history section. Enter their dates, amounts and sources or link existing movements. Blank dates use **01/01/2000** and carry an unknown-date flag. Blank amounts use the schedule estimate. The default **Already reflected in opening balance** creates a movement without another cash debit. To post a genuine debit, choose its actual account and a date within that account's recorded history.

Open the loan for its payment buttons, statement reconciliation, amortization table and contract history. Minimum pays the earliest installment's unpaid remainder. Other amount supports a partial installment or an extra principal payment with a shorter term or a lower installment. You can apply part of the payment to scheduled installments first. Payoff offers an estimate and an exact lender quote. Estimates prorate modeled monthly interest by elapsed calendar days. Lender-specific daily accrual, variable rates, penalties, and off-cycle allocations can differ. Use the quote to record the actual settlement. Manual lender schedules display the remaining contractual amount and do not infer an interest/principal split.

Home shows outstanding principal for calculated loans and unpaid contractual balances for manual schedules. The forecast uses upcoming cash payments. The completed-activity report includes a financing-cost breakdown for modeled loan payments.

## Editing, deletion and recovery

Use **Edit** or **Delete** on the item's detail screen. Loan corrections and effective-dated renegotiations preview their effects and list related movements. Subcategory names are shared and concepts are typed directly. Use **Data & Settings** to maintain the directory.

Deletion previews identify affected movements, accounts and schedules. For a shared payment, review whether the cash movement should be kept or deleted in full. Account deletion offers to reassign scheduled activity to another account. Restore a deleted group from the local **Recovery bin**. Restoration detects conflicting subsequent edits.

## Backups and older ledgers

Full JSON backups contain readable financial records, including recovery entries. Keep them outside the app folder and public source repository. CSV exports posted transactions for reporting. Use **Data & Settings → Restore backup** to inspect a backup and its same-date financial totals before replacing a ledger. Version 0.3 restores versions 1 and 2 and writes version 3. Monthly bills keep their anchors and payments. Existing loans retain their recorded installment amounts. Loan editing offers explicit conversion to calculated terms. Clearing the browser profile or site data can remove the local ledger.

The 0.3 behavior and verification record supplement the original specification and 0.2 release notes. [Browser 0.3](docs/Browser_0.3.md) · [Browser 0.2](docs/Browser_0.2.md) · [Baseline specification](docs/Wallapp_Functional_Specification.md)

For development, run `node --test tests/*.test.mjs`. Build the ZIP with `python3 launcher/package.py` using the Windows .NET Framework compiler or Mono on Linux. The distributed ZIP needs only the Windows components and browser described above.
