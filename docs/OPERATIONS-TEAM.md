# The Founding Operations Team

*Excellence · Innovation · Relationships · Growth*

Four positions, each at R20,000 gross a month: R80,000 a month and R960,000 a year in gross salaries. Each is recruited as a future senior executive.

| Persona | Position | Department | Reports to | Console role | Pathway |
|---|---|---|---|---|---|
| The Operator | Head of Operations & Administration | Operations & Corporate Administration | Executive Management | `operations` | COO |
| The Dealmaker | Head of Partnerships & Business Development | Commercial & Strategic Partnerships | Executive Management (coordination through the Head of Operations) | `partnerships` | CCO |
| The Host | Membership & Experiences Manager | Membership & Experiences | Head of Operations & Administration | `member_experiences` | Chief Experience Officer |
| The Innovator | Technology & Product Manager | Technology, Product & Innovation | Executive Management (coordination through the Head of Operations) | `technology` | CTO |

QÉRA is the shared Chief of Staff across all four.

Responsibilities and decisions are split as follows:

- **Executive management** keeps strategic oversight and the final decisions.
- **Brand strategy, marketing and creative direction** stay with the existing executive and creative leadership.
- **The full job descriptions**, with purposes, responsibilities, candidate profiles, KPIs, dashboards, the QÉRA support each role gets and delegated authority, live in `packages/domain/src/operations-team.ts`. That one file feeds the console, the documents and the seeded records.

## Where things live

| Area | Code | Console |
|---|---|---|
| Schema | `db/migrations/0059_operations_team.sql` | – |
| Organigram, dashboards, approvals, QÉRA | `apps/api/src/operations.ts` | `/ops`, `/ops/operations`, `/ops/commercial`, `/ops/experiences`, `/ops/technology` |
| Payroll, leave, attendance, onboarding and offboarding, appraisals, My workspace | `apps/api/src/workforce.ts` | `/ops/payroll`, `/ops/workforce`, `/me` |
| Branded documents | `apps/api/src/ops-docs.ts` | Downloads on `/ops`, payslips, payroll summary |

## Access

Each position has its own staff role, and the server checks every request. Each employee sees their own record, payslips, leave, appraisals and onboarding in **My workspace**. A line manager decides their direct reports' leave and appraisals; HR sees everyone. Salaries and payslips are seen only by:

- the people who prepare payroll (`admin.payroll.prepare`);
- the people who authorise it (`admin.payroll.authorise`);
- the employee concerned.

Nobody approves their own request:

- payroll: the preparer never authorises it, and this is enforced in the database;
- releases: approved by executive management, never by the requester;
- experience budgets: within the Head of Operations' R25,000 limit, the Head of Operations approves; above it, executive management;
- procedures, commercial agreements and commission plans: always a second person.

Everything is recorded in the audit log.

## Payroll (South Africa)

**How a month's pay is worked out:**

- PAYE comes from the SARS individual tables using the annualisation method, less the primary rebate.
- UIF is 1% from the employee and 1% from Quintara, up to the monthly ceiling.
- SDL is 1% while the annual payroll is above R500,000.
- COIDA uses a configurable rate.
- Gross pay, employee deductions, net pay and employer cost stay separate on every payslip and report.

**The tax tables** live in `hr_tax_years`. They were seeded with the 2025/26 SARS figures for 2026/27. Someone with `admin.payroll.authorise` must confirm them against SARS before any payroll can be authorised.

**Each month:**

1. One person prepares the payroll. It covers everyone employed that month with a salary, plus commission on qualifying revenue actually received under an approved commission plan.
2. It is submitted for authorisation.
3. A second person authorises it. This records the run and its journal in the Finance Centre (`fin_payroll_runs`, with the journal submitted for approval), so it flows into the budget, cash flow, income statement and management accounts.
4. It is marked as paid.

**At R20,000 a month each, on the current tables:**

| | Per person | Team, monthly |
|---|---|---|
| PAYE | R2,183.08 | |
| UIF (employee) | R177.12 | |
| Net pay | R17,639.80 | |
| Employer cost | R20,377.12 | R81,508.48 |

The team's employer cost is R978,101.76 a year.

## Documents (Quintara house style, PDF)

- Organigram with reporting lines and decision authority
- Team charter
- Job description and Terms of Reference for each position
- Employment contract template
- Recruitment and onboarding framework
- Performance management framework
- Annual staffing and payroll budget (for those who run payroll or finance)
- Delegation of authority and reporting framework
- Payslips
- Payroll summary (EMP201)
- Departmental cost report

## QÉRA for the team

QÉRA writes role-scoped briefings and drafts from the records each role may see, inside Quintara, so no personal data leaves the platform. The drafts are:

- guest messages and reminders;
- post-event reports;
- proposals, meeting briefs and follow-ups;
- incident summaries and release notes;
- management reports.

A person edits and approves every draft. Guest messages reach confirmed guests only after approval.
