-- QÉRA, Your Chief of Staff: the Personal Lifestyle Profile settings, Radar (what QÉRA watches for a member),
-- Autopilot (responsibilities a member delegates), Split the Bill, what QÉRA has done (the member's own log),
-- QÉRA plans (proposed pricing, inactive until management approves), reference exchange rates for visitors,
-- and campaign drafts written for partners.

-- Memory items can be switched off without deleting them, and sensitive ones are marked.
ALTER TABLE qera_memory ADD COLUMN in_use BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE qera_memory ADD COLUMN sensitive BOOLEAN NOT NULL DEFAULT false;
UPDATE qera_memory SET sensitive = true WHERE kind = 'dietary';

-- One row per person: how QÉRA may personalise, and whether they take part in QÉRA Social.
CREATE TABLE qera_profile_settings (
  user_id               UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  personalisation_paused BOOLEAN NOT NULL DEFAULT false,
  social_opt_in         BOOLEAN NOT NULL DEFAULT false,            -- never assumed
  social_show_company   BOOLEAN NOT NULL DEFAULT false,
  social_visitors       BOOLEAN NOT NULL DEFAULT false,            -- may visitors and newcomers find me
  social_interests      TEXT[] NOT NULL DEFAULT '{}',
  social_objective      TEXT NOT NULL DEFAULT '' CHECK (char_length(social_objective) <= 200),
  currency              CHAR(3) NOT NULL DEFAULT 'ZAR',
  language              TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'fr', 'de', 'es', 'pt')),
  arrival_date          DATE,
  departure_date        DATE,
  stay_area             TEXT NOT NULL DEFAULT '' CHECK (char_length(stay_area) <= 80),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- QÉRA Radar: something a member asked QÉRA to keep watching. Only sources Quintara is connected to are watched;
-- a watch for anything else is kept as 'needs_source' and says so.
CREATE TABLE qera_watches (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  market_id       UUID NOT NULL REFERENCES markets(id),
  kind            TEXT NOT NULL CHECK (kind IN ('experience_seats', 'experiences', 'partner_offers', 'maison', 'people', 'flights', 'property', 'other')),
  label           TEXT NOT NULL CHECK (char_length(label) BETWEEN 2 AND 120),
  keywords        TEXT NOT NULL DEFAULT '' CHECK (char_length(keywords) <= 200),
  experience_id   UUID REFERENCES experiences(id) ON DELETE CASCADE,
  notify          TEXT NOT NULL DEFAULT 'app' CHECK (notify IN ('app', 'app_whatsapp')),
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'needs_source')),
  last_checked_at TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX qera_watches_user_idx ON qera_watches (user_id, created_at DESC);

-- What a watch found. Each thing is reported once.
CREATE TABLE qera_watch_hits (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  watch_id   UUID NOT NULL REFERENCES qera_watches(id) ON DELETE CASCADE,
  ref_kind   TEXT NOT NULL CHECK (ref_kind IN ('experience', 'partner', 'privilege', 'product', 'member')),
  ref_id     UUID NOT NULL,
  title      TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '',
  status     TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'dismissed', 'acted')),
  found_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (watch_id, ref_kind, ref_id)
);

-- QÉRA Autopilot: a responsibility delegated to QÉRA, with a budget, a cadence, an end date and an approval rule.
-- QÉRA prepares; it does not book or pay without the member's approval ('always_ask' is the only rule for now).
CREATE TABLE qera_delegations (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  market_id     UUID NOT NULL REFERENCES markets(id),
  kind          TEXT NOT NULL CHECK (kind IN ('dining', 'fitness', 'dates', 'networking', 'getaway', 'experiences', 'culture', 'custom')),
  instruction   TEXT NOT NULL CHECK (char_length(instruction) BETWEEN 3 AND 200),
  cadence       TEXT NOT NULL DEFAULT 'weekly' CHECK (cadence IN ('weekly', 'fortnightly', 'monthly')),
  budget_minor  BIGINT CHECK (budget_minor IS NULL OR budget_minor >= 0),
  approval      TEXT NOT NULL DEFAULT 'always_ask' CHECK (approval IN ('always_ask')),
  notify        TEXT NOT NULL DEFAULT 'app' CHECK (notify IN ('app', 'app_whatsapp', 'email')),
  until_date    DATE,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  next_run_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_run_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX qera_delegations_due_idx ON qera_delegations (next_run_at) WHERE is_active;

-- Each time QÉRA prepares something for a delegation: the shortlist, waiting for the member.
CREATE TABLE qera_delegation_runs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delegation_id UUID NOT NULL REFERENCES qera_delegations(id) ON DELETE CASCADE,
  summary       TEXT NOT NULL,
  items         JSONB NOT NULL DEFAULT '[]'::jsonb,
  status        TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'done', 'dismissed', 'nothing_found')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX qera_delegation_runs_idx ON qera_delegation_runs (delegation_id, created_at DESC);

-- Split the Bill: a group plan with each guest's share. Payment links come with the payment provider; until then the
-- organiser marks who has paid.
CREATE TABLE qera_splits (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  total_minor  BIGINT NOT NULL CHECK (total_minor > 0),
  currency     CHAR(3) NOT NULL DEFAULT 'ZAR',
  guests       JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Everything QÉRA has done for a member, in their own words. Shown to them; erased with the account.
CREATE TABLE qera_activity (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  text       TEXT NOT NULL CHECK (char_length(text) <= 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX qera_activity_user_idx ON qera_activity (user_id, created_at DESC);

-- QÉRA plans. The pricing is proposed: nothing is charged, and no plan is offered, until management activates it.
CREATE TABLE qera_plans (
  key          TEXT PRIMARY KEY CHECK (key IN ('essential', 'plus', 'elite', 'enterprise')),
  name         TEXT NOT NULL,
  price_minor  BIGINT CHECK (price_minor IS NULL OR price_minor >= 0),   -- NULL: custom pricing
  period       TEXT NOT NULL DEFAULT 'month',
  features     TEXT[] NOT NULL DEFAULT '{}',
  included_with TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'active', 'retired')),
  approved_by  UUID REFERENCES users(id),
  approved_at  TIMESTAMPTZ,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO qera_plans (key, name, price_minor, period, features, included_with) VALUES
  ('essential', 'QÉRA Essential', 0, 'month', ARRAY['Chat and city discovery', 'Recommendations', 'Selected bookings'], 'Quintara Access'),
  ('plus', 'QÉRA Plus', 14900, 'month', ARRAY['Enhanced AI and voice', 'Personal memory', 'Itineraries and proactive assistance'], 'Quintara Plus'),
  ('elite', 'QÉRA Elite', 49900, 'month', ARRAY['Advanced agentic assistance: Radar and Autopilot', 'Priority support', 'Selected human concierge services'], 'Quintara Private'),
  ('enterprise', 'QÉRA Enterprise', NULL, 'month', ARRAY['Executive assistance', 'Corporate hospitality and gifting', 'Business integrations'], '');

-- Reference exchange rates for visitors, set by staff with the date they were taken. Prices are shown in a visitor's
-- currency for reference only; payment is always in rand. No rate, no conversion.
CREATE TABLE qera_fx_rates (
  currency     CHAR(3) PRIMARY KEY CHECK (currency IN ('GBP', 'EUR', 'USD', 'AED', 'CHF')),
  zar_per_unit NUMERIC(12, 4) NOT NULL CHECK (zar_per_unit > 0),
  as_of        DATE NOT NULL,
  updated_by   UUID REFERENCES users(id),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Campaigns QÉRA drafts for a partner. Never sent by QÉRA: Quintara reviews and approves each one.
CREATE TABLE partner_campaigns (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id  UUID NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  goal        TEXT NOT NULL,
  audience    TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected')),
  created_by  UUID REFERENCES users(id),
  decided_by  UUID REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
