# Finance & Financial Intelligence Centre

The Finance Centre lives in the admin console under **Finance**. It is a double-entry general ledger. Every figure comes from posted journal lines, plus membership records for the subscription metrics. No figure is typed in.

## Where figures come from

| Record | Journal | When |
|---|---|---|
| Payment received (`payments`) | Dr 1100 gateway clearing; Cr revenue, or deferred revenue (2300 memberships, 2310 experiences still to come); Cr 2200 VAT output when the company is VAT-registered | Automatically, once per payment |
| Membership term | Dr 2300, Cr 4000, month by month over the term | Automatically |
| Experience | Dr 2310, Cr 4100, on the day of the experience | Automatically |
| Refund (`refunded_minor`) | Out of deferred revenue while any is left for that payment, otherwise Dr 4900 refunds; VAT reversed; Cr 1100 | Automatically |
| QÉRA model costs (`qera_model_calls.cost_micro`) | Dr 6300, Cr 2100, accrued monthly in USD at the month's rate | Automatically, once a USD rate exists |
| Bank and gateway statements (CSV) | Matched to existing journals by amount within 5 days, categorised by rules, or posted to a chosen account | Banking page |
| Bills and invoices | Through AP 2000 / AR 1200, with VAT | Entered, then approved by a second person |
| Payroll totals | Gross, employer UIF/SDL, PAYE, UIF, SDL and net pay | Entered, then approved |
| Share issues | Bank, share capital (at par), share premium | Governance › Cap table |
| Manual journals | Any balanced entry | Entered, then approved by a second person |

The automatic journals run whenever finance figures are read (at most every 30 seconds), and from **Bring up to date** on the dashboard. Each is made once: `source + source_ref` is unique.

## Controls enforced by the database (migration 0050)

- A journal posts only if it balances, and only into an open period.
- A posted journal and its lines cannot be changed or deleted; a mistake is corrected with a reversal.
- Posted journals form a SHA-256 hash chain (Governance › Controls checks it).
- A locked period can never be reopened.
- A saved report keeps its figures; its status only moves forward: provisional, then reconciled, approved and audited.

## Roles

| Role | Access |
|---|---|
| `cfo`, `admin` | Everything |
| `ceo` | Read everything; approve journals, periods and reports |
| `accountant`, `finance` | Keep the books (drafts for approval) |
| `board`, `executive_admin` | Read the dashboard and every report |
| `auditor` | Read everything; mark approved reports as audited |
| `shareholder` (Investor) | Approved investor reports only |

## Before relying on it

1. Under **Governance › Company and tax**, enter the registered name, CIPC number and tax reference. Then set VAT registration and number, and the financial year end. VAT is split only from payments received after registration is switched on.
2. Add a USD exchange rate, so QÉRA's model costs can post.
3. Add the bank accounts and import their statements. Record opening balances as a journal dated at the start, against 3900 Opening balance equity.
4. Each month: reconcile, approve, close. Then save, approve and (at year end) audit the statements.
