# Wallapp browser 0.2

These changes supersede the original browser specification where the two differ. The ledger currency, local-only storage, inclusive 30-day projection and separation of planned and confirmed cash are retained.

| Workflow | Observable behavior |
|---|---|
| Create a loan | Choose calculated or manually scheduled terms. The fixed-rate model uses the equivalent effective monthly rate and a uniform end-of-period installment. Insurance and fees are separate. Regular installments are rounded to centavos and the last installment clears residual principal. |
| Bring a loan into an existing ledger | The number already paid locates the remaining schedule. Each past installment can carry its actual date, amount, source and cash treatment or be linked to existing cash. Missing dates display 01/01/2000 with an unknown-date flag. Missing amounts are marked estimated. |
| Home and reporting | Outstanding principal is used for calculated loans. For manual contracts the agreed unpaid amounts supply the debt figure. Real Balance still uses actual scheduled cash outflows. The financing-cost breakdown identifies modeled interest and fees included in outgoing cash. |
| Open a loan | Show the upcoming minimum, total due through today, scheduled payments, principal or contractual balance, dated payoff estimate, and amortization by installment. |
| Pay | Minimum applies the next remainder. Other amount can pay partially, reduce the term, or reduce future installments. Users can split the amount between scheduled payments and extra principal. A lender payoff quote records the actual settlement and closes future payments. Each action can use an existing outgoing movement. |
| Reconcile | A dated lender balance can be compared to the local calculation. Saving the comparison does not create a payment. |
| Correct and renegotiate | Review actual movements and the financial impact before committing item edits. Corrections revise original conditions. A renegotiation revises an unpaid portion of the schedule with an effective date. Prior contract information stays available on the loan. |
| Classification | Choose the subcategory and type the concept as the name of the expense or item. Equal names can describe different items. Subcategory identities are shared across records and can be renamed or reassigned. |
| Delete and recover | Preview the affected records, cash, debt, forecast and accounts. Clear linked movements as a group. Resolve shared allocations explicitly and preserve or delete their remaining cash as selected. For account deletion, review both transfer sides and reassign or remove scheduled uses. Restore the deletion group in Data & Settings. |
| Upgrade and backup | The same production loopback origin and browser profile keep the local ledger. Existing debts keep their contractual schedule unless reviewed. Version 1 backups can be restored into version 2. Version 2 exports include the new catalog, loan terms, historical cash treatment and recovery groups. |

## Reference example

With COP 1,000,000 borrowed at 1% effective monthly for twelve installments, the first installment is COP 88,848.79. After two standard payments, outstanding principal is COP 841,513.93. Importing those payments as already reflected in the opening balance creates two history entries without reducing current funds. A full settlement removes future installments from the forecast. An extra principal payment recalculates the open schedule.

Payoff estimates use calendar days elapsed within each modeled monthly period. A real lender may apply different accrual, charges or allocation rules. Use a dated lender quote for exact settlement. Manual schedules provide individual monthly amounts and do not identify an interest/principal split.
