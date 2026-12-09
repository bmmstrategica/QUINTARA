-- QÉRA Social Studio: social media management and publishing, as QÉRA, "Your Chief of Staff".
-- Additive only. Every table is the user's own: rows carry user_id and every query filters on it. Tokens are sealed
-- (AES-256-GCM) before they are stored; staff tools read aggregates, never tokens or unpublished content.

/* ---------- Brands: personal and corporate, kept strictly apart ---------- */
CREATE TABLE social_brands (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name               TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  kind               TEXT NOT NULL DEFAULT 'personal' CHECK (kind IN ('personal', 'corporate')),
  identity           TEXT NOT NULL DEFAULT '',
  tone               TEXT NOT NULL DEFAULT '',
  audience           TEXT NOT NULL DEFAULT '',
  industry           TEXT NOT NULL DEFAULT '',
  positioning        TEXT NOT NULL DEFAULT '',
  objectives         TEXT[] NOT NULL DEFAULT '{}',
  frequency_per_week INT NOT NULL DEFAULT 3 CHECK (frequency_per_week BETWEEN 0 AND 70),
  pillars            TEXT[] NOT NULL DEFAULT '{}',
  hashtags           TEXT[] NOT NULL DEFAULT '{}',
  terminology        TEXT[] NOT NULL DEFAULT '{}',
  avoid              TEXT[] NOT NULL DEFAULT '{}',
  cta                TEXT NOT NULL DEFAULT '',
  guidelines         TEXT NOT NULL DEFAULT '',
  colours            TEXT[] NOT NULL DEFAULT '{}',
  timezone           TEXT NOT NULL DEFAULT 'Africa/Johannesburg',
  autonomy           SMALLINT NOT NULL DEFAULT 1 CHECK (autonomy IN (1, 2, 3)),
  autonomy_scope     JSONB NOT NULL DEFAULT '{"pillars": [], "accounts": [], "maxPerDay": 1, "maxPerWeek": 5, "until": null}',
  sensitive_review   BOOLEAN NOT NULL DEFAULT true,
  archived           BOOLEAN NOT NULL DEFAULT false,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX social_brands_user_idx ON social_brands (user_id);

-- Corporate collaboration: people invited to a brand, each with a role.
CREATE TABLE social_brand_members (
  brand_id   UUID NOT NULL REFERENCES social_brands(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('editor', 'approver', 'viewer')),
  added_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  added_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (brand_id, user_id)
);

-- Per person: the emergency pause and their time zone.
CREATE TABLE social_settings (
  user_id         UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  paused          BOOLEAN NOT NULL DEFAULT false,
  paused_at       TIMESTAMPTZ,
  paused_reason   TEXT,
  timezone        TEXT NOT NULL DEFAULT 'Africa/Johannesburg',
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

/* ---------- Connected accounts ---------- */
CREATE TABLE social_accounts (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand_id         UUID REFERENCES social_brands(id) ON DELETE SET NULL,
  platform         TEXT NOT NULL CHECK (platform IN ('instagram', 'tiktok', 'linkedin', 'x', 'facebook', 'pinterest')),
  -- live: the platform's official API; sandbox: a simulation for testing that never reaches the platform.
  mode             TEXT NOT NULL CHECK (mode IN ('live', 'sandbox')),
  external_id      TEXT NOT NULL,
  handle           TEXT NOT NULL DEFAULT '',
  display_name     TEXT NOT NULL DEFAULT '',
  account_type     TEXT NOT NULL DEFAULT '',
  avatar_url       TEXT,
  scopes           TEXT[] NOT NULL DEFAULT '{}',
  access_sealed    TEXT,
  refresh_sealed   TEXT,
  access_expires   TIMESTAMPTZ,
  refresh_expires  TIMESTAMPTZ,
  status           TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'needs_reauth', 'error', 'revoked')),
  last_error       TEXT,
  health_checked_at TIMESTAMPTZ,
  meta             JSONB NOT NULL DEFAULT '{}',
  followers        INT,
  connected_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, platform, external_id)
);
CREATE INDEX social_accounts_user_idx ON social_accounts (user_id);

-- An OAuth handshake in flight: the PKCE verifier, never sent to the browser.
CREATE TABLE social_oauth_states (
  state        TEXT PRIMARY KEY,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform     TEXT NOT NULL,
  brand_id     UUID,
  verifier_sealed TEXT NOT NULL,
  return_to    TEXT NOT NULL DEFAULT '/qera/social',
  expires_at   TIMESTAMPTZ NOT NULL
);

/* ---------- Media and brand assets ---------- */
CREATE TABLE social_media (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand_id     UUID REFERENCES social_brands(id) ON DELETE SET NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('image', 'video', 'document', 'guideline')),
  name         TEXT NOT NULL,
  mime         TEXT NOT NULL,
  bytes        BIGINT NOT NULL CHECK (bytes > 0),
  storage_key  TEXT,
  data         BYTEA,
  tags         TEXT[] NOT NULL DEFAULT '{}',
  -- A platform fetches media from a public address: an unguessable token, valid only while a post needs it.
  public_token TEXT UNIQUE,
  public_until TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX social_media_user_idx ON social_media (user_id, created_at DESC);

/* ---------- Campaigns, publications and their platform versions ---------- */
CREATE TABLE social_campaigns (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand_id    UUID NOT NULL REFERENCES social_brands(id) ON DELETE CASCADE,
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 160),
  objective   TEXT NOT NULL DEFAULT '',
  starts_on   DATE,
  ends_on     DATE,
  status      TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'active', 'completed', 'cancelled')),
  goals       JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE social_posts (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand_id         UUID NOT NULL REFERENCES social_brands(id) ON DELETE CASCADE,
  campaign_id      UUID REFERENCES social_campaigns(id) ON DELETE SET NULL,
  title            TEXT NOT NULL DEFAULT '',
  body             TEXT NOT NULL DEFAULT '',
  link             TEXT,
  media_ids        UUID[] NOT NULL DEFAULT '{}',
  pillar           TEXT,
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'approved', 'scheduled', 'publishing', 'partially_published', 'published', 'failed', 'cancelled')),
  scheduled_at     TIMESTAMPTZ,
  timezone         TEXT NOT NULL DEFAULT 'Africa/Johannesburg',
  recurrence       JSONB,
  series_id        UUID,
  origin           TEXT NOT NULL DEFAULT 'user' CHECK (origin IN ('user', 'qera', 'autonomous')),
  instruction      TEXT,
  sensitive        TEXT[] NOT NULL DEFAULT '{}',
  approved_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at      TIMESTAMPTZ,
  created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX social_posts_user_idx ON social_posts (user_id, scheduled_at);

-- One version of a post for one account: the publishing queue. A variant is published at most once (its
-- idempotency key is unique, and a variant that already has the platform's id is never sent again).
CREATE TABLE social_variants (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id          UUID NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id       UUID REFERENCES social_accounts(id) ON DELETE SET NULL,
  platform         TEXT NOT NULL CHECK (platform IN ('instagram', 'tiktok', 'linkedin', 'x', 'facebook', 'pinterest')),
  format           TEXT NOT NULL DEFAULT 'post',
  text             TEXT NOT NULL DEFAULT '',
  thread           TEXT[] NOT NULL DEFAULT '{}',
  hashtags         TEXT[] NOT NULL DEFAULT '{}',
  options          JSONB NOT NULL DEFAULT '{}',
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_approval', 'awaiting_user', 'scheduled', 'publishing', 'processing', 'published', 'failed', 'needs_action', 'cancelled', 'held')),
  scheduled_at     TIMESTAMPTZ,
  attempts         INT NOT NULL DEFAULT 0,
  next_attempt_at  TIMESTAMPTZ,
  locked_until     TIMESTAMPTZ,
  last_error       TEXT,
  external_id      TEXT,
  external_url     TEXT,
  processing_id    TEXT,
  idempotency_key  TEXT NOT NULL UNIQUE,
  published_at     TIMESTAMPTZ,
  sandbox          BOOLEAN NOT NULL DEFAULT false,
  notified         TEXT[] NOT NULL DEFAULT '{}',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX social_variants_due_idx ON social_variants (status, next_attempt_at);
CREATE INDEX social_variants_post_idx ON social_variants (post_id);
CREATE INDEX social_variants_user_idx ON social_variants (user_id, scheduled_at);

-- Every attempt to publish, for the activity history and the console's job monitoring.
CREATE TABLE social_publish_attempts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id   UUID NOT NULL REFERENCES social_variants(id) ON DELETE CASCADE,
  platform     TEXT NOT NULL,
  attempt      INT NOT NULL,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ,
  outcome      TEXT NOT NULL CHECK (outcome IN ('published', 'processing', 'retry', 'failed', 'needs_action', 'held')),
  http_status  INT,
  error        TEXT,
  latency_ms   INT
);
CREATE INDEX social_publish_attempts_at_idx ON social_publish_attempts (started_at DESC);

/* ---------- Measured performance ---------- */
CREATE TABLE social_metrics (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id    UUID NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  variant_id    UUID REFERENCES social_variants(id) ON DELETE CASCADE,
  day           DATE NOT NULL,
  -- platform: measured by the platform's API; sandbox: simulated, never shown as measured.
  source        TEXT NOT NULL CHECK (source IN ('platform', 'sandbox')),
  followers     INT, impressions INT, reach INT, likes INT, comments INT, shares INT, saves INT, video_views INT, clicks INT,
  audience      JSONB,
  fetched_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX social_metrics_one_idx ON social_metrics (account_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), day);

/* ---------- Mood boards (from Pinterest) ---------- */
CREATE TABLE social_moodboards (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id       UUID REFERENCES social_accounts(id) ON DELETE SET NULL,
  event            TEXT NOT NULL,
  event_date       DATE,
  request          JSONB NOT NULL DEFAULT '{}',
  board            JSONB NOT NULL,
  pinterest_board_id  TEXT,
  pinterest_board_url TEXT,
  sandbox          BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX social_moodboards_user_idx ON social_moodboards (user_id, created_at DESC);

/* ---------- Activity, usage and API calls ---------- */
CREATE TABLE social_activity (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand_id    UUID,
  actor       TEXT NOT NULL CHECK (actor IN ('user', 'qera', 'system', 'collaborator')),
  action      TEXT NOT NULL,
  summary     TEXT NOT NULL,
  ref         JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX social_activity_user_idx ON social_activity (user_id, created_at DESC);

CREATE TABLE social_usage (
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period          TEXT NOT NULL,        -- YYYY-MM
  ai_generations  INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, period)
);

-- What each platform API was asked, for rate-limit management and the console (no content, no tokens).
CREATE TABLE social_api_calls (
  id          BIGSERIAL PRIMARY KEY,
  platform    TEXT NOT NULL,
  operation   TEXT NOT NULL,
  status      INT,
  ok          BOOLEAN NOT NULL,
  latency_ms  INT NOT NULL DEFAULT 0,
  cost_micro  BIGINT NOT NULL DEFAULT 0,
  sandbox     BOOLEAN NOT NULL DEFAULT false,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX social_api_calls_at_idx ON social_api_calls (at DESC);

/* ---------- Capabilities: switched from the Admin Console, never deleted ---------- */
INSERT INTO qera_features (key, enabled, audience, stage, note) VALUES
  ('social_studio', true, 'everyone', 'beta', 'QÉRA Social Studio: plan, create, schedule and publish (staff and named beta users first)'),
  ('social_instagram', true, 'everyone', 'live', 'Instagram publishing (needs Meta app approval for live accounts)'),
  ('social_tiktok', true, 'everyone', 'live', 'TikTok publishing (private until the Content Posting API audit)'),
  ('social_linkedin', true, 'everyone', 'live', 'LinkedIn publishing (personal profiles; Pages need the Community Management API)'),
  ('social_x', true, 'everyone', 'live', 'X publishing (pay-per-use API credits)'),
  ('social_facebook', true, 'everyone', 'live', 'Facebook Page publishing (needs Meta app approval for live Pages)'),
  ('social_pinterest', true, 'everyone', 'live', 'Pinterest pins and mood boards (Standard access for public boards)'),
  ('social_autonomous', true, 'everyone', 'live', 'Level 3: autonomous social media management, within the user''s authorisation'),
  ('social_proactive', true, 'everyone', 'live', 'Proactive reminders, calendar gaps, key dates and performance suggestions'),
  ('social_sandbox', true, 'everyone', 'live', 'Sandbox accounts for testing: simulated, never published'),
  ('social_media_generation', false, 'everyone', 'off', 'AI image and video generation for posts: no provider approved yet')
ON CONFLICT (key) DO NOTHING;

-- Plan entitlements for social media sit with the other limits on each QÉRA plan; management sets the final numbers.
UPDATE qera_plans SET limits = limits || '{"social": {"accounts": 2, "brands": 1, "monthlyPosts": 20, "aiGenerations": 30, "storageMb": 250, "advancedAnalytics": false, "autonomous": false, "team": false}}'::jsonb WHERE key = 'essential' AND NOT (limits ? 'social');
UPDATE qera_plans SET limits = limits || '{"social": {"accounts": 5, "brands": 2, "monthlyPosts": 120, "aiGenerations": 300, "storageMb": 2000, "advancedAnalytics": true, "autonomous": false, "team": false}}'::jsonb WHERE key = 'plus' AND NOT (limits ? 'social');
UPDATE qera_plans SET limits = limits || '{"social": {"accounts": 12, "brands": 5, "monthlyPosts": 500, "aiGenerations": 1500, "storageMb": 10000, "advancedAnalytics": true, "autonomous": true, "team": true}}'::jsonb WHERE key = 'elite' AND NOT (limits ? 'social');
UPDATE qera_plans SET limits = limits || '{"social": {"accounts": 40, "brands": 20, "monthlyPosts": 3000, "aiGenerations": 10000, "storageMb": 50000, "advancedAnalytics": true, "autonomous": true, "team": true}}'::jsonb WHERE key = 'enterprise' AND NOT (limits ? 'social');

-- Consent: connecting each platform, and authorising QÉRA to publish on its own, are recorded like every other consent.
ALTER TABLE consent_events DROP CONSTRAINT IF EXISTS consent_events_consent_key_check;
ALTER TABLE consent_events ADD CONSTRAINT consent_events_consent_key_check
  CHECK (consent_key IN ('directory_listing', 'marketing_email', 'suggestions', 'guest_terms', 'calendar', 'whatsapp', 'auto_renew', 'push', 'qera_gmail', 'qera_calendar', 'qera_memory',
    'qera_social_instagram', 'qera_social_tiktok', 'qera_social_linkedin', 'qera_social_x', 'qera_social_facebook', 'qera_social_pinterest', 'qera_social_autonomy'));
