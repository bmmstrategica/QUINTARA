# QÉRA platform: architecture, integrations and what is outstanding

*QÉRA, Your Chief of Staff. Intelligence. Initiative. Execution. Powered by Quintara.*

This document covers the upgrade that turns QÉRA into an operational Chief of Staff for Cape Town residents, international visitors and digital nomads. It records what was already there (the audit), what was added, how it fits together, and which integrations are live, which need configuring, and which need a commercial agreement. Nothing in the product presents an integration as live when it is not.

## 1. Audit: what QÉRA already had

| Area | Where | State before the upgrade |
|---|---|---|
| Orchestration | `packages/domain/src/qera.ts` (`qeraTurn`), `apps/api/src/qera-gateway/` | Model-agnostic gateway (rule-based model by default; hosted LLM providers optional), one tool per step, action tools become proposals the member confirms |
| Tools | `QERA_TOOLS` and `QERA_ARGS`; toolbox in `apps/api/src/qera.ts` | Experiences, partners, services, bookings, itineraries, memory, reminders, weekly brief, knowledge base, web search (kept apart as "Beyond Quintara") |
| Retrieval | `qera-control.ts` (`searchKnowledge`), `web-search.ts` | Approved knowledge base; optional web search |
| Memory | `qera_memory`, Profile & privacy | User-controlled: view, forget, pause personalisation |
| Background tasks | `server.ts` housekeeping | Chief of Staff (reminders, briefs), Radar, Autopilot, calendars, renewals |
| Escalation | `create_concierge_request` | To the Lifestyle Curator |
| Permissions | `can()` with `NEEDS` per tool; guests get read-only `GUEST_TOOLS` | Enforced server-side |
| Privacy (POPIA) | `privacy.ts`, `guests.ts` | Export and erasure for members and guests |
| Audit | `audit()` → `audit_log`, write-once copies | All staff actions |
| Plans | `qera_plans`, `planFor` | Essential (Quintara Access), Plus, Elite (Private), Enterprise |

**Missing before the upgrade:**
- A city data layer with provenance.
- Life Manager, Resolve and Command.
- Personas.
- Feature flags.
- Impact analytics.

## 2. What was added

| Capability | API | Web app | Console |
|---|---|---|---|
| Cape Town Intelligence Engine (12 domains) | `city.ts`; `/v1/city`, `/v1/city/today`, `/v1/city/safety`, `/v1/city/:id` | `/qera/city` | City Intelligence (`/qera/city`) |
| Knowledge graph | `city_relations`, related records on each record | Shown on each record | Relate records |
| Emergencies first | `isEmergency` + `EMERGENCY_REPLY` in `qeraTurn`; Resolve refuses to open a case for an emergency | Safety card on City, Resolve and to visitors signed out | — |
| QÉRA chat knows the city | Tool `city_intel` (members and guests) | Ask QÉRA | — |
| Personas and onboarding | `/v1/qera/persona` | Chooser on Life Manager | — |
| Life Manager | `/v1/qera/life` (recurrence, reminders) | `/qera/life` | — |
| QÉRA Daily | `/v1/city/today` with the Life overview | Top of Life Manager | — |
| QÉRA Journey and QÉRA Landing | `/v1/qera/journey`, `/v1/qera/landing` | On Life Manager | — |
| QÉRA Work Anywhere | `/v1/city?kind=workspace&minMbps=…&backupPower=true&calls=true&maxDay=…` | Filter on City | Workspace attributes |
| QÉRA Resolve | `/v1/qera/resolve` | `/qera/resolve` (resolution dashboard) | Resolve desk |
| QÉRA Command | `/v1/qera/commands` | On Life Manager (members) | Steps arrive on the Resolve desk |
| Visitor Pass infrastructure | `/v1/qera/passes`; products in `qera_pass_products` | Not shown until released | QÉRA releases |
| Feature flags | `qera_features`, `featuresFor`, `requireFeature` | Pages adapt | QÉRA releases |
| Impact analytics | `/admin/v1/qera/impact` | — | QÉRA impact |

Schema: `db/migrations/0057_qera_platform.sql`. Shared types and rules: `packages/domain/src/qera-platform.ts`. Routes: `apps/api/src/platform-routes.ts`. Services: `apps/api/src/city.ts` and `apps/api/src/platform.ts`.

## 3. Rules the code enforces

- **Provenance.** Every city record has:
  - a source (`source_key`, `source_name`, `source_url`);
  - a verification state (`unverified`, `verified`, `disputed`, `retired`), with who verified it and when;
  - a freshness window.
  `freshnessOf()` turns these into *Verified*, *Needs re-checking*, *Not yet verified* or *Ended*. The web app shows this line under every record, and QÉRA repeats it in conversation.
- **Unverified is never fact.** Only staff see unverified records. Members, visitors and QÉRA's answers use verified records only. Expired notices are never shown.
- **Honest statuses.**
  - A Resolve case moves through *Received*, *Finding providers*, *Quotes ready*, *Approved*, *Scheduled* and *Completed*.
  - A Command step moves through *proposed*, *pending*, *approved*, *confirmed* and *completed*.
  - Each move is made only by the person who knows: the member approves; staff confirm a time once the provider has confirmed; the member or staff mark completion.
  - Command steps follow their linked Resolve case automatically (`syncStep`).
  - QÉRA never takes or makes payment. `unauthorisedTransactions` on the impact page should always be zero.
- **Emergencies.** Any conversation turn, or any Resolve request, that reads as an emergency is answered at once with 112, SAPS 10111, ambulance 10177, City of Cape Town 107 or 021 480 7700, NSRI and mountain rescue. Safety information is public (`/v1/city/safety`), has no feature switch and needs no plan.
- **Entitlements.**
  - Existing plans and prices are unchanged.
  - `ENTITLEMENTS` maps each plan to the new features: Command is for members (Plus and above).
  - `PLAN_LIMITS` sets how many cases and life items can be open at once, and gives Elite and Enterprise priority handling.
  - A guest has Essential.
- **Controlled release.** Each feature can be on or off, for staff only, members or everyone (QÉRA releases page, administrators only).
  - Launch state: City Intelligence, onboarding, the Life Manager, Daily, Journey, Landing, Work Anywhere and Resolve are on for everyone.
  - Command is on for members.
  - The Visitor Pass is off, staff only.
- **Privacy.**
  - Life items, cases, quotes, events, commands and passes are included in the member and guest data exports, and are erased with the account.
  - Persona and home area are kept with the QÉRA profile settings, which are already erased.

## 4. Integrations: status as of December 2026

| Source | Status in the product | What is needed |
|---|---|---|
| Quintara staff (console) | Live | Nothing. Staff add and verify records. |
| Open-Meteo (weather and wind) | Live, hourly | Nothing (keyless, CC BY 4.0, attributed). Drives beach, hiking and cableway suitability (an estimate, labelled as such). |
| Quintara partners | Live | Partners managed in the console and Partner Portal. |
| EskomSePush (load-shedding) | Needs configuring | An EskomSePush business API token as `ESP_API_TOKEN` on the API service. |
| City of Cape Town (service notices) | Needs configuring | The City's RSS or Atom feed address, pasted into City Intelligence → Sources. Water, electricity, refuse and road notices are then classified automatically. |
| MyCiTi | Needs configuring | A GTFS or service-alert feed when the City provides one. |
| ACSA (Cape Town International flights) | Needs an agreement | No public flight-status API. Needs an ACSA agreement or a licensed flight-data provider. Until then QÉRA asks the member for flight times and says it cannot track flights. |
| SAWS (official weather warnings) | Needs an agreement | A SAWS data agreement. Open-Meteo provides conditions, not official warnings. |
| Cape Town Tourism | Needs an agreement | Events and attractions feed by agreement. |
| Wesgro | Needs an agreement | Business events and investment information by agreement. |
| Uber / ride-hailing | Needs an agreement | A commercial API agreement. QÉRA links out until then. |
| Hotels, coworking, restaurants, property, medical, events, universities, household providers | Through staff and the Partner Portal | Each becomes a verified record or a partner. Booking through QÉRA needs the partner's agreement and a contact on file. |

Each source's real status, last run, record count and last error are on the console's City Intelligence page. A failing source is marked *Failing* and never stops the others.

## 5. Scaling to other cities

Every record, case, pass product and feature query is scoped to a market (`market_id`). To open another city:
1. Add the market (Cities).
2. Add its centre to `CENTRES` in `city.ts` for weather.
3. Add its feeds as sources.
4. Verify its providers and workspaces.

The domains, kinds, programmes and rules are city-neutral. Only the Journey and Landing copy and the emergency numbers are Cape Town specific, and they live in `qera-platform.ts`.

## 6. Testing

- `apps/api/test/qera-platform.test.ts` covers:
  - safety for everyone;
  - provenance and verification;
  - Work Anywhere filters;
  - the knowledge graph;
  - the Open-Meteo and feed connectors, with fake fetchers;
  - honest status for unconfigured sources;
  - emergency replies;
  - `city_intel` in conversation;
  - recurrence and reminders;
  - Journey and Landing;
  - a full Resolve case;
  - Command with linked steps;
  - feature flags;
  - the Visitor Pass held back without a price;
  - impact metrics;
  - the privacy export.
- The route guard covers the new public routes; every other new route requires sign-in or staff.

## 7. Outstanding

- **Configuration:**
  - `ESP_API_TOKEN`;
  - the City of Cape Town notices feed URL;
  - an optional MyCiTi feed.
- **Agreements:**
  - ACSA or a flight-data provider;
  - SAWS;
  - Cape Town Tourism;
  - Wesgro;
  - Uber;
  - partner privileges for any Visitor Pass.
- **Commercial approval:** Visitor Pass prices and release.
- **Content:** verified providers, workspaces (with measured Wi-Fi), neighbourhood guides and immigration, tax and legal referral partners, each entered and verified by staff.
- **Payments for passes:** deliberately not built until a pass is approved. Passes would use the existing payment provider.
