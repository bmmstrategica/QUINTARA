-- Quintara, migration 0057: the QÉRA platform upgrade.
--   * The Cape Town Intelligence Engine: city records (places, providers, workspaces, notices, weather, guidance) with
--     their source, verification and freshness, the relations between them (the knowledge graph), and the sources
--     that feed them.
--   * Personas (resident, visitor, digital nomad), the Life Manager, QÉRA Resolve, QÉRA Command, Visitor Passes and
--     feature flags. Everything is per city (market), so another city is added without changing the core.

/* ---------- The Cape Town Intelligence Engine ---------- */

-- Where city information comes from. An official source can be trusted: its records count as verified by the source.
CREATE TABLE city_sources (
  key              TEXT PRIMARY KEY CHECK (key ~ '^[a-z0-9-]{2,40}$'),
  name             TEXT NOT NULL,
  kind             TEXT NOT NULL CHECK (kind IN ('api', 'feed', 'manual', 'partner')),
  url              TEXT NOT NULL DEFAULT '',
  trusted          BOOLEAN NOT NULL DEFAULT false,        -- an official or contracted source
  status           TEXT NOT NULL DEFAULT 'not_configured' CHECK (status IN ('active', 'not_configured', 'pending_agreement', 'paused', 'error')),
  every_minutes    INT NOT NULL DEFAULT 60 CHECK (every_minutes BETWEEN 5 AND 10080),
  last_run_at      TIMESTAMPTZ,
  last_ok_at       TIMESTAMPTZ,
  last_error       TEXT NOT NULL DEFAULT '',
  records          INT NOT NULL DEFAULT 0,
  notes            TEXT NOT NULL DEFAULT '',
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One record in the city: a place, a provider, a workspace, a notice, the weather, guidance or an emergency contact.
CREATE TABLE city_entities (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id        UUID NOT NULL REFERENCES markets(id),
  kind             TEXT NOT NULL CHECK (kind IN ('notice', 'weather', 'place', 'restaurant', 'event', 'provider', 'workspace', 'accommodation', 'attraction', 'neighbourhood', 'guidance', 'emergency', 'transport')),
  -- The twelve domains of QÉRA City Intelligence.
  domain           TEXT NOT NULL CHECK (domain IN ('dining', 'mobility', 'city_services', 'wellness', 'weather', 'events', 'property', 'business', 'community', 'safety', 'shopping', 'travel')),
  category         TEXT NOT NULL DEFAULT '' CHECK (char_length(category) <= 40),
  name             TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 160),
  summary          TEXT NOT NULL DEFAULT '' CHECK (char_length(summary) <= 600),
  body             TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 6000),
  attributes       JSONB NOT NULL DEFAULT '{}'::jsonb,   -- by kind: hours, prices, Wi-Fi speeds, wind, severity …
  area             TEXT NOT NULL DEFAULT '' CHECK (char_length(area) <= 80),
  lat              DOUBLE PRECISION CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
  lng              DOUBLE PRECISION CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  tags             TEXT[] NOT NULL DEFAULT '{}',
  phone            TEXT NOT NULL DEFAULT '' CHECK (char_length(phone) <= 40),
  email            TEXT NOT NULL DEFAULT '' CHECK (char_length(email) <= 200),
  website          TEXT NOT NULL DEFAULT '' CHECK (char_length(website) <= 300),
  address          TEXT NOT NULL DEFAULT '' CHECK (char_length(address) <= 300),
  partner_id       UUID REFERENCES partners(id) ON DELETE SET NULL,   -- a commercially integrated Quintara partner
  severity         TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'advisory', 'warning', 'critical')),
  audience         TEXT NOT NULL DEFAULT 'everyone' CHECK (audience IN ('everyone', 'members')),
  source_key       TEXT NOT NULL DEFAULT 'staff' REFERENCES city_sources(key),
  source_name      TEXT NOT NULL DEFAULT 'Quintara',
  source_url       TEXT NOT NULL DEFAULT '' CHECK (char_length(source_url) <= 500),
  external_id      TEXT,
  verification     TEXT NOT NULL DEFAULT 'unverified' CHECK (verification IN ('unverified', 'verified', 'disputed', 'retired')),
  verified_at      TIMESTAMPTZ,
  verified_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  freshness_days   INT NOT NULL DEFAULT 90 CHECK (freshness_days BETWEEN 1 AND 3650),  -- after this, it must be checked again
  valid_from       TIMESTAMPTZ,
  valid_until      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (source_key, external_id)
);
CREATE INDEX city_entities_kind ON city_entities (market_id, kind, category);
CREATE INDEX city_entities_domain ON city_entities (market_id, domain);
CREATE INDEX city_entities_area ON city_entities (market_id, lower(area));
CREATE INDEX city_entities_valid ON city_entities (market_id, valid_until);

-- The knowledge graph: how records relate (a café is in Sea Point; a provider serves Gardens; an event is at a venue).
CREATE TABLE city_relations (
  from_id    UUID NOT NULL REFERENCES city_entities(id) ON DELETE CASCADE,
  to_id      UUID NOT NULL REFERENCES city_entities(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('located_in', 'near', 'serves', 'hosts', 'part_of', 'offers', 'alternative_to', 'affects')),
  weight     REAL NOT NULL DEFAULT 1 CHECK (weight > 0),
  PRIMARY KEY (from_id, to_id, kind),
  CHECK (from_id <> to_id)
);
CREATE INDEX city_relations_to ON city_relations (to_id);

/* ---------- Personas ---------- */
ALTER TABLE qera_profile_settings
  ADD COLUMN persona TEXT CHECK (persona IS NULL OR persona IN ('resident', 'visitor', 'nomad')),
  ADD COLUMN home_area TEXT NOT NULL DEFAULT '' CHECK (char_length(home_area) <= 80),
  ADD COLUMN onboarded_at TIMESTAMPTZ;

/* ---------- The Life Manager ---------- */
CREATE TABLE qera_life_items (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind               TEXT NOT NULL CHECK (kind IN ('task', 'renewal', 'appointment', 'household', 'routine', 'travel', 'admin', 'journey', 'landing')),
  title              TEXT NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  notes              TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  category           TEXT NOT NULL DEFAULT '' CHECK (char_length(category) <= 40),
  due_at             TIMESTAMPTZ,
  recur              TEXT NOT NULL DEFAULT 'none' CHECK (recur IN ('none', 'weekly', 'fortnightly', 'monthly', 'quarterly', 'yearly')),
  remind_days        INT NOT NULL DEFAULT 1 CHECK (remind_days BETWEEN 0 AND 90),
  reminded_for       TIMESTAMPTZ,              -- the due date a reminder was last sent for
  status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'skipped', 'archived')),
  done_at            TIMESTAMPTZ,
  source             TEXT NOT NULL DEFAULT 'member' CHECK (source IN ('member', 'qera', 'programme')),
  programme          TEXT CHECK (programme IS NULL OR programme IN ('journey', 'landing')),
  step_key           TEXT,
  minutes_saved      INT CHECK (minutes_saved IS NULL OR minutes_saved BETWEEN 0 AND 6000),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, programme, step_key)
);
CREATE INDEX qera_life_items_user ON qera_life_items (user_id, status, due_at);

/* ---------- QÉRA Resolve ---------- */
CREATE TABLE qera_cases (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  market_id          UUID NOT NULL REFERENCES markets(id),
  scenario           TEXT NOT NULL CHECK (scenario IN ('household_repair', 'urgent_repair', 'travel_disruption', 'lost_passport', 'vehicle_breakdown', 'connectivity', 'reservation_cancelled', 'accommodation', 'medical', 'courier', 'household_service', 'workspace', 'other')),
  title              TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 160),
  details            TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 3000),
  area               TEXT NOT NULL DEFAULT '' CHECK (char_length(area) <= 80),
  urgency            TEXT NOT NULL DEFAULT 'routine' CHECK (urgency IN ('routine', 'soon', 'urgent')),
  status             TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'finding_providers', 'quotes_ready', 'approved', 'scheduled', 'in_progress', 'completed', 'cancelled', 'escalated')),
  assigned_to        UUID REFERENCES users(id) ON DELETE SET NULL,
  provider_id        UUID REFERENCES city_entities(id) ON DELETE SET NULL,
  scheduled_for      TIMESTAMPTZ,
  completed_at       TIMESTAMPTZ,
  rating             INT CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  rating_note        TEXT NOT NULL DEFAULT '' CHECK (char_length(rating_note) <= 500),
  minutes_saved      INT CHECK (minutes_saved IS NULL OR minutes_saved BETWEEN 0 AND 6000),
  command_id         UUID,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX qera_cases_user ON qera_cases (user_id, created_at DESC);
CREATE INDEX qera_cases_status ON qera_cases (status, urgency, created_at);

CREATE TABLE qera_case_events (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id    UUID NOT NULL REFERENCES qera_cases(id) ON DELETE CASCADE,
  actor      TEXT NOT NULL CHECK (actor IN ('member', 'staff', 'qera', 'provider')),
  actor_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  status     TEXT,
  note       TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX qera_case_events_case ON qera_case_events (case_id, created_at);

CREATE TABLE qera_case_quotes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id       UUID NOT NULL REFERENCES qera_cases(id) ON DELETE CASCADE,
  provider_id   UUID REFERENCES city_entities(id) ON DELETE SET NULL,
  provider_name TEXT NOT NULL CHECK (char_length(provider_name) BETWEEN 2 AND 160),
  amount_minor  BIGINT CHECK (amount_minor IS NULL OR amount_minor >= 0),
  currency      CHAR(3) NOT NULL DEFAULT 'ZAR',
  available     TEXT NOT NULL DEFAULT '' CHECK (char_length(available) <= 160),
  notes         TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  status        TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('requested', 'received', 'accepted', 'declined', 'withdrawn')),
  created_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at    TIMESTAMPTZ
);
CREATE INDEX qera_case_quotes_case ON qera_case_quotes (case_id);

/* ---------- QÉRA Command: one instruction, several services ---------- */
CREATE TABLE qera_commands (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  instruction  TEXT NOT NULL CHECK (char_length(instruction) BETWEEN 5 AND 1000),
  title        TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 160),
  starts_on    DATE,
  party_size   INT NOT NULL DEFAULT 2 CHECK (party_size BETWEEN 1 AND 50),
  status       TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'in_progress', 'completed', 'cancelled')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX qera_commands_user ON qera_commands (user_id, created_at DESC);
ALTER TABLE qera_cases ADD CONSTRAINT qera_cases_command FOREIGN KEY (command_id) REFERENCES qera_commands(id) ON DELETE SET NULL;

CREATE TABLE qera_command_steps (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  command_id  UUID NOT NULL REFERENCES qera_commands(id) ON DELETE CASCADE,
  position    INT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('transfer', 'accommodation', 'dining', 'experience', 'weather', 'itinerary', 'other')),
  title       TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '',
  -- proposed: drafted by QÉRA; pending: sent to a provider or the Curator; approved: the member said yes;
  -- confirmed: the provider or Quintara confirmed; completed: it happened. Never set without that happening.
  status      TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'pending', 'approved', 'confirmed', 'completed', 'declined', 'cancelled')),
  link        JSONB,                                     -- { type: 'case' | 'document' | 'service_request', id }
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (command_id, position)
);

/* ---------- QÉRA Visitor Pass: the infrastructure, sold only once approved and agreed with partners ---------- */
CREATE TABLE qera_pass_products (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  market_id    UUID NOT NULL REFERENCES markets(id),
  days         INT NOT NULL CHECK (days IN (1, 3, 7, 14, 30)),
  name         TEXT NOT NULL,
  price_minor  BIGINT CHECK (price_minor IS NULL OR price_minor >= 0),
  currency     CHAR(3) NOT NULL DEFAULT 'ZAR',
  inclusions   TEXT[] NOT NULL DEFAULT '{}',
  status       TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'active', 'retired')),
  approved_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at  TIMESTAMPTZ,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (market_id, days)
);
CREATE TABLE qera_passes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  UUID NOT NULL REFERENCES qera_pass_products(id),
  starts_at   TIMESTAMPTZ NOT NULL,
  ends_at     TIMESTAMPTZ NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'expired', 'cancelled')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

/* ---------- Feature flags: each part released on its own, to everyone, to members, or to staff only ---------- */
CREATE TABLE qera_features (
  key        TEXT PRIMARY KEY,
  enabled    BOOLEAN NOT NULL DEFAULT true,
  audience   TEXT NOT NULL DEFAULT 'everyone' CHECK (audience IN ('everyone', 'members', 'staff')),
  note       TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO qera_features (key, enabled, audience, note) VALUES
  ('city_intel', true, 'everyone', 'The Cape Town Intelligence Engine: notices, weather, places, providers and workspaces'),
  ('onboarding', true, 'everyone', 'Choose resident, visitor or digital nomad, and QÉRA adapts'),
  ('life_manager', true, 'everyone', 'Tasks, renewals, appointments, household and routines, with reminders'),
  ('daily', true, 'everyone', 'QÉRA Daily: the city and your responsibilities in the morning briefing'),
  ('journey', true, 'everyone', 'QÉRA Journey: before arrival, arrival, the stay and departure'),
  ('landing', true, 'everyone', 'QÉRA Landing: the 30-day relocation programme'),
  ('work_anywhere', true, 'everyone', 'QÉRA Work Anywhere: verified workspaces'),
  ('resolve', true, 'everyone', 'QÉRA Resolve: real-world problems, coordinated to completion'),
  ('command', true, 'members', 'QÉRA Command: one instruction, several services'),
  ('visitor_pass', false, 'staff', 'QÉRA Visitor Pass: not sold until approved and agreed with partners');

/* ---------- Sources, as evaluated (December 2026). Status says honestly what is live. ---------- */
INSERT INTO city_sources (key, name, kind, url, trusted, status, every_minutes, notes) VALUES
  ('staff', 'Quintara (verified by staff)', 'manual', '', true, 'active', 1440, 'Records entered and checked by Quintara staff in the console.'),
  ('open-meteo', 'Open-Meteo weather (keyless)', 'api', 'https://api.open-meteo.com/v1/forecast', true, 'active', 60, 'Weather and wind for the city; drives beach and outdoor suitability. CC BY 4.0, attribution shown.'),
  ('eskomsepush', 'EskomSePush (load-shedding)', 'api', 'https://developer.sepush.co.za/business/2.0', true, 'not_configured', 60, 'Needs an EskomSePush business API token (ESP_API_TOKEN) on the server.'),
  ('city-of-cape-town', 'City of Cape Town (notices feed)', 'feed', '', true, 'not_configured', 60, 'Add the City''s RSS/Atom feed URL for service notices; water, electricity and refuse notices then arrive automatically.'),
  ('acsa', 'Airports Company South Africa', 'api', '', true, 'pending_agreement', 15, 'No public API for Cape Town International flight status; needs an agreement or a licensed flight-data provider.'),
  ('saws', 'South African Weather Service', 'api', '', true, 'pending_agreement', 60, 'Official warnings need a SAWS data agreement. Until then Open-Meteo is used for conditions, not warnings.'),
  ('myciti', 'MyCiTi', 'feed', '', true, 'not_configured', 1440, 'Add the GTFS or service-alert feed when the City provides it.'),
  ('cape-town-tourism', 'Cape Town Tourism', 'partner', '', true, 'pending_agreement', 1440, 'Events and attractions by agreement.'),
  ('wesgro', 'Wesgro', 'partner', '', true, 'pending_agreement', 1440, 'Business events and investment information by agreement.'),
  ('uber', 'Uber and ride-hailing', 'api', '', false, 'pending_agreement', 60, 'Ride requests need a commercial API agreement; QÉRA links out until then.'),
  ('quintara-partners', 'Quintara partners (Partner Portal)', 'partner', '', true, 'active', 60, 'Partners managed in the Partner Portal and the console.');

/* ---------- The official emergency contacts, for the cities already open (new ones get them from the seed) ---------- */
INSERT INTO city_entities (market_id, source_key, external_id, domain, kind, category, name, summary, phone, source_name, freshness_days, verification, verified_at)
SELECT m.id, 'staff', m.id::text || ':' || e.id, 'safety', 'emergency', 'safety', e.name, e.summary, e.phone, 'Official emergency numbers', 365, 'verified', now()
FROM markets m CROSS JOIN (VALUES
  ('e-112', 'Emergency from any mobile: 112', 'Free from any mobile phone, even without airtime; routes to the right service.', '112'),
  ('e-saps', 'Police (SAPS): 10111', 'Crime in progress, break-ins and hijacking.', '10111'),
  ('e-ambulance', 'Ambulance: 10177', 'Medical emergencies.', '10177'),
  ('e-coct', 'City of Cape Town emergencies: 107', 'Fire, rescue and City emergencies: 107 from a landline, 021 480 7700 from a mobile.', '021 480 7700'),
  ('e-nsri', 'Sea rescue (NSRI): 087 094 9774', 'Emergencies at sea or on the coast.', '087 094 9774'),
  ('e-wsar', 'Mountain rescue: 021 937 0300', 'Wilderness Search and Rescue: lost or injured on Table Mountain or the mountains.', '021 937 0300')
) AS e(id, name, summary, phone)
WHERE m.slug LIKE '%cape%'
ON CONFLICT (source_key, external_id) DO NOTHING;
