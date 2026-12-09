-- Quintara, migration 0060: QÉRA for market entry, "Your Chief of Staff".
--
-- One feature-management system for QÉRA: every capability has a stage (off, internal testing, beta users, live) and
-- is targeted by plan, city and user category; beta testers are named per capability. Capabilities outside the launch
-- are switched off here, never removed: their code, tables and data stay, and they come back from the Admin Console.
-- The QÉRA plans become Essential (free), Plus (R599) and Executive (R859), independent of Quintara membership.
-- Gmail and Google Calendar connect with explicit consent; QÉRA reads, summarises and drafts, and acts only on approval.

/* ---------- Feature management ---------- */
ALTER TABLE qera_features
  ADD COLUMN stage      TEXT NOT NULL DEFAULT 'live' CHECK (stage IN ('off', 'internal', 'beta', 'live')),
  ADD COLUMN tiers      TEXT[] NOT NULL DEFAULT '{}',      -- empty: every plan
  ADD COLUMN markets    TEXT[] NOT NULL DEFAULT '{}',      -- market slugs; empty: every city
  ADD COLUMN categories TEXT[] NOT NULL DEFAULT '{}';      -- member, non_member, resident, visitor, nomad, staff; empty: everyone
UPDATE qera_features SET
  stage = CASE WHEN NOT enabled THEN 'off' WHEN audience = 'staff' THEN 'internal' ELSE 'live' END,
  categories = CASE WHEN audience = 'members' THEN ARRAY['member', 'staff'] ELSE '{}' END;

INSERT INTO qera_features (key, enabled, audience, stage, note) VALUES
  ('agenda', true, 'everyone', 'live', 'Calendar management, conflicts and meeting preparation'),
  ('communications', true, 'everyone', 'live', 'Gmail intelligence, commitments, follow-ups and reply drafts'),
  ('delegate', true, 'everyone', 'live', 'Assignments, approvals and reminders'),
  ('memory', true, 'everyone', 'live', 'Preferences, relationships, routines and objectives, under the user''s control'),
  ('concierge', true, 'everyone', 'live', 'Recommendations, reservations and the Lifestyle Curator'),
  ('voice', true, 'everyone', 'live', 'Speech recognition and text-to-speech'),
  ('lifestyle', true, 'everyone', 'live', 'Lifestyle: discover, privileges and the concierge'),
  ('find_my_people', true, 'everyone', 'live', 'QÉRA Social: members and visitors worth meeting'),
  ('documents', false, 'everyone', 'off', 'Paused for launch: generated itineraries and plans'),
  ('web_research', false, 'everyone', 'off', 'Paused for launch: open web search'),
  ('lens', false, 'everyone', 'off', 'Paused for launch: image understanding'),
  ('autopilot', false, 'everyone', 'off', 'Paused for launch: autonomous shortlists'),
  ('radar', false, 'everyone', 'off', 'Paused for launch: watches'),
  ('splits', false, 'everyone', 'off', 'Paused for launch: bill splitting'),
  ('whatsapp', false, 'everyone', 'off', 'Paused for launch: QÉRA on WhatsApp')
ON CONFLICT (key) DO NOTHING;
-- Visitor and relocation programmes and workspaces wait for phase 2.
UPDATE qera_features SET stage = 'off', enabled = false, note = note || ' (paused for launch)' WHERE key IN ('journey', 'landing', 'work_anywhere');
-- Multi-step instructions are a Plus and Executive capability.
UPDATE qera_features SET tiers = ARRAY['plus', 'elite', 'enterprise'] WHERE key = 'command';

-- Named testers for capabilities in internal or beta stages.
CREATE TABLE qera_feature_testers (
  feature_key TEXT NOT NULL REFERENCES qera_features(key) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  added_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (feature_key, user_id)
);

/* ---------- Plans: Essential, Plus, Executive ---------- */
ALTER TABLE qera_plans ADD COLUMN limits JSONB NOT NULL DEFAULT '{}';
UPDATE qera_plans SET name = 'QÉRA Essential', price_minor = 0, status = 'active',
  features = ARRAY['Daily Brief', 'Agenda with Google Calendar', 'Gmail intelligence', 'Assignments and reminders', 'Memory', 'Concierge recommendations', 'Voice'],
  limits = '{"asksPerDay": 20, "memoryItems": 40, "connectedAccounts": 1, "voice": true, "emailDays": 2}', included_with = 'Free, for everyone' WHERE key = 'essential';
UPDATE qera_plans SET name = 'QÉRA Plus', price_minor = 59900, status = 'approved',
  features = ARRAY['Everything in Essential', 'Multi-step instructions', 'Meeting preparation and follow-ups', 'A week of email intelligence', 'Higher limits'],
  limits = '{"asksPerDay": 100, "memoryItems": 300, "connectedAccounts": 2, "voice": true, "emailDays": 7}', included_with = 'Quintara Plus and Passport' WHERE key = 'plus';
UPDATE qera_plans SET name = 'QÉRA Executive', price_minor = 85900, status = 'approved',
  features = ARRAY['Everything in Plus', 'Priority handling by the Lifestyle Curator', 'Two weeks of email intelligence', 'The highest limits'],
  limits = '{"asksPerDay": 400, "memoryItems": 2000, "connectedAccounts": 5, "voice": true, "emailDays": 14}', included_with = 'Quintara Private and Private Residency' WHERE key = 'elite';
UPDATE qera_plans SET limits = '{"asksPerDay": 1000, "memoryItems": 5000, "connectedAccounts": 10, "voice": true, "emailDays": 30}' WHERE key = 'enterprise';

-- A QÉRA plan held on its own, without Quintara membership (bought, complimentary, or granted for testing).
CREATE TABLE qera_subscriptions (
  user_id     UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan_key    TEXT NOT NULL REFERENCES qera_plans(key),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled', 'expired')),
  source      TEXT NOT NULL DEFAULT 'complimentary' CHECK (source IN ('purchase', 'complimentary', 'beta', 'staff_grant')),
  starts_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at     TIMESTAMPTZ,
  payment_id  UUID REFERENCES payments(id) ON DELETE SET NULL,
  granted_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  note        TEXT NOT NULL DEFAULT '',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

/* ---------- Consent: connecting Gmail and Google Calendar, and memory ---------- */
ALTER TABLE consent_events DROP CONSTRAINT IF EXISTS consent_events_consent_key_check;
ALTER TABLE consent_events ADD CONSTRAINT consent_events_consent_key_check
  CHECK (consent_key IN ('directory_listing', 'marketing_email', 'suggestions', 'guest_terms', 'calendar', 'whatsapp', 'auto_renew', 'push', 'qera_gmail', 'qera_calendar', 'qera_memory'));

/* ---------- Google: one connection per person, tokens encrypted ---------- */
-- Calendar events keep who else is invited (for meeting preparation); Google's events are kept apart by their uid.
ALTER TABLE calendar_events ADD COLUMN attendees TEXT[] NOT NULL DEFAULT '{}';
CREATE TABLE qera_google_accounts (
  user_id          UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email            TEXT NOT NULL,
  scopes           TEXT[] NOT NULL DEFAULT '{}',
  gmail            BOOLEAN NOT NULL DEFAULT false,
  calendar         BOOLEAN NOT NULL DEFAULT false,
  refresh_sealed   TEXT NOT NULL,                         -- AES-256-GCM, base64
  access_sealed    TEXT,
  access_expires   TIMESTAMPTZ,
  connected_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  gmail_synced_at  TIMESTAMPTZ,
  calendar_synced_at TIMESTAMPTZ,
  sync_error       TEXT
);
-- What QÉRA keeps of an email: who, the subject, Gmail's short snippet and the signals read from them; never the body.
CREATE TABLE qera_email_items (
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id    TEXT NOT NULL CHECK (char_length(message_id) <= 120),
  thread_id     TEXT NOT NULL DEFAULT '',
  from_name     TEXT NOT NULL DEFAULT '',
  from_email    TEXT NOT NULL DEFAULT '',
  subject       TEXT NOT NULL DEFAULT '' CHECK (char_length(subject) <= 300),
  snippet       TEXT NOT NULL DEFAULT '' CHECK (char_length(snippet) <= 500),
  received_at   TIMESTAMPTZ NOT NULL,
  unread        BOOLEAN NOT NULL DEFAULT false,
  important     BOOLEAN NOT NULL DEFAULT false,
  urgent        BOOLEAN NOT NULL DEFAULT false,
  needs_reply   BOOLEAN NOT NULL DEFAULT false,
  commitments   TEXT[] NOT NULL DEFAULT '{}',
  follow_up_on  DATE,
  state         TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'snoozed', 'assigned')),
  life_item_id  UUID REFERENCES qera_life_items(id) ON DELETE SET NULL,
  PRIMARY KEY (user_id, message_id)
);
CREATE INDEX qera_email_items_open ON qera_email_items (user_id, state, received_at DESC);
-- Reply drafts: written with QÉRA, edited by the user, and saved to Gmail as a draft only when approved.
CREATE TABLE qera_email_drafts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id    TEXT,
  thread_id     TEXT NOT NULL DEFAULT '',
  to_email      TEXT NOT NULL,
  subject       TEXT NOT NULL,
  body          TEXT NOT NULL CHECK (char_length(body) <= 10000),
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'saved_to_gmail', 'discarded')),
  gmail_draft_id TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at   TIMESTAMPTZ
);
-- Meetings QÉRA proposes; created in Google Calendar only when the user approves.
CREATE TABLE qera_agenda_requests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  starts_at     TIMESTAMPTZ NOT NULL,
  ends_at       TIMESTAMPTZ NOT NULL,
  location      TEXT NOT NULL DEFAULT '',
  attendees     TEXT[] NOT NULL DEFAULT '{}',
  notes         TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'created', 'cancelled')),
  conflicts     INT NOT NULL DEFAULT 0,
  google_event_id TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at    TIMESTAMPTZ,
  CHECK (ends_at > starts_at)
);
