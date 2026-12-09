# QÉRA: market entry as "Your Chief of Staff"

**QÉRA KNOWS.** It understands the user.
**QÉRA MANAGES.** It organises the user's life.
**QÉRA DELIVERS.** It turns instructions into meaningful outcomes.

Traditional AI platforms help people think, research and create. QÉRA helps people organise, coordinate and execute their daily lives.

## 1. Register of capabilities

The single source is `packages/domain/src/qera-launch.ts` (`QERA_CAPABILITIES`). The live state is in the Admin Console, under QÉRA feature manager.

### The seven core capabilities: live at launch

| Capability | Pillar | What it is | Routes · tools · jobs |
|---|---|---|---|
| **QÉRA Daily Brief** | Knows | Today: appointments, priorities, urgent communications, commitments, approvals, recommendations; for members and non-members | `/v1/qera/chief`, `/v1/qera/brief`; `weekly_brief`; morning brief |
| **QÉRA Agenda** | Manages | Google Calendar (and private calendar addresses), the week, conflict detection, meeting preparation, meetings created on approval | `/v1/qera/agenda`, `/v1/me/calendar`; calendar sync |
| **QÉRA Communications** | Manages | Gmail: urgent, needs a reply, commitments, follow-ups; reply drafts saved to Gmail only on approval (QÉRA never sends) | `/v1/qera/comms` |
| **QÉRA Delegate** | Delivers | Assignments: tasks, email follow-ups, multi-step instructions, problems being resolved, reminders, every approval | `/v1/qera/assignments`, `/v1/qera/reminders`; `set_reminder`; reminders |
| **QÉRA Memory** | Knows | Preferences, relationships, routines and objectives, visible, editable and erasable, and used only as allowed | `/v1/qera/memory`; `list_memory`, `remember`, `forget` |
| **QÉRA Concierge** | Delivers | Recommendations, reservations and experiences through Quintara's partners and the Lifestyle Curator; enhanced privileges for members | booking and partner tools |
| **QÉRA Voice** | Knows | Speech recognition and text-to-speech in the browser, with typing as the fallback | none |

### The launch navigation: live

- Today
- Assignments
- Ask QÉRA
- Lifestyle
- QÉRA Social · Find My People
- QÉRA City Intelligence
- Profile

Agenda and Inbox open from Today and from Assignments.

### Kept live behind the core

- **Life Manager:** renewals, household and routines.
- **Multi-step instructions:** QÉRA Plus and Executive only.
- **Resolve:** problems with quotes for approval.
- **Onboarding:** resident, visitor or nomad.
- **Membership sales channels:** unchanged.

### Paused for launch

These are switched off, not deleted: the code, tables, data and integrations are kept.

| Capability | Planned phase | Why it is paused |
|---|---|---|
| Advanced document generation (itineraries and plans; `create_itinerary`, `book_plan`) | 3 | Not core; adds model cost |
| General web research (`search_web`) | 4 | Turns QÉRA into a general-purpose AI |
| QÉRA Lens (image understanding) | 3 | Model cost per image |
| Autopilot (autonomous shortlists and purchasing) | 3 | Autonomy before trust is earned |
| Radar (watches) | 2 | A background job with API cost |
| Financial management (bill splitting) | 4 | Outside the Chief of Staff remit |
| QÉRA on WhatsApp | 2 | Needs Meta business verification |
| Journey and Landing programmes; Work Anywhere | 2 | Simplicity at launch |
| Visitor passes | 2 | Awaits product approval |

### Not part of QÉRA

These are refused by policy and cannot be switched on: image and video generation, coding assistance, and advanced browser automation. QÉRA declines in one sentence and offers what it can do instead (this is in its rules, `qera-gateway/prompt.ts`).

## 2. Feature management

The Admin Console's QÉRA feature manager (`/qera/platform`) works as follows.

**Stage of each capability:**
- **Off.**
- **Internal testing:** staff and named testers.
- **Beta users:** staff and named beta users.
- **Live.**

**Targeting when live** (an empty list means all):
- **Plans:** Essential, Plus, Executive, Enterprise.
- **Cities:** market slugs.
- **User categories:** member, non-member, resident, visitor, digital nomad, staff.

**Testers** are added and removed by email address.

**Effect:** changes apply within 10 seconds, without a deployment. Each change is in the audit log.

**When a capability is off:**
- The apps hide it. The navigation and Today's actions follow `GET /v1/qera/features`, and a paused screen says it is resting.
- The API refuses it. The central gate, `registerFeatureGate` in `features.ts`, maps each route to its owning capability.
- Its chat tools are not offered to the model, which saves tokens.
- Its background jobs (the Radar and Autopilot runners, and WhatsApp processing) do not run.

**Who may change features:** administrators, the CEO, executive administrators and the Technology & Product Manager.

**Plans** are managed in QÉRA plans and rates. Each plan has a name, price, inclusions and limits: questions a day, memory items, connected accounts, voice, and days of email read. Plans can also be granted to people without membership (complimentary, beta or staff testing).

## 3. Plans

| Plan | Price | Limits (configurable) | Comes with |
|---|---|---|---|
| QÉRA Essential | Free | 20 questions a day · 40 memories · 1 connected account · 2 days of email | Everyone |
| QÉRA Plus | R599 a month | 100 · 300 · 2 · 7 days; multi-step instructions | Quintara Plus and Passport |
| QÉRA Executive | R859 a month | 400 · 2,000 · 5 · 14 days; priority with the Lifestyle Curator | Quintara Private and Private Residency |
| QÉRA Enterprise | Custom | 1,000 · 5,000 · 10 · 30 days | Corporate |

**QÉRA does not need Quintara membership.** A person's plan is the higher of:
- their own QÉRA plan (granted now; bought once payments connect);
- the plan their membership brings.

Members keep Quintara's privileges, bookings and the human concierge on top.

## 4. Architecture and deployment readiness

### Data (migration `0060_qera_launch.sql`)

**Feature management and plans:**
- `qera_features` gains `stage`, `tiers`, `markets` and `categories`.
- New table: `qera_feature_testers`.
- `qera_plans` gains `limits`.
- New table: `qera_subscriptions`.

**Google:**
- `qera_google_accounts`: tokens AES-256-GCM encrypted with `CALENDAR_SECRET`.
- `qera_email_items`: sender, subject, Gmail's snippet (500 characters or fewer) and signals. Never the body. Rows are deleted after 30 days.
- `qera_email_drafts`.
- `qera_agenda_requests`.
- `calendar_events.attendees`.

**Consent:** `consent_events` accepts `qera_gmail`, `qera_calendar` and `qera_memory`.

### Code

**API:**

| File | What it does |
|---|---|
| `features.ts` | Decisions, the gate and the console |
| `google.ts` | OAuth, Gmail, Calendar |
| `qera-launch.ts` | Daily Brief, Assignments |
| `qera-launch-routes.ts` | The routes for the above |

**Web:**
- Navigation in `components/cos.tsx`.
- Today in `components/cos-today.tsx`, with the panels in `qera-launch.tsx`.
- New pages: `/qera/assignments` and `/qera/inbox`.
- `/qera/calendar` is now Agenda.
- Profile has a Connected accounts section.

**Console:**
- `/qera/platform` is the feature manager.
- `/qera/plans` has plans, limits and grants.

### Cost and performance

- **Paused tools never reach the model.** Fewer tool definitions per request means fewer input tokens and fewer wrong tool calls.
- **Gmail and Calendar sync on demand.** When the user opens QÉRA, at most every 5 minutes. There is no background polling, and Gmail reads only message metadata.
- **Email intelligence runs inside Quintara.** Urgency, replies owed and commitments are detected deterministically, so there is no model call per email. Reply drafting uses the model, and falls back to a template when the model is off.
- **Paused background jobs (Radar, Autopilot, WhatsApp) cost nothing.**

### Security and consent

**Connecting Google:**
- It is explicit and per capability (Gmail, Calendar). The consent screen says exactly what is read and done, and the consent is recorded.
- The OAuth state is sealed and expires after 10 minutes.
- Disconnecting revokes at Google and deletes what QÉRA kept.
- Account closure and erasure delete all Google data.

**Approvals before consequential actions:**
- Gmail drafts are created only on approval. QÉRA has no send scope and never sends.
- Calendar events are created only on approval. Invitations go out only when attendees were approved.
- Bookings keep their existing confirm step.

**Memory:** visible, editable and erasable; personalisation can be paused.

### Testing

**API:**
- 8 new tests in `qera-launch.test.ts`: the register, launch state, staging, targeting, testers, plans, the non-member brief, and the full Gmail and Calendar flow against a scripted Google, including disconnecting.
- The paused capabilities keep their full regression tests. The harness switches them on unless a test asks for the launch settings.
- Fixed an existing time-zone fault in two tests: after 22:00 UTC, "today" was Cape Town's yesterday.

**Typecheck** across all apps. **Browser suite** before deployment.

### Outstanding dependencies

1. **Google OAuth client.** Gmail and Google Calendar stay "Coming soon" until this is done.
   1. Create the client in a Google Cloud project owned by Quintara.
   2. Add the redirect URI `https://<api host>/v1/qera/google/callback`.
   3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the API (`CALENDAR_SECRET` is already set).
   4. Before public launch, complete Google's OAuth verification. `gmail.readonly` and `gmail.compose` are restricted scopes and need a security assessment (CASA). Until verified, up to 100 test users can connect.
2. **Payment connector.** Needed to sell QÉRA Plus and Executive to non-members. Grants work now.
3. **WhatsApp.** A Meta business account is needed for phase 2.
4. **Outlook and Microsoft 365.** A Microsoft app registration is needed (phase 2). Private calendar addresses already work for Outlook and Apple.

## 5. Roadmap for reactivation

| Phase | When | Capabilities | Gate to proceed |
|---|---|---|---|
| **1: Launch** | Now | The seven core, the launch navigation, Google | Daily active use of the brief; approval rates; cost per active user |
| **2: Reach** | About 1 to 3 months after launch | Radar, WhatsApp, Journey and Landing, Work Anywhere, visitor passes, Outlook | Meta verification; beta cohort feedback |
| **3: Depth** | About 3 to 6 months | Autopilot (still nothing bought without approval), itineraries and plans, Lens | Trust metrics; model cost per active user within budget |
| **4: Breadth** | Later, by decision | Bill splitting and financial tools; web research, scoped to the Chief of Staff role | A management decision on positioning |

Each phase follows the same path: internal testing, then beta users, then live for a plan or a city, then everyone. All of it is done in the feature manager, without a deployment.
