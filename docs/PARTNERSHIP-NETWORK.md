# Quintara Partnership Network

*Extraordinary Partnerships. Shared Ambition.*

External businesses, brands, institutions and organisations propose and manage partnerships with Quintara. This is an
enhancement to the existing ecosystem: no existing table, route, account or workflow was removed or changed in shape.

## What was built

| Area | Where | What |
| --- | --- | --- |
| Public page | Web `/partnerships` (menu: **Discover → Partnerships** and **Partner Portal**; footer) | Name, tagline, *Become a Partner* and *Partner Sign In*; why partner; the eight categories (managed in the console); the process; responsive, editorial. Open to members and non-members. |
| Onboarding | Web `/partnerships/apply` | Five steps: account (email verified with a six-digit code in production; no membership), company profile, proposal, documents, review and submit. Save as draft at any step; privacy consent; confirmation. Registration is not approval. |
| Partner Portal | Web `/partnerships/portal` | Overview, proposals with a progress tracker, requests for information, messages, meetings, documents, notifications. After approval: agreements, commercial terms, campaigns, performance and transactions/settlements, and the existing partner tools (`/qera/partner`: offers, campaigns, bookings). Several proposals per organisation. |
| Partnership Management | Console `/partnerships`, `/partnerships/pipeline`, `/partnerships/partners`, `/partnerships/settings` | Executive dashboard; Kanban pipeline and list with filters; application panel (summary, QÉRA assessment, due diligence, communication with internal notes, meetings, documents, history); approve and decline; partner database with relationship manager, tier, status, commercial arrangements, agreements and money; categories, QÉRA weights and the due-diligence checklist. |
| Reports | Console dashboard: PDF, Excel, CSV | Through the Finance Centre's renderers (`finance/render.ts`). |

## Pipeline

Draft → Submitted → Under review → Due diligence → Discovery meeting → Negotiation → Management approval → Contracting →
Active partnership → Renewal or Closure (plus *Not progressed* and *Withdrawn*).

Rules enforced by the API (`apps/api/src/partnerships.ts`):

- Stages move only along the pipeline (`NEXT`); a decline needs a written reason.
- Management approval opens only when every due-diligence item is done.
- Only `admin.partnerships.approve` (the CEO; the Super Administrator) decides at management approval, and never the relationship manager of that partnership.
- An agreement is marked signed only after approval; a partnership becomes active only with a signed agreement.
- Applicants see plain stage names (internal stages are folded together); internal notes, calls and emails, and internal documents are never shown to them.

## QÉRA's assessment

`assessPartnership` (`packages/domain/src/partnership-network.ts`) scores six criteria from 0 to 10 using only what the
applicant wrote and provided, each with its evidence, and weights them (configurable in the console, must total 100;
default brand alignment 25, member value 25, revenue potential 20, strategic relevance 15, scalability 10, operational
feasibility 5) into an indicative score out of 100. It also lists opportunities, missing information and risks,
recommends next steps and writes an executive brief; *QÉRA: write the executive brief* asks the configured model to
rewrite it in prose from the same facts (logged to `qera_model_calls`). It runs on submission, on answers to requests
for information, and on demand. **QÉRA never approves, declines or commits.**

## One partner identity, no duplication

- An organisation (`pn_organisations`) is linked to the people who run it (`pn_org_users`, ordinary accounts).
- On activation it is linked to (or creates) its row in `partners`, and its people are added to `partner_portal_users`: member offers, campaigns, bookings, redemptions and the public partner page work through the same account.
- At negotiation, a `com_opportunities` entry is opened for the Dealmaker's pipeline and commission.
- Money received is recorded once, in `com_revenue` (with any commission, via the existing `recordRevenue`), and linked from `pn_revenue`; invoices stay in the Finance Centre (`fin_invoices`, linked); Quintara Payments/Paystack payments are linked by id; contracts stay in Legal Affairs (`legal_contracts`, linked).
- Estimated pipeline value, contracted value and realised revenue are reported separately and never added together.

## Schema (`db/migrations/0061_partnership_network.sql`)

`pn_categories`, `pn_organisations`, `pn_org_users`, `pn_applications` (numbered PN-YYYY-NNNN), `pn_stage_events`,
`pn_documents` (encrypted at rest), `pn_messages`, `pn_meetings`, `pn_agreements`, `pn_commercial_terms` (booking
commission, referral fee, sponsorship, marketplace commission, corporate membership, brand activation, featured
placement, licensing, revenue share, joint venture), `pn_revenue`, `pn_settings` (weights, due-diligence checklist).
Additive only.

## API

Public: `GET /v1/partnerships`.

Partner Portal (any signed-in account): `GET /v1/partnerships/portal`, `PUT /v1/partnerships/organisation`,
`POST|PATCH|DELETE /v1/partnerships/applications[/:id]`, `POST …/:id/submit`, `…/:id/answer`, `…/:id/withdraw`,
`POST /v1/partnerships/messages`, `POST /v1/partnerships/meetings/:id/respond`, `POST|GET|DELETE /v1/partnerships/documents[/:id]`.

Console (`/admin/v1/partnerships`): `analytics`, `report.pdf|xlsx|csv`, `applications[/:id]` (+ `stage`, `decision`,
`assess`, `due-diligence`, `messages`, `documents`), `meetings`, `organisations[/:id]` (+ `terms`, `agreements`, `money`),
`managers`, `settings`, `categories/:key`.

## Security

- Permissions (`packages/domain/src/index.ts`): `admin.partnerships.view` (Partnerships, CEO, CFO, Finance, Operations, Executive Administrator), `admin.partnerships.manage` (Head of Partnerships), `admin.partnerships.approve` (CEO). Money is recorded with `admin.finance.post` (Finance, Accountant, CFO). The Super Administrator holds all.
- Applicants reach only their own organisation; every other id answers *not found*.
- Uploads: PDF, images (SVG checked for scripts), Word, PowerPoint and Excel only; the content must match its type; 10 MB each, 60 per organisation; encrypted at rest with the documents key; every download is audited.
- Privacy: consent is recorded at registration and at submission; a person's data export includes their organisations and messages; deleting an account removes its link to the organisation (company records remain for Quintara's records).
- Every change is in the audit log.

## Tests

- `apps/api/test/partnerships.test.ts`: the assessment; registration, drafts, document checks and encryption, submission; isolation between accounts; the whole pipeline with information requests, internal notes, due diligence, meetings; management-only approval; contracting and activation with the partner identity; Finance's revenue in the Commercial ledger; analytics and the three exports; declines; weights; categories.
- `apps/api/test/route-guard.test.ts`: only `GET /v1/partnerships` is public.
- `e2e/partnerships.spec.ts`: the public page; registration to submission on the web, the portal, and the console pipeline.

## Deployment

1. Apply `db/migrations/0061_partnership_network.sql` to the production database (`pnpm --filter @quintara/api migrate` with `DATABASE_URL`, or the Supabase SQL editor). It is additive and safe to run on live data. Run it as the owner role (`quintara_owner`), or afterwards give the new `pn_*` tables and `pn_application_seq` to `quintara_owner` and grant `quintara_app` SELECT, INSERT, UPDATE, DELETE (and USAGE on the sequence), as for every other table; otherwise the API is refused ("permission denied").
2. Deploy the API (Render), then the web app and the console (Vercel).
3. Give the Head of Partnerships the *Head of Partnerships & Business Development* role (Staff); the CEO already holds approval.
4. Review the categories, weights and due-diligence checklist under **Partnership Network → Categories and assessment**.

No new environment variables. Emails to applicants and staff use the existing notifications.
