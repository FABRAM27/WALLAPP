# Wallapp browser 0.3

The browser edition uses a single COP ledger stored in the local browser profile. The Windows package continues to use `http://127.0.0.1:48721/`. Profile, accounting, recurrence, reports, and backup work offline. Use the existing browser and profile to upgrade. Export a backup, close Wallapp tabs, and exit the old launcher before starting the new one. [Windows instructions](../README.md)

## Launcher update in 0.3.1

The launcher checks that the local server answers before opening the browser. If the Windows browser association fails, the launcher displays the address and continues serving Wallapp. The tray menu can show this address, and an address window is available if the tray itself fails. The launcher logs startup errors under `%LOCALAPPDATA%\Wallapp\launcher.log`.

The original 0.3.0 executable was tested under Mono with a virtual desktop and deliberately unavailable browser association. Closing its error dialog exited the process and caused connection refusal. The same test on 0.3.1 closed the fallback address window while the launcher continued serving the Home page and its JavaScript. The 0.3.1 ZIP was built with the Microsoft C# compiler against .NET Framework 4.0 reference assemblies. Its SHA-256 is `ff21ae0092e2723c14114ac7bd28d600eab8ac2336f0cbc73e1f63598fd7afab`. Native Windows launch remains unverified.

On a Linux development machine with Mono, Xvfb, and xwininfo, run `python3 tests/launcher-production.py <extracted-package> --version 0.3.1 --scenario browser-unavailable`. The `browser-opens` scenario checks automatic opening with a simulated browser handler. The production test uses port 48721. Run each scenario after that port is available.

## Dates and balances

**Upcoming timeframe** is a saved view of outgoing remainders. A Days window includes today as day one. Months and Years include the date at the end of the period, clamped to the last day of its month. Before-today outgoing remainders appear under Overdue. Receipts and own-account transfers have separate lists.

**Real Balance** has its own saved timeframe and income and charges switches. Current funds include confirmed cash as of the ledger date. All overdue outgoing items enter the first day's forecast. Each switch controls only its own part of the in-window forecast. A late receipt remains available for confirmation or rescheduling. The chart and paged daily figures share the same projection. Account funding warnings use scheduled activity independently of those switches.

**Safe to Spend** has a fixed 30-day basis. It deducts unpaid overdue and near-term charges, then any additional protected money. An earmark linked to a charge covers that charge once, and the protected portion drops as the payment settles. A protected budget considers the posted net spending and remaining commitments in the period. At COP 470,000 current, a COP 20,000 grocery commitment and COP 50,000 remaining uncommitted allowance result in COP 400,000 safe to spend. After paying the charge, COP 450,000 current minus COP 50,000 yields the same result. A planned funding transfer can cover a projected account shortfall. Confirm the actual transfer to move funds between accounts.

## Recurrence and occupations

Recurring payments accept Days, Months, and Years in every recurring subcategory. Day intervals can count the first due date as day one, use elapsed days, or bill at the end of a service period. For a 30-day rule beginning January 3, the relevant first dates are January 3 and February 1, January 3 and February 2, or February 1 and March 3, respectively. The preview displays the selected convention. Calendar-month and annual schedules keep their original day across short months and leap years. To change one due date, open that occurrence. To change future dates, use the effective occurrence or open the series for pause, resume, or end controls. The calendar-month view sums actual scheduled charges for that month and shows the normalized monthly equivalent separately.

Occupations distinguish work date, expected payday, and actual receipt date. Configure a receiving account and pay rules or keep payouts manual. Use **Add Activity** for work already done or future work requiring confirmation. Expected income enters Planned and Real Balance by the unpaid amount and expected payout date. Record a receipt or match an existing movement. A single deposit can cover several activities, and an allocation to an existing deposit preserves cash. Bonuses can be reviewed and confirmed when owed. Goals use their selected earned or received measure and workday settings.

Changing the payday of a partially paid activity moves its unpaid portion and preserves the original cash allocation. Enter a historical work date to use the rate effective on that date. When a bank deposit spans multiple payout batches, match the remaining available amount separately from each batch.

The calendar uses those linked dates along with scheduled charges and actual movements. Reports use the actual cash date for spending and refunds and the work date for earned income. Splits allocate the reporting amount while preserving a single debit. Month-end reviews and balance verifications retain the recorded figures and compare them with the current ledger's figures for the same dates.

## Migration and recovery

Version 3 stores each timeframe separately, recurrence terms and exceptions, occupations and their allocations, protection, reporting, and dated snapshots. Imports from versions 1 and 2 verify totals using the source calculation at the backup's date. The restore dialog displays the upgraded calculation and makes any difference available in the preview. Older monthly terms retain their original due anchors, and opening-balance loan history keeps its original cash treatment. A restore validates the backup before replacing the ledger in an IndexedDB transaction.

The recovery bin records related changes across accounts, schedules, movements, allocations, work, and reporting. Review the effect of deletion before confirming. Restore puts the related records back as one operation. Conflicting edits prompt review. Exports contain readable data and should stay outside the public repository.

## Requirement checklist

Each status refers to the working-tree browser build. Evidence names refer to the scripts in the repository's `tests` directory. Native platform and verification limits are listed below.

| ID | Entry point | Ledger or display effect | Evidence and status |
|---|---|---|---|
| I01 | Home → Upcoming Payments → Upcoming timeframe | Saves a separate inclusive filter and totals all matching remainders before pagination | Verified · `calendar.test.mjs`, `browser-calendar.cjs` |
| I02 | Home → Upcoming Payments | Shows overdue count, oldest date and combined total with row drill-downs | Verified · `calendar.test.mjs`, `browser-calendar.cjs` |
| I03 | Obligations → Recurring Payments → Add | Uses a cadence, anchor and positive interval with a three-charge preview | Verified · `calendar.test.mjs`, `browser-calendar.cjs` |
| I04 | Recurring series or occurrence details | Revises a segment or one date and preserves payment history across skip, pause, resume and end | Verified · `calendar.test.mjs`, `browser-calendar.cjs` |
| I05 | Recurring Payments → Choose month | Totals due rows by settled and unpaid cash with equivalent separate | Verified · `calendar.test.mjs`, `browser-calendar.cjs` |
| I06 | Home → Real Balance → Forecast settings | Saves horizon and switches together and recomputes the same card, breakdown and points | Verified · `calendar.test.mjs`, `browser-calendar.cjs` |
| I07 | Balance forecast → Shortfalls | Shows shortage start, minimum, recovery and contributing items | Verified · `calendar.test.mjs`, `browser-calendar.cjs` |
| I08 | Account funding warning → Plan funding transfer | Drafts a dated two-account transfer and previews balances before confirmation | Verified · `protection.test.mjs`, `browser-protection.cjs` |
| I09 | Planned receipt or Occupations payout → Details | Shows expected, received and unpaid amounts. Supports partial, final, match and reschedule | Verified · `ledger.test.mjs`, `occupations.test.mjs`, `browser-integrity.cjs` |
| I10 | Reports → Spending comparison | Compares explicit periods and opens gross, recovered, net and contributing cash rows | Verified · `reporting.test.mjs`, `browser-reporting.cjs` |
| I11 | Accounts & Cash → Verify balance | Saves observed and original computed balances and recalculates the difference after edits | Verified · `browser-integrity.cjs` |
| I12 | Obligations → Debt breakdown | Shows modeled principal and unpaid lender contracts separately from due cash and estimated payoff | Verified · `loans.test.mjs`, `browser-smoke.cjs`, `browser-upgrade.cjs` |
| I13 | Loan details → Pay another amount | Compares proposed extra-principal strategies using the same cash amount and date | Verified · `loans.test.mjs`, `browser-integrity.cjs` |
| I14 | Delete forms and Data & Settings → Recovery bin | Previews changes including shared allocations and protection and restores groups with conflict checks | Verified · `loans.test.mjs`, `protection.test.mjs`, `occupations.test.mjs`, `browser-smoke.cjs` |
| I15 | Data & Settings → Export or Restore | Reads versions 1–3 and verifies controls at the source comparison date | Verified · `loans.test.mjs`, `browser-upgrade.cjs`, `browser-integrity.cjs` |
| N01 | Home → Safe to Spend today | Shows spendable cash and signed funding gap overall and by account | Verified · `protection.test.mjs`, `browser-protection.cjs` |
| N02 | Occupations → Edit profile or Add occupation | Stores an optional profile name and independent income sources | Verified · `occupations.test.mjs`, `browser-occupations.cjs` |
| N03 | Edit occupation → Payout terms | Generates one expected payday identity per entitlement across the selected calendar | Verified · `occupations.test.mjs`, `browser-occupations.cjs` |
| N04 | Occupation → Add Activity and Movements register | Shows earned and unpaid work alongside linked cash receipts | Verified · `occupations.test.mjs`, `browser-occupations.cjs` |
| N05 | Occupation payout → Record or Match receipt | Allocates actual cash to payout components and reconciles fees and pending amount | Verified · `occupations.test.mjs`, `browser-occupations.cjs` |
| N06 | Occupation → Incentives | Evaluates thresholds and saves awards with a separate received status | Verified · `occupations.test.mjs`, `browser-occupations.cjs` |
| N07 | Occupations → Goals | Computes target progress and remaining eligible workdays using selected jobs and measures | Verified · `occupations.test.mjs`, `browser-occupations.cjs` |
| N08 | Safe to Spend → Budgets | Shows spent, committed, available allowance and optional protection | Verified · `protection.test.mjs`, `browser-protection.cjs` |
| N09 | Safe to Spend → Earmarks | Protects owned cash and reconciles overlap with payments and budgets | Verified · `protection.test.mjs`, `browser-protection.cjs` |
| N10 | Calendar | Filters dated work, payout, transaction, and schedule events with source links | Verified · `reporting.test.mjs`, `browser-reporting.cjs` |
| N11 | Reports → Net earnings | Totals job costs and earnings at their respective dates and computes net per hour when hours are known | Verified · `reporting.test.mjs`, `browser-reporting.cjs` |
| N12 | Expense details → Link refund | Associates an incoming receipt with all or part of an expense on its actual cash date | Verified · `reporting.test.mjs`, `browser-reporting.cjs` |
| N13 | Safe to Spend → Simulate purchase | Previews shortfalls and can create one dated expense plan | Verified · `protection.test.mjs`, `browser-protection.cjs` |
| N14 | Expense details → Split expense | Allocates reporting amounts by classification or occupation, preserving one cash posting | Verified · `reporting.test.mjs`, `browser-reporting.cjs` |
| N15 | Reports → Month-end review | Saves dated figures and shows differences after historical edits | Verified · `reporting.test.mjs`, `browser-reporting.cjs` |

## Development and verification

- Starting revision `a50b553d0d2fbc94c1c4f10ba12008a883764628` on `main`. The result is the local `main` working tree, browser build 0.3.0, and backup version 3.
- The 0.3.0 Windows ZIP passed the archive integrity check. The 16 packaged app assets matched the tested source byte for byte and the launcher served them locally. SHA-256 `de78558dba832b405702921259d7599cfed5fea091b8022b61fd099c2982318f`. [0.3.0 Windows ZIP](https://github.com/FABRAM27/WALLAPP/blob/f28171b25cde797a086aa3fe6626b6e41f27e80d/downloads/Wallapp-Windows.zip)
- The existing 0.2.0 suite passed all 21 tests on this baseline. The 0.2.0 extracted ZIP also passed the Chromium browser smoke using the provided launcher under Mono on Linux.
- The combined `node --test tests/*.test.mjs` suite passed all 51 tests with Node 24 on Linux.
- Eight packaged Chromium journeys passed covering the legacy smoke, profile upgrade, calendar, data integrity, occupations, protection, spending and reports.
- The packaged 0.3.0 calendar journey exercised date settings, an early shortfall and recovery, recurrence previews and changes, partial settlement, pause and resume, termination by count, monthly totals, and midnight rollover in America/Bogota.
- The date tests query 10,959 occurrences of one daily series across a 30-year inclusive window beginning January 3, 2027. The query produced the exact total and generated zero saved occurrences. The test took about 0.13–0.20 seconds in two combined suite runs.
- Baseline migration fixture at January 3, 2027, America/Bogota, with both 30-day forecast switches on. Current COP 460,000, Real Balance COP 421,151.21, debt COP 961,513.93, and Undefined COP −10,000. The debt includes COP 841,513.93 of modeled principal and a COP 120,000 lender contract. Two historical installments are included in the opening balance. The fixture also contains a monthly bill and one recovery group.
- Same-profile migration uses the actual production port. The upgrade test verifies the original control totals, version 2 restore, two version 3 restores, and rejection of a truncated backup. The upgraded export added COP 238,848.79 of upcoming charges, zero overdue charges, and COP 221,151.21 cash after commitments. Version 1 restoration also has a loan-history test.
- A work entry for COP 80,000 and a COP 30,000 receipt retained exactly one posted movement. When the activity payday moved from January 8 to January 9, COP 50,000 remained expected and COP 80,000 remained in forecast funds. The receiving account stayed at COP 30,000.
- The data integrity journey exercised two tabs submitting a partial receipt, a forced IndexedDB transaction abort, and a simulated storage quota error. One concurrent receipt was committed. After each forced failure the form kept its value and the previous persisted balance. The retry, keyboard entry at a narrow viewport, and posted CSV export passed.
- The recurrence creation form initially omitted its first series ordinal from the calendar preview. Explicit initialization fixed the preview and was checked with the January 31, February 28, and March 31 case.
- Removing a partially paid activity could initially redistribute its allocation to another activity in its payout. Freezing the allocation before removal preserves the original bank receipt and the sibling remainder. A second defect could regenerate a deleted salaried payday. Canceled payroll identities now suppress regeneration until recovery. Both defects were caught and corrected before packaging. [Occupation regression tests](../tests/occupations.test.mjs)
- The package test uses the extracted Windows PE in test-server mode under Mono 6.12 with Chromium 156 on Debian 13. Chromium uses isolated profiles and blocks outside requests. Native Windows notification-area launch, the Windows file picker, and Edge remain unverified.

### Reproducing the checks

Run `python3 launcher/package.py` with the local .NET Framework or Mono compiler, then test and extract the resulting ZIP. The package builder checks that all archive entries match their build inputs. The extracted package smoke compares the actual HTTP responses with the extracted app files.

Run `node tests/browser-smoke.cjs` with `WALLAPP_TEST_PACKAGE` pointing to the clean extracted folder. For same-profile migration set `WALLAPP_TEST_PREVIOUS` to the extracted 0.2.0 ZIP and run `node tests/browser-upgrade.cjs`. Use `WALLAPP_TEST_RUNTIME` to select Mono on Linux and `WALLAPP_TEST_BROWSER` to select a Chromium-family browser. The calendar, integrity, occupations, protection, reporting and spending browser scripts use the same package and browser settings.
