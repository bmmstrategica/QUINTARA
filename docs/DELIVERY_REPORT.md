# Quintara: delivery report, November 2026

The audit of the repository, what was changed, how it was tested, the security position, and the status of every
feature the brief asks for. Branch `claude/gifted-wright-qapo61`. Nothing has been deployed or merged.

## 1. Audit: what was found

**The repository is a mature, working platform, not a set of placeholders.** It is a pnpm and Turborepo monorepo:

| Part | Technology | State found |
|---|---|---|
| API (`apps/api`) | Node 22, Fastify 5, PostgreSQL (PGlite in development and tests), zod | 232 routes, 32 migrations, 153 passing tests, every route permission-checked |
| Web app (`apps/web`) | Next.js 16, React 19 | Members, guests, applicants; connected to the API through one typed client |
| Admin console (`apps/admin`) | Next.js 16 | 25 pages over the staff API |
| Maison Quintara shop (`apps/maison`) | Next.js 16 | Public shop on the same API |
| Mobile app (`apps/mobile`) | Expo 57 | Out of scope for this brief; untouched apart from shared code |
| Shared (`packages/*`) | TypeScript | Domain rules, API client and an offline mock with the same rules, design tokens |

Authentication is passwordless by design: a one-time email code, then an authenticator app (two-factor, required in
production), with recovery codes. There are no passwords, so "password recovery" is account recovery through
recovery codes and an administrator's two-factor reset. This was kept: replacing it would be a redesign.

**Visual references.** The deployed design is the code itself (dark and light themes from `packages/design-tokens`,
Cormorant Garamond and Jost, the emblem and wordmark) plus the clickable mock-ups in `mockups/`. No pixel-exact
reference images exist, so automated visual comparison against "the uploaded versions" was not possible (section 4).
No colours, fonts or layouts were introduced; every screen changed uses the existing classes.

**Gaps found, in order of severity:**

1. *Critical.* Production used the simulated payment provider, which approves every charge: membership fees,
   paid seats and Maison orders would have been marked paid with no money taken.
2. *High.* The admin console had two staff roles; the brief requires eight with defined permissions.
3. *Medium.* An experience that had already started could still be booked and paid for. (Hidden in tests because the
   sample experiences were dated October 2026, which is now past.)
4. *Medium.* The admin Overview showed four counts worked out in the browser; no revenue, concierge or Maison figures.
5. *Medium.* QÉRA had only the rule-based model; no hosted AI integration.
6. *Medium.* No CI, no container image, no deployment guide, no committed end-to-end browser tests.
7. *Low.* Every admin console page was 720px wide on a 390px phone.
8. *Low.* `/health` depended on the database through the session lookup.
9. *Not built (choice needed).* A real payment provider. The `PaymentProvider` interface is ready, but the provider
   must be chosen by Quintara and merchant credentials issued (RELEASE.md item 4).

## 2. What was changed

| Commit | Change |
|---|---|
| `f6c2fa9` | Production refuses payments until a real provider is configured; staging may simulate (`DEPLOY_ENV=staging`). Renewals never run on a stand-in. |
| `f000621` | Eight staff roles, with three new finer permissions; console menus by role; migration 0033. |
| `8cffd49` | The Overview from `GET /admin/v1/dashboard`; past experiences cannot be booked; sample dates follow today; phone layout fix. |
| `f094b73` | QÉRA on Claude (official Anthropic SDK), server-side, behind the existing safeguards, with the rule-based model as fallback. |
| `e33c12d` | Fix of a staff/member role key collision found on real PostgreSQL; `/ready`; Dockerfile; CI. |
| `6c77124`, `2efabf0` | End-to-end browser journeys; housekeeping. |

**The eight roles** (server-enforced; `STAFF_ROLE_PERMISSIONS` in `packages/domain`):

| Role (key) | May |
|---|---|
| Super Administrator (`admin`) | Everything, including staff accounts, cities and the full audit log |
| Executive Administrator (`executive_admin`) | Figures and Insights, applications, members, money, Business, experiences, full audit log |
| Membership Manager (`membership`) | Applications, application questions, members and their roles |
| Experiences Manager (`experiences`) | Experiences, pricing, availability, guest lists, reservations, check-in |
| Concierge Manager (`concierge`) | Concierge and service requests, partner bookings, partners and services, experiences, check-in |
| Finance Manager (`finance`) | Tiers and fees, payments ledger, renewals, figures and Insights |
| Content Manager (`content`) | TV, home page, descriptions, partners and services, Maison Quintara and its orders |
| Support Administrator (`support`) | Concierge and service requests, guest lists, check-in |

Every role sees its own audit entries. Changing a role or suspending an account signs the person out of the console.

**Behaviour change to note:** the existing concierge desk account becomes the Concierge Manager and no longer edits TV,
the home page, descriptions or Maison Quintara. Give that work a Content Manager account.

## 3. Functional integration: verified workflows

Each line was exercised against the real API (on PostgreSQL in WebAssembly unless stated) by an automated test that
passed on the final code.

| Workflow | Evidence |
|---|---|
| Staff create and publish an experience; members see it; drafts stay hidden | e2e journey 1 (browser: admin console → web app) |
| A member books on the web; it is in their Bookings and on the console guest list | e2e journey 2 (browser) |
| A concierge request from the web reaches the desk | e2e journey 3 (browser) |
| Each staff role sees its own menu; the server refuses the rest | e2e journey 4; `staff-accounts.test.ts` role-by-route matrix |
| Web app and console fit a phone screen | e2e journey 5 (390px) |
| Overview figures equal the database and move when members act; sections by role | `dashboard.test.ts` |
| Payments refused in production; nothing marked paid | `payments-production.test.ts` |
| A started experience cannot be booked | `booking-integrity.test.ts` |
| QÉRA on Claude: lookups, proposals confirmed before booking, invalid arguments and unknown tools refused, guests read-only, fallback on failure, refusals | `qera-claude.test.ts` (scripted client, offline) |
| Membership lifecycle: apply, review, approve, pay, activate; declined card; repeated payment request | `staff.test.ts` (existing) |
| Bookings, waitlists, applications, payment holds, refunds, duplicates | `contract.test.ts` (existing; runs against both the API and the offline mock) |
| Sign-in by code, two-factor, staff accounts, audit chain, renewals, push, WhatsApp, order tracking, photographs, privacy, search | existing suites, all passing |
| A visitor becomes a member: guest account, application, approval with a discount, checkout payment | e2e (browser: web app → admin console → web app) |
| Concierge both ways: request, desk reply with options, member confirms | e2e (browser) |
| QÉRA plans a document and books only once the member says yes | e2e (browser) |
| Staff cancel a booking; the member sees the reason; finance refund from the ledger | e2e (browser) |
| A guest buys in the Maison shop, pays at the checkout; staff process and dispatch it; the buyer follows it with tracking | e2e (browser: shop → admin console → shop) |
| Every page reachable as visitor, member and each of the eight staff roles opens without an error or refusal | e2e crawls (`routes.spec.ts`, `admin-routes.spec.ts`) |
| Email (Resend), WhatsApp Cloud API, Expo push, calendar hosts and the Claude Messages API: the real adapters' requests, and their failures | `adapters.test.ts`, against local stand-ins of each API |
| The mobile app builds against the current API client and domain types | typecheck of all workspaces; iOS bundle export |
| Migrations 0001–0033 and first-run, each twice, on **PostgreSQL 16**; API ready on it | run by hand here; also a CI job |

## 4. Quality assurance

**Executed on the final code of stage 5 (10 November 2026).** The latest results, after Phases 2 to 6, are in section 4g.

| Suite | Result |
|---|---|
| Type-check, 9 packages | passed |
| API tests (unit, integration, security, contract), in memory, with an S3 protocol server | **184 passed, 0 failed**; 8 skipped that need PostgreSQL or Redis (153 tests before this work) |
| The same suite on **PostgreSQL 16, connected as the restricted production role** | **190 passed, 0 failed** (Redis tests skipped in that run; they pass with Redis) |
| Load test on PostgreSQL 16 (50 members at once, 20 s) | 568 requests/s, p95 158 ms, 0 errors (150 at once: 530/s, p95 495 ms, 0 errors) |
| Visual regression (40 screens, both themes, desktop and phone) | passed; deterministic across repeated runs |
| Offline-mock client tests | 8 passed |
| End-to-end browser journeys (Playwright, Chromium) | 9 passed |
| Accessibility (axe, WCAG 2.1 A and AA): 21 web, 15 admin and 3 shop views, both themes | no serious or critical violations |
| `pnpm audit --prod` for the API, web app, admin console and shop | no advisories |
| Production builds: web, admin, Maison | succeeded |
| Migrations and first-run on PostgreSQL 16 | succeeded, idempotent |
| API on its image's production-only dependencies | booted, `/ready` ok |

**Defects found and fixed during testing:** the role key collision (found only on real PostgreSQL), the Overview
under-counting seats held outside the app (seen in a screenshot), the phone layout overflow, liveness depending on
the database, past experiences being bookable, and sample data that had fallen into the past.

**Not done, stated plainly:**

- *Visual regression*: there were no reference images from the original design, so the baseline is the web app as it
  stands (reviewed by eye). It covers the web app, not the admin console or the shop, whose screens need the API's
  data; and it is not yet blocking in CI until recorded on the CI runner.
- *Load*: one API process on a 4-core machine shared with PostgreSQL and the load generator. Production figures
  depend on the host; more than one API process needs the shared (Redis) rate limits first.
- *Docker image build*: the Dockerfile's dependency step and runtime were verified outside Docker. A full `docker build`
  could not complete in this sandbox (its TLS proxy and BuildKit sessions); the CI job builds it.
- *QÉRA against the live Anthropic API*: not called (no key here). The request shape follows the current SDK types.
- *Mobile app*: not run on a device in this work (as before; RELEASE.md).
- *Camera scanning at check-in*: built on the browser's BarcodeDetector, which headless Chromium on Linux lacks, so
  decoding a ticket by camera was not automated. The QR image and check-in by its code are tested end to end.

## 4b. Stage 2: hosted checkout, QR tickets, phone layout

With the payment provider to be chosen later, stage 2 built everything a provider needs except its adapter.

- **Hosted checkout** (`apps/api/src/checkout.ts`). Bookings, Maison orders and membership fees are prepared and
  settled by shared functions; the app sends the member to the provider's page; a signed webhook and the member's
  return both settle the payment, exactly once. Money that arrives for something already paid or cancelled is refunded.
  Development and staging use a test checkout on the API (Pay or Decline, HMAC-signed webhooks). Production still
  refuses payments until an adapter is configured.
- **Apps.** Web (`/payments/return`), the Maison shop (its Thank you sheet) and mobile (the phone's browser) all pay
  through `payThrough` in `app-core`, which falls back to direct charges where the API simulates payments.
- **QR tickets** on the web Bookings page; **camera scanning** at admin Check-in where the browser supports it.
- **Fixes:** Insights tiles overflowed phones (the cause was a wide figure, not the chart as stage 1 said); the dev
  server's sign-in limit can be raised for test runs (never in production); `tsc` now rejects syntax Node cannot strip.

**Adding a real provider** means one class implementing `HostedCheckout` (`startCheckout`, `checkoutState`,
`readWebhook` with the provider's signature scheme) and `refund`, passed in `server.ts`, plus its webhook pointed at
`https://<api>/v1/payments/webhook`. Saved cards for automatic renewals (`saveCard`, charging by token) are a second,
provider-specific step.

## 4c. Stage 3: PostgreSQL, load, visual regression, live messaging

- **Every API test on real PostgreSQL** (`TEST_ALL_ON_POSTGRES=1`) and five dedicated races (`TEST_DATABASE_URL`): last
  seat among five members, ten Book presses, last Maison piece among five buyers, ten webhooks with ten return pages,
  ten Pay presses. **This found a deadlock** I had introduced with the checkout: two simultaneous Pay requests could
  take the booking and payment locks in opposite orders. Fixed in all three settle functions; CI now runs the suite
  on PostgreSQL. It also found that a dropped database connection would have ended the API process; the pool now
  handles it.
- **Load test** (`pnpm --filter @quintara/api load`, also in CI with a 500 ms p95 budget): results in section 4.
  Search is the costliest request (it gathers from every module); everything else stays near the median.
- **Visual regression** (`pnpm visual`): 40 screenshots of the web app on fixed data with a frozen clock. A 0.2 rem
  heading change fails it.
- **Live messaging** on the web: open conversations, the message list, notifications and the header's unread dots
  update while the page is visible, without a reload.

## 4d. Stage 4: accessibility, shared rate limits, mobile live updates, security updates

- **Accessibility** (`e2e/accessibility.spec.ts`, in CI): axe checks WCAG 2.1 A and AA in both themes. It found two
  problems, both fixed: a faint month label in the visitor date block (2.99:1 in light, 4.06:1 in dark; 4.5:1
  required), and shop cards whose accessible name left out their visible text. The visual suite was made stricter after
  it let the first fix through unnoticed.
- **Shared rate limits** through Redis (`REDIS_URL`), and a **graceful shutdown** on SIGTERM. Tested with two servers
  sharing a real Redis, a Redis outage, and a real SIGTERM.
- **Mobile**: messages and notifications refresh while the app is in the foreground.
- **Security updates**: Next.js 16.4.6 closes two critical unauthenticated remote code execution advisories in the
  version the apps used; zod, fastify and fast-uri patched too.

## 4e. Stage 5: object storage, a restricted database role, write-once audit copies

- **Photographs in object storage** (`MEDIA_S3_*`): bytes in a private S3-compatible bucket, details in PostgreSQL,
  served at the same addresses. Images stored earlier keep working and move with `media:to-objects`. A trigger queues
  every deleted photograph so its files leave the bucket too; without it, erased members' pictures would have stayed.
- **A restricted database role** for the API (`app-role`): data only, owning nothing, so the audit log's triggers
  cannot be lifted through it. CI runs every API test as this role, which proves it has everything the API needs.
- **Daily write-once copies of the audit log** (`AUDIT_S3_*`, S3 Object Lock in compliance mode), recorded in
  `audit_exports` and checkable with `audit:check-copies`.
- Tested against an S3 protocol server (moto) as well as in memory: Docker Hub was rate-limiting and the MinIO
  image's registry was not reachable from this environment. moto is an emulator, so check the first real bucket in
  staging. The retention period (2,555 days by default) is for legal confirmation.

## 4f. Phases 2 to 5: services, web app, console, integration

Phase 2 (back-end services) closed four gaps found on a second audit against the brief:

- **Cancellations decided by Quintara.** Staff cancel one booking with a reason, and finance chooses the refund (all,
  part or none). Cancelling a whole experience cancels every booking and refunds everyone in full, whatever the
  refund window. An experience can no longer be set to "cancelled" by a plain edit, which would skip its guests. The
  member sees the reason on the booking as well as in a notification.
- **Discounts on membership fees**, granted by finance when an application is approved (an amount or a percentage,
  with a reason), audited, charged through either payment path, and shown to the applicant as fee, discount and
  amount due. A full discount starts the membership at once.
- **No silent caps.** The payments ledger showed only the latest 200 payments and totalled only those. It now pages
  and totals every payment by currency. Payments and members export as CSV (finance and admin roles only; every
  export audited; spreadsheet formulas neutralised).
- **Data retention (POPIA).** Hourly deletion of working records past their period (ended sessions, used codes,
  delivered emails and so on; table in SECURITY.md). The periods are defaults for legal review.

Phase 3 (web app completion), completed:

- Every member and guest method of the API is called from a web screen. The only exception is push notification
  settings, which are phone-only by design.
- No placeholders or dead controls were found. "Coming soon" appears only on a TV episode that has no video yet.
- A new e2e test (`e2e/routes.spec.ts`) crawls the web app through its own links, once as a visitor (28 pages) and
  once as a member (34 pages, including experience, lifestyle, service and member pages behind ids). It fails on
  uncaught errors, console errors, server errors, error pages and links to missing pages. Both runs pass.

- Browser journeys for the member flows not yet covered end to end, all passing:
  - **The membership funnel:** a visitor makes a guest account and applies through every step; the application is
    approved with a 50% discount; the applicant sees fee, discount and amount due, pays at the checkout and becomes
    an active member.
  - **Concierge both ways:** the desk replies with options, and the member confirms them on the request's own page.
  - **QÉRA:** a weekend plan saved as a document (opened and deleted); seats booked only after the member says yes.
- Visual baselines unchanged: the design is untouched.

Phase 4 (admin console completion):

- Every staff method of the API is used by a console screen. The exception is `uploadImage`, which `uploadPhoto`
  (with cropping) replaced.
- No placeholders or dead controls.
- A new e2e test (`e2e/admin-routes.spec.ts`) signs in as each of the eight roles and follows the console's links.
  It found:
  - **Support could not open a single guest list.** The role is for guest lists and check-in, but the guest lists
    sit on experience pages that needed the experiences permission. Guest-list staff may now read experiences;
    editing, creating and cancelling still need the experiences permission, and those controls are hidden from
    everyone else.
- A second gap came from checking the console's own text against what it does:
  - **The console promised refunds it had no way to make.** It told the desk that a Finance Manager could refund a
    cancelled booking "afterwards from Payments", but the Payments page could not refund anything. Finance now
    refund any received payment there, in full or in part, with an audited reason; the payer is told.
  - While building it, I found two simultaneous identical refunds would have been counted twice in the ledger
    (refunded once by the provider). Fixed, and tested on PostgreSQL.

Phase 5 (integration):

- **Outside services on the wire.** The real adapters for Resend, the WhatsApp Cloud API, Expo push, calendar hosts
  and the Claude Messages API had never run in a test; only their stand-ins had. `test/adapters.test.ts` now runs
  each against a local server that answers as the provider's API does. It checks address, credentials, body, and
  behaviour when the service fails. One test sends a signed WhatsApp delivery through the whole app and out through
  the Cloud API adapter. What this cannot prove is that the real services accept the requests: DEPLOYMENT.md has a
  one-time check for each in staging.
- Fixed along the way:
  - **Duplicate emails:** a retry after a lost answer from Resend could deliver a message twice. Each message now
    carries an idempotency key.
  - **Duplicate pushes:** when Expo refused a later batch of 100, the batches already delivered were pushed again.
    Only the rest is now retried.
  - **Cut-off QÉRA answers:** the default model always thinks, and thinking counts towards the 4,096-token ceiling,
    so long answers could be cut off. Raised to 16,000.
  - SDK 1.x sends the API key as a bearer token: noted, and checked by the test.
- **The Maison shop's checkout return.** A buyer coming back from the checkout could see neither the order nor its
  payment: the shop read the payment id inside an effect and cleared it from the address at once. Fixed, and the
  whole shop journey (shop, console, buyer's tracking) is now an e2e test.
- **Mobile.** Every workspace typechecks against the changed domain types (Phases 2 to 5), and the iOS bundle
  builds. The app was not run on a device here.

Evidence at this point:
- API: 212 tests, 201 passing, 0 failing, 11 skipped; the skipped tests need PostgreSQL, Redis or S3 and run in CI.
- The retention test also passed on PostgreSQL 16 as the restricted role.
- e2e: 30 tests, all passing. These include the eight role crawls, the two web crawls and the new journeys.
- Visual regression: 8 of 8 passing.

## 4g. Phase 6: testing

**Executed on the final code of Phase 6 (10 November 2026):**

| Suite | Result |
|---|---|
| Type-check, 9 workspaces | passed |
| API tests, in memory | **219 tests: 208 passed, 0 failed**, 11 skipped (those need PostgreSQL, Redis or S3) |
| The same suite on **PostgreSQL 16 as the restricted app role, with Redis 7 and an S3 server** (as CI runs it) | **219 passed, 0 failed, 0 skipped** |
| API coverage (in memory) | 97.4% of lines, 82% of branches. The rest is mostly start-up code (`server.ts`) and the PostgreSQL and S3 code that the run above covers |
| End-to-end browser tests on the development servers | **30 passed** |
| The same 30 against **production builds** (`next build`, `next start`) of the web app, console and shop | **30 passed** |
| Visual regression, web app (40 screens) | 8 of 8 passing, unchanged |
| Accessibility (axe, WCAG 2.1 A and AA), web, console, shop, both themes | no serious or critical violations |
| Load: 50 members at once for 30 s, on PostgreSQL 16 | 509 requests/s, p95 178 ms (limit 500), 0 server errors |
| Production builds: web, console, shop; mobile iOS bundle | succeeded |
| `pnpm audit --prod` | none in the API, web app, console or shop. 7 in Expo's command-line tools (mobile builds only), down from 19; see below |

**How the gaps were found.**
- *Coverage.* Measuring coverage showed which code no test ran. Where money, accounts or security were at stake, a
  test was written for each path:
  - the renewals desk, and retrying a member's card;
  - a membership fee or an order paid after it was withdrawn or cancelled;
  - an unpaid order released after its hold;
  - a refund the provider refuses;
  - declining a booking, and offering a seat from the waiting list;
  - reinstating a closed account, and the scheduled erasure;
  - moving two-factor to a new phone, new recovery codes, and turning two-factor off.

  All of these passed as written: none of these paths was broken.
- *Production builds.* Running the e2e suite against production builds found a real deployment defect. A web app or
  shop built without `NEXT_PUBLIC_API_URL` ran on its offline demo data, looking as if it worked; the console
  called localhost. A production build now stops with an error until the address is set.

**Dependencies.** All 19 advisories were in Expo's command-line tools, which run only when the mobile app is built,
not in anything deployed.
- *Fixed:* twelve came from `node-forge` 1.4.0, now pinned to 1.4.1 or later (same minor version).
- *Left:* seven (uuid, zod 3, glob, minimatch, decode-uri-component, deepmerge) need major upgrades inside Expo's own
  dependencies, which could break the mobile build. They wait for Expo's next release.

**Not done, stated plainly.**
- *Real outside services:* email, WhatsApp, push, Claude, calendars and S3 were tested against stand-ins of their
  APIs, not the services themselves. DEPLOYMENT.md lists a one-time check for each in staging.
- *Payments:* tested with the test checkout only, until a provider is chosen.
- *Mobile app:* typechecked and bundled, not run on a device or simulator.
- *Visual regression:* covers the web app only. The console and shop show live, dated data; they would need frozen
  data to compare screenshots reliably.
- *CI:* the e2e job still runs against development servers. Running it against production builds as well, as here,
  would have caught the missing-address defect; it is a recommended addition.
- *Load:* measured on one machine shared with the database and the load generator; production figures depend on the
  host.
- *Camera scanning at check-in:* as before, not automatable here.

## 4h. Phase 7: deployment prepared, not deployed

Nothing was deployed. Everything a deployment needs, short of Quintara's accounts and approval, is in the
repository. The order of launch is in [LAUNCH_CHECKLIST.md](LAUNCH_CHECKLIST.md).

- **CI runs the browser tests on production builds too**, as agreed: an `e2e-production` job, `next build` plus
  `next start` of the three apps, against the API. 30 of 30 pass locally in CI mode.
- **The API refuses to start in production with unsafe or missing settings**, and lists every problem at once
  (`src/preflight.ts`). Writing these checks found two more defects:
  - **Email links:** without `WEB_URL`, every link in every email would have pointed at `localhost`. It is now
    required in production.
  - **Browser access:** without `WEB_ORIGINS`, the API would have accepted calls only from localhost, so no browser
    could have used it.
- **Preflight** (`pnpm --filter @quintara/api preflight`) adds the database:
  - the restricted role, not the owner;
  - every migration applied;
  - first-run done;
  - no sample accounts.

  The restricted role may now read the list of applied migrations (read-only) so the check can run as it.
- **Smoke test** (`pnpm --filter @quintara/api smoke`): read-only checks after each deployment, among them that each
  web app was built for the API it is deployed with. 17 of 17 passed against production builds; deliberately
  pointed at the wrong API address, it failed and named the fix.
- **Release workflow** (`.github/workflows/release.yml`):
  - manual only, and only for a commit that passed CI;
  - builds and publishes the API image;
  - preflight, migrate, preflight again, deploy hooks, wait for ready, smoke test;
  - production needs a typed confirmation and the reviewers' approval.

  It has not been run: it needs the hosts, their deploy hooks and the environments' secrets.
- **The container image builds** in this sandbox now, which it could not before.
- **A first deployment was rehearsed** locally with that image and a fresh PostgreSQL 16 database:
  - migrate, first-run and app-role all ran;
  - preflight said "Ready";
  - the container reported itself healthy, enforced code sign-in, admitted only the staging origins, and stopped
    cleanly on SIGTERM.
- **A test-setup fault, fixed:** the e2e API ran in watch mode, so an edit during a run restarted it on an empty
  database (two failures, here only). It now runs without `--watch`.

Still needed from Quintara: hosting, DNS, email, buckets, GitHub environments and reviewers, a payment provider, and
written approval for production (LAUNCH_CHECKLIST.md, sections 1, 2 and 4).

## 4i. The QÉRA intelligence core, merged (19 November 2026)

An update supplied as a zip was merged into the branch. It was a full copy of the project built on the original
hand-over, so it was recorded as one commit on the original (`qera-zip-update`) and merged with git: nothing from
either side was dropped, and every overlap was resolved by hand. It brings the QÉRA model gateway (Anthropic, OpenAI and
Gemini, with fallback, a daily cost cap and a per-member limit), the QÉRA Control Centre in the console, feedback on
answers, bookings attributed to QÉRA, the web app's new header and menu with filter chips, and an updated mockup
(docs/QERA_ARCHITECTURE.md).

**Reconciled:**
- **Migration number:** 0033 renumbered 0040, after this branch's 0033 to 0039.
- **Staff roles:** the zip's QÉRA permissions carried into the eight-role model. The Super Administrator has
  everything; the Concierge Manager can view the Control Centre, as the zip gave the desk.
- **One route to a hosted model:** the gateway. The earlier Claude-only adapter, its SDK dependency and `QERA_MODEL`
  and `QERA_EFFORT` are removed; its wire-level test now covers the gateway's Anthropic adapter.
- **Unread dots:** the zip's new header keeps the live unread dots on Messages and Notifications.
- **QÉRA's message limit** stays on the shared rate limiter.

**Found while integrating, and fixed:**
- **Sample dates moved twice:** the zip's seed shift and this branch's `sampleDate` both applied, so "Chosen for you"
  in the weekly brief came up empty. The duplicate is removed.
- **Cut-off answers:** the gateway asked every provider for at most 800 tokens. Current models think, and thinking
  counts, so answers could be cut off. Now 16,000: a ceiling, since the budget counts what is used. An Anthropic answer
  cut off by the ceiling now fails over instead of acting on half a tool call, and a refusal is a polite answer, not an
  empty one.
- **Contrast:** the new menu's locked filter chips failed the contrast minimum in the light theme (they were faded).
  They now use a dashed edge.
- **Phone width:** the visitor's header ran 6 pixels off a 390-pixel phone screen. It now wraps.
- **Data export:** it now includes the member's feedback on QÉRA's answers.

**Evidence:**
- API: 242 tests, all passing on PostgreSQL 16 as the restricted role with Redis and S3, including the zip's 20 QÉRA
  tests.
- Browser tests and accessibility pass on the merged code.
- The screenshot baselines were recorded again for the new header, after the differences were checked: the header
  and menu only.

## 4j. Charter Members, house photographs, logo and light menu (December 2026)

**Quintara Charter Members.** A membership tier only the Quintara team can assign, when approving an application
(Applications, "Tier to offer").
- Applicants never see it: it is left out of the plans on the application form and out of what QÉRA says about
  membership, and an application naming it is refused.
- Choosing it hides the discount and shows "Free for", set by default to the term the applicant applied for. The team
  can change it to anything from 1 to 60 months; for example, 6 months for someone who applied for 12.
- "Admit as Charter Member" makes the applicant a member at once, with nothing charged and no payment record.
- The approval is audited with the free months, the plan applied for and that plan's fee.
- The member is told until when the fee is waived. Their Membership panel shows the waived period and the plan the
  membership then renews as.
- When the free period ends, the membership renews onto the plan applied for, at its fee, through the usual renewal
  path: reminders, automatic renewal or "Renew now", grace period, then lapse. That falls back to the city's
  Resident 12-month plan if the applicant chose none.
- The tier's fee cannot be set: a database rule and the API both keep it at nothing. Its name and whether it is offered
  can still change under Tiers.
- Every city has the tier, including cities added later. The changes are migrations 0043 and 0044.

**House photographs.**
- **Photography → House photographs** lists every photograph the apps come with (all 37), grouped by where it is used:
  cities, page headers and menus, stand-ins for experiences, partners and services, and Maison Quintara.
- Each one can be replaced, cropped, switched back to the original and restored. Replacing needs the Content Manager
  permission and applies per city.
- The web app, the mobile app and the Maison shop show the replacement wherever the original appeared: page headers,
  menu panels, cards and shop pictures.
- Quintara TV series and episodes can now have their pictures added, changed and removed on the console's TV page.
  The API already accepted them; the console had no control for them.
- So every photograph shown in the apps can now be changed from the console: experiences, partners, services, the
  home page welcome, Maison pieces, TV, and the house photographs.

**Logo.**
- The emblem and wordmark are now vector drawings traced from the brand files and drawn in the text colour. They stay
  sharp at any size and readable on dark, light and photographs.
- They are used in all three web apps, at sizes set for each place: header, menu, footer, sign-in, profile card and
  documents.

**Light theme menu.** The drop-down menu panels now use the light theme's dark text on the white panel. Before, they
kept the ivory text meant for the header over a photograph.

**Evidence (4 December 2026, in-memory PostgreSQL):**
- Typecheck: all packages clean.
- API: 253 tests, 240 passed and none failed (13 need a PostgreSQL server and were skipped here). New: 4 for Charter
  Members and 1 for house photographs.
- Browser e2e: the 31 existing tests pass, and the 2 new ones (Charter admission; a house photograph replaced and
  restored) pass.
- Screenshots: the baselines were recorded again after checking that the only differences were the logo in the header
  and footer. In the three checks that followed, one run differed in text edges only, and the next two passed.
- Production builds of the web app, console and shop succeed. The Android bundle builds; the app was not run on a
  device.
- Not yet run against a PostgreSQL server or in production. Nothing has been deployed.

## 4k. Redesign content imported; Collections and Opening next (December 2026)

Requested by Quintara: put the redesign mockup's experiences, partners and services, with their photographs, into the live system, editable in the admin console; and add the mockup's **Collections, curated by the house** and the cities **opening next**.

**One-time import** (`apps/api/src/import-content-cli.ts`, `pnpm --filter @quintara/api run import:content`, with `-- --dry` to preview). It adds, through the same functions the console uses (validation, audit log, acting as the first administrator):

- 14 experiences (8 Cape Town, 3 Johannesburg, 3 Durban), published, with their real capacity, prices, admission and times in South African time. The description holds the story, then "The programme" and "Included" as paragraphs, shown as such on the web. No seats are marked as sold.
- 8 partners, each with its member privilege (unlimited uses), and 3 services, each with packages priced on request.
- 9 collections (three per city) and four cities opening next: London (Spring 2027), Lisbon (Summer 2027), Dubai (Autumn 2027), Mauritius (2028).
- Maison Quintara (Cape Town): 9 pieces, published, with photographs, options, member prices (the Cederberg print for members only), made to order; the courier delivery option (R150, free over R5 000). Orders cannot be paid until live payments are approved and configured, as before.
- Quintara TV (Cape Town): the documentary *Cederberg, Three Days* and four series (The Quintara Table, Founder Stories, Three Cities, The Penthouse Sessions), 10 episodes with their running times, open to all or for members as in the mockup, each series with its picture. The mockup has no films: episodes show "Coming soon" until staff add each film's address in the console.
- The 10 members shown in the mockup, as ordinary members of the directory in their cities, with their business role (Quintara's decision). They have no email address, so nothing is sent to them and nobody can sign in as them; staff add one in the console if the person joins, or remove them.
- One photograph per item, downloaded from Unsplash at up to 2400 px (the web app's copy if Unsplash is unreachable), with a description for screen readers. See `docs/PHOTO-CREDITS.md`.
- Durban, absent from production, is added **closed**; staff open it under Cities when ready.

It is safe to run again: whatever it imported once (recorded in the audit log as `content.imported`) is never added back, even if staff renamed or deleted it, and anything already present by name in its city is left alone.

**Collections** (migration 0045, `home_collections`). On the console's new **Collections** page (Content Manager permission), staff add, edit, reorder, hide and remove each city's cards: a title, a line, the type of experience it opens, and an optional photograph (cropped or replaced in place; without one, the house photograph for that type). With no collections, the home page shows the three largest types, as before.

**Opening next** (migration 0045, `upcoming_cities`, `upcoming_city_interest`). On **Cities** (cities permission), staff announce, edit, reorder, hide and remove upcoming cities. The web home page lists them under the cities. Anyone signed in can **Register interest** (and withdraw it); staff see the count for each city. Interest is personal data: it is in the person's data export and is erased with their account.

**Changing a decision before payment.** While an approved applicant has still to pay, the application card in the console offers **Change the decision**: another tier, a discount (finance) or Charter admission with its free months, or the approval withdrawn (back to review, waiting list, or declined). The card shows the current offer and what is due. Any payment attempt already started is closed; a checkout left open that is paid anyway is refunded, because its amount no longer matches what is due, and the next attempt is prepared at the new amount. The applicant is told; the change is audited (`application.decision_changed`). Once the fee is paid, the decision stands.

**Fixed on the way**: a Quintara TV series or episode created with a picture did not keep it (it had to be set again by editing); an unknown picture is now refused plainly.

**Evidence**: `test/decision-change.test.ts` (an open checkout paid after the change is refunded, the new checkout charges the new fee, Charter, back to review, declined, no change once paid), `test/import-content.test.ts` (a production-like database: everything added, existing content untouched, dry run writes nothing, staff edits shown, a second run adds nothing), `test/home-collections-and-upcoming-cities.test.ts` (curation per city, ordering, hiding, photograph or house photograph, permissions, audit; interest, counts, hiding, export, removal), the route guard, and an end-to-end journey (console to web, interest counted).

## 5. Security assessment

Already strong before this work (docs/SECURITY.md): two-factor for every account, hashed tokens, separate staff
sessions, CSRF origin checks, zod validation everywhere, parameterised SQL, security headers and CSP, an append-only
hash-chained audit log, rate limits, encrypted secrets at rest, upload checking and re-encoding, POPIA export,
consent records and erasure. A route-guard test calls all routes as a visitor and as a member.

Added: findings 14–18 in docs/SECURITY.md (payments fail-safe, role key collision, past bookings, probe isolation,
Insights permission), and in stage 2 the checkout's protections (signed webhooks checked on the raw body, return
addresses limited to Quintara's apps, exactly-once settlement, refunds of late money). The Anthropic key stays on the server, and QÉRA can only propose actions, never take them.

**Outstanding risks before launch:** a real payment provider's adapter for the hosted checkout (no card data at Quintara); an
independent penetration test; setting up the restricted role and the two buckets (built and tested); `REDIS_URL` set once more
than one API process runs; the Expo SDK advisories (build tooling, and expo-router on the phone).

**For professional review:** POPIA registration of the Information Officer and a privacy policy naming the processors
(hosting, Resend, the payment provider, Meta, and Anthropic if QÉRA uses Claude); the membership and automatic-renewal
terms against the Consumer Protection Act; the "not financial advice" wording.

## 6. Feature verification matrix

Statuses: **Tested** = implemented and tested. **Credentials** = implemented, awaiting external credentials.
**Partial** = partially implemented. **Blocked**. **Not built** = not implemented.

| Area | Feature | Status | Note |
|---|---|---|---|
| Membership | Application with plans, questions, phone, social handle | Tested | existing |
| | Review, approve with tier, decline, waitlist | Tested | existing |
| | Invitation-only experiences; guest accounts | Tested | existing |
| | Sign-in, sign-out, email verification by code, two-factor | Tested | existing |
| | Password recovery | n/a | passwordless; recovery codes and admin reset (tested) |
| | Profiles, privacy settings, data export, account closure | Tested | existing |
| | Tiers, fees, privileges configurable in the console | Tested | existing |
| | Renewal and expiry tracking, reminders | Tested | charging waits for a payment provider |
| | Membership payment | Partial | hosted checkout flow built and tested with the test checkout; the provider's adapter waits on its choice and merchant credentials |
| | Digital membership card | Partial | card with member number on Profile (existing); not separately tested in this work |
| Experiences | Listings, details, categories, capacity, limits | Tested | existing |
| | Booking, waitlist, applied, complimentary and paid holds | Tested | existing |
| | Paying for seats through the hosted checkout | Partial | flow tested end to end with the test checkout (e2e); real provider adapter pending |
| | Cancellation and refund rules | Tested | refunds run through the provider; blocked like payments in production |
| | Past experiences cannot be booked | Tested | new |
| | Ticket codes and check-in | Tested | existing |
| | QR codes on tickets; camera scanning at check-in | Tested | QR and check-in by its code tested end to end; camera decoding not automatable here (section 4) |
| | Notifications and email | Tested | email needs `RESEND_API_KEY` (Credentials) |
| | Create, edit, publish, guest lists, attendance in the console | Tested | e2e and existing |
| Concierge and lifestyle | Requests, desk replies, stages, member confirmation | Tested | existing; e2e |
| | Lifestyle services, packages, requests; partners and privileges | Tested | existing |
| | Partner bookings confirmed by the partner, never assumed | Tested | existing |
| Maison Quintara | Products, stock, member pricing, cart, guest orders, tracking | Tested | existing |
| | Checkout payment | Partial | as membership payment |
| Networking | Directory, connections, messages, blocking, reports | Tested | existing |
| | Live messages and unread indicators | Tested | web (e2e); mobile refreshes in the foreground (typecheck and iOS bundle only, not run on a device) |
| QÉRA | Rule-based model, tools, proposals, memory, briefs | Tested | existing |
| | Claude as hosted model | Credentials | `ANTHROPIC_API_KEY`; request and responses tested against a stand-in of the Messages API |
| | WhatsApp | Credentials | six `WHATSAPP_*` settings; Cloud API adapter tested against a stand-in, end to end |
| Admin | Overview from the database, by role | Tested | new |
| | Insights and CSV export | Tested | existing |
| | Eight roles, server-enforced | Tested | new |
| | Audit log, staff activity, integrity check | Tested | existing |
| | Content management (TV, home page, descriptions, questions) | Tested | existing |
| Platform | Readiness probe, Dockerfile, CI, deployment guide | Tested | image build itself runs in CI |
| | Concurrency on PostgreSQL, load tests | Tested | stage 3 |
| | Visual regression | Tested | web app; admin and shop not covered (section 4) |
| | Accessibility (WCAG 2.1 AA, automated) | Tested | web, admin, shop; a manual screen-reader review is still advised |
| | Shared rate limits, graceful shutdown | Tested | Redis needed in production once more than one API process runs |
| | Photographs in object storage | Credentials | built and tested (in memory and an S3 protocol server); needs a bucket |
| | Restricted database role | Tested | every API test runs as it in CI |
| | Write-once daily audit copies | Credentials | built and tested; needs a bucket with Object Lock; retention period for legal review |
| | Staff cancellations with finance-approved refunds; whole-experience cancellation | Tested | Phase 2; e2e |
| | Membership fee discounts | Tested | Phase 2 |
| | Quintara Charter Members: staff-only tier, admitted at once, free period set by staff, renewal onto the plan applied for | Tested | API (4 tests) and e2e, December 2026 |
| | House photographs replaceable from the console (web, mobile, shop); TV pictures editable | Tested | API test; e2e; mobile not run on a device |
| | Maison shop to console to buyer tracking | Tested | Phase 5 e2e |
| | Email and push adapters: no duplicates on retry | Tested | Phase 5, against stand-ins; real services: Credentials |
| | Payments ledger paging, totals; payments and members CSV export | Tested | Phase 2 |
| | Data retention (POPIA) | Tested | Phase 2; periods for legal review |
| | Every web page opens without errors (visitor, member) | Tested | Phase 3 crawl |
| | Membership funnel in the browser: guest account to active member, with a discount | Tested | Phase 3 e2e |
| | Every console page each role is offered opens, unrefused (eight roles) | Tested | Phase 4 crawl |
| | Refunds from the payments ledger (finance) | Tested | Phase 4; real refunds wait on the provider, as payments |
| | Support role: guest lists and check-in | Tested | Phase 4 fix |
| | Deployment pipeline, preflight, smoke test, release workflow | Tested | release workflow not run: needs hosts and secrets |
| | Production deployment | Blocked | needs approval, hosting accounts and DNS (LAUNCH_CHECKLIST.md) |
| | Redesign content imported (experiences, partners, services, photographs), editable in the console | Tested | 4k; import run on production, see DEPLOYMENT.md |
| | Collections curated by the house, per city, edited in the console | Tested | 4k; API and e2e |
| | Opening next: cities announced, interest registered and counted | Tested | 4k; API and e2e |
| | Maison Quintara pieces, delivery, Quintara TV and the mockup's members imported | Tested | 4k; API |
| | A decision changed or withdrawn before payment; stale checkouts refunded | Tested | 4k; API |

## 7. GitHub and approvals

- Branch `claude/gifted-wright-qapo61`, on the initial commit `3aeb174` (stage 1: 9 commits; stage 2 below). No pull request opened yet; nothing
  merged. CI runs on push once the workflow is on GitHub.
- **Decisions and approvals needed from Quintara:** the payment provider (for example Peach Payments, Paystack or
  Stripe) and merchant credentials; hosting accounts and DNS; Resend; whether QÉRA should use Claude (and an
  Anthropic key); staff role assignments; the legal reviews in section 5; approval to deploy.
