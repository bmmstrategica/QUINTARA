-- The Quintara Partnership Network: external organisations propose partnerships with Quintara, follow them in a Partner
-- Portal, and are assessed, approved, contracted and managed in the Admin Console. Additive only: nothing existing changes
-- shape. An approved organisation becomes (or is linked to) a row in `partners`, so the existing partner tools (member
-- offers, campaigns, bookings, the public partner page) work for it through the same account.

/* ---------- Categories, managed in the Admin Console ---------- */
CREATE TABLE pn_categories (
  key             TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$'),
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  description     TEXT NOT NULL DEFAULT '',
  value_prop      TEXT NOT NULL DEFAULT '',
  opportunities   TEXT[] NOT NULL DEFAULT '{}',
  active          BOOLEAN NOT NULL DEFAULT true,
  position        INT NOT NULL DEFAULT 0,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO pn_categories (key, name, description, value_prop, opportunities, position) VALUES
  ('lifestyle_hospitality', 'Lifestyle & Hospitality Partnerships', 'Hotels, restaurants, private estates, wellness and lifestyle brands welcoming Quintara members.', 'A discerning, high-spending membership that books, returns and recommends.', ARRAY['Member privileges and preferential rates', 'Bookings through QÉRA and the concierge', 'Signature dinners and stays'], 1),
  ('experiences_sponsorships', 'Experiences & Sponsorships', 'Presence at Quintara Experiences: sponsorship, product placement and co-created evenings.', 'Intimate access to founders, executives and tastemakers, in settings they remember.', ARRAY['Signature experience sponsorship', 'Product and hospitality partnerships', 'Co-hosted experiences'], 2),
  ('maison_retail', 'Maison Quintara & Retail Partnerships', 'Fashion, design and retail collaborations with Maison Quintara.', 'A curated luxury retail platform and a membership that buys.', ARRAY['Capsule collaborations', 'Pop-ups and retail activations', 'Wholesale and distribution'], 3),
  ('corporate_institutional', 'Corporate & Institutional Partnerships', 'Corporate memberships, institutional collaborations and executive programmes.', 'A private network for your leaders, clients and guests.', ARRAY['Corporate memberships', 'Client hospitality', 'Executive and leadership programmes'], 4),
  ('technology_innovation', 'Technology & Innovation Partnerships', 'Technology, AI and fintech collaborations with QÉRA and Quintara Payments.', 'An AI Chief of Staff and a premium audience for considered innovation.', ARRAY['Integrations with QÉRA', 'Payments and fintech', 'Pilot programmes with members'], 5),
  ('strategic_international', 'Strategic & International Expansion Partnerships', 'Alliances for Quintara’s expansion across South Africa and internationally.', 'A growing luxury ecosystem entering Johannesburg, Durban, London, Paris, Dubai and beyond.', ARRAY['Market-entry alliances', 'Licensing', 'Joint ventures'], 6),
  ('member_benefits', 'Member Benefits & Exclusive Privileges', 'Exclusive privileges, access and offers for Quintara members.', 'Visibility with members who value quality and act on recommendations.', ARRAY['Exclusive privileges', 'Early access and allocations', 'Featured placement in the app'], 7),
  ('other_commercial', 'Other Commercial Collaborations', 'Any other collaboration that creates value for Quintara and its members.', 'An open door for ideas that fit.', ARRAY['Tell us your idea'], 8);

/* ---------- The organisation: one central partner identity ---------- */
CREATE SEQUENCE pn_application_seq;
CREATE TABLE pn_organisations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 160),
  logo_document_id UUID,
  description     TEXT NOT NULL DEFAULT '',
  industry        TEXT NOT NULL DEFAULT '',
  registration_no TEXT NOT NULL DEFAULT '',
  vat_no          TEXT NOT NULL DEFAULT '',
  country         TEXT NOT NULL DEFAULT 'South Africa',
  city            TEXT NOT NULL DEFAULT '',
  markets         TEXT[] NOT NULL DEFAULT '{}',
  website         TEXT NOT NULL DEFAULT '',
  socials         JSONB NOT NULL DEFAULT '{}',
  rep_name        TEXT NOT NULL DEFAULT '',
  rep_title       TEXT NOT NULL DEFAULT '',
  rep_email       TEXT NOT NULL DEFAULT '',
  rep_phone       TEXT NOT NULL DEFAULT '',
  -- registered: can propose; approved: at least one partnership approved (the portal opens fully); suspended / closed by Quintara.
  status          TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'approved', 'suspended', 'closed')),
  partner_id      UUID REFERENCES partners(id) ON DELETE SET NULL,       -- the partner record, once approved
  manager_id      UUID REFERENCES users(id) ON DELETE SET NULL,          -- relationship manager
  tier            TEXT NOT NULL DEFAULT 'standard' CHECK (tier IN ('standard', 'preferred', 'strategic')),
  privacy_consent_at TIMESTAMPTZ,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX pn_organisations_status_idx ON pn_organisations (status, created_at DESC);

CREATE TABLE pn_org_users (
  org_id          UUID NOT NULL REFERENCES pn_organisations(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'member')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);
CREATE INDEX pn_org_users_user_idx ON pn_org_users (user_id);

/* ---------- Applications (proposals): many per organisation ---------- */
CREATE TABLE pn_applications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  number          TEXT NOT NULL UNIQUE DEFAULT ('PN-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('pn_application_seq')::text, 4, '0')),
  org_id          UUID NOT NULL REFERENCES pn_organisations(id) ON DELETE CASCADE,
  title           TEXT NOT NULL DEFAULT '',
  categories      TEXT[] NOT NULL DEFAULT '{}',
  reasons         TEXT NOT NULL DEFAULT '',
  proposal        TEXT NOT NULL DEFAULT '',
  value_for_members TEXT NOT NULL DEFAULT '',
  expectations    TEXT NOT NULL DEFAULT '',
  commercial_structure TEXT NOT NULL DEFAULT '',
  budget_minor    BIGINT CHECK (budget_minor IS NULL OR budget_minor >= 0),
  start_on        DATE,
  outcomes        TEXT NOT NULL DEFAULT '',
  stage           TEXT NOT NULL DEFAULT 'draft' CHECK (stage IN ('draft', 'submitted', 'under_review', 'due_diligence', 'discovery_meeting', 'negotiation', 'management_approval', 'contracting', 'active', 'renewal', 'closed', 'rejected', 'withdrawn')),
  -- Pipeline value: an estimate, kept apart from contracted value (agreements) and realised revenue (pn_revenue).
  estimated_value_minor BIGINT NOT NULL DEFAULT 0 CHECK (estimated_value_minor >= 0),
  probability     INT NOT NULL DEFAULT 10 CHECK (probability BETWEEN 0 AND 100),
  qera_score      INT CHECK (qera_score BETWEEN 0 AND 100),
  qera_assessment JSONB,
  info_requested  TEXT,                                                  -- outstanding request for information, shown to the applicant
  due_diligence   JSONB NOT NULL DEFAULT '{}',                           -- checklist key -> {done, note, by, at}
  manager_id      UUID REFERENCES users(id) ON DELETE SET NULL,
  opportunity_id  UUID REFERENCES com_opportunities(id) ON DELETE SET NULL,  -- the Dealmaker's pipeline entry (commission)
  decision        TEXT CHECK (decision IN ('approved', 'declined')),
  decision_note   TEXT,
  decided_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at      TIMESTAMPTZ,
  privacy_consent_at TIMESTAMPTZ,
  submitted_at    TIMESTAMPTZ,
  stage_changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX pn_applications_org_idx ON pn_applications (org_id, created_at DESC);
CREATE INDEX pn_applications_stage_idx ON pn_applications (stage, stage_changed_at);

CREATE TABLE pn_stage_events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  UUID NOT NULL REFERENCES pn_applications(id) ON DELETE CASCADE,
  from_stage      TEXT,
  to_stage        TEXT NOT NULL,
  note            TEXT NOT NULL DEFAULT '',
  by_user         UUID REFERENCES users(id) ON DELETE SET NULL,
  at              TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX pn_stage_events_app_idx ON pn_stage_events (application_id, at);

/* ---------- Documents: encrypted at rest ---------- */
CREATE TABLE pn_documents (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES pn_organisations(id) ON DELETE CASCADE,
  application_id  UUID REFERENCES pn_applications(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('company_profile', 'proposal', 'pitch_deck', 'registration', 'financials', 'logo', 'other', 'agreement')),
  title           TEXT NOT NULL,
  file_name       TEXT NOT NULL,
  mime            TEXT NOT NULL,
  size_bytes      INT NOT NULL,
  sha256          TEXT NOT NULL,
  sealed          BYTEA NOT NULL,
  internal        BOOLEAN NOT NULL DEFAULT false,                        -- added by Quintara and not shared with the partner
  uploaded_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX pn_documents_org_idx ON pn_documents (org_id, created_at DESC);
ALTER TABLE pn_organisations ADD CONSTRAINT pn_organisations_logo_fk FOREIGN KEY (logo_document_id) REFERENCES pn_documents(id) ON DELETE SET NULL;

/* ---------- Communication: messages, internal notes, meetings ---------- */
CREATE TABLE pn_messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES pn_organisations(id) ON DELETE CASCADE,
  application_id  UUID REFERENCES pn_applications(id) ON DELETE CASCADE,
  from_partner    BOOLEAN NOT NULL,
  internal        BOOLEAN NOT NULL DEFAULT false,                        -- an internal note: never shown to the partner
  kind            TEXT NOT NULL DEFAULT 'message' CHECK (kind IN ('message', 'note', 'info_request', 'decision', 'call', 'email')),
  body            TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 6000),
  author_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  read_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (NOT (internal AND from_partner))
);
CREATE INDEX pn_messages_org_idx ON pn_messages (org_id, created_at);

CREATE TABLE pn_meetings (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES pn_organisations(id) ON DELETE CASCADE,
  application_id  UUID REFERENCES pn_applications(id) ON DELETE SET NULL,
  title           TEXT NOT NULL,
  starts_at       TIMESTAMPTZ NOT NULL,
  minutes         INT NOT NULL DEFAULT 60 CHECK (minutes BETWEEN 15 AND 600),
  location        TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'confirmed', 'held', 'cancelled')),
  notes           TEXT NOT NULL DEFAULT '',                              -- internal minutes
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX pn_meetings_org_idx ON pn_meetings (org_id, starts_at);

/* ---------- Agreements and commercial arrangements ---------- */
CREATE TABLE pn_agreements (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES pn_organisations(id) ON DELETE CASCADE,
  application_id  UUID REFERENCES pn_applications(id) ON DELETE SET NULL,
  contract_id     UUID REFERENCES legal_contracts(id) ON DELETE SET NULL, -- the contract in Legal Affairs
  title           TEXT NOT NULL,
  starts_on       DATE,
  ends_on         DATE,
  renewal_notice_days INT NOT NULL DEFAULT 60 CHECK (renewal_notice_days BETWEEN 0 AND 365),
  auto_renew      BOOLEAN NOT NULL DEFAULT false,
  contracted_value_minor BIGINT NOT NULL DEFAULT 0 CHECK (contracted_value_minor >= 0),
  status          TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'signed', 'active', 'expired', 'terminated')),
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX pn_agreements_org_idx ON pn_agreements (org_id);
CREATE INDEX pn_agreements_end_idx ON pn_agreements (ends_on) WHERE status IN ('signed', 'active');

CREATE TABLE pn_commercial_terms (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES pn_organisations(id) ON DELETE CASCADE,
  application_id  UUID REFERENCES pn_applications(id) ON DELETE SET NULL,
  agreement_id    UUID REFERENCES pn_agreements(id) ON DELETE SET NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('booking_commission', 'referral_fee', 'sponsorship', 'marketplace_commission', 'corporate_membership', 'brand_activation', 'featured_placement', 'licensing', 'revenue_share', 'joint_venture')),
  rate_pct        NUMERIC(6, 2) CHECK (rate_pct IS NULL OR rate_pct BETWEEN 0 AND 100),
  amount_minor    BIGINT CHECK (amount_minor IS NULL OR amount_minor >= 0),
  frequency       TEXT NOT NULL DEFAULT 'once' CHECK (frequency IN ('once', 'per_booking', 'monthly', 'quarterly', 'annually')),
  settlement      TEXT NOT NULL DEFAULT 'invoice' CHECK (settlement IN ('invoice', 'paystack', 'net_off', 'eft')),
  notes           TEXT NOT NULL DEFAULT '',
  active          BOOLEAN NOT NULL DEFAULT true,
  created_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX pn_terms_org_idx ON pn_commercial_terms (org_id);

-- Realised money. Received revenue is recorded once, in the Commercial ledger (com_revenue, which carries commissions);
-- the row here links to it. Invoices raised in the Finance Centre are linked, not copied.
CREATE TABLE pn_revenue (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          UUID NOT NULL REFERENCES pn_organisations(id) ON DELETE CASCADE,
  application_id  UUID REFERENCES pn_applications(id) ON DELETE SET NULL,
  term_id         UUID REFERENCES pn_commercial_terms(id) ON DELETE SET NULL,
  status          TEXT NOT NULL CHECK (status IN ('invoiced', 'received', 'settled')),
  kind            TEXT NOT NULL,
  description     TEXT NOT NULL,
  amount_minor    BIGINT NOT NULL CHECK (amount_minor > 0),
  on_date         DATE NOT NULL,
  direction       TEXT NOT NULL DEFAULT 'in' CHECK (direction IN ('in', 'out')),   -- out: a settlement paid to the partner
  com_revenue_id  UUID REFERENCES com_revenue(id) ON DELETE SET NULL,
  fin_invoice_id  UUID REFERENCES fin_invoices(id) ON DELETE SET NULL,
  payment_id      UUID,                                                  -- a Quintara Payments (Paystack) payment
  reference       TEXT NOT NULL DEFAULT '',
  recorded_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX pn_revenue_org_idx ON pn_revenue (org_id, on_date DESC);

/* ---------- Settings: QÉRA's assessment weights ---------- */
CREATE TABLE pn_settings (
  key             TEXT PRIMARY KEY,
  value           JSONB NOT NULL,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO pn_settings (key, value) VALUES
  ('weights', '{"brand":25,"member_value":25,"revenue":20,"strategic":15,"scalability":10,"feasibility":5}'),
  ('due_diligence', '["Company registration verified (CIPC or equivalent)","Directors and ownership checked","References or existing clients checked","Brand and reputation review","Financial standing reviewed","Compliance and sanctions screen","Insurance and licences confirmed"]');
