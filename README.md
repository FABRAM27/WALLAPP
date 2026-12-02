# Wallapp browser edition 0.2.0

Wallapp runs on one Windows laptop and stores the ledger in your regular browser profile. Its interface, loan calculations and backups work offline. Source changes and packages are managed in this repository.

## Start or update

1. **Existing users:** export a full backup in **Data & Settings**, close all Wallapp tabs, and choose **Exit Wallapp launcher** from its Windows notification-area icon.
2. Download [Wallapp-Windows.zip](https://github.com/FABRAM27/WALLAPP/raw/refs/heads/main/downloads/Wallapp-Windows.zip). Choose **Extract All** in File Explorer. Keep the extracted **app** directory beside **Start Wallapp.exe**.
3. Double-click **Start Wallapp.exe**. Use the same regular browser and profile as before at **http://127.0.0.1:48721/**. This unsigned Windows preview uses the built-in .NET Framework. No installer, terminal, account or paid service is required.
4. For a fresh ledger, choose **Add first account**. Enter COP amounts with Colombian separators, for example **1.000.000,50**. Close and reopen the same way after each session.

## Loans

Under **Obligations**, select **Add loan** or **Add obligation**. Pick a subcategory, type a concept name and choose the paying account and lender. Use **Calculate from terms** for equal end-of-monthly-period payments. Supply original principal, first installment date, count, EA or EM, and any flat monthly insurance or fee. The preview shows both effective rates, the installment and any difference from the lender's stated amount. Use **Enter lender’s schedule** for explicitly supplied installment amounts. Enter one amount per line, or one amount to repeat. These are monthly schedules in COP.

When some installments are already paid, expand their history section. Enter their dates, amounts and sources or link existing movements. Blank dates use **01/01/2000** and carry an unknown-date flag. Blank amounts use the schedule estimate. The default **Already reflected in opening balance** creates a movement without another cash debit. To post a genuine debit, choose its actual account and a date within that account's recorded history.

Open the loan for its payment buttons, statement reconciliation, amortization table and contract history. Minimum pays the earliest installment's unpaid remainder. Other amount supports a partial installment or an extra principal payment with a shorter term or a lower installment. You can apply part of the payment to scheduled installments first. Payoff offers an estimate and an exact lender quote. Estimates prorate modeled monthly interest by elapsed calendar days. Lender-specific daily accrual, variable rates, penalties, and off-cycle allocations can differ. Use the quote to record the actual settlement. Manual lender schedules display the remaining contractual amount and do not infer an interest/principal split.

Home shows outstanding principal for calculated loans and unpaid contractual balances for manual schedules. The forecast uses upcoming cash payments. The completed-activity report includes a financing-cost breakdown for modeled loan payments.

## Editing, deletion and recovery

Use **Edit** or **Delete** on the item's detail screen. Loan corrections and effective-dated renegotiations preview their effects and list related movements. Subcategory names are shared and concepts are typed directly. Use **Data & Settings** to maintain the directory.

Deletion previews identify affected movements, accounts and schedules. For a shared payment, review whether the cash movement should be kept or deleted in full. Account deletion offers to reassign scheduled activity to another account. Restore a deleted group from the local **Recovery bin**. Restoration detects conflicting subsequent edits.

## Backups and older ledgers

Full JSON backups contain readable financial records, including recovery entries. Keep them outside the app folder and public source repository. CSV is for reporting. Use **Data & Settings → Restore backup** to preview and replace a ledger. Version 0.2 accepts the previous version's backup and writes version 2 backups. Existing loans retain their recorded installment amounts. Their original interest fields never trigger automatic repricing. Loan editing offers explicit conversion to calculated terms. Clearing the browser profile or site data can remove the local ledger.

The [baseline specification](docs/Wallapp_Functional_Specification.md) and [browser 0.2 changes](docs/Browser_0.2.md) describe product behavior. The dependency-free ledger tests run with `node --test tests/*.test.mjs` in a development environment. No development tools are needed to run the ZIP.
