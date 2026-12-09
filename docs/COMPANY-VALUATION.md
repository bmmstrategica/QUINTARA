# Company valuation (Finance Centre)

Admin Console → Finance → **Company valuation** (`/finance/valuation`).

## What it does

- **Dashboard.** Shows enterprise and equity value, the range and confidence, value per share and ownership. Also shows 12-month history, value by division, revenue, ARR, MRR, EBITDA, free cash flow, cash, the financial health score (0–100), investor attractiveness and the Rule of 40.
- **Simulation.** Sliders and inputs for every assumption, grouped as growth and acquisition, retention and engagement, profitability and costs, capital structure, market and rates, and multiples and sentiment. Division multiples and method weights are adjustable too. Everything recalculates instantly in the browser. Three scenarios are kept: bear, base and bull.
- **Methods.** Five methods:
  - DCF, using a CAPM cost of equity, WACC and a Gordon-growth terminal value with an exit-multiple cross-check.
  - Comparable companies, using seven illustrative peer groups.
  - Revenue and EBITDA multiples.
  - Sum of the parts.
  - Venture capital method.

  Each method has its own range, shown together on a football-field chart.
- **Forecast and sensitivity.**
  - Five-year forecast by division.
  - WACC × terminal-growth grid.
  - Growth × margin grid.
  - Tornado chart of what moves the value most.
- **QÉRA intelligence.** Explains what drives the value, and the movement against the saved scenario, the base case or the last approved valuation. It lists risks and ranks measures by the value they add. Each measure is costed by re-running the model.
- **Reports and governance.**
  - Snapshots are prepared by one person and approved by another.
  - Illustrative snapshots can never be approved.
  - Independent valuations are recorded beside the estimate and never replace it.
  - Every assumption change is logged with who, when and why.
  - Every snapshot carries a SHA-256 fingerprint.
  - Branded Board report (PDF) and model workbook (Excel).

## Where the figures come from

| Figure | Source |
|---|---|
| Revenue, margins and central costs by division (last 12 months and the 12 before) | General ledger (`pnl` by division) |
| Cash, borrowings, taxes | Balance sheet (`position`) |
| Members, joiners, leavers, revenue per member | Membership records |
| QÉRA adoption | Members using QÉRA in the last 90 days |
| Partnerships and contract value | Signed or active Partnership Network agreements (else published partners) |
| Shares and holders | Cap table (share issues; option grants form the pool) |
| Rates, multiples, peers | **Illustrative market data** to be refreshed from a provider |

When the ledger's trailing revenue is below R 1m, the model shows **illustrative figures**, clearly labelled and watermarked in reports. Anyone can switch between actual and illustrative figures.

## No double counting

- Central (corporate) costs are counted once: they are deducted from group EBITDA, or allocated across divisions in the sum of the parts, never both.
- Revenue one division charges another is eliminated before any division is valued.
- Cash is added once, in the equity bridge. New equity raised changes equity value, not enterprise value.

## Who may do what

| Permission | Can |
|---|---|
| `admin.finance.view` | View everything, simulate (unsaved), download reports |
| `admin.finance.post` | Save scenario assumptions (with a reason); prepare and submit valuations |
| `admin.finance.approve` | Approve or return someone else's valuation; record an independent valuation |
| `admin.finance.audit` | Record an independent valuation |
| `admin.finance.investor` only | Approved valuations and their reports, nothing else |

## Code

- Engine: `packages/domain/src/valuation.ts`. It is shared by the console and the API, so results are identical in both.
- API: `apps/api/src/finance/valuation.ts`, `valuation-pdf.ts`, and the routes under `/admin/v1/finance/valuation`.
- Schema: `db/migrations/0063_company_valuation.sql`.
- Console: `apps/admin/src/components/valuation.tsx`, `app/finance/valuation/`.
- Tests: `apps/api/test/valuation.test.ts`.
